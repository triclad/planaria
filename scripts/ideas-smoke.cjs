// Offline Electron check. Run against the compiled project or pass an app.asar path.
// The two profiles, Git starter and screenshots stay inside a new temporary folder.
const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'planaria-ideas-ui-'))
const appRoot = path.resolve(process.argv[2] || '.')
process.env.HOME = root
process.env.SHELL = '/bin/zsh'
delete process.env.ELECTRON_RENDERER_URL
app.setPath('userData', root)
fs.writeFileSync(path.join(root, 'language.json'), JSON.stringify({ setting: 'en' }))
app.setAppPath(appRoot)
console.log('Local test folder', root)

const profiles = ['Workshop', 'Studio'].map((name, index) => ({
  id: randomUUID(), name, directory: 'Profile ' + (9001 + index), email: name.toLowerCase() + '@example.invalid'
}))
fs.writeFileSync(path.join(root, 'profiles.json'), JSON.stringify(profiles))
for (const profile of profiles) {
  const bin = path.join(root, 'profiles', profile.id, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  for (const agent of ['codex', 'claude']) {
    fs.writeFileSync(path.join(bin, agent), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
  }
}

const topic = 'release review'
const externalTitle = 'Ask HN: How do you review a fictional release checklist?'
const externalLink = 'https://news.ycombinator.com/item?id=9999999988888'
let requests = 0
let approvals = 0
// The app's own panel can only be pressed by a person. A window that counts as hidden asks with the system dialog, which this script answers.
require('electron').BrowserWindow.prototype.isVisible = () => false
dialog.showMessageBox = async (_win, opts) => {
  assert.equal(opts.message, 'Start public research with codex?')
  assert.match(opts.detail, /Exclude evidence/)
  approvals++
  return { response: approvals === 2 ? 1 : 0 }
}
// Stub the PTY used by the application, including when its dependencies are in an asar.
const pty = require('node:module').createRequire(path.join(appRoot, 'out/main/index.js'))('node-pty')
const simulated = 'Simulated comparison of three possible workflows. Unverified.'
let spawned = 0
pty.spawn = (_file, args, { cwd, env }) => {
  spawned++
  assert.equal(env.PLANARIA_BROWSER_RESTRICTED, '1')
  assert(cwd.startsWith(path.join(root, 'profiles', profiles[0].id, 'idea-research/jobs') + path.sep))
  assert.match(args.join(' '), /codex --sandbox workspace-write --search/)
  assert(!args.join(' ').includes(externalTitle))
  const brief = fs.readFileSync(path.join(cwd, 'brief.md'), 'utf8')
  assert(brief.includes(topic))
  assert(!brief.includes(externalLink) && !brief.includes(externalTitle))
  fs.writeFileSync(path.join(cwd, 'report.md'), simulated)
  return { onData() {}, write() {}, resize() {}, onExit(done) { setTimeout(() => done({ exitCode: 0 }), 150) } }
}
const exported = path.join(root, 'example-report.md')
dialog.showSaveDialog = async () => ({ canceled: false, filePath: exported })
global.fetch = async (url, init) => {
  requests++
  const endpoint = new URL(url)
  assert.equal(endpoint.origin + endpoint.pathname, 'https://hn.algolia.com/api/v1/search')
  assert.equal(endpoint.searchParams.get('query'), topic)
  assert.equal(endpoint.searchParams.get('tags'), 'ask_hn')
  assert.equal(init.method, 'GET')
  assert.equal(init.credentials, 'omit')
  assert.equal(init.redirect, 'error')
  assert.equal(new Headers(init.headers).has('authorization'), false)
  return Response.json({ hits: [{
    objectID: '9999999988888', title: externalTitle, created_at: '2026-01-02T00:00:00Z',
    _tags: ['ask_hn'], num_comments: 4, url: 'https://example.invalid/ignore'
  }] })
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const js = (win, expr) => win.webContents.executeJavaScript(expr)
async function wait(win, expr) {
  for (let i = 0; i < 140; i++) {
    if (await js(win, expr)) return
    await pause(70)
  }
  throw new Error('Missing ' + expr + '\n' + (await js(win, 'document.body.innerText')).slice(-800))
}
async function click(win, selector, label) {
  const target = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(el => !el.disabled' +
    (label ? ' && el.textContent.trim() === ' + JSON.stringify(label) : '') + ')'
  await wait(win, '!!' + target)
  await js(win, target + '.click()')
  await pause(80)
}
const ideaButton = (win, label) => click(win, 'dialog.ideas[open] article button', label)
const starterButton = (win, label) => click(win, 'dialog.new-product[open] button', label)
async function change(win, selector, value) {
  const target = 'document.querySelector(' + JSON.stringify(selector) + ')'
  await wait(win, '!!' + target)
  await js(win, '{const el=' + target + ';Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,' +
    JSON.stringify(value) + ');el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}))};void 0')
  await pause(80)
}
async function shot(win, file) {
  win.focus()
  await pause(300)
  const image = await win.webContents.capturePage()
  assert(!image.isEmpty())
  fs.writeFileSync(path.join(root, file + '.png'), image.resize({ width: 1280 }).toPNG())
}
async function openProfile(main, profile) {
  const loaded = new Promise(resolve => app.once('browser-window-created', (_event, win) => {
    win.webContents.setBackgroundThrottling(false)
    win.webContents.once('did-finish-load', () => resolve(win))
  }))
  await click(main, 'button.item[title="' + profile.directory + '"] + [data-action="separate-profile"]')
  const win = await loaded
  assert.equal((await js(win, 'window.planaria.desktop.current()')).id, profile.id)
  assert.deepEqual(await js(win, 'window.planaria.products.list()'), [])
  assert.deepEqual(await js(win, 'window.planaria.ideas.list()'), [])
  return win
}
async function discover(win) {
  await click(win, '[data-action=ideas]')
  await wait(win, 'document.querySelectorAll("dialog.ideas[open] .discover-hypothesis").length >= 3')
}
async function preview(win) {
  await ideaButton(win, 'New product from idea')
  await wait(win, '!!document.querySelector(".new-product[open] #product-brief")')
  const values = await js(win, `({
    agent: document.querySelector('.new-product [name=agent]').value,
    agentLabel: document.querySelector('.new-product [name=agent] option:checked').textContent,
    template: document.querySelector('.new-product [name=template]:checked').value,
    prompt: document.querySelector('#product-brief').value
  })`)
  assert.equal(values.agent, '')
  assert.equal(values.agentLabel, 'Starter only')
  assert.equal(values.template, 'webapp')
  return values.prompt
}

async function check(main) {
  const a = await openProfile(main, profiles[0])
  const b = await openProfile(main, profiles[1])
  await discover(a)
  await shot(a, '01-discover')
  const title = await js(a, 'document.querySelector(".discover-hypothesis strong").textContent')
  await click(a, 'dialog.ideas .discover-hypothesis')
  await shot(a, '01b-edit')
  await ideaButton(a, 'Save idea')
  await wait(a, '!!document.querySelector(".idea-report")')
  const [idea] = await js(a, 'window.planaria.ideas.list()')
  assert.equal(idea.draft.title, title)
  assert.equal(idea.draft.decision, 'explore')
  assert.equal(idea.draft.evidence, '')
  assert.deepEqual(await js(a, 'window.planaria.products.list()'), [])
  await shot(a, '02-research-brief')
  await ideaButton(a, 'Export Markdown')
  await wait(a, 'document.querySelector("dialog.ideas [role=status]")?.innerText.includes("saved")')
  assert(fs.readFileSync(exported, 'utf8').includes(idea.draft.business))

  const brief = await preview(a)
  for (const field of ['title', 'audience', 'problem', 'solution']) assert(brief.includes(idea.draft[field]), field)
  assert(!brief.includes(idea.draft.business))
  const expectedRoot = path.join(root, 'profiles', profiles[0].id)
  assert.equal(await js(a, 'window.planaria.products.root()'), path.join(expectedRoot, 'products'))
  await shot(a, '03-new-product')
  await starterButton(a, 'Create product')
  await wait(a, '!!document.querySelector(".starter-home")')
  const products = await js(a, 'window.planaria.products.list()')
  assert.equal(products.length, 1)
  const [product] = products
  const [workspace] = await js(a, 'window.planaria.workspaces.list(' + JSON.stringify(product.id) + ')')
  assert.equal(workspace.starter, 'webapp')
  assert.equal(product.repoPath, path.join(expectedRoot, 'products', product.id))
  assert.equal(workspace.path, path.join(expectedRoot, 'workspaces', product.id, 'bootstrap'))
  assert.equal(fs.readFileSync(path.join(workspace.path, '.planaria', 'brief.md'), 'utf8'), brief)
  assert(!fs.existsSync(path.join(product.repoPath, '.planaria', 'brief.md')))
  const [linked] = await js(a, 'window.planaria.ideas.list()')
  assert.equal(linked.id, idea.id)
  assert.equal(linked.draft.decision, 'build')
  assert.deepEqual(linked.product, { id: product.id, name: product.name, addedAt: product.addedAt })
  await shot(a, '04-linked-starter')

  await discover(a)
  await change(a, 'dialog.ideas [aria-label="Research source"]', 'hn')
  await change(a, 'dialog.ideas [aria-label="Public topic"]', topic)
  assert.equal(requests, 0)
  await click(a, 'dialog.ideas .discover button[type=submit]')
  await wait(a, 'document.querySelectorAll(".discover-result").length === 1')
  assert.equal(await js(a, 'document.querySelector(".discover-result strong").textContent'), externalTitle)
  await shot(a, '05-simulated-discussion')
  await ideaButton(a, 'Capture idea')
  assert.equal(await js(a, 'document.querySelector("dialog.ideas [name=title]").value'), topic)
  await ideaButton(a, 'Save idea')
  await wait(a, '!!document.querySelector(".idea-report")')
  const ideas = await js(a, 'window.planaria.ideas.list()')
  assert.equal(ideas.length, 2)
  const captured = ideas.find(row => row.id !== idea.id)
  assert.equal(captured.draft.title, topic)
  assert.equal(captured.draft.evidence, ['Ask HN · 2026-01-02', externalTitle, externalLink].join('\n'))
  assert.equal(await js(a, 'document.querySelector(".idea-report input[type=checkbox]").checked'), false)
  const secondBrief = await preview(a)
  assert(secondBrief.includes(topic))
  assert(!secondBrief.includes(externalTitle) && !secondBrief.includes(externalLink))
  await starterButton(a, 'Cancel')
  await wait(a, '!!document.querySelector(".idea-report")')
  await ideaButton(a, 'Research with AI…')
  await wait(a, 'document.querySelector("dialog.ideas [role=status]")?.innerText.includes("cancelled")')
  assert.equal((await js(a, 'window.planaria.products.list()')).length, 1)
  assert.deepEqual(await js(b, 'window.planaria.ideas.list()'), [])
  assert.deepEqual(await js(b, 'window.planaria.products.list()'), [])
  for (const win of [a, b]) assert.deepEqual(await js(win, 'window.planaria.sessions.list()'), [])
  assert.equal(requests, 1)
  assert.equal(approvals, 1)
  await ideaButton(a, 'Research with AI…')
  await wait(a, '!!document.querySelector(".session-actions") && document.body.innerText.includes("Open Ideas to review")')
  assert.equal(spawned, 1)
  await discover(a)
  await click(a, '.ideas .idea-recent', topic)
  await ideaButton(a, 'Load AI report')
  await wait(a, '!!document.querySelector(".idea-findings")')
  assert.equal(await js(a, 'document.querySelector(".idea-findings pre").innerText'), simulated)
  const combined = path.join(root, 'combined-report.md')
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: combined })
  await ideaButton(a, 'Export Markdown')
  await wait(a, 'document.querySelector("dialog.ideas [role=status]")?.innerText.includes("saved")')
  const report = fs.readFileSync(combined, 'utf8')
  assert(report.includes(simulated) && report.includes(externalTitle))
  assert(!(await preview(a)).includes(simulated))
  assert.equal(approvals, 2)
  for (const win of BrowserWindow.getAllWindows()) win.hide()
  await pause(300)
  console.log('PASS · offline idea, local export, local starter, product link, simulated source capture, declined and simulated research, isolated profiles')
  app.exit(0)
}

app.once('browser-window-created', (_event, win) => {
  // Deterministic agent availability without running any installed command-line tools.
  ipcMain.removeHandler('agents:detect')
  ipcMain.handle('agents:detect', () => ({ codex: true, claude: true, gemini: false, opencode: false }))
  win.webContents.once('did-finish-load', () => {
    check(win).catch(error => { console.error(error); app.exit(1) })
  })
})
setTimeout(() => { console.error('Smoke test timed out'); app.exit(1) }, 50000)
require(path.join(appRoot, 'out/main/index.js'))

// Local Electron smoke test of the loop: a version, the days before and after it, and the next change. The window, files,
// worktree and terminal are real. PostHog's answers, the approval and the assistant are stand-ins, so nothing leaves this computer.
const { app, BrowserWindow, dialog, net, safeStorage, webContents } = require('electron')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'planaria-loop-ui-'))
const appRoot = path.resolve(process.argv[2] || '.')
process.env.HOME = root
process.env.SHELL = '/bin/zsh'
delete process.env.ELECTRON_RENDERER_URL
app.setPath('userData', root)
fs.writeFileSync(path.join(root, 'language.json'), JSON.stringify({ setting: process.env.LOOP_LANGUAGE || 'en' }))
app.setAppPath(appRoot)
console.log('Local test folder', root)

const profile = { id: randomUUID(), name: 'Workshop', email: 'workshop@example.invalid' }
fs.writeFileSync(path.join(root, 'profiles.json'), JSON.stringify([profile]))
const dir = path.join(root, 'profiles', profile.id), repoPath = path.join(dir, 'sample')
fs.mkdirSync(repoPath, { recursive: true })
fs.mkdirSync(path.join(dir, 'bin'))
const git = (...args) => execFileSync('git', ['-C', repoPath, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { stdio: 'ignore' })
git('init', '-b', 'main')
fs.writeFileSync(path.join(repoPath, 'README.md'), 'Sample')
git('add', '.'); git('commit', '-m', 'Start')
fs.writeFileSync(path.join(dir, 'planaria.json'), JSON.stringify({ version: 1, workspaces: [], lanes: [], products: [{ id: 'paper-board', name: 'Paper Board', repoPath, addedAt: '2026-01-01' }] }))
// Every assistant is a stand-in: a real one on this computer must never start in a test.
for (const agent of ['claude', 'codex', 'gemini', 'opencode']) fs.writeFileSync(path.join(dir, 'bin', agent), '#!/bin/sh\n[ "$1" = --version ] && echo 1.0.0 && exit\nfor last; do :; done\nprintf %s "$last" > ' + JSON.stringify(path.join(root, 'prompt.txt')) + '\necho "Stand-in proposes one change"\nsleep 60\n', { mode: 0o700 })

// The key of this test is made up, so it must not touch the login keychain.
safeStorage.isEncryptionAvailable = () => true
safeStorage.encryptString = text => Buffer.from(text)
safeStorage.decryptString = data => data.toString()
const day = 86400000, date = ago => new Date(Date.now() - ago * day).toISOString().slice(0, 10)
const queries = []
net.fetch = async (url, init) => {
  assert.equal(url, 'https://eu.posthog.com/api/projects/7391/query/')
  const sql = JSON.parse(init.body).query.query
  queries.push(sql)
  if (sql.includes('AS zone')) return Response.json({ results: Array.from({ length: 40 }, (_, i) => [date(40 - i), 40 + i % 5, 'UTC']) })
  if (sql.includes('AS n0')) return Response.json({ results: [[560, 28, 580, 64]] })
  if (!sql.includes('GROUP BY')) return Response.json({ results: [[1100, 1300, 2600, 4100, 1060, 1200, 2500, 4000, 'UTC']] })
  if (sql.includes('ORDER BY label')) return Response.json({ results: Array.from({ length: 28 }, (_, i) => [date(28 - i), 40 + i % 5, 90 + i % 9]) })
  return Response.json({ results: [['install_copy', 90, 80], ['$pageview', 60, 50]] })
}
const asked = []
let answer = 1
// The app's own panel can only be pressed by a person. A window that counts as hidden asks with the system dialog, which this script answers.
require('electron').BrowserWindow.prototype.isVisible = () => false
dialog.showMessageBox = async (_win, options) => { asked.push(options); return { response: answer } }

const pause = ms => new Promise(r => setTimeout(r, ms))
const js = (win, expr) => win.webContents.executeJavaScript(expr)
const wait = async (win, expr) => {
  for (let i = 0; i < 120; i++) { if (await js(win, expr)) return; await pause(70) }
  throw Error('Missing ' + expr + '\n' + (await js(win, 'document.body.innerText')).slice(-800))
}
async function click(win, selector) {
  const expr = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(b=>!b.disabled)'
  await wait(win, '!!' + expr)
  await js(win, expr + '.click()')
  await pause(150)
}
async function change(win, selector, value) {
  const el = 'document.querySelector(' + JSON.stringify(selector) + ')'
  await wait(win, '!!' + el)
  await js(win, '{const el=' + el + '; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,' + JSON.stringify(value) + ');el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}))};void 0')
  await pause(100)
}
async function shot(win, file, selector) {
  if (selector) await js(win, 'document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"start"})')
  await pause(300)
  fs.writeFileSync(path.join(root, file + '.png'), (await win.webContents.capturePage()).resize({ width: 1280 }).toPNG())
}
const local = ago => { const d = new Date(Date.now() - ago * day); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) }

async function check(main) {
  void js(main, 'void window.planaria.desktop.show(' + JSON.stringify(profile.id) + ')').catch(() => {})
  let win
  for (let i = 0; i < 120 && !win; i++) {
    await pause(70)
    for (const contents of webContents.getAllWebContents()) {
      if (contents === main.webContents || contents.isDestroyed() || contents.isLoading()) continue
      if (await contents.executeJavaScript('window.planaria?.desktop.current().then(p=>p?.id)').catch(() => {}) === profile.id) win = { webContents: contents }
    }
  }
  assert(win, 'Could not enter the profile')
  win.webContents.setBackgroundThrottling(false)
  await js(win, '(async()=>{const p=window.planaria;await p.dashboard.save("paper-board",{days:28,ga4:["trend"],posthog:["trend","events"],place:{region:"eu",project:"7391"}});await p.publish.posthogKey("phx_"+"a".repeat(32))})()')
  await wait(win, '[...document.querySelectorAll("button.item")].some(b=>b.innerText.includes("Paper Board"))')
  await js(win, '[...document.querySelectorAll("button.item")].find(b=>b.innerText.includes("Paper Board")).click()')
  await wait(win, '!!document.querySelector("[data-part=numbers]")')
  await js(win, 'document.querySelector("[data-part=numbers]").click()')
  await click(win, 'button[data-source="posthog"]')

  const add = async (label, ago) => {
    await js(win, 'document.querySelector(".loop details").open=true')
    await change(win, '.loop details input:not([type])', label)
    await change(win, '.loop input[type=datetime-local]', local(ago))
    await click(win, '[data-do="mark"]')
    await wait(win, 'document.querySelector(".loop-list")?.innerText.includes(' + JSON.stringify(label) + ')')
  }
  await add('Shorter home page', 16)
  await add('New footer', 3)
  await click(win, '[data-do="read"]')
  await wait(win, 'document.querySelectorAll(".board-trend .version").length===2')
  await shot(win, 'loop-trend', '.board')

  await change(win, '.loop .board-add select', 'event')
  await change(win, '.loop input[list]', 'install_copy')
  answer = 0
  const before = queries.length
  await click(win, '.loop-list li:nth-child(2) [data-do="compare"]')
  await wait(win, '!!document.querySelector(".loop [role=alert]")')
  assert.equal(queries.length, before)
  answer = 1
  await click(win, '.loop-list li:nth-child(1) [data-do="compare"]')
  await wait(win, 'document.querySelector(".loop-result")?.dataset.verdict==="early"')
  assert.equal(queries.length, before + 1)
  await shot(win, 'loop-early', '.loop')
  await click(win, '.loop-list li:nth-child(2) [data-do="compare"]')
  await wait(win, 'document.querySelector(".loop-result")?.dataset.verdict==="up"')
  await shot(win, 'loop-up', '.loop')

  await change(win, '.loop select[aria-label="Assistant"], .loop select:has(option[value=codex])', 'codex')
  await click(win, '[data-do="propose"]')
  for (let i = 0; i < 80 && !fs.existsSync(path.join(root, 'prompt.txt')); i++) await pause(100)
  const prompt = fs.readFileSync(path.join(root, 'prompt.txt'), 'utf8')
  for (const part of ['install_copy', 'Shorter home page', 'Change nothing before that', '"visitors"']) assert(prompt.includes(part), part)
  assert(!prompt.includes('phx_') && !prompt.includes('7391'))
  const { changes, markers } = await js(win, 'window.planaria.loop.view("paper-board")')
  assert.equal(changes.length, 1)
  assert.equal(markers.length, 2)
  assert.match(asked.at(-1).detail, /Codex/)
  await pause(800)
  await shot(win, 'loop-session')
  const saved = fs.readFileSync(path.join(dir, 'loops', fs.readdirSync(path.join(dir, 'loops'))[0]), 'utf8')
  assert(!/560|"visitors":/.test(saved))
  for (const w of BrowserWindow.getAllWindows()) w.hide()
  console.log('PASS · two versions on the chart, declined reading, too early, clear change, one assistant started with the numbers, none of them saved')
  app.exit(0)
}
app.once('browser-window-created', (_event, win) => win.webContents.once('did-finish-load', () => {
  check(win).catch(error => { console.error(error); app.exit(1) })
}))
setTimeout(() => { console.error('Smoke test timed out'); app.exit(1) }, 60000)
require(path.join(appRoot, 'out/main/index.js'))

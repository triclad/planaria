// Local Electron smoke test of the MCP bridge: the real window, launcher, socket, worktrees and terminals. The coding tools
// are stand-ins that speak MCP like the real ones, so no plan is used. Pass a packaged app.asar as the first argument to test that.
const { app, BrowserWindow, dialog, safeStorage, webContents } = require('electron')
const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
// Socket paths must stay short, so not the long temporary folder of macOS.
const root = fs.mkdtempSync('/tmp/planaria-bridge-')
const appRoot = path.resolve(process.argv[2] || '.')
process.env.HOME = root
process.env.SHELL = '/bin/zsh'
delete process.env.ELECTRON_RENDERER_URL
app.setPath('userData', root)
fs.writeFileSync(path.join(root, 'language.json'), JSON.stringify({ setting: 'en' }))
app.setAppPath(appRoot)
console.log('Local test folder', root)

const profile = { id: randomUUID(), name: 'Workshop', email: 'workshop@example.invalid' }
fs.writeFileSync(path.join(root, 'profiles.json'), JSON.stringify([profile]))
const dir = path.join(root, 'profiles', profile.id)
const repoPath = path.join(dir, 'sample')
fs.mkdirSync(repoPath, { recursive: true })
fs.mkdirSync(path.join(dir, 'bin'))
const git = (...args) => execFileSync('git', ['-C', repoPath, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args])
git('init', '-b', 'main')
fs.writeFileSync(path.join(repoPath, 'README.md'), 'Sample')
git('add', '.'); git('commit', '-m', 'Start')
fs.writeFileSync(path.join(dir, 'planaria.json'), JSON.stringify({ version: 1, workspaces: [], lanes: [], products: [{ id: 'paper-board', name: 'Paper Board', repoPath, addedAt: '2026-01-01' }] }))

// A stand-in finds the server in its own launch arguments, as the real tool does. Claude passes part of its task on to Codex.
fs.writeFileSync(path.join(dir, 'bin/stand-in.cjs'), `
const { spawn } = require('node:child_process'), fs = require('node:fs')
const [me, ...args] = process.argv.slice(2)
if (args[0] === '--version') { console.log('1.0.0'); process.exit() }
const config = me === 'claude' ? JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.planaria.command
  : JSON.parse(args.find(a => a.startsWith('mcp_servers.planaria.command=')).split('=').slice(1).join('='))
const server = spawn(config, [], { stdio: ['pipe', 'pipe', 'inherit'] })
let id = 0, rest = ''; const open = new Map()
server.stdout.on('data', d => { rest += d; for (let i; (i = rest.indexOf('\\n')) >= 0; rest = rest.slice(i + 1)) { const m = JSON.parse(rest.slice(0, i)); open.get(m.id)?.(m.result) } })
const ask = (method, params) => new Promise(done => { open.set(++id, done); server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\\n') })
const call = async (name, args) => (await ask('tools/call', { name, arguments: args })).content[0].text
;(async () => {
  await ask('initialize', { clientInfo: { name: me } })
  console.log(me + ' works on: ' + args.at(-1).split('\\n')[0])
  if (me === 'claude') {
    fs.writeFileSync('form.txt', 'A form')
    const here = JSON.parse(await call('status', {})).products[0].worktrees[0].id
    const { task } = JSON.parse(await call('start_task', { product: 'paper-board', agent: 'codex', task: 'Review form.txt', worktree: here }))
    let row; do { row = JSON.parse(await call('read_task', { task })) } while (row.next)
    console.log(await call('report_result', { result: 'Built the form. Codex says: ' + row.result }))
  } else console.log(await call('report_result', { result: 'I read "' + fs.readFileSync('form.txt', 'utf8') + '" and it is fine' }))
  setTimeout(() => {}, 60000)
})()
`)
for (const agent of ['claude', 'codex']) fs.writeFileSync(path.join(dir, 'bin', agent),
  '#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ' + JSON.stringify(process.execPath) + ' ' + JSON.stringify(path.join(dir, 'bin/stand-in.cjs')) + ' ' + agent + ' "$@"\n', { mode: 0o700 })

// Nothing of a test may reach the login keychain: macOS would wait for an answer and stop the whole test.
safeStorage.isEncryptionAvailable = () => true
safeStorage.encryptString = text => Buffer.from(text)
safeStorage.decryptString = data => data.toString()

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
async function click(win, selector, label) {
  const expr = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(b=>!b.disabled' + (label ? '&&b.textContent.trim()===' + JSON.stringify(label) : '') + ')'
  await wait(win, '!!' + expr)
  await js(win, expr + '.click()')
  await pause(150)
}
async function shot(win, file) {
  await pause(300)
  fs.writeFileSync(path.join(root, file + '.png'), (await win.webContents.capturePage()).resize({ width: 1280 }).toPNG())
}
/** A coding tool outside Planaria, with nothing of this app in its environment. */
function outside(name) {
  const child = spawn(path.join(dir, 'bin/planaria-mcp'), [], { env: { PATH: '/usr/bin:/bin' }, stdio: ['pipe', 'pipe', 'inherit'] })
  const open = new Map()
  let id = 0, rest = ''
  child.stdout.on('data', d => { rest += d; for (let i; (i = rest.indexOf('\n')) >= 0; rest = rest.slice(i + 1)) { const m = JSON.parse(rest.slice(0, i)); open.get(m.id)(m.result) } })
  const ask = (method, params) => new Promise(done => { open.set(++id, done); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n') })
  return { ask, start: () => ask('initialize', { protocolVersion: '2025-06-18', clientInfo: { name } }), end: () => child.kill(),
    call: async (tool, args = {}) => { const { content, isError } = await ask('tools/call', { name: tool, arguments: args }); return isError ? { refused: content[0].text } : JSON.parse(content[0].text) } }
}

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
  await click(win, 'button.item', 'Paper Board')

  const gemini = outside('gemini-cli')
  assert.equal((await gemini.start()).serverInfo.name, 'planaria')
  assert.match((await gemini.call('status')).refused, /not open, or calls from other tools are switched off/)

  await click(win, 'button.subitem', 'Profile setup')
  await click(win, 'dialog.setup nav button', 'MCP servers')
  await shot(win, 'bridge-off')
  await click(win, '[data-action="bridge"]')
  await wait(win, 'document.querySelector("dialog.setup [role=status]")?.innerText.includes("Saved")')
  assert.equal(await js(win, 'document.querySelectorAll("[data-part=bridge] code").length'), 4)
  await shot(win, 'bridge-on')
  await click(win, 'button[aria-label="Close setup"]')

  const { products, codingTools } = await gemini.call('status')
  assert.deepEqual([products[0].id, codingTools.slice(0, 2)], ['paper-board', ['claude', 'codex']])
  answer = 0
  const no = await gemini.call('start_task', { product: 'paper-board', agent: 'codex', task: 'Anything' })
  assert.equal((await gemini.call('read_task', { task: no.task })).state, 'declined by the owner')
  answer = 1
  const { task } = await gemini.call('start_task', { product: 'paper-board', agent: 'claude', name: 'contact form', task: 'Build a contact form' })
  let row
  do { row = await gemini.call('read_task', { task }) } while (row.next)
  assert.equal(row.state, 'done')
  assert.equal(row.result, 'Built the form. Codex says: I read "A form" and it is fine')
  assert(fs.existsSync(path.join(row.worktree.path, 'form.txt')))
  assert(!fs.existsSync(path.join(repoPath, 'form.txt')))
  assert.deepEqual(asked.map(a => a.message), ['Let gemini-cli hand a task to Codex?', 'Let gemini-cli hand a task to Claude Code?', 'Let Claude Code hand a task to Codex?'])
  await wait(win, '/contact-form/.test(document.body.innerText)')
  await shot(win, 'bridge-sessions')

  const before = asked.length
  const added = await gemini.ask('tools/call', { name: 'add_task', arguments: { product: 'paper-board', title: 'Check the form again', detail: 'After a week' } })
  assert.match(added.content[0].text, /The owner decides/)
  assert.deepEqual((await gemini.call('list_tasks', { product: 'paper-board' })).tasks.map(row => [row.title, row.stage, row.writtenBy]), [['Check the form again', 'todo', 'assistant']])
  assert.equal(asked.length, before)

  await js(win, 'window.planaria.setup.get().then(({prefs})=>window.planaria.setup.save({...prefs,bridge:false})).then(()=>1)')
  assert.match((await gemini.call('status')).refused, /switched off/)
  gemini.end()
  for (const w of BrowserWindow.getAllWindows()) w.hide()
  console.log('PASS · off by default, switched on, declined task, Gemini → Claude → Codex and back in one worktree, a follow-up written down, switched off')
  app.exit(0)
}
app.once('browser-window-created', (_event, win) => win.webContents.once('did-finish-load', () => {
  check(win).catch(error => { console.error(error); app.exit(1) })
}))
setTimeout(() => { console.error('Smoke test timed out'); app.exit(1) }, 60000)
require(path.join(appRoot, 'out/main/index.js'))

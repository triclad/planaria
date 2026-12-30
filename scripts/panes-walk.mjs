// Divide one window into terminals, conversations and the task board. The two assistants are stand-ins that keep records
// in the same form as the real ones; nothing here reaches a model or an account.
// Usage after pnpm build: node scripts/panes-walk.mjs [screenshots] [zh-CN|zh-TW|en] [app binary]
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'

const [, , folder, language = 'zh-CN', executable] = process.argv
if (process.platform === 'win32') throw new Error('This walk requires a POSIX shell.')
const shots = resolve(folder || mkdtempSync(join(tmpdir(), 'planaria-panes-shots-')))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-panes-')))
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const zsh = process.platform === 'darwin', bin = join(home, 'bin'), passwordStore = process.env.PLANARIA_PASSWORD_STORE
for (const key of Object.keys(process.env)) {
  if (/^(?:GH_|GITHUB_|GIT_|GOOGLE_|CLOUDSDK_|PLANARIA_|CLAUDE_|CODEX_|CLOUDFLARE_|AWS_|OPENAI_|ANTHROPIC_|SSH_|XDG_CONFIG_|BASH_ENV|ZDOTDIR|HISTFILE|.*(?:TOKEN|PASSWORD|SECRET|API_KEY))/.test(key)) delete process.env[key]
}
mkdirSync(bin); symlinkSync(process.execPath, join(bin, 'node'))

/** Runs as its own program, so it may use nothing from this file. */
function assistant(agent) {
  const { appendFileSync, mkdirSync } = require('fs'), { join } = require('path'), { randomUUID } = require('crypto')
  const args = process.argv.slice(2), home = process.env.HOME, day = new Date(), pad = n => String(n).padStart(2, '0'), line = text => process.stdout.write(text + '\r\n')
  if (args.includes('--version') || args[0] === 'auth' || args[0] === 'login') { console.log('9.9.9'); process.exit(0) }
  if (args.includes('--print') || args[0] === 'exec') {
    console.log(JSON.stringify({ title: 'Gallery filters', detail: 'Keep the selected filter when reopening the gallery.' }))
    process.exit(0)
  }
  const claude = agent === 'claude', id = claude ? args[args.indexOf('--session-id') + 1] : randomUUID()
  const dir = claude ? join(home, '.claude/projects/work') : join(home, '.codex/sessions', String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate()))
  const add = row => { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, claude ? id + '.jsonl' : 'rollout-' + id + '.jsonl'), JSON.stringify(row) + '\n') }
  const event = payload => add({ type: 'event_msg', payload })
  if (!claude) add({ type: 'session_meta', payload: { id, cwd: process.cwd(), timestamp: new Date().toISOString(), source: 'cli' } })
  const said = text => {
    line('HEARD ' + text.split('\n')[0].slice(0, 60))
    const code = String.fromCharCode(96), answer = agent + ' answered: ' + (text.length > 80 ? 'taken over' : text) + '. Use ' + code + 'npm test' + code + '.'
    if (claude) add({ type: 'user', uuid: randomUUID(), message: { role: 'user', content: text } })
    else { event({ type: 'task_started' }); event({ type: 'user_message', message: text }) }
    setTimeout(() => {
      if (claude) add({ type: 'assistant', uuid: randomUUID(), message: { stop_reason: 'end_turn', content: [{ type: 'text', text: answer }] } })
      else { event({ type: 'agent_message', message: answer }); event({ type: 'task_complete' }) }
      line(answer)
    }, 1200)
  }
  line(agent.toUpperCase() + ' READY')
  if (args.includes('--')) said(args.at(-1))
  let typed = ''
  process.stdin.setRawMode(true)
  process.stdin.on('data', data => {
    typed += data
    if (!typed.endsWith('\r')) return
    const text = typed.replaceAll('\x1b[200~', '').replaceAll('\x1b[201~', '').slice(0, -1)
    typed = ''
    if (text) said(text)
  })
}
for (const agent of ['claude', 'codex']) writeFileSync(join(bin, agent), '#!' + process.execPath + '\n(' + assistant + ')(' + JSON.stringify(agent) + ')\n', { mode: 0o700 })
const path = 'export PATH="' + bin + ':/usr/bin:/bin"\n'
for (const file of ['.zprofile', '.bash_profile', '.profile']) writeFileSync(join(home, file), path)
writeFileSync(join(home, '.zshrc'), path + "export PS1='local $ '\n")
mkdirSync(join(home, 'app-data')); writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: language }))
const app = await launch({
  command: executable ? resolve(executable) : createRequire(import.meta.url)('electron'),
  args: [...(process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) && !process.env.PLANARIA_KEEP_SANDBOX ? ['--no-sandbox'] : []),
    ...(passwordStore ? ['--password-store=' + passwordStore] : []), ...(executable ? [] : ['.'])], home, shots, answer: 'approve',
  env: { HOME: home, USERPROFILE: home, ZDOTDIR: home, SHELL: zsh ? '/bin/zsh' : '/bin/bash', PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: join(home, '.config'), GIT_CONFIG_NOSYSTEM: '1' }
})
const electron = 'process.getBuiltinModule("module").createRequire(' + JSON.stringify(resolve('package.json')) + ')("electron")'
const pass = name => console.log('PASS  ' + name)
let w
const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
const press = selector => w.click(undefined, selector)
const box = selector => w.js(q(selector) + '.getBoundingClientRect().toJSON()')
const drag = async (selector, destination, x = .5, y = .5) => {
  const a = await box(selector), b = typeof destination === 'string' ? await box(destination) : undefined
  const send = (type, x, y) => w.session.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  const start = { x: a.left + a.width * x, y: a.top + a.height * y }
  const end = b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : { x: start.x + destination[0], y: start.y + destination[1] }
  await send('mousePressed', start.x, start.y)
  await send('mouseMoved', end.x, end.y)
  await send('mouseReleased', end.x, end.y)
}
const panes = () => w.js('[...document.querySelectorAll(".pane")].map(p=>({focused:p.classList.contains("focused"),w:Math.round(p.getBoundingClientRect().width),h:Math.round(p.getBoundingClientRect().height)}))')
const count = n => w.until('document.querySelectorAll(".pane").length===' + n, n + ' windows', 8)
const here = '.pane.focused '
const shown = (scope, text) => w.until(q(scope.trim()) + '?.innerText.replace(/\\s+/g," ").includes(' + JSON.stringify(text) + ')', scope + 'shows ' + text, 12)
const key = async (name, code, number, text) => {
  await w.session.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: name, code, windowsVirtualKeyCode: number, ...(text ? { text } : {}) })
  await w.session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: number })
}
const type = async (scope, text) => {
  await w.until(q(scope + '.terminal[data-ready=true]'), 'a ready terminal', 8)
  await w.js(q(scope + '.xterm-helper-textarea') + '.focus()')
  await w.session.send('Input.insertText', { text })
  await key('Enter', 'Enter', 13, '\r')
}
const write = async text => { await w.js(q(here + '.chat-composer textarea') + '.focus()'); await w.session.send('Input.insertText', { text }) }
const sessions = () => w.js('window.planaria.sessions.list()')
try {
  w = await app.attach()
  if (process.platform !== 'linux') await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].hide()')
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await w.session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await w.until(q('.local-summary [data-action=rescan]:enabled'))
  const made = await w.js('window.planaria.products.bootstrap({name:"Paper kite",slug:"paper-kite",template:"landing",agent:"claude",prompt:"A page about kites."})')
  await w.session.send('Page.reload')
  const item = '[...document.querySelectorAll(".sidebar .item")].find(b=>b.innerText.includes("Paper kite"))'
  await w.until('!!' + item, 'the product', 15)
  await w.js(item + '.click()')
  await w.until(q('.starter-home') + '||(' + item + '.click(),false)', 'the starter page')
  assert.equal((await panes()).length, 1); assert.equal(await w.js(q('.pane-bar') + '===null'), true)

  await press('[data-split=row]'); await count(2)
  await press(here + '[data-choice=claude]')
  await shown(here, 'CLAUDE READY')
  // The starter project may already have a Claude session of its own. This one is the newest.
  const mine = (await sessions()).filter(s => s.agent === 'claude').sort((a, b) => a.startedAt < b.startedAt ? 1 : -1)[0].id
  assert.equal(await w.js(q('.starter-home') + '!==null'), true, 'the starter page stays in view')
  const [left, right] = await panes()
  assert.ok(Math.abs(left.w - right.w) < 3 && right.focused)
  const grip = '.pane[data-pane="2"] .layout-grip'
  const other = '.pane[data-pane="1"]'
  const moving = q('.pane[data-pane="2"]') + '.getBoundingClientRect().left'
  await drag(grip, other)
  await w.until(moving + '<' + q(other) + '.getBoundingClientRect().left', 'swap two panes')
  await shown(here, 'CLAUDE READY')
  await drag(grip, other)
  await w.until(moving + '>' + q(other) + '.getBoundingClientRect().left', 'return two panes')
  await w.shot('split-right')
  pass('Split right and start Claude Code beside the page that was open')

  await press('[data-split=column]'); await count(3)
  await press(here + '[data-choice=shell]')
  await type(here, 'echo $((6 * 7))'); await shown(here, '42')
  const [, top, bottom] = await panes()
  assert.ok(top.h < right.h && bottom.h < right.h)
  const claude = '.pane[data-pane="2"] '
  await shown(claude, 'CLAUDE READY')
  pass('Split down into a shell without restarting the terminal above')

  await w.js(q('.pane-line[aria-orientation=vertical]') + '.focus()')
  await key('ArrowLeft', 'ArrowLeft', 37)
  await w.until('document.querySelector(".pane").getBoundingClientRect().width<' + (left.w - 20), 'a narrower first window', 5)
  pass('Move a divider with the keyboard')

  await type(claude, 'Add prices'); await shown(claude, 'claude answered: Add prices')
  await press(claude + '[data-view-switch=chat]')
  await w.until(q(claude + '.chat[data-turn=idle][data-found=yes]'), 'a finished turn', 8)
  assert.equal(await w.js(q(claude + '.chat-item.user p') + '.innerText'), 'Add prices')
  assert.equal(await w.js(q(claude + '.chat-item.assistant code') + '.innerText'), 'npm test')
  await write('Make it blue'); await press(claude + '[data-action=chat-send]')
  await shown(claude, 'claude answered: Make it blue')
  await w.shot('conversation')
  await press(claude + '[data-view-switch=session]'); await shown(claude, 'HEARD Make it blue')
  await press(claude + '[data-view-switch=chat]'); await w.until(q(claude + '.chat[data-turn=idle][data-found=yes]'))
  pass('Read and continue the same Claude Code session as terminal and as conversation')

  await press(claude + '[data-action=hand-over-codex]'); await count(4)
  await shown(here, 'codex answered: taken over')
  assert.equal((await sessions()).find(s => s.agent === 'codex').workspaceId, made.workspace.id)
  await press(here + '[data-view-switch=chat]'); await w.until(q(here + '.chat[data-turn=idle][data-found=yes]'), 'the Codex conversation', 8)
  assert.match(await w.js(q(here + '.chat-item.user') + '.innerText'), /Make it blue/)
  pass('Hand the work over to Codex in the same worktree with the last exchange')

  await w.choose(here + '[data-action=quote]', mine)
  await w.until(q(here + '.chat-composer textarea') + '?.value.includes("taken over")', 'the quoted answer as a draft', 5)
  assert.equal(await w.js(q('.pane.focused') + '.dataset.pane'), '2')
  pass('Pass an answer to the other window as a draft that the owner sends')

  await press('[data-split=column]'); await count(5)
  await w.until(q(here + '.pane-choose'))
  assert.equal(await w.js(q('[data-choice=tasks]') + '===null'), true, 'tasks belong to a profile')
  await w.shot('five-windows')
  const alive = (await sessions()).filter(s => !s.endedAt).length
  await press(here + '[data-action=close-pane]'); await count(4)
  assert.equal((await sessions()).filter(s => !s.endedAt).length, alive)
  pass('Close a window without ending its session')

  await w.js('window.planaria.products.run(' + JSON.stringify(made.workspace.id) + ',"preview")')
  await w.until('window.planaria.sessions.list().then(l=>l.some(s=>s.preview))', 'the local preview', 10)
  await w.js('[...document.querySelectorAll(".tab-strip .tab")].find(b=>b.innerText.includes("preview")).click()')
  writeFileSync(join(made.workspace.path, 'note.txt'), 'first version\n')
  await press(here + '[data-action=go-live]')
  await w.until(q('dialog.publish[open] [data-channel=cloudflare][aria-pressed=true]'), 'the launch guide on Website', 10)
  assert.equal(existsSync(join(made.product.repoPath, 'note.txt')), true)
  await w.until(q('[data-merged=true]'), 'the merged version')
  assert.equal((await app.asked()).length, 1)
  await w.shot('first-launch')
  pass('Go from the local preview to the first launch: merge into main, then the public address')

  // A new task in a low window with the terminal open below, which used to push the button out of view.
  await w.session.send('Page.reload')
  await w.until('!!' + item, 'the product', 15); await w.js(item + '.click()')
  const open = '[...document.querySelectorAll(".inspector button,.main button")].filter(b=>b.querySelector("[data-icon=add]")&&/新建任务|新增任務|New task/.test(b.innerText)).at(0)'
  await w.until('!!' + open, 'the new task button', 10); await w.js(open + '.click()')
  await w.until(q('.composer textarea'), 'the task page')
  await w.until(q('.task-editor[open]'), 'the new task editor')
  assert.equal(await w.js('document.querySelectorAll(".task-editor .task-path li").length'), 4)
  await w.type('.task-editor .draft-fields input', 'Gallery layout')
  await w.shot('task-editor')
  const original = await box('.task-editor')
  await drag('.task-editor header', [-60, -20])
  await w.until(q('.task-editor') + '.getBoundingClientRect().left<' + (original.left - 40), 'move task editor')
  await drag('.task-editor [data-edge=se]', [54, 10], .28, .28)
  await w.until(q('.task-editor') + '.getBoundingClientRect().width>' + (original.width + 35), 'resize task editor')
  await press('[data-action=save-task]')
  await w.until('!' + q('.task-editor'), 'save draft')
  assert.equal(await w.js(q('.task-body input') + '.value'), 'Gallery layout')
  const width = (await box('.sidebar')).width
  await drag('.layout-line[aria-orientation=vertical]', [58, 0])
  await w.until(q('.sidebar') + '.clientWidth>' + (width + 30), 'drag sidebar divider')
  await drag('.sidebar .layout-grip', '.main')
  await w.until(q('.sidebar') + '.getBoundingClientRect().left>' + q('.main') + '.getBoundingClientRect().left', 'move sidebar')
  await w.js(q('.sidebar .layout-grip') + '.focus()')
  await key('Home', 'Home', 36)
  await w.until(q('.sidebar') + '.getBoundingClientRect().left===0', 'restore the layout')
  await w.js('[...document.querySelectorAll(".sidebar button")].find(b=>b.querySelector("[data-icon=terminal]")&&b.querySelector("kbd,small")).click()')
  await w.until(q('.terminal-panel .xterm') + '?.getBoundingClientRect().height>0', 'the open terminal', 10)
  await w.session.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false })
  const inView = '(()=>{const b=document.querySelector("[data-action=start-task]").getBoundingClientRect();return !!document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest("[data-action=start-task]")})()'
  await w.until(inView, 'the start button in view', 8)
  await w.shot('new-task')
  const before = (await sessions()).length
  await w.js(q('.composer textarea') + '.focus()'); await w.session.send('Input.insertText', { text: 'Add a gallery' })
  await w.session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8, text: '\r' })
  await w.session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8 })
  assert.equal(await w.js(q('.composer textarea') + '.value'), 'Add a gallery\n')
  assert.equal((await sessions()).length, before, 'Shift+Enter starts nothing')
  await key('Enter', 'Enter', 13, '\r')
  await w.until('window.planaria.sessions.list().then(l=>l.length===' + (before + 1) + ')', 'one new session', 15)
  await shown('.main', 'HEARD Add a gallery')
  await w.session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  pass('Start a task with Enter, with its button in view above an open terminal')

  await w.session.send('Page.reload')
  await w.until(q('.profiles input'), 'the profile list', 15)
  await w.type('.profiles input', 'Quiet Coast'); await press('.profiles button.primary')
  w = await app.profileWindow()
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await w.until(q('.profile-start'), 'the profile', 15)
  await app.main.evaluate(electron + '.dialog.showOpenDialog=async()=>({canceled:false,filePaths:[' + JSON.stringify(made.product.repoPath) + ']})')
  await w.js('window.planaria.products.add()')
  await w.session.send('Page.reload')
  const imported = item.replace('Paper kite', 'paper-kite') // An imported product is called after its folder.
  await w.until('!!' + imported, 'the product in the profile', 15)
  await w.js(imported + '.click()')
  await press('[data-split=row]'); await count(2)
  await press(here + '[data-choice=tasks]')
  await w.until(q(here + '.pane-tasks .tracker'), 'the task board', 10)
  assert.equal(await w.js(q(here + '.pane-tasks .error') + '===null'), true)
  await w.shot('task-board')
  await press('[data-do=new-task]')
  await w.until(q('.task-editor[open]'), 'task editor in a profile')
  await w.type('.task-editor .draft-fields input', 'Gallery')
  await press('[data-action=refine-task]')
  await w.until(q('[data-action=use-suggestion]'), 'review the assistant proposal', 15)
  assert.equal(await w.js(q('.draft-fields input') + '.value'), 'Gallery')
  await w.shot('task-proposal')
  await press('[data-action=use-suggestion]')
  await press('[data-action=save-task]')
  await shown('.task-list', 'Gallery filters')
  await press('[data-do=edit-task]')
  await w.until(q('.task-editor[open]'), 'edit a saved task')
  await w.type('.task-editor .draft-fields input', 'Filter images')
  await press('[data-action=save-task]')
  await shown('.task-list', 'Filter images')
  await press('[data-filter="Needs me"]')
  await w.until('!' + q('[data-task]'), 'only show tasks that need attention')
  await press('[data-filter=Open]')
  await w.shot('task-profile')
  mkdirSync(join(made.product.repoPath, '.planaria'), { recursive: true })
  writeFileSync(join(made.product.repoPath, '.planaria/workflow.json'), JSON.stringify({ version: 1, steps: [
    { tool: 'shell', title: 'Check the gallery', brief: 'Run a local test.' },
    { tool: 'claude', title: 'Implement filters', brief: 'Add filters to the gallery.' },
    { tool: 'review', title: 'Inspect changes', brief: 'Confirm the expected files changed.' },
    { tool: 'duet', title: 'Refine acceptance', brief: 'Review usability.' }
  ] }))
  await press('[data-do=workflow]')
  await w.until(q('.flow [data-step=shell]'), 'read product workflow')
  await shown('.flow', 'Check the gallery')
  await shown('.flow', 'Filter images')
  await w.until(q('.flow .split-grip'), 'the step list divider')
  const nav = await box('.flow nav')
  await drag('.flow .layout-line', [46, 0], .5, .24)
  await w.until(q('.flow nav') + '.clientWidth>' + (nav.width + 30), 'change step list width')
  await drag('.flow .split-grip', [0, -nav.height * .4])
  await w.until(q('.flow [data-side=top] .layout-line[aria-orientation=horizontal]'), 'dock the step list above the brief')
  await w.js(q('.flow .split-grip') + '.focus()')
  await key('Home', 'Home', 36)
  await w.until(q('.flow nav') + '.clientWidth<' + (nav.width + 3), 'restore the step list')
  await w.shot('terminal-workbench')
  await press('.flow [data-action=run-step]')
  await w.until(q('[data-restore-window=workflow]'), 'minimize the workbench after opening a shell', 12)
  await press('[data-restore-window=workflow]')
  await w.until(q('.flow[open]'), 'restore the product workflow')
  await press('.flow [data-step=claude]')
  await press('.flow [data-action=run-step]')
  await w.until(q('[data-restore-window=workflow]'), 'approve a worktree assistant', 15)
  // The PTY wraps even inside words when the task board is docked in a narrow column.
  await w.until(q('.main') + '?.innerText.replace(/\\s/g,"").includes("HEARDImplementoneapprovedchange")', 'the approved prompt in the worktree', 12)
  await press('[data-restore-window=workflow]')
  await w.until(q('.flow[open]'), 'restore the product workflow again')
  await press('.flow [data-step=review]')
  await press('.flow [data-action=run-step]')
  await w.until(q('.flow pre'), 'review worktree in the app', 12)
  assert.equal(await w.js('window.planaria.products.list().then(([p])=>window.planaria.tracker.view(p.id)).then(v=>!!v.tasks[0].worktree && v.loose.length===0)'), true)
  await w.shot('workflow-review')
  // Serve the provider panel entirely inside this temporary Electron process.
  // Verify the new web contents does not get a preload or the owner's task data.
  await app.main.evaluate('(() => { const {app}=' + electron + '; app.on("session-created", s => s.protocol.handle("https", req => ' +
    'new Response("<title>Offline fixture</title>", {headers:{"Content-Type":"text/html"}}))) })()')
  await press('.flow [data-step=duet]')
  await press('.flow [data-action=run-step]')
  await w.until('window.planaria.embedded.get().then(p=>p?.purpose==="duet" && !p.loading && !p.trouble)', 'offline Duet panel')
  const embedded = await app.main.evaluate('(() => { const page=' + electron + '.webContents.getAllWebContents().find(c=>c.getTitle()==="Offline fixture");' +
    'return page?.executeJavaScript("[location.pathname,location.search,location.hash,typeof window.planaria,typeof require]") })()')
  assert.deepEqual(embedded, ['/duet', '', '', 'undefined', 'undefined'])
  await press('[data-action=embedded-close]')
  await w.until('!' + q('dialog.embedded-page'), 'return to the workbench')
  await shown('.flow', 'Filter images')
  pass('Keep the task board of a profile in a window of its own')
} catch (e) {
  await w?.shot('failed-panes').catch(() => {})
  throw e
} finally {
  await app.main.evaluate(electron + '.dialog.showMessageBoxSync = () => 1').catch(() => {})
  await app.close()
}

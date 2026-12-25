// The installed app on Windows or Linux, used the way its owner would: the terminal above all. Run:
//   node scripts/installed-walk.mjs <folder for screenshots> <path of the installed Planaria> [--without-git] [--accounts] [--no-real-keys]
// Real: the installed program, every window, PowerShell or Bash, Git, the clipboard, processes started and stopped.
// Stand-in: the coding agent (a small program that repeats what it is told), because nobody is signed in to one here.
// --without-git   Windows: start on a computer without Git, then put Git back. For throwaway computers only.
// --accounts      Ask the real GitHub CLI for its sign-in page. Nobody signs in.
// --no-real-keys  Skip the keys pressed through the operating system (needs xdotool on Linux).
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { launch } from './drive-app.mjs'
import { testChrome, watchChrome } from './linked-chrome.mjs'
import { tryPacked } from './pack-launchkit.mjs'

const [shotsArg, appArg] = process.argv.slice(2).filter(a => !a.startsWith('--'))
const option = name => process.argv.includes('--' + name)
const windows = process.platform === 'win32'
const shots = resolve(shotsArg), command = resolve(appArg)
const home = mkdtempSync(join(tmpdir(), 'planaria-installed-'))
// Linux: the folder Claude Code's own installer uses, found through the .profile that Debian and Ubuntu give every person.
// Debian's login shell starts from a search path of its own, so nothing else would reach it there.
const tools = windows ? join(home, 'tools') : join(home, '.local', 'bin'), pids = join(home, 'pids')
for (const dir of [shots, pids, join(home, 'app-data')]) mkdirSync(dir, { recursive: true })
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: 'zh-CN' }))

if (!windows) writeFileSync(join(home, '.profile'), 'if [ -d "$HOME/.local/bin" ] ; then\n    PATH="$HOME/.local/bin:$PATH"\nfi\n')

// The stand-in agent, installed the way npm installs Claude Code: on Windows a .cmd file that points to a script.
const agentScript = join(tools, 'node_modules', '@example', 'agent', 'cli.js')
mkdirSync(join(agentScript, '..'), { recursive: true })
writeFileSync(agentScript, `const fs = require('fs'), path = require('path')
fs.writeFileSync(path.join(${JSON.stringify(pids)}, String(process.pid)), '')
if (process.argv.includes('--version')) { console.log('0.0.0 stand-in'); process.exit(0) }
console.log('STAND-IN AGENT in ' + path.basename(process.cwd()) + ' tty=' + !!process.stdin.isTTY)
require('readline').createInterface({ input: process.stdin, output: process.stdout }).on('line', line => console.log('heard: ' + line))
setInterval(() => {}, 1000)
`)
if (windows) writeFileSync(join(tools, 'claude.cmd'), '@ECHO off\r\nSETLOCAL\r\n"%_prog%"  "%~dp0\\node_modules\\@example\\agent\\cli.js" %*\r\n')
else writeFileSync(join(tools, 'claude'), '#!/bin/sh\nexec "' + process.execPath + '" "' + agentScript + '" "$@"\n', { mode: 0o755 })

const gitFolder = join(process.env.ProgramFiles ?? '/none', 'Git')
const withoutGit = option('without-git') && windows
const oldPath = process.env.PATH ?? process.env.Path ?? ''
const search = oldPath.split(delimiter).filter(dir => !withoutGit || !(existsSync(join(dir, 'git.exe')) || /\\Git\\/i.test(dir)))
if (withoutGit) renameSync(gitFolder, gitFolder + '-away')

const args = [...(process.platform === 'linux' && !process.env.PLANARIA_KEEP_SANDBOX ? ['--no-sandbox'] : []),
  ...(process.env.PLANARIA_PASSWORD_STORE ? ['--password-store=' + process.env.PLANARIA_PASSWORD_STORE] : []), '--lang=zh-CN']
const start = () => launch({ command, args, home, shots, answer: 'approve',
  env: { ...(windows ? { Path: undefined } : { SHELL: '/bin/bash' }), PATH: [...(windows ? [tools] : []), join(process.execPath, '..'), ...search].join(delimiter) } })
testChrome(home)
let app = await start()
const electron = code => app.main.evaluate('(() => { const { app, BrowserWindow, Menu, clipboard, shell } = process.getBuiltinModule("module").createRequire(' +
  JSON.stringify(join(process.cwd(), 'x.js')) + ')("electron"); return ' + code + ' })()')

const results = []
let w
async function step(name, kind, work) {
  const from = Date.now()
  try {
    const note = await work()
    results.push('PASS  ' + kind.padEnd(9) + name + (note ? ' · ' + note : '') + ' (' + ((Date.now() - from) / 1000).toFixed(1) + ' s)')
  } catch (error) {
    results.push('FAIL  ' + kind.padEnd(9) + name + ' · ' + String(error.message).split('\n')[0])
    process.exitCode = 1
    console.log(String(error.message).slice(-1800))
    await w?.shot('failed-' + name.replace(/\W+/g, '-').slice(0, 30)).catch(() => {})
  }
  console.log(results.at(-1))
}

// ── Keys. Each goes to the page as a key press, with the modifier the owner would hold. ──
const held = { ctrl: 2, shift: 8 }
async function press(key, { ctrl = false, shift = false, code = key.toUpperCase().charCodeAt(0), text } = {}) {
  const event = { key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: (ctrl ? held.ctrl : 0) + (shift ? held.shift : 0) }
  await w.session.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...event, ...(text ? { text, unmodifiedText: text } : {}) })
  await w.session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
}
const enter = () => press('Enter', { code: 13, text: '\r' })
async function say(text) {
  for (const c of text) await press(c, { code: /[a-z0-9]/i.test(c) ? c.toUpperCase().charCodeAt(0) : 0, text: c })
  await pause(150); await enter()
}
const rows = '[...document.querySelectorAll(".xterm-rows > div")].map(row => row.innerText.replace(/\\u00a0/g, " ").trimEnd())'
const line = (text, seconds = 20) => w.until(rows + '.some(row => row.trim() === ' + JSON.stringify(text) + ')', 'the terminal line “' + text + '”', seconds)
const prompt = () => w.until((windows ? '/PS [A-Z]:[^>]+>\\s*$/' : '/[$#]\\s*$/') + '.test(' + rows + '.join("").trimEnd())', 'the shell prompt', 40)
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const agents = () => readdirSync(pids).map(Number).filter(alive)
/** Press a key through the operating system, as a keyboard does. The page's own key events never reach a menu. */
function realKey(letter) {
  if (windows) execFileSync('powershell.exe', ['-NoProfile', '-Command', '$null = (New-Object -ComObject WScript.Shell).AppActivate("Planaria"); Start-Sleep -Milliseconds 300; Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("^' + letter + '")'], { timeout: 30_000 })
  else execFileSync('xdotool', ['key', '--clearmodifiers', 'ctrl+' + letter], { timeout: 30_000 })
}

try {
  await step('Open the window', 'real', async () => {
    w = await app.attach(); await w.see('产品旅程')
    const shown = await w.js('document.querySelector("footer .app-version")?.innerText ?? ""')
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
    if (shown !== 'Planaria ' + version) throw new Error('The window says “' + shown + '”, the package is ' + version)
    await w.shot('window'); return shown
  })
  const create = async () => {
    await w.click('新建产品'); await w.type('input[name=slug]', 'kite-list'); await w.choose('select[name=agent]', '')
    await w.click(undefined, 'dialog.new-product button[type=submit]')
  }
  await step('The Launchkit inside runs on this computer', 'real', async () => tryPacked(join(await app.main.evaluate('process.resourcesPath'), 'launchkit')))
  if (withoutGit) await step('A computer without Git: say what is missing, then go on once it is installed', 'real', async () => {
    try {
      await create(); await w.see('git-scm.com', 30); await w.shot('without-git')
    } finally { renameSync(gitFolder + '-away', gitFolder) }
    await w.click(undefined, 'dialog.new-product button[type=submit]'); await w.see('运行测试', 60)
    return 'the app was not restarted'
  })
  else await step('Create a product', 'real', async () => { await create(); await w.see('运行测试', 60) })
  await step('Open the terminal and run a command', 'real', async () => {
    await w.click('Shell'); await prompt()
    await say(windows ? 'Write-Output "planaria-$(6*7)"' : 'echo planaria-$((6*7))'); await line('planaria-42')
    await say('git --version'); await w.until(rows + '.some(row => /^git version \\d/.test(row))', 'the version of Git')
    await say(windows ? '(Get-Item .).Name' : 'basename "$PWD"'); await line('bootstrap'); await w.shot('terminal')
    return windows ? await version('$PSVersionTable.PSVersion.ToString()') : 'Bash'
  })
  await step('Copy from the terminal and paste into it', 'real', async () => {
    await electron('clipboard.writeText("before")')
    const at = JSON.parse(await w.js('(() => { const row = [...document.querySelectorAll(".xterm-rows > div")].find(row => row.innerText.trim() === "planaria-42"); const r = row.getBoundingClientRect(); return JSON.stringify([r.x + 30, r.y + r.height / 2]) })()'))
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased'])
      await w.session.send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount })
    await pause(200); await press('c', { ctrl: true, shift: !windows }); await pause(400)
    const copied = await electron('clipboard.readText()')
    if (copied !== 'planaria-42') throw new Error('Copied: ' + JSON.stringify(copied))
    await electron('clipboard.writeText(' + JSON.stringify(windows ? 'echo pasted-$(3+4)' : 'echo pasted-$((3+4))') + ')')
    await press('v', { ctrl: true, shift: !windows }); await pause(600); await enter(); await line('pasted-7')
    return windows ? 'Ctrl+C and Ctrl+V' : 'Ctrl+Shift+C and Ctrl+Shift+V'
  })
  await step('Ctrl+C stops a running program', 'real', async () => {
    await say(windows ? 'ping -t 127.0.0.1' : 'sleep 300'); await pause(3000)
    await press('c', { ctrl: true }); await pause(1000)
    await say('echo after-the-stop'); await line('after-the-stop')
  })
  if (!option('no-real-keys')) await step('Ctrl+W and Ctrl+R belong to the terminal', 'real', async () => {
    await electron('(() => { const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus() })()')
    await w.js('window.__same = true'); await w.js('document.querySelector(".xterm-helper-textarea").focus()'); await pause(500)
    // First prove that real keys arrive at all: Ctrl+C on an unfinished line starts a new one.
    for (const c of 'zzz') await press(c, { text: c })
    await w.until(rows + '.some(row => row.endsWith("zzz"))', 'the typed letters')
    realKey('c'); await pause(1200)
    const arrived = await w.js(rows + '.filter(row => row.trim()).at(-1)')
    if (/zzz(?:\^C)?$/.test(arrived)) throw new Error('Keys from the operating system do not arrive here: ' + arrived)
    realKey('r'); await pause(1500); realKey('w'); await pause(1500)
    if (!await w.js('window.__same === true && !!document.querySelector(".xterm-rows")')) throw new Error('The window was reloaded')
    await press('c', { ctrl: true })
    return 'pressed through the operating system; the window stayed and was not reloaded'
  })
  await step('No menu bar takes keys away', 'real', async () => {
    const roles = await electron('Menu.getApplicationMenu().items.flatMap(i => i.submenu.items.map(s => s.role)).join()')
    if (roles !== 'resetzoom,zoomin,zoomout,togglefullscreen') throw new Error('The menu has: ' + roles)
    if (await electron('BrowserWindow.getAllWindows()[0].isMenuBarVisible()')) throw new Error('The menu bar shows')
  })
  await step('Start a coding agent and talk to it', 'STAND-IN', async () => {
    await w.click('Claude Code'); await line('STAND-IN AGENT in bootstrap tty=true', 40)
    await say('hello there'); await line('heard: hello there'); await w.shot('agent')
    return 'started from the file npm would install'
  })
  await step('Stop the session: its program ends', 'real', async () => {
    const running = agents()
    if (!running.length) throw new Error('No agent is running')
    await w.click('停止会话')
    for (let i = 0; i < 100 && running.some(alive); i++) await pause(100)
    if (running.some(alive)) throw new Error('The agent goes on after the stop')
    await w.see('已停止'); await w.shot('stopped')
  })
  await step('Starting Planaria again brings back the open window', 'real', async () => {
    const child = spawn(command, [...args, '--user-data-dir=' + join(home, 'app-data')], { stdio: 'ignore', env: { ...process.env, HOME: home, USERPROFILE: home } })
    const code = await Promise.race([new Promise(done => child.on('exit', done)), pause(20_000, 'still running')])
    if (code !== 0) { child.kill('SIGKILL'); throw new Error('The second Planaria: ' + code) }
    const count = await electron('BrowserWindow.getAllWindows().length')
    if (count !== 1) throw new Error(count + ' windows are open')
  })
  await step('A profile has a terminal of its own', 'real', async () => {
    const main = w
    await w.js('window.planaria.desktop.create("Kite studio", "Default", "")'); w = await app.profileWindow()
    await w.click(undefined, '[data-action=toggle-terminal]'); await prompt()
    await say(windows ? 'Write-Output "in-$env:PLANARIA_PROFILE_NAME"' : 'echo "in-$PLANARIA_PROFILE_NAME"'); // PowerShell reads its modules once for a new profile, which takes a while on a slow machine.
    const from = Date.now(); await line('in-Kite studio', 120); const waited = ((Date.now() - from) / 1000).toFixed(0)
    await say('git --version'); await w.until(rows + '.some(row => /^git version \\d/.test(row))', 'the version of Git'); await w.shot('profile-terminal')
    if (!option('accounts')) w = main
    return 'first answer after ' + waited + ' s'
  })
  if (option('accounts')) await step('Infrastructure profile: the real GitHub CLI opens its sign-in page', 'real', async () => {
    await app.main.evaluate('(() => { globalThis.__opened = [] })()')
    await app.main.evaluate(watchChrome('u => { __opened.push(u) }'))
    await w.openSettings('infrastructure')
    try {
      await w.until('document.querySelector("[data-service=github][data-state=signed-out][aria-busy=false]")', 'GitHub signed out', 40)
      await w.click(undefined, '[data-service=github] [data-action=signin]')
      await w.until('/[A-Z0-9]{4}-[A-Z0-9]{4}/.test(document.querySelector("[data-service=github]")?.innerText)', 'the one-time code', 60)
    } catch (error) { console.log('--- gh itself ---\n' + ghItself()); throw error }
    // The code is worth nothing without a person who types it, and nobody does. It still stays out of the picture and the log.
    const opened = await app.main.evaluate('__opened')
    if (!opened.some(u => u.startsWith('https://github.com/login/device'))) throw new Error('No sign-in page was opened')
    return 'nobody signed in'
  })
  await step('Close and open again: the product is still there', 'real', async () => {
    await app.close(); app = await start(); w = await app.attach(); await w.see('kite-list'); await w.shot('opened-again')
  })
} finally {
  if (withoutGit && existsSync(gitFolder + '-away')) renameSync(gitFolder + '-away', gitFolder)
  writeFileSync(join(shots, 'installed.txt'), [process.platform + ' ' + process.arch + ' · installed app', ...results, ''].join('\n'))
  if (process.exitCode) console.log('--- app log ---\n' + app.log().slice(-1500))
  await app.close()
  // An AppImage's helper process can keep the output open after the app has ended.
  setTimeout(() => process.exit(), 5000).unref()
}
/** What the GitHub CLI answers with the environment of a Planaria profile (src/main/terminals/profile-env.ts). Codes are masked. */
function ghItself() {
  const own = join(home, 'gh-alone'); mkdirSync(own, { recursive: true })
  const kept = ['SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'PATHEXT', 'SystemDrive', 'windir', 'ProgramData', 'ProgramFiles', 'LANG', 'USER'].filter(k => process.env[k])
  const env = { ...Object.fromEntries(kept.map(k => [k, process.env[k]])), PATH: process.env.PATH ?? process.env.Path, HOME: own, USERPROFILE: own, APPDATA: own, LOCALAPPDATA: own, TEMP: own, TMP: own,
    GH_CONFIG_DIR: join(own, 'gh'), GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false', NO_COLOR: '1' }
  return [['--version'], ['auth', 'status', '--hostname', 'github.com'], ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key', '--scopes', 'workflow', '--web']].map(args => {
    const from = Date.now()
    const { stdout, stderr, status, error } = spawnSync('gh', args, { timeout: 25_000, encoding: 'utf8', env, cwd: own, stdio: ['ignore', 'pipe', 'pipe'] })
    return 'gh ' + args.join(' ') + ' → ' + status + ' ' + (error?.code ?? '') + ' ' + (Date.now() - from) + ' ms\n' + (stdout + stderr).replace(/[A-Z0-9]{4}-[A-Z0-9]{4}/g, '****-****')
  }).join('\n')
}
async function version(command) {
  await say(command)
  const found = rows + '.map(row => /^\\d+\\.\\d+\\.\\d+[.\\d]*$/.exec(row.trim())?.[0]).filter(Boolean).at(-1)'
  await w.until(found, 'the version of PowerShell'); return 'PowerShell ' + await w.js(found)
}

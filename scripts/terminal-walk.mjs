// Exercise the real PTY, xterm and keyboard path. The shell starts in a disposable home.
// Usage after pnpm build: node scripts/terminal-walk.mjs [screenshots] [zh-CN|zh-TW|en] [app binary]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'

const [, , folder, language = 'zh-CN', executable] = process.argv
const labels = {
  'zh-CN': ['终端', '快捷命令', '系统环境', '添加已有产品', '切换侧边栏'],
  'zh-TW': ['終端機', '快捷命令', '系統環境', '加入現有產品', '切換側邊欄'],
  en: ['Terminal', 'Quick commands', 'System environment', 'Add an existing folder', 'Toggle sidebar']
}
const [title, checks, system, add, collapse] = labels[language]
if (process.platform === 'win32') throw new Error('This walk requires a POSIX shell.')
const shots = resolve(folder || mkdtempSync(join(tmpdir(), 'planaria-terminal-shots-')))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-terminal-')))
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const repo = join(home, 'paper-orbit')
const zsh = process.platform === 'darwin'
const passwordStore = process.env.PLANARIA_PASSWORD_STORE
const bin = join(home, 'bin')
const env = { HOME: home, USERPROFILE: home, ZDOTDIR: home, SHELL: zsh ? '/bin/zsh' : '/bin/bash',
  PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: join(home, '.config'), GH_CONFIG_DIR: join(home, '.config/gh'),
  CLOUDSDK_CONFIG: join(home, '.config/gcloud'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' }
for (const key of Object.keys(process.env)) {
  if (/^(?:GH_|GITHUB_|GIT_|GOOGLE_|CLOUDSDK_|PLANARIA_|CLAUDE_|CODEX_|CLOUDFLARE_|AWS_|OPENAI_|ANTHROPIC_|SSH_|XDG_CONFIG_|BASH_ENV|ZDOTDIR|HISTFILE|.*(?:TOKEN|PASSWORD|SECRET|API_KEY))/.test(key))
    delete process.env[key]
}
mkdirSync(bin)
symlinkSync(process.execPath, join(bin, 'node'))
const startup = join(home, zsh ? '.zshrc' : '.bash_profile')
const prompt = "export PS1='local $ '\n"
writeFileSync(startup, prompt)
mkdirSync(join(home, 'app-data'))
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: language }))
execFileSync('git', ['init', '-q', repo], { env })
writeFileSync(join(repo, 'README.md'), '# Example\n')
const app = await launch({
  command: executable ? resolve(executable) : createRequire(import.meta.url)('electron'),
  args: [...(process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) && !process.env.PLANARIA_KEEP_SANDBOX ? ['--no-sandbox'] : []),
    ...(passwordStore ? ['--password-store=' + passwordStore] : []),
    ...(executable ? [] : ['.'])], home, shots, env, answer: 'decline'
})
const electron = 'process.getBuiltinModule("module").createRequire(' + JSON.stringify(resolve('package.json')) + ')("electron")'
const oneWindow = async () => assert.equal(await app.main.evaluate(electron + '.BrowserWindow.getAllWindows().length'), 1)
const pass = name => console.log('PASS  ' + name)
let w
const click = action => w.click(undefined, '[data-action="' + action + '"]')
const choose = key => w.choose('[data-action=terminal-check]', key)
const active = 'document.querySelector(".terminal-tabs [aria-pressed=true]")?.dataset.session'
const visible = 'document.querySelector(".terminal-panel")'
const ready = () => w.until('document.querySelector(".terminal-panel .terminal[data-ready=true]")', 'an attached terminal', 8)
const rows = '[...document.querySelectorAll(".terminal-panel .xterm-rows > div")].map(row=>row.innerText.replace(/\\u00a0/g," ").trim())'
const line = text => w.until(rows + '.some(row=>row===' + JSON.stringify(text) + ')', 'terminal output ' + text, 8)
const press = async (key, code, windowsVirtualKeyCode, modifiers = 0, text = '') => {
  const event = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode, modifiers }
  await w.session.send('Input.dispatchKeyEvent', { ...event, type: text ? 'keyDown' : 'rawKeyDown', text })
  await w.session.send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' })
}
const enter = () => press('Enter', 'Enter', 13, 0, '\r')
const shortcut = () => press('`', 'Backquote', 192, 2)
const type = async text => {
  await ready()
  await w.js('document.querySelector(".terminal-panel .xterm-helper-textarea").focus()')
  await w.session.send('Input.insertText', { text })
}
const say = async text => { await type(text); await enter() }
const done = () => w.until('document.querySelector("[data-action=terminal-resume]:enabled")', 'a finished terminal', 8)
const tabs = () => w.js('document.querySelectorAll(".terminal-tabs .tab").length')
const sessions = () => w.js('window.planaria.sessions.list()')
const select = id => w.click(undefined, '.terminal-tabs [data-session="' + id + '"]')
const resizeWindow = async (width, height) => {
  await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].setSize(' + width + ',' + height + ')')
  // The dock commits new panel bounds after the native resize. The terminal's own
  // ResizeObserver can only fit xterm once that second layout has taken place.
  await w.until(`(() => {
    const stage = document.querySelector('.layout-stage')
    const panel = document.querySelector('.terminal-panel')
    return window.innerWidth === ${width} && stage.dataset.expanded === 'false' &&
      Math.abs(panel.getBoundingClientRect().right - stage.getBoundingClientRect().right) <= 1
  })()`, 'the dock to fill the resized window')
}
const noOverflow = async () => {
  // Measure after xterm's observer without polling for a passing scroll width.
  const sizes = await w.js(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    resolve(['.terminal-toolbar','.terminal-tabs','.terminal-panel'].map(selector=>{
      const el = document.querySelector(selector)
      return [selector, el.clientWidth, el.scrollWidth]
    }))
  })))`)
  for (const [selector, width, content] of sizes)
    assert.ok(width > 0 && content <= width + 1, selector + ' width ' + width + ', content ' + content)
}
try {
  assert.equal(await app.main.evaluate(electron + '.app.getPath("userData")'), join(home, 'app-data'))
  await app.main.evaluate(electron + '.dialog.showOpenDialog=async()=>({canceled:false,filePaths:[' + JSON.stringify(repo) + ']})')
  const local = w = await app.attach()
  // Keep OS keyboard input out of the test PTY while a developer is using the computer.
  if (process.platform !== 'linux') await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].hide()') // A hidden window never paints on Linux.
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await w.until('document.querySelector(".local-summary [data-action=rescan]:enabled")')
  assert.equal((await sessions()).length, 0)
  // A CI machine may already provide gcloud on the system PATH. Never invoke it in this fixture.
  const testSdk = !await w.js('window.planaria.desktop.localSetup().then(scan=>scan.services.gcp.installed)')
  if (testSdk) {
    const sdk = join(home, 'Downloads/google-cloud-sdk')
    const include = join(sdk, zsh ? 'path.zsh.inc' : 'path.bash.inc')
    for (const dir of ['bin', 'lib']) mkdirSync(join(sdk, dir), { recursive: true, mode: 0o700 })
    writeFileSync(join(sdk, 'bin/gcloud'), '#!/bin/sh\ntest "$*" = --version && echo "Google Cloud SDK 511.2.3"\n', { mode: 0o700 })
    writeFileSync(join(sdk, 'lib/gcloud.py'), '# fixture')
    writeFileSync(join(sdk, 'VERSION'), '511.2.3')
    writeFileSync(include, '# No PATH changes from this fixture')
    writeFileSync(startup, prompt + `if [ -f '${include}' ]; then . '${include}'; fi\n`)
    await click('rescan')
    await w.until('document.querySelector("[data-local-tool=gcp]").innerText.match(/终端配置|終端機設定|Installed \\(terminal\\)/)')
    assert.equal(await w.js('window.planaria.desktop.localSetup().then(scan=>scan.gcloudFromShell)'), true)
  }
  assert.equal(await w.js('document.querySelector("[data-action=toggle-terminal]").ariaLabel'), title)
  await click('toggle-terminal')
  await ready()
  await w.until(rows + '.some(row=>row==="local $")', 'the local shell prompt', 8)
  assert.equal(await w.js('document.querySelector(".terminal-scope").innerText'), system)
  assert.equal(await w.js('document.querySelector("[data-action=terminal-check]").ariaLabel'), checks)
  assert.equal(await w.js('document.querySelector("[data-action=terminal-check] option[value=status]")===null'), true)
  const first = await w.js(active)
  assert.equal(await w.js('document.querySelector("[data-action=terminal-check] option[value=\\"put:changes\\"]")===null'), true)
  await w.click(undefined, '.terminal-panel .terminal-voice')
  await w.until('document.querySelector(".voice-draft .voice-anchor:popover-open")', 'voice input on terminal draft', 6)
  await w.type('.voice-draft input', 'echo $((5 + 7))')
  await w.shot('terminal-voice')
  await w.click(undefined, '.voice-draft button.primary')
  await line('local $ echo $((5 + 7))')
  assert.equal(await w.js(rows + '.includes("12")'), false)
  await enter()
  await line('12')
  await choose('put:clear')
  await line('local $ clear')
  await enter()
  await w.until(rows + '.filter(Boolean).join("|")==="local $"', 'a command that ran only after Enter', 8)
  assert.equal((await sessions())[0].panel.directory, home)
  if (testSdk) {
    await say('gcloud --version')
    await line('Google Cloud SDK 511.2.3')
  }
  await say('git --version')
  await w.until(rows + '.some(row=>/^git version [0-9]/.test(row))')
  await say('node --version')
  await w.until(rows + '.some(row=>/^v[0-9]+\\./.test(row))')
  await noOverflow()
  await oneWindow()
  await w.shot('local-terminal')
  pass('Open a real terminal under Local checks before creating a profile')

  await say('n=6; echo $((n * 7))')
  await line('42')
  await shortcut()
  await w.until('!' + visible, 'hide from the focused shell', 5)
  await shortcut()
  await ready()
  assert.equal(await w.js(active), first)
  await line('42')
  await say('echo $((n + 2))')
  await line('8')
  assert.equal(await tabs(), 1)
  pass('Hide and restore the same process and output using Control + backquote')

  await type('echo $((n + 100))')
  await w.until(rows + '.some(row=>row.endsWith("echo $((n + 100))"))')
  await choose('git')
  await done()
  await w.until(rows + '.some(row=>/^git version [0-9]/.test(row))')
  const git = (await sessions()).find(s => s.panel.check === 'git')
  assert.equal(git.exitCode, 0)
  assert.equal(await tabs(), 2)
  assert.equal(await w.js('document.querySelectorAll(".tab-strip .tab").length'), 1)
  await select(first)
  await ready()
  await enter()
  await line('106')
  await select(git.id)
  await click('terminal-resume')
  await done()
  assert.equal(await tabs(), 3)
  await click('terminal-dismiss')
  await click('terminal-dismiss')
  assert.equal(await w.js(active), first)
  pass('Run and repeat a separate version check without modifying an unfinished line')
  await click('terminal-new')
  await ready()
  assert.equal(await tabs(), 2)
  assert.notEqual(await w.js(active), first)
  await say('echo ${n:-separate}')
  await line('separate')
  await say('echo waiting; sleep 30')
  await line('waiting')
  await click('terminal-hide')
  // A real foreground process in a hidden panel must prompt on quit. Cancel in the isolated app.
  await app.main.evaluate(electron + '.dialog.showMessageBoxSync = () => { globalThis.__quitQuestions++; return 0 }')
  await app.main.evaluate('globalThis.__quitQuestions=0')
  await app.main.evaluate(electron + (zsh ? '.app.quit()' : '.BrowserWindow.getAllWindows()[0].close()'))
  assert.equal(await app.main.evaluate('globalThis.__quitQuestions'), 1)
  await click('toggle-terminal')
  await ready()
  await click('terminal-interrupt')
  await say('echo $((3*3))')
  await line('9')
  await click('terminal-end')
  assert.ok(await w.js('!!document.querySelector(".terminal-confirm")'))
  await w.click(undefined, '.terminal-confirm button:first-of-type')
  await say('echo $((4*4))')
  await line('16')
  await click('terminal-end')
  await click('terminal-stop')
  await done()
  assert.equal((await sessions()).at(-1).status, 'stopped')
  await click('terminal-dismiss')
  assert.equal(await tabs(), 1)
  pass('Create, interrupt and explicitly end one shell while keeping another alive')

  const height = () => w.js(visible + '.clientHeight')
  const before = await height()
  await w.js('document.querySelector(".terminal-split").focus()')
  await press('ArrowUp', 'ArrowUp', 38)
  await w.until(visible + '.clientHeight > ' + before)
  await click('terminal-expand')
  await w.until(visible + '.dataset.expanded==="true"')
  await say('echo $((n * 10))')
  await line('60')
  await click('terminal-expand')
  await resizeWindow(840, 580)
  await noOverflow()
  await choose('node')
  await done()
  await noOverflow()
  await click('terminal-dismiss')
  await resizeWindow(1280, 820)
  await noOverflow()
  await w.click(collapse)
  await click('terminal-icon')
  await w.until('!' + visible)
  await click('terminal-icon')
  await ready()
  await line('60')
  await w.click(undefined, '.rail .icon:first-child')
  await click('terminal-hide')
  pass('Resize, maximize and reopen from the collapsed sidebar')

  await w.type('.profiles input', 'Quiet Coast')
  await w.click(undefined, '.profiles button.primary')
  w = await app.profileWindow()
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await w.until('document.querySelector(".profile-start [data-action=inspect-local]:enabled")')
  await click('toggle-terminal')
  await ready()
  const profile = await w.js('window.planaria.desktop.current()')
  const named = (await sessions())[0]
  assert.equal(named.profileId, profile.id)
  assert.ok(named.panel.directory.startsWith(home + '/') && named.panel.directory.endsWith('/home/work'))
  assert.notEqual(named.id, first)
  assert.equal(await tabs(), 1)
  await say('test "$PWD" = "$HOME/work" && echo "$((6 * 8))"')
  await line('48')
  if (testSdk) {
    assert.equal(await w.js('window.planaria.desktop.localSetup().then(scan=>scan.gcloudFromShell)'), true)
    assert.equal(await w.js('window.planaria.infrastructure.plan().then(rows=>rows.find(row=>row.id==="gcp").trouble==="tool")'), false)
    await say('gcloud --version')
    await line('Google Cloud SDK 511.2.3')
    await choose('google')
    await done()
    await line('Google Cloud SDK 511.2.3')
    await click('terminal-dismiss')
    assert.equal(await w.js(active), named.id)
    // A fast check can release its PTY while the renderer is still fitting it.
    // Only exercise the disposable SDK built above, never a system installation.
    for (let i = 0; i < 6; i++) {
      const id = await w.js(`(async () => {
        const terminal = window.planaria.terminal
        const tab = await terminal.open({ check: 'google' })
        for (let n = 0; n < 32; n++) {
          terminal.resize(tab.id, 84 + n % 5, 24)
          await terminal.snapshot(tab.id)
        }
        return tab.id
      })()`)
      const key = JSON.stringify(id)
      await w.until('window.planaria.sessions.list().then(items=>items.find(item=>item.id===' + key + ')?.endedAt)', 'short SDK check exit', 8)
      assert.equal((await sessions()).find(item => item.id === id)?.exitCode, 0)
      assert.ok(await w.js('window.planaria.terminal.snapshot(' + key + ').then(value=>value.text.includes("Google Cloud SDK 511.2.3"))'))
      await w.js('window.planaria.sessions.dismiss(' + key + ')')
    }
    await w.until(active + '===' + JSON.stringify(named.id), 'the original interactive shell')
  }
  await choose('node')
  await done()
  await w.until(rows + '.some(row=>/^v[0-9]+\\./.test(row))')
  await noOverflow()
  await oneWindow()
  await w.shot('profile-terminal')
  pass('A named profile gets its own home, shell and check tabs in the same window')

  await w.click(add)
  await w.until('window.planaria.products.list().then(items=>items.length===1)')
  await w.until('!' + visible)
  await click('toggle-terminal')
  await ready()
  const product = (await sessions()).at(-1)
  assert.equal(product.panel.directory, repo)
  assert.equal(await tabs(), 1)
  await say('basename "$PWD"')
  await line('paper-orbit')
  await choose('status')
  await done()
  await line('?? README.md')
  await noOverflow()
  await w.shot('repository-terminal')
  await click('local-setup')
  await w.until('!' + visible)
  await click('toggle-terminal')
  await ready()
  assert.equal(await tabs(), 2)
  await select(named.id)
  await line('48')
  pass('Scope repository commands and Git status to the selected product')

  await say('exit 7')
  await done()
  assert.equal((await sessions()).find(s => s.id === named.id).exitCode, 7)
  await click('terminal-resume')
  await ready()
  assert.notEqual(await w.js(active), named.id)
  await say('echo $((9 * 9))')
  await line('81')
  await oneWindow()
  await w.click(undefined, '[data-action=all-profiles]', { closesView: true })
  w = local
  await w.until('document.querySelector("[data-action=switch-profile]")')
  await click('toggle-terminal')
  await ready()
  await line('60')
  assert.equal(await tabs(), 1)
  assert.equal(await w.js(active), first)
  await oneWindow()
  pass('Report a nonzero exit, reopen a new shell and return to the original Local session')
} catch (e) {
  await w?.shot('failed-terminal').catch(() => {})
  throw e
} finally {
  await app.main.evaluate(electron + '.dialog.showMessageBoxSync = () => 1').catch(() => {})
  await app.close()
}

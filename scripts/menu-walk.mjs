// Exercise the packaged native menu, renderer and shortcuts against an isolated home.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { checkBackground, checkVoice, prepareMedia } from './media-check.mjs'
import { launch } from './drive-app.mjs'

const [, , folder, language = 'zh-CN', executable] = process.argv
const mac = process.platform === 'darwin'
const labels = { en: ['Accounts', 'Command menu'], 'zh-CN': ['账号', '命令菜单'], 'zh-TW': ['帳號', '指令選單'] }
const shots = resolve(folder || mkdtempSync(join(tmpdir(), 'planaria-menu-shots-')))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-menu-')))
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const passwordStore = process.env.PLANARIA_PASSWORD_STORE
const bin = join(home, 'bin')
const env = { HOME: home, USERPROFILE: home, ZDOTDIR: home, SHELL: mac ? '/bin/zsh' : '/bin/bash',
  PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: join(home, '.config'), GH_CONFIG_DIR: join(home, '.config/gh'),
  CLOUDSDK_CONFIG: join(home, '.config/gcloud'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' }
for (const key of Object.keys(process.env)) {
  if (/^(?:GH_|GITHUB_|GIT_|GOOGLE_|CLOUDSDK_|PLANARIA_|CLAUDE_|CODEX_|CLOUDFLARE_|AWS_|OPENAI_|ANTHROPIC_|SSH_|XDG_CONFIG_|BASH_ENV|ZDOTDIR|HISTFILE|.*(?:TOKEN|PASSWORD|SECRET|API_KEY))/.test(key))
    delete process.env[key]
}
mkdirSync(bin)
symlinkSync(process.execPath, join(bin, 'node'))
const startup = join(home, mac ? '.zshrc' : '.bash_profile')
const prompt = "export PS1='local $ '\n"
writeFileSync(startup, prompt)
mkdirSync(join(home, 'app-data'))
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: language }))
prepareMedia(home, bin)
writeFileSync(join(bin, 'gcloud'), '#!/bin/sh\ntest "$*" = --version && echo "Google Cloud SDK 511.2.3"\n', { mode: 0o700 })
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
const native = electron + '.Menu.getApplicationMenu()'
const item = id => native + '.getMenuItemById("planaria-' + id + '")'
const invoke = async id => {
  assert.equal(await app.main.evaluate(item(id) + '?.enabled'), true, id + ' should be enabled')
  await app.main.evaluate(item(id) + '.click()')
}
const checkEnabled = async (id, expected) => {
  const actual = await app.main.evaluate(item(id) + '?.enabled')
  assert.equal(actual, expected, 'native state of ' + id)
}
const click = selector => w.click(undefined, selector)
const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
const see = selector => w.until(query(selector), selector, 12)
const key = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
  for (const type of ['rawKeyDown', 'keyUp'])
    await w.session.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode, modifiers })
}
const shortcut = () => mac ? key('k', 'KeyK', 75, 4) : key('P', 'KeyP', 80, 10)
const escape = async () => {
  await key('Escape', 'Escape', 27)
  await w.until('!document.querySelector("dialog[open]")')
}
const combo = '.command-field input'
const enabledMenu = '.command-menu[open]'
const sizing = async () => {
  const sizes = await w.js(`[...document.querySelectorAll('.command-shell,.command-menu,.command-list,.command-help,.command-list button')]
    .map(el=>[el.className,el.clientWidth,el.scrollWidth,el.clientHeight,el.scrollHeight])`)
  assert.ok(sizes.length >= 5)
  for (const [name, width, content, height, scroll] of sizes) {
    assert.ok(width > 0 && content <= width + 1, name + ' width ' + width + '/' + content)
    if (name !== 'command-list') assert.ok(height > 0 && scroll <= height + 1, name + ' height ' + height + '/' + scroll)
  }
}
try {
  const local = w = await app.attach()
  if (process.platform !== 'linux') await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].hide()') // A hidden window never paints on Linux.
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await see('.local-summary [data-action=rescan]:enabled')
  await w.until('window.planaria.desktop.localSetup().then(r=>r.services.gcp.installed)')
  const titles = await app.main.evaluate(native + '.items.map(i=>i.label)')
  assert.ok(titles.includes(labels[language][0]))
  assert.equal(await app.main.evaluate(item('commands') + '.label'), labels[language][1])
  await checkEnabled('settings', false)
  await checkEnabled('preferences', true)
  await checkEnabled('resources', false)
  await checkEnabled('checks', true)
  await checkEnabled('taskList', false)
  await invoke('workflow')
  await see('.flow[open] .flow-location')
  await escape()
  assert.equal(await w.js('document.querySelectorAll(".local-summary [data-service-icon]").length'), 3)
  pass('Show the localized native groups and disable profile and product actions in Local')

  // Exercise the shortcut before any named profile exists. Change the locale of
  // this isolated Electron process only. No change to the computer's languages.
  const system = async locale => app.main.evaluate(`(() => {
    const { app, BrowserWindow } = ${electron}
    app.getPreferredSystemLanguages = () => ['fr', ${JSON.stringify(locale)}]
    app.emit('browser-window-focus', {}, BrowserWindow.getAllWindows()[0])
  })()`)
  const savedLanguage = () => JSON.parse(readFileSync(join(home, 'app-data', 'language.json'), 'utf8')).setting
  const prefs = '.preferences[open] #settings-language'
  await w.type('.profiles input', 'Untouched draft')
  await checkVoice(w, key)
  await key(',', 'Comma', 188, mac ? 4 : 2)
  await see(prefs)
  await w.until('document.activeElement===' + query(prefs))
  assert.equal(await w.js(query(prefs) + '.value'), language)
  assert.deepEqual(await w.js('[...document.querySelectorAll(".preferences [data-window]")].map(el=>el.dataset.window)'),
    mac ? ['close','minimize','maximize'] : ['minimize','maximize','close'])
  await system('zh-HK')
  await w.choose(prefs, 'system')
  await w.until('document.documentElement.lang==="zh-TW"')
  assert.equal(savedLanguage(), 'system')
  await system(language)
  await w.until('document.documentElement.lang===' + JSON.stringify(language))
  await w.shot('settings')
  await checkBackground(w, key)
  const cardSlider = '.transparency input[name=cards]'
  const dialogSlider = '.transparency input[name=dialogs]'
  const amount = (key, percent) => 'document.documentElement.style.getPropertyValue("--' + key + '-transparency")==="' + percent + '%"'
  const emulateTransparency = value => w.session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value }]
  })
  await emulateTransparency('no-preference')
  await see(cardSlider)
  await w.js(query(cardSlider) + '.focus()')
  await key('End', 'End', 35)
  await w.until(amount('card', 50))
  await w.js(query(dialogSlider) + '.focus()')
  await key('Home', 'Home', 36)
  await w.until(amount('dialog', 0))
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'app-data', 'appearance.json'), 'utf8')).transparency, { cards: 50, dialogs: 0 })
  await emulateTransparency('reduce')
  await see('.transparency:disabled')
  assert.equal(await w.js('getComputedStyle(document.querySelector(".preferences")).backdropFilter'), 'none')
  await emulateTransparency('no-preference')
  await see(dialogSlider)
  await w.js(query(dialogSlider) + '.focus()')
  await key('End', 'End', 35)
  await w.until(amount('dialog', 20))
  await w.choose('#settings-theme', 'light')
  await w.until('document.documentElement.dataset.theme==="light"')
  await w.shot('settings-light')
  await w.choose('#settings-theme', 'dark')
  await click('[data-action=reset-transparency]')
  await w.until(amount('card', 22) + ' && ' + amount('dialog', 10))
  await system('zh-SG')
  await w.until('document.documentElement.lang==="zh-CN"')
  assert.equal(await w.js(query('#language') + '.value'), 'system')
  assert.equal(await app.main.evaluate(item('commands') + '.label'), labels['zh-CN'][1])
  await w.choose(prefs, 'zh-CN')
  await system('en-GB')
  assert.equal(savedLanguage(), 'zh-CN')
  assert.equal(await w.js('document.documentElement.lang'), 'zh-CN')
  await click('.preferences [data-window=minimize]')
  await w.choose('#language', 'en')
  await w.until('document.querySelector("[data-restore-window=preferences]")?.innerText.includes("Settings")')
  await invoke('preferences')
  await see(prefs)
  await w.choose(prefs, language)
  await escape()
  assert.equal(await w.js(query('.profiles input') + '.value'), 'Untouched draft')
  await w.js(query('.profiles input') + '.focus()')
  await invoke('preferences')
  await see(prefs)
  await escape()
  await w.until('document.activeElement===' + query('.profiles input'))
  await click('.profiles [data-kind=named]')
  await key('ArrowRight', 'ArrowRight', 39)
  await see('.profiles [data-kind=chrome][aria-pressed=true]')
  await key('ArrowLeft', 'ArrowLeft', 37)
  await see('.profiles [data-kind=named][aria-pressed=true]')
  await w.until('document.activeElement===' + query('.profiles [data-kind=named]'))

  await shortcut()
  await see(enabledMenu)
  await w.until('document.activeElement===' + query(combo))
  await sizing()
  await w.shot('command-menu')
  await key('ArrowDown', 'ArrowDown', 40)
  await w.until(query(combo) + '.getAttribute("aria-activedescendant")==="command-workspace"')
  await key('ArrowUp', 'ArrowUp', 38)
  await w.until(query(combo) + '.getAttribute("aria-activedescendant")==="command-checks"')
  await checkEnabled('newTerminal', false)
  await escape()
  pass('Open the command menu with the keyboard, move the active option and dismiss it')

  await click('[data-action=command-menu]')
  await w.type(combo, 'missing-xyz')
  await see('.command-empty')
  await key('Enter', 'Enter', 13)
  await see(enabledMenu)
  await w.type(combo, 'gcloud')
  await see('[data-command=google][aria-selected=true]')
  await key('Enter', 'Enter', 13)
  await w.until('window.planaria.sessions.list().then(s=>s.length===1&&s[0].panel?.check==="google"&&s[0].exitCode===0)')
  await w.until(query('.terminal-panel .xterm-rows') + '.innerText.includes("511.2.3")')
  await key('`', 'Backquote', 192, 2)
  await w.until('!document.querySelector(".terminal-panel")')
  pass('Search for gcloud and run exactly one fixed version check in the terminal')

  await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].setSize(840,580)')
  await w.until('innerWidth<=850')
  await w.js("window.planaria.theme.set('light')")
  await key('/', 'Slash', 191, mac ? 4 : 2)
  await see('.command-menu[data-section=keys]')
  await see('[data-command=terminal] kbd')
  await sizing()
  await w.shot('shortcuts')
  await escape()
  pass('Keep keyboard references and controls in view at the smallest desktop size')

  await invoke('sidebar')
  await see('.app.collapsed .rail [data-action=command-menu]')
  await click('.rail [data-action=command-menu]')
  await click('button[data-section=View]')
  await click('[data-command=filter]')
  await w.until('document.activeElement===' + query('.tree .search input'))
  await invoke('updates')
  await see('.updates[open]')
  await checkEnabled('newTerminal', false)
  await shortcut()
  assert.equal(await w.js('document.querySelectorAll("dialog[open]").length'), 1)
  await invoke('close')
  await w.until('!document.querySelector("dialog[open]")', 'native Close targets only the open dialog')
  await oneWindow()
  await invoke('updates')
  await see('.updates[open]')
  await key('w', 'KeyW', 87, mac ? 4 : 2)
  await w.until('!document.querySelector("dialog[open]")', 'keyboard Close targets only the open dialog')
  await oneWindow()
  pass('Restore a hidden sidebar, focus search and prevent shortcuts behind another dialog')

  await invoke('create')
  await w.type('#product-brief', 'Keep these edits')
  await key('Escape', 'Escape', 27)
  await see('.new-product [data-action=discard]')
  await key('Escape', 'Escape', 27)
  await w.until('!document.querySelector(".new-product [data-action=discard]")')
  assert.equal(await w.js(query('.new-product[open] #product-brief') + '.value'), 'Keep these edits')
  await click('.new-product [data-window=close]')
  await click('.new-product [data-action=discard]')

  await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].setSize(1280,820)')
  await w.js("window.planaria.theme.set('dark')")
  await w.type('.profiles input', 'Quiet Coast')
  await click('.profiles button.primary')
  w = await app.profileWindow()
  await emulateTransparency('no-preference')
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await see('.profile-start [data-action=inspect-local]:enabled')
  await see('[data-action=all-profiles]')
  await w.until('document.querySelectorAll("[data-local-service] [data-service-icon]").length===5')
  await w.shot('profile-icons')
  await checkEnabled('aiBrowser', true)
  await checkEnabled('enroll', true)
  await invoke('enroll')
  await see('.enrollment[open][data-mode=practice]')
  await click('.enrollment header [data-window=close]')
  await checkEnabled('connections', true)
  await checkEnabled('resources', false)
  await invoke('workspace')
  await see('.desk-service [data-service-icon]')
  await w.shot('workbench')
  assert.equal(await w.js('window.planaria.sessions.list().then(s=>s.length)'), 0)
  assert.equal(await local.js('window.planaria.sessions.list().then(s=>s.length)'), 1)
  await oneWindow()
  pass('Route the native menu to the visible named profile without touching the Local terminal')

  await invoke('settings')
  await see('dialog.setup[open]')
  await checkEnabled('commands', false)
  await click('dialog.setup header [data-window=close]')
  await invoke('preferences')
  await see(cardSlider)
  await w.js(query(cardSlider) + '.focus()')
  await key('ArrowLeft', 'ArrowLeft', 37)
  await local.until(amount('card', 21))
  await click('[data-action=reset-transparency]')
  await local.until(amount('card', 22))
  await w.choose(prefs, 'system')
  await local.until('document.documentElement.lang==="en" && document.querySelector("#language").value==="system"')
  await w.choose(prefs, language)
  await local.until('document.documentElement.lang===' + JSON.stringify(language))
  await escape()
  await invoke('checks')
  await see('[data-local-service=gcp]')
  // The Local page remains mounted behind the profile, so its existing
  // switch button cannot prove the native menu already belongs to Local.
  const profileClosed = new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('Profile view stayed open after All profiles')), 5000)
    w.session.socket.addEventListener('close', () => { clearTimeout(timer); done() }, { once: true })
  })
  await invoke('profiles')
  await profileClosed
  w = local
  await see('[data-action=switch-profile]')
  await checkEnabled('aiBrowser', false)
  await checkEnabled('connections', false)
  await checkEnabled('settings', false)
  pass('Update native command availability on modal close and return from a profile')

  const other = language === 'en' ? 'zh-CN' : 'en'
  await w.choose('#language', other)
  await w.until('document.documentElement.lang===' + JSON.stringify(other))
  assert.equal(await app.main.evaluate(item('commands') + '.label'), labels[other][1])
  await invoke('commands')
  await see(enabledMenu)
  assert.equal(await w.js(query('.command-menu') + '.ariaLabel'), labels[other][1])
  await escape()
  await oneWindow()
  assert.deepEqual(await app.asked(), [])
  pass('Change the native and in-app menu language live without opening another window')
} catch (e) {
  await w?.shot('failed-menu').catch(() => {})
  throw e
} finally { await app.close() }

// The packaged renderer, IPC, profile picker, PTY sign-in and status process
// run normally. Chrome's directory and the CLI identity are test fixtures.
// Decline the usage prompt. No real extension, account or model is contacted.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'
import { listingId, registration } from './browser-extension-fixture.mjs'

const [, , folder, language = 'zh-CN', executable] = process.argv
const mac = process.platform === 'darwin'
const titles = { 'zh-CN': 'AI 与浏览器', 'zh-TW': 'AI 與瀏覽器', en: 'AI & browser' }
const shots = resolve(folder || mkdtempSync(join(tmpdir(), 'planaria-browser-shots-')))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-browser-walk-')))
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const bin = join(home, 'bin')
const data = join(home, 'app-data')
const chrome = mac ? join(home, 'Library', 'Application Support', 'Google', 'Chrome') : join(home, '.config', 'google-chrome')
for (const dir of [bin, data, ...['Default', 'Profile 2', 'Profile 3'].map(n => join(chrome, n))]) mkdirSync(dir, { recursive: true })
const catalog = {
  Default: { name: 'Sunrise', user_name: 'sun@example.invalid' },
  'Profile 2': { name: 'Moonlight', user_name: 'moon@example.invalid' },
  'Profile 3': { name: 'Hills', user_name: '' }
}
const publish = () => writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: catalog } }))
publish()
// Having it installed in a different Chrome profile must not authorize Default.
registration(home, 'Profile 2')
writeFileSync(join(data, 'language.json'), JSON.stringify({ setting: language }))
const flag = join(home, 'unexpected-command')
writeFileSync(join(bin, 'claude'), '#!' + process.execPath + '\n' + `
const { existsSync, writeFileSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const { HOME, CLAUDE_CONFIG_DIR: config, PLANARIA_CHROME_PROFILE: chrome } = process.env
const action = process.argv.slice(2).join(' ')
if (action === '--version') { console.log('2.1.300 (Claude Code)'); process.exit() }
if (!config || config !== join(HOME, '.claude') || !HOME.startsWith(${JSON.stringify(join(data, 'profiles'))} + '/')) process.exit(20)
const path = join(config, 'test-owner')
if (action === 'auth login' && ['Default', 'Profile 2'].includes(chrome)) {
  const owner = chrome === 'Default' ? 'sun' : 'moon', settings = join(config, '.claude.json') // Claude Code keeps the account name here.
  writeFileSync(path, owner)
  writeFileSync(settings, JSON.stringify({ ...(existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')) : {}), oauthAccount: { emailAddress: owner + '-cli@example.invalid' } }))
  console.log('Test login complete')
} else if (action === 'auth status --json') {
  const name = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const org = existsSync(join(config, 'test-org')) ? 'hills' : name
  console.log(JSON.stringify({ loggedIn: !!name, authMethod: 'claude.ai', configDirectory: config,
    email: name + '-cli@example.invalid', orgName: org + ' studio', orgId: 'org-' + org }))
  process.exitCode = name ? 0 : 1
} else if (process.argv.includes('--no-chrome') && !process.argv.includes('--chrome')) { console.log('ordinary session'); setInterval(() => {}, 1000) // A normal session of the owner.
} else { writeFileSync(${JSON.stringify(flag)}, 'blocked'); process.exit(21) }
`, { mode: 0o700 })
const passwordStore = process.env.PLANARIA_PASSWORD_STORE
const keepSandbox = process.env.PLANARIA_KEEP_SANDBOX
for (const key of Object.keys(process.env)) {
  if (/^(?:GH_|GITHUB_|GIT_|GOOGLE_|CLOUDSDK_|PLANARIA_|CLAUDE_|CODEX_|CLOUDFLARE_|AWS_|OPENAI_|ANTHROPIC_|SSH_|XDG_CONFIG_|BASH_ENV|ZDOTDIR|HISTFILE|.*(?:TOKEN|PASSWORD|SECRET|API_KEY))/.test(key))
    delete process.env[key]
}
const app = await launch({
  command: executable ? resolve(executable) : createRequire(import.meta.url)('electron'),
  args: [...(process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) && !keepSandbox ? ['--no-sandbox'] : []),
    ...(passwordStore ? ['--password-store=' + passwordStore] : []), ...(executable ? [] : ['.'])],
  home, shots, answer: 'decline', env: { PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: join(home, '.config'),
    SHELL: mac ? '/bin/zsh' : '/bin/bash', ZDOTDIR: home, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' }
})
const electron = 'process.getBuiltinModule("module").createRequire(' + JSON.stringify(resolve('package.json')) + ')("electron")'
const windowHandle = electron + '.BrowserWindow.getAllWindows()[0]'
// Capture fixed browser targets in this temporary QA process. Never launch the
// user's installed Chrome or load the network store from a UI regression test.
function interceptChrome(home) {
  // The hidden-window flag is Mac-only. Authenticate the disposable test
  // environment itself on both macOS and Linux before intercepting a launch.
  const path = process.getBuiltinModule('path')
  if (process.env.HOME !== home || process.getBuiltinModule('os').homedir() !== home ||
      !/^planaria-browser-walk-[a-zA-Z0-9]{6}$/.test(path.basename(home)) ||
      !process.argv.includes('--user-data-dir=' + path.join(home, 'app-data'))) throw Error('Test environment required')
  const cp = process.getBuiltinModule('child_process')
  const original = cp.spawn
  globalThis.chromeRequests = []
  cp.spawn = function (file, args) {
    if (!file.endsWith('/Google Chrome') && !file.startsWith('google-chrome')) return original.apply(this, arguments)
    globalThis.chromeRequests.push(args)
    const child = new (process.getBuiltinModule('events').EventEmitter)()
    child.unref = () => {}
    process.nextTick(() => child.emit('spawn'))
    return child
  }
  return true
}
const pass = text => console.log('PASS  ' + text)
let w, local
const query = css => 'document.querySelector(' + JSON.stringify(css) + ')'
const see = css => w.until(query(css), css, 12)
const click = (css, closesView = false) => w.click(undefined, css, { closesView })
const action = (name, closesView = false) => click('[data-action=' + name + ']', closesView)
const profile = async () => {
  w = await app.profileWindow()
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  return w.js('window.planaria.desktop.current()')
}
const shot = async (index, name) => { w.count = index - 1; await w.shot(name) }
const login = async name => {
  await see('[data-claude=signed-out] [data-action=claude-login]:enabled')
  await action('claude-login')
  await see('.terminal-panel [data-action=terminal-hide]')
  await w.until('window.planaria.sessions.list().then(r=>r.some(s=>s.panel?.assistantLogin==="claude" && s.exitCode===0))')
  await see('[data-claude=ready][data-binding=none] p[data-tone=good]')
  await see('.browser-access [data-browser-match=none]:not([data-tone])')
  await action('terminal-hide')
  await w.see(name + '-cli@example.invalid')
}
// Only a real window match saves the account. browser-pair.mjs covers that; this walk never approves the request.
const ready = async () => {
  await see('[data-claude=ready][data-binding=none]')
  await see('[data-action=launch-claude-browser]:enabled')
}
const choose = async (name, directory) => {
  await w.type('.profiles input', name)
  await click('.profiles button.primary')
  const before = await profile()
  await action('browser-center')
  await w.see(titles[language])
  await see('[data-chrome=unlinked]')
  await see('[data-action=claude-login]:disabled')
  await action('manage-chrome', true)
  w = local
  await see('.chrome-link[open] input:enabled')
  if (directory === 'Default') {
    await shot(1, 'choose')
    await click('.chrome-link [data-window=maximize]')
    await click('.chrome-link [data-window=restore]')
    await click('.chrome-link [data-window=minimize]')
    await click('[data-restore-window=chrome-link]')
  } else await see('.chrome-link input[value=Default]:disabled')
  await click('.chrome-link input[value="' + directory + '"]')
  await action('save-chrome')
  const after = await profile()
  assert.deepEqual([after.id, after.name, after.directory], [before.id, name, directory])
  await see('[data-chrome=linked]')
  return after
}
try {
  local = w = await app.attach()
  if (process.platform !== 'linux') await app.main.evaluate(windowHandle + '.hide()') // A hidden window never paints on Linux.
  assert.ok(await app.main.evaluate('(' + interceptChrome.toString() + ')(' + JSON.stringify(home) + ')'))
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await see('.profiles input')
  const available = await w.js('window.planaria.profiles.list().then(r=>r.map(p=>p.directory))')
  assert.deepEqual(available, Object.keys(catalog))
  const a = await choose('Day studio', 'Default')
  await see('[data-action=launch-claude-browser]:disabled')
  assert.equal(await w.js('window.planaria.sessions.list().then(r=>r.length)'), 0)
  pass('Link an existing profile in the selector with standard window controls and preserve its ID')
  await login('sun')
  await see('[data-claude-extension=missing] [data-action=claude-extension]:enabled')
  await see('[data-action=launch-claude-browser]:disabled')
  await shot(7, 'missing')
  pass('Sign in through a profile PTY and refresh the CLI identity automatically after exit')
  await action('claude-extension')
  await see('[data-action=refresh-browser]:enabled')
  const args = ['--profile-directory=Default', '--user-data-dir=' + chrome, '--new-window']
  const store = [...args, 'https://chromewebstore.google.com/detail/claude/' + listingId]
  assert.deepEqual(await app.main.evaluate('globalThis.chromeRequests'), [store])
  registration(home, 'Default', 'outdated')
  await w.js('window.dispatchEvent(new Event("focus"))')
  await see('[data-claude-extension=outdated]')
  await see('[data-action=launch-claude-browser]:disabled')
  await shot(9, 'outdated')
  assert.deepEqual(await app.asked(), [])
  pass('Ignore another profile’s extension, open the correct listing and detect an outdated install on return')
  registration(home, 'Default')
  await action('refresh-browser')
  await see('[data-claude-extension=installed]')
  await shot(2, 'account')
  await ready()
  assert.deepEqual(await app.asked(), [])
  await shot(3, 'confirmed')
  registration(home, 'Default', 'disabled')
  await action('launch-claude-browser')
  await see('[data-claude-extension=disabled]')
  await see('[data-action=launch-claude-browser]:disabled')
  assert.equal(existsSync(flag), false)
  assert.deepEqual(await app.asked(), [])
  await shot(8, 'disabled')
  await action('claude-extension')
  await see('[data-action=refresh-browser]:enabled')
  assert.deepEqual(await app.main.evaluate('globalThis.chromeRequests'), [store, [...args, 'chrome://extensions/?id=' + listingId]])
  registration(home, 'Default')
  await w.js('window.dispatchEvent(new Event("focus"))')
  await see('[data-claude-extension=installed]')
  pass('Reject a disabled extension before any usage prompt, then recheck settings on return')
  await action('launch-claude-browser')
  await see('[data-action=launch-claude-browser]:enabled')
  const asked = await app.asked()
  assert.equal(asked.length, 1)
  assert.ok(asked[0].includes('Day studio') && asked[0].includes('Default'))
  assert.equal(await w.js('window.planaria.sessions.list().then(r=>r.some(s=>s.chromeCheck))'), false)
  assert.equal(existsSync(flag), false)
  await see('[data-binding=none]')
  // The same from an ordinary session: it says that it restarts, and a no leaves it running.
  const ordinary = await w.js('window.planaria.sessions.start("profile","claude").then(s=>s.id)')
  await w.until('[...document.querySelectorAll(".tab-strip .tab")].some(b=>b.innerText.endsWith("· claude"))', 'the tab of the session', 12)
  await w.js('[...document.querySelectorAll(".tab-strip .tab")].find(b=>b.innerText.endsWith("· claude")).click()')
  await see('[data-action=use-chrome]:enabled')
  await shot(10, 'use-chrome')
  await action('use-chrome')
  for (let i = 0; i < 40 && (await app.asked()).length < 2; i++) await new Promise(done => setTimeout(done, 250))
  const again = await app.asked()
  assert.equal(again.length, 2)
  assert.ok(again[1].length > asked[0].length && again[1].includes('Day studio'))
  await see('[data-action=use-chrome]:enabled')
  assert.equal(await w.js('window.planaria.sessions.list().then(r=>r.find(s=>s.id===' + JSON.stringify(ordinary) + ').endedAt ?? "running")'), 'running')
  assert.equal(existsSync(flag), false)
  await w.js('window.planaria.sessions.stop(' + JSON.stringify(ordinary) + ')')
  await action('browser-center')
  await see('[data-claude-extension=installed]')
  pass('Cancelling the usage prompt makes no request, creates no session and saves no account')
  await action('managed-mode')
  await see('[data-action=managed-workspace]')
  await shot(4, 'managed')
  await action('managed-workspace')
  await see('.desk-service')
  pass('Keep the managed account workspace available independently of the official extension')
  await action('all-profiles', true)
  w = local
  const b = await choose('Night studio', 'Profile 2')
  assert.notEqual(a.id, b.id)
  await login('moon')
  await ready()
  await w.until('!document.body.innerText.includes("sun-cli@example.invalid")')
  pass('Leave the occupied profile disabled and bind an independent second account')
  await click('[data-profile-slot="0"]', true)
  assert.equal((await profile()).id, a.id)
  await see('[data-action=browser-center]')
  const menu = electron + '.Menu.getApplicationMenu().getMenuItemById("planaria-aiBrowser")'
  assert.equal(await app.main.evaluate(menu + '.enabled'), true)
  await app.main.evaluate(menu + '.click()')
  await ready()
  await w.see('sun-cli@example.invalid')
  assert.equal(await w.js('document.body.innerText.includes("moon-cli@example.invalid")'), false)
  pass('Restore the first identity on switching back')
  const site = id => '.prepare [data-site=' + id + ']'
  await see('.prepare[data-ready="0"][data-needed="7"]')
  const opened = (await app.main.evaluate('globalThis.chromeRequests')).length
  await click(site('google') + ' [data-do=confirm]')
  await see(site('google') + '[data-web=confirmed][data-ready=true]')
  await click(site('claude') + ' [data-do=skip]')
  await see('.prepare[data-ready="1"][data-needed="6"]')
  await action('prepare-open')
  await see(site('cloudflare') + '[data-web=opened][data-ready=false]')
  const pages = (await app.main.evaluate('globalThis.chromeRequests')).slice(opened)
  assert.equal(pages.length, 5)
  for (const args of pages) assert.deepEqual(args.slice(0, 2), ['--profile-directory=Default', '--user-data-dir=' + chrome])
  await click(site('github') + ' [data-do=confirm]')
  await see(site('github') + '[data-web=confirmed][data-grant=none][data-ready=false]')
  await w.js('document.querySelector(".prepare").scrollIntoView()')
  await shot(11, 'prepare')
  // The commands of this profile: its own Claude account, and an author that is saved in this profile only.
  await see('.cli-accounts [data-cli=claude][data-signed=true][data-shared="0"]')
  await see('.cli-accounts [data-cli=git][data-signed=false]')
  await click('.cli-accounts [data-do=git-edit]')
  await w.type('.cli-accounts [name=git-name]', 'Sun studio')
  await w.type('.cli-accounts [name=git-email]', 'sun@example.invalid')
  await click('.cli-accounts [data-do=git-save]')
  await see('.cli-accounts [data-cli=git][data-signed=true]')
  await w.js('document.querySelector(".cli-accounts").scrollIntoView()')
  await shot(12, 'cli-accounts')
  await click(site('github') + ' [data-do=allow]')
  await see('dialog.infrastructure[open]')
  await click('dialog.infrastructure[open] [data-window=close]')
  pass('Prepare one profile: open the missing sign-ins in its own Chrome and keep tool permission apart')
  await action('profile-links')
  await see('.profile-links[open] [data-link-group="0"][data-current] [data-link=window][data-state=linked]')
  await see('.profile-links [data-link-group="1"] [data-link=chrome][data-state=linked]')
  assert.equal(await w.js('/@|Profile 2/.test(document.querySelector(".profile-links").innerText)'), false)
  await see('[data-action=follow-chrome]:enabled:not(:checked)')
  await shot(10, 'links')
  const before = (await app.main.evaluate('globalThis.chromeRequests')).length
  await action('follow-chrome')
  await see('[data-action=follow-chrome]:checked')
  await click('[data-link-group="1"] [data-action=switch-link]', true)
  assert.equal((await profile()).id, b.id)
  let followed = []
  for (let n = 0; n < 40 && !followed.length; n++) {
    followed = (await app.main.evaluate('globalThis.chromeRequests')).slice(before)
    if (!followed.length) await new Promise(done => setTimeout(done, 100))
  }
  assert.equal(followed.length, 1)
  assert.deepEqual(followed[0].slice(0, -1), ['--profile-directory=Profile 2', '--user-data-dir=' + chrome])
  assert.match(followed[0].at(-1), /^http:\/\/127\.0\.0\.1:\d+\/planaria-window\/[a-f0-9]{32}$/)
  await see('[data-action=profile-links]')
  await action('profile-links')
  await see('.profile-links [data-link-group="1"][data-current]')
  await action('follow-chrome')
  await see('[data-action=follow-chrome]:not(:checked)')
  await click('[data-link-group="0"] [data-action=switch-link]', true)
  assert.equal((await profile()).id, a.id)
  await action('browser-center')
  await ready()
  pass('Switch the window from the linked-window list and bring only that profile’s Chrome along')
  writeFileSync(join(data, 'profiles', a.id, 'home', '.claude', 'test-org'), 'changed')
  await action('refresh-browser')
  await w.see('hills studio')
  await see('[data-binding=none]')
  await shot(5, 'organization')
  pass('Show the new organization when the CLI account changes')
  catalog.Default.user_name = 'changed@example.invalid'
  publish()
  await action('refresh-browser')
  await see('[data-chrome=unavailable]')
  await see('[data-action=launch-claude-browser]:disabled')
  await app.main.evaluate(windowHandle + '.setSize(840,580)')
  await w.until('innerWidth<=850')
  await w.js("window.planaria.theme.set('light')")
  await w.until('[...document.querySelectorAll(".browser-center,.browser-page,.browser-row,.browser-access,.browser-buttons")].every(n=>n.clientWidth > 0 && n.scrollWidth <= n.clientWidth + 1)')
  await shot(6, 'unavailable')
  assert.equal(existsSync(flag), false)
  assert.equal(await app.main.evaluate(electron + '.BrowserWindow.getAllWindows().length'), 1)
  const registry = readFileSync(join(data, 'profiles.json'), 'utf8')
  assert.ok(!registry.includes('-cli@') && !registry.includes('org-sun') && !registry.includes('org-moon'))
  pass('Detect a changed Chrome owner at minimum window width and keep CLI identity out of the registry')
} catch (error) {
  await w?.shot('error').catch(() => {})
  throw error
} finally { await app.close() }

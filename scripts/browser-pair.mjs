// Optional Mac integration exercise for a local candidate. The packaged app and
// PTYs are real. Two synthetic accounts and an MV3 fixture exercise routing
// without a model or the owner's Chrome data. Never counts as live acceptance.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { launch } from './drive-app.mjs'
import { registration } from './browser-extension-fixture.mjs'
import { packageFolder, hashFile } from './release-policy.mjs'

const [, , candidate, cft = '/Applications/Google Chrome for Testing.app'] = process.argv
if (process.platform !== 'darwin' || !candidate || packageFolder(candidate) === 'dist')
  throw Error('On a Mac, supply the named build folder and the Chrome for Testing app path.')
const testChrome = realpathSync(cft)
const binary = join(testChrome, 'Contents/MacOS/Google Chrome for Testing')
assert.ok(testChrome.endsWith('/Google Chrome for Testing.app') && existsSync(binary))
const meta = JSON.parse(readFileSync(join(candidate, 'mac-package.json'), 'utf8'))
const contents = join(candidate, 'mac-arm64/Planaria.app/Contents')
const executable = resolve(contents, 'MacOS/Planaria')
assert.equal(hashFile(join(contents, 'Resources/app.asar')), meta.appSha256)
const shots = mkdtempSync(join(candidate, 'browser-pair-'))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-pair-')))
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const bin = join(home, 'bin')
const data = join(home, 'app-data')
// Only the picker sees synthetic vendor registration metadata. Chrome for
// Testing has its own data root and loads only the local MV3 test extension.
const picker = join(home, 'Library/Application Support/Google/Chrome')
const root = join(home, 'Chrome Test')
const bundle = join(home, 'test-extension')
const profiles = ['Default', 'Profile 2'].map((directory, i) => ({ id: randomUUID(), name: i === 0 ? 'Day studio' : 'Night studio', directory }))
for (const dir of [bin, data, bundle, ...profiles.flatMap(p => [join(picker, p.directory), join(root, p.directory)])]) mkdirSync(dir, { recursive: true, mode: 0o700 })
const write = (path, value) => writeFileSync(path, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
write(join(data, 'profiles.json'), profiles)
write(join(data, 'language.json'), { setting: 'zh-CN' })
for (const dir of [picker, root]) write(join(dir, 'Local State'), { profile: {
  info_cache: Object.fromEntries(profiles.map(p => [p.directory, { name: p.name, user_name: '' }]))
} })
for (const p of profiles) {
  write(join(root, p.directory, 'Preferences'), {})
  registration(home, p.directory)
}

// Report one fictional account per home. Hand off just the address from the
// fixed startup prompt. No credentials, shell arguments or transcripts are saved.
function fixtureCLI(data, profiles) {
  const { existsSync, writeFileSync } = require('node:fs')
  const { join } = require('node:path')
  const { PLANARIA_PROFILE_ID: id, CLAUDE_CONFIG_DIR: config, PLANARIA_CHROME_PROFILE: chrome } = process.env
  const args = process.argv.slice(2)
  if (args.join(' ') === '--version') { console.log('2.1.300 (Claude Code)'); return }
  const index = profiles.findIndex(p => p.id === id && p.directory === chrome)
  if (index < 0 || config !== join(data, 'profiles', id, 'home', '.claude')) process.exit(20)
  if (args.join(' ') === 'auth status --json') {
    const name = index === 0 ? 'sun' : 'moon'
    const org = existsSync(join(config, 'test-switch')) ? 'alternate' : name
    console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', configDirectory: config,
      email: name + '-cli@example.invalid', orgName: org + ' studio', orgId: 'org-' + org }))
    return
  }
  const at = args.indexOf('--chrome')
  if (at < 0 || at !== args.length - 3 || args[at + 1] !== '--' || args.includes('--no-chrome') || process.env.PLANARIA_BROWSER_RESTRICTED !== '1') process.exit(21)
  const url = args[at + 2].split(' ').find(w => w.startsWith('http://127.0.0.1:'))
  if (!url || args[at + 2].includes('@')) process.exit(22)
  writeFileSync(join(config, 'test-prompt'), url, { flag: 'wx', mode: 0o600 })
  console.log('Planaria test CLI / local extension fixture')
  setInterval(() => {}, 5000)
}
symlinkSync(process.execPath, join(bin, 'node'))
writeFileSync(join(bin, 'claude'), '#!/usr/bin/env node\n(' + fixtureCLI.toString() + ')(...' +
  JSON.stringify([data, profiles]) + ')\n', { mode: 0o700, flag: 'wx' })

// Separate extension installations navigate normal tabs, preserving the real
// browser cookie jar. One case intentionally sends B's URL to A.
function background() {
  chrome.runtime.onMessage.addListener((url, sender, reply) => {
    if (!sender.tab || !/^http:\/\/127\.0\.0\.1:\d+\/planaria\/[a-f0-9]{48}\/check$/.test(url)) return
    chrome.tabs.create({ url, active: false }).then(() => reply(true))
    return true
  })
}
async function fixtureTab() {
  if (!/^\/probe[AB]$/.test(location.pathname)) return
  if (!(await chrome.storage.local.get('label')).label) await chrome.storage.local.set({ label: location.pathname.at(-1) })
  const { label } = await chrome.storage.local.get('label')
  for (let n = 0; n < 900; n++) {
    try {
      const url = await fetch('/step/' + label, { cache: 'no-store' }).then(r => r.text())
      if (url) await chrome.runtime.sendMessage(url)
    } catch { return }
    await new Promise(done => setTimeout(done, 140))
  }
}
write(join(bundle, 'manifest.json'), { manifest_version: 3, name: 'Planaria local routing fixture', version: '1.0',
  permissions: ['storage'], host_permissions: ['http://127.0.0.1/*'], background: { service_worker: 'bg.js' },
  content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['probe.js'], run_at: 'document_idle' }] })
writeFileSync(join(bundle, 'bg.js'), '(' + background.toString() + ')()')
writeFileSync(join(bundle, 'probe.js'), '(' + fixtureTab.toString() + ')()')
const queue = { A: [], B: [] }
const started = new Set()
const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(404).end()
  if (/^\/probe[AB]$/.test(req.url)) return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Planaria local test</title>')
  if (/^\/step\/[AB]$/.test(req.url)) {
    const name = req.url.at(-1)
    started.add(name)
    return res.end(queue[name].shift() ?? '')
  }
  res.writeHead(404).end()
})
const flags = ['--start-minimized', '--disable-background-timer-throttling', '--load-extension=' + bundle,
  '--disable-extensions-except=' + bundle, '--no-first-run', '--disable-default-apps', '--no-default-browser-check',
  '--use-mock-keychain', '--disable-sync', '--disable-background-networking', '--disable-component-update',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
function testPID() {
  try {
    const pid = Number(readlinkSync(join(root, 'SingletonLock')).split('-').at(-1))
    if (!Number.isInteger(pid) || pid <= 1) return
    const command = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (command.startsWith(binary + ' ') && command.includes('--user-data-dir=' + root + ' ') &&
        command.includes('--load-extension=' + bundle + ' ')) return pid
  } catch { /* Only signal the running test process when all checks match. */ }
}

// In this disposable, hidden Electron process only, redirect the normal Chrome
// executable to a background test browser. Validate the original launch args.
function useTestChrome(home, root, testChrome, flags, picker) {
  if (!process.argv.includes('--planaria-background-qa') || process.env.HOME !== home) throw Error('Test environment required')
  const cp = process.getBuiltinModule('child_process')
  const start = cp.spawn
  globalThis.checkLaunches = []
  cp.spawn = function (file, args, options) {
    if (!file.endsWith('/Google Chrome')) return start.apply(this, arguments)
    if (args.length !== 4 || !['--profile-directory=Default', '--profile-directory=Profile 2'].includes(args[0]) ||
        args[1] !== '--user-data-dir=' + picker || args[2] !== '--new-window' ||
        !/^http:\/\/127\.0\.0\.1:\d+\/planaria\/[a-f0-9]{48}\/open\/[a-f0-9]{48}$/.test(args[3])) throw Error('Unexpected browser launch')
    globalThis.checkLaunches.push(args[0].split('=')[1])
    return start('/usr/bin/open', ['-n', '-g', '-j', '-a', testChrome, '--args', ...flags,
      args[0], '--user-data-dir=' + root, args[2], args[3]], options)
  }
  return true
}

for (const name of Object.keys(process.env)) {
  if (!['PATH', 'USER', 'LOGNAME', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ'].includes(name)) delete process.env[name]
}
const electron = 'process.getBuiltinModule("module").createRequire(' + JSON.stringify(resolve('package.json')) + ')("electron")'
let app, w, pid
const outcomes = []
const see = selector => w.until('document.querySelector(' + JSON.stringify(selector) + ')', selector, 16)
const click = (selector, closesView = false) => w.click(undefined, selector, { closesView })
const action = name => click('[data-action=' + name + ']')
let frame = 0
const shot = async name => {
  w.count = frame++
  await w.shot(name)
}
async function select(index, initial = false) {
  await click('[data-profile-slot="' + index + '"]', !initial)
  w = await app.profileWindow()
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  assert.equal(await w.js('window.planaria.desktop.current().then(x=>x.id)'), profiles[index].id)
  await action('browser-center')
  await see('[data-chrome=linked]')
  await see('[data-claude=ready]')
  await see('[data-claude-extension=installed]')
}
async function check(index, route, expected, label) {
  await see('[data-action=launch-claude-browser]:enabled')
  await action('launch-claude-browser')
  await see('.session-actions [data-chrome-check=waiting]')
  const path = join(data, 'profiles', profiles[index].id, 'home', '.claude', 'test-prompt')
  for (let n = 0; n < 80 && !existsSync(path); n++) await pause(100)
  const url = readFileSync(path, 'utf8')
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/planaria\/[a-f0-9]{48}\/check$/)
  unlinkSync(path)
  if (expected === 'changed') write(join(data, 'profiles', profiles[index].id, 'home', '.claude', 'test-switch'), true)
  queue[route].push(url)
  await see('.session-actions [data-chrome-check=' + expected + ']')
  const status = expected === 'matched' ? 'running' : 'stopped'
  await w.until('window.planaria.sessions.list().then(s=>s.some(x=>x.chromeCheck==="' + expected + '" && x.status==="' + status + '"))')
  assert.equal(testPID(), pid)
  await shot(label)
  outcomes.push({ owner: profiles[index].name, route, outcome: expected })
  console.log('PASS  ' + label)
}
async function stopCurrent() {
  await w.js('window.planaria.sessions.list().then(list=>Promise.all(list.filter(s=>s.chromeCheck&&!s.endedAt).map(s=>window.planaria.sessions.stop(s.id))))')
  await w.until('window.planaria.sessions.list().then(s=>s.every(x=>!!x.endedAt))')
}

try {
  await new Promise((done, fail) => { server.on('error', fail); server.listen(0, '127.0.0.1', done) })
  const target = 'http://127.0.0.1:' + server.address().port
  app = await launch({ command: executable, home, shots, answer: 'approve',
    env: { PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: join(home, '.config'), SHELL: '/bin/zsh', ZDOTDIR: home } })
  w = await app.attach()
  await see('.profiles input')
  assert.equal(await app.main.evaluate('process.getBuiltinModule("os").homedir()'), home)
  assert.equal(await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].isVisible()'), false)
  assert.ok(await app.main.evaluate('(' + useTestChrome.toString() + ')(...' + JSON.stringify([home, root, testChrome, flags, picker]) + ')'))
  for (const [i, profile] of profiles.entries()) {
    spawn('/usr/bin/open', ['-n', '-g', '-j', '-a', testChrome, '--args', ...flags, '--profile-directory=' + profile.directory,
      '--user-data-dir=' + root, '--new-window', target + '/probe' + 'AB'[i]], { stdio: 'ignore' })
    for (let n = 0; n < 90 && !started.has('AB'[i]); n++) await pause(125)
    assert(started.has('AB'[i]), 'Missing extension profile')
  }
  pid = testPID()
  assert(pid, 'Test browser could not be identified')
  await select(0, true)
  await check(0, 'A', 'matched', 'first-matched')
  await select(1)
  await check(1, 'B', 'matched', 'second-matched')
  await select(0)
  await see('.browser-access [data-chrome-check=matched]')
  await see('.browser-access .primary.push')
  await shot('running-in-first')
  await click('.browser-access .primary.push')
  await see('.session-actions [data-chrome-check=matched]')
  await select(1)
  await see('.browser-access [data-chrome-check=matched]')
  console.log('PASS  Independent running sessions')
  // Jump straight from one profile's window to the running session of the other.
  await action('profile-links')
  for (const slot of [0, 1]) await see('[data-link-group="' + slot + '"] [data-link=program][data-state=linked]')
  await shot('linked-windows')
  await click('[data-link-group="0"] [data-link=program] [data-action=open-link]', true)
  w = await app.profileWindow()
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  assert.equal(await w.js('window.planaria.desktop.current().then(x=>x.id)'), profiles[0].id)
  await see('.session-actions [data-chrome-check=matched]')
  await select(1)
  console.log('PASS  Jump to a running session of another profile')
  await stopCurrent()
  await see('[data-action=launch-claude-browser]:enabled')
  await check(1, 'A', 'different', 'mismatched-blocked')
  await select(0)
  await see('.browser-access [data-chrome-check=matched]')
  await w.until('window.planaria.sessions.list().then(s=>s.filter(x=>x.chromeCheck==="matched"&&!x.endedAt).length===1)')
  await stopCurrent()
  await see('[data-action=launch-claude-browser]:enabled')
  await check(0, 'A', 'changed', 'organization-switched-during-startup')
  await action('session-browser')
  await see('[data-binding=different]')
  await see('[data-action=launch-claude-browser][data-replace]:enabled')
  const launches = await app.main.evaluate('globalThis.checkLaunches')
  assert.deepEqual(launches, ['Default', 'Profile 2', 'Profile 2', 'Default'])
  assert.equal((await app.asked()).length, 4)
  assert.equal(await app.main.evaluate(electron + '.app.getVersion()'), meta.version)
  write(join(shots, 'results.json'), { version: meta.version, appSha256: meta.appSha256,
    realPackagedApp: true, realPty: true, realChromeForTesting: true, temporaryProfiles: 2, syntheticClaudeCLI: true,
    syntheticRegistration: true, syntheticExtension: true, officialExtension: false, realIdentities: 0, modelCalls: 0,
    bothRanConcurrently: true, firstUnaffected: true, launches, outcomes })
  console.log('PASS  A unaffected when B stopped · simulated accounts only · ' + shots)
} finally {
  const owned = testPID()
  if (owned && (!pid || pid === owned)) {
    process.kill(owned, 'SIGTERM')
    for (let n = 0; n < 50 && testPID(); n++) await pause(80)
  }
  server.closeAllConnections()
  server.close()
  await app?.close()
}

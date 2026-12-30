// Isolate all versions, installers and network responses. Real packaged renderer, IPC, PTY and process exits.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'

const [, , folder, language = 'zh-CN', binary] = process.argv
const titles = { 'zh-CN': '更新中心', 'zh-TW': '更新中心', en: 'Update center' }
const shots = resolve(folder || mkdtempSync(join(tmpdir(), 'planaria-update-shots-')))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-update-test-')))
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const bin = join(home, 'bin')
const put = (path, data, mode = 0o600) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data, { mode })
}
const executable = (name, body) => put(join(bin, name), '#!/bin/sh\nset -eu\n' + body + '\n', 0o700)
const version = join(home, 'claude-version')
put(version, '1.0.0')
put(join(home, 'app-data/language.json'), JSON.stringify({ setting: language }))
put(join(home, 'android/platform-tools/source.properties'), 'Pkg.Revision = 33.0.1\n')
put(join(home, 'android/cmdline-tools/latest/source.properties'), 'Pkg.Revision = 18.0\n')
put(join(home, 'android/cmdline-tools/latest/bin/sdkmanager'), '#!/bin/sh\nexit 9\n', 0o700)
const script = join(home, 'lib/node_modules/@anthropic-ai/claude-code/cli.js')
put(script, '#!/bin/sh\ntest "$1" = --version || exit 8\ncat ' + JSON.stringify(version) + '\n', 0o700)
executable('npm', `if [ "$1" = --version ]; then echo 9.0.0; exit; fi
test "$*" = "install --global --prefix=$HOME --registry=https://registry.npmjs.org/ @anthropic-ai/claude-code@2.0.0" || exit 4
test "$PWD" = ${JSON.stringify(home)} || exit 5
test -z "\${PLANARIA_PROFILE_ID-}" || exit 6
echo "Simulated CLI installation completed"
printf 2.0.0 > ${JSON.stringify(version)}`)
symlinkSync(script, join(bin, 'claude'))
const codex = join(home, 'lib/node_modules/@openai/codex/bin/codex.js')
put(codex, '#!/bin/sh\ntest "$1" = --version && echo "codex-cli 0.90.0"\n', 0o700)
symlinkSync(codex, join(bin, 'codex'))
executable('gh', 'test "$1" = --version && echo "gh version 1.0.0"')
executable('gcloud', 'test "$1" = --version && echo "Google Cloud SDK 3.0.0"')
executable('brew', 'exit 9')
executable('node', 'test "$1" = --version && echo v22.15.0')
executable('git', 'test "$1" = --version && echo "git version 2.40.0"')
for (const name of ['pnpm', 'firebase', 'wrangler', 'python3', 'az', 'aws', 'vercel', 'opencode', 'supabase',
  'java', 'glab', 'dart', 'gemini']) executable(name, 'test "$#" = 1 && echo v1.0.0')
executable('terraform', 'test "$1" = --version && echo "Terraform v1.0.0"')
const launchOptions = { command: binary ? resolve(binary) : createRequire(import.meta.url)('electron'),
  args: [...(process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) && !process.env.PLANARIA_KEEP_SANDBOX ? ['--no-sandbox'] : []),
    ...(process.env.PLANARIA_PASSWORD_STORE ? ['--password-store=' + process.env.PLANARIA_PASSWORD_STORE] : []),
    ...(binary ? [] : ['.'])], home, shots, answer: 'decline',
  env: { PATH: bin + ':/usr/bin:/bin', ANDROID_HOME: join(home, 'android'), JAVA_HOME: undefined, ZDOTDIR: home,
    XDG_CONFIG_HOME: join(home, '.config'), CLOUDSDK_CONFIG: join(home, '.config/gcloud'), GH_CONFIG_DIR: join(home, '.config/gh'),
    SHELL: process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash' } }
// The same rule as the app's own, in src/main/updates/desktop.ts.
const signature = binary && process.platform === 'darwin' ?
  spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', resolve(binary, '../../..')], { encoding: 'utf8' }).stderr : ''
const signed = /^Authority=Developer ID Application: /m.test(signature) && /^Identifier=com\.ngmob\.planaria$/m.test(signature)
const app = await launch(launchOptions)
const electron = 'process.getBuiltinModule("module").createRequire(' + JSON.stringify(resolve('package.json')) + ')("electron")'
const pass = name => console.log('PASS  ' + name)
let w
const click = action => w.click(undefined, '[data-action="' + action + '"]')
const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
const wait = selector => w.until(q(selector), selector, 20)
const finished = () => wait('[data-action=updates-refresh]:enabled')
const versionState = id => w.js(q('[data-tool=' + id + ']') + '?.dataset.state')
const installed = () => readFileSync(version, 'utf8')
try {
  w = await app.attach()
  if (process.platform !== 'linux') await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].hide()') // A hidden window never paints on Linux.
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const sha512 = createHash('sha512').update('fixture').digest('base64')
  const latest = '99.0.0'
  const asset = suffix => ({ version: latest, sha512, size: 104857600, url: 'https://downloads.planaria.dev/Planaria-' + latest + '-' + suffix })
  const linux = asset('amd64.deb'), image = asset('x86_64.AppImage')
  const release = { version: latest, url: 'https://downloads.planaria.dev/Planaria-99.0.0-arm64.dmg', update: asset('arm64.zip'),
    linux: { version: latest, url: linux.url, update: linux, also: { url: image.url, update: image } } }
  await app.main.evaluate(`(() => {
    const api = ${electron}
    globalThis.__feed = { updating: true, linux: { updating: true } }
    globalThis.__queries = []
    api.net.fetch = async (input, init) => {
      const url = String(input)
      globalThis.__queries.push([url, init?.credentials, init?.redirect])
      const json = item => new Response(JSON.stringify(item))
      if (url === 'https://planaria.dev/release.json') return json(globalThis.__feed)
      if (url.includes('/android/repository')) return new Response('<remotePackage path="platform-tools"><revision><major>36</major><minor>0</minor><micro>1</micro></revision></remotePackage>')
      if (url.includes('cloudsdk')) return json({version:'4.0.0'})
      if (url.includes('npmjs.org/')) return json({version: url.includes('codex') ? '0.91.0' : url.includes('claude-code') ? '2.0.0' : '1.0.0'})
      if (url.includes('nodejs.org/')) return json([{ version: 'v22.15.0', lts: 'Test' }])
      if (url.includes('github.com/repos/cli')) return json({tag_name:'v1.0.0'})
      return new Response('', {status:503})
    }
  })()`)
  await click('updates')
  await wait('.updates[open]')
  assert.equal(await w.js(q('.updates') + '.ariaLabel'), titles[language])
  assert.equal(await w.js(q('[data-action=updates-auto]') + '.checked'), false)
  assert.equal(await app.main.evaluate('globalThis.__queries.length'), 0)
  await click('updates-refresh')
  await finished()
  await wait('.update-planaria[data-stage=paused]')
  assert.equal(await versionState('claude'), 'available')
  assert.equal(await versionState('codex'), 'available')
  assert.equal(await versionState('gh'), 'current')
  assert.equal(await versionState('gcloud'), 'available')
  assert.equal(await versionState('android'), 'available')
  assert.equal(await versionState('managedWrangler'), 'managed')
  assert.equal(await versionState('terraform'), 'offline')
  assert.equal(installed(), '1.0.0')
  pass('Check the paused channel and each local SDK independently without starting an installer')

  await app.main.evaluate('globalThis.__feed=' + JSON.stringify(release))
  await click('updates-refresh')
  await wait('[data-action=updates-download]')
  await finished()
  assert.ok(await app.main.evaluate('globalThis.__queries.every(([url,c,r])=>c==="omit" && r==="error" && !url.includes("1.0.0"))'))
  assert.equal(installed(), '1.0.0')
  await w.shot('available')
  // Opted in, the same offer starts by itself. A copy without the publisher's signature stops there and says why.
  // A signed Mac app does try. Its updater has no network here, so the download fails and nothing becomes ready.
  if (signed) await app.main.evaluate(electron + '.session.fromPartition("electron-updater",{cache:false}).setProxy({proxyRules:"http://127.0.0.1:9"})')
  await click('updates-auto')
  await wait('.update-planaria[data-stage=' + (signed ? 'available' : 'manual') + '] .update-problem')
  await finished()
  assert.equal(await w.js('window.planaria.updates.get().then(s=>s.app.error)'), signed ? 'download' : 'signature')
  await click('updates-auto')
  await click('updates-refresh')
  await wait('[data-action=updates-download]')
  await finished()
  assert.equal(JSON.parse(readFileSync(join(home, 'app-data/updates.json'), 'utf8')).automatic, false)
  pass('Show the right platform update, and start it unasked only after opting in')

  await w.click(undefined, '[data-tool=android] [data-action=tool-review]')
  await w.see('sdkmanager --sdk_root=')
  await w.see('--install platform-tools')
  await click('updates-back')
  await w.click(undefined, '[data-filter=Installed]')
  assert.equal(await versionState('managedWrangler'), undefined)
  await w.click(undefined, '[data-filter=Updates]')
  assert.equal(await versionState('gh'), undefined)
  await w.type('.updates-filter input', 'codex')
  assert.equal(await w.js('document.querySelectorAll(".update-row[data-tool]").length'), 1)
  await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].setSize(840,580)')
  await w.until('window.innerWidth<=850')
  assert.equal(await w.js('[...document.querySelectorAll(".updates,.updates-list,.updates-filter,.update-row")].every(n=>n.scrollWidth<=n.clientWidth+1)'), true)
  await w.click(undefined, '[data-tool=codex] [data-action=tool-review]')
  await w.see('@openai/codex@0.91.0')
  await click('updates-back')
  await click('updates-close')
  await click('version')
  await wait('.updates[open]')
  await w.click(undefined, '[data-tool=claude] [data-action=tool-review]')
  await w.see('@anthropic-ai/claude-code@2.0.0')
  await w.shot('review')
  await click('updates-back')
  assert.equal(installed(), '1.0.0')
  assert.equal(await w.js('window.planaria.sessions.list().then(s=>s.length)'), 0)
  pass('Search, filter, inspect the operation, then cancel with no installation or terminal writes')

  await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].setSize(1280,820)')
  await w.click(undefined, '[data-tool=claude] [data-action=tool-review]')
  await click('tool-run')
  await wait('.terminal-panel [data-action=terminal-dismiss]')
  await w.see('Simulated CLI installation completed')
  assert.equal(installed(), '2.0.0')
  await w.until('window.planaria.updates.get().then(s=>!s.scanning && s.last?.ok && s.tools.some(row=>row.id==="claude" && row.state==="current" && row.installed==="2.0.0"))')
  assert.equal(await w.js(q('[data-action=terminal-resume]') + '===null'), true)
  assert.equal(await app.main.evaluate(electron + '.BrowserWindow.getAllWindows().length'), 1)
  await click('updates')
  await finished()
  assert.equal(await versionState('claude'), 'current')
  pass('Run the fixture upgrade in a new PTY and detect the installed version again')

  // Render synthetic progress messages only. The real controller has no download or restart pending.
  const snapshot = await w.js('window.planaria.updates.get()')
  const stage = async (stage, percent) => {
    const event = { ...snapshot, app: { ...snapshot.app, stage, percent } }
    await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].webContents.send("updates:changed",' + JSON.stringify(event) + ')')
    await wait('.update-planaria[data-stage=' + stage + ']')
  }
  await stage('downloading', 45)
  assert.equal(await w.js(q('.updates progress') + '.value'), 45)
  await wait('[data-action=updates-cancel]')
  assert.equal(await w.js(q('[data-action=updates-refresh]') + '.disabled'), true)
  await stage('ready', 100)
  await click('updates-restart')
  await wait('[data-action=updates-confirm]')
  await w.shot('restart')
  await click('updates-back')
  assert.equal(await w.js(q('[data-action=updates-confirm]') + '===null'), true)
  assert.equal(await w.js('window.planaria.updates.get().then(s=>s.app.stage)'), 'available')
  await click('updates-close')
  await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].webContents.send("updates:changed",' +
    JSON.stringify({ ...snapshot, app: { ...snapshot.app, stage: 'ready', restartAt: Date.now() + 45_000 } }) + ')')
  await wait('.update-notice [data-action=update-later]')
  await w.shot('notice')
  await click('update-later')
  await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].webContents.send("updates:changed",' + JSON.stringify(snapshot) + ')')
  await w.until('!document.querySelector(".update-notice")')
  await click('updates')
  pass('Display simulated download progress and decline restart without invoking an OS installer')

  await app.main.evaluate('globalThis.__feed={...globalThis.__feed,update:{...globalThis.__feed.update,sha512:"bad"},linux:{...globalThis.__feed.linux,update:{},also:{url:"invalid",update:{}}}}')
  await click('updates-refresh')
  await finished()
  await wait('.update-planaria[data-stage=failed]')
  assert.equal(await w.js(q('[data-action=updates-download]') + '===null'), true)
  assert.equal(await versionState('codex'), 'available')
  pass('Refuse malformed update metadata while keeping independent CLI notices visible')

  // Simulate a slow OS consent response in this disposable app. Keep the real
  // discovery, IPC and window controls. Other platforms hold the version feed.
  const sdk = join(home, 'Downloads/google-cloud-sdk')
  const marker = join(home, 'unexpected-version-launch')
  const metadata = join(sdk, 'VERSION')
  put(join(sdk, 'bin/gcloud'), '#!/bin/sh\necho unexpected > ' + JSON.stringify(marker), 0o700)
  put(metadata, '3.0.0\n')
  await app.main.evaluate(`(() => {
    const fs = process.getBuiltinModule('node:fs/promises')
    const file = ${JSON.stringify(metadata)}
    process.env.PATH = ${JSON.stringify(join(sdk, 'bin') + ':')} + process.env.PATH
    if (process.platform === 'darwin') {
      const read = fs.readFile
      fs.readFile = (path, ...args) => path !== file ? read(path, ...args) :
        new Promise(resolve => { globalThis.__releaseVersion = () => resolve(read(path, ...args)) })
    }
  })()`)
  await w.js('window.planaria.updates.check(false)')
  await finished()
  if (process.platform === 'darwin') {
    assert.equal(await versionState('gcloud'), 'unknown')
    assert.equal(await app.main.evaluate('typeof globalThis.__releaseVersion'), 'undefined')
    assert.equal(await w.js('window.planaria.updates.get().then(s=>s.tools.find(t=>t.id==="gcloud").versionHint)'), 'manual')
  } else {
    await app.main.evaluate(`(() => {
      const api = ${electron}
      const fetch = api.net.fetch
      api.net.fetch = (input, init) => !String(input).includes('cloudsdk') ? fetch(input, init) :
        new Promise(resolve => { globalThis.__releaseVersion = () => resolve(fetch(input, init)) })
    })()`)
  }
  await click('updates-refresh')
  for (let i = 0; i < 80 && !await app.main.evaluate('!!globalThis.__releaseVersion'); i++)
    await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(await app.main.evaluate('typeof globalThis.__releaseVersion'), 'function')
  const resize = action => w.click(undefined, '.updates[open] [data-window=' + action + ']')
  await resize('maximize')
  await wait('.updates[open][data-maximized=true]')
  await resize('restore')
  await resize('minimize')
  await wait('[data-restore-window=updates]')
  await w.click(undefined, '[data-restore-window=updates]')
  await wait('.updates[open]')
  assert.equal(await w.js('window.planaria.updates.get().then(s=>s.scanning)'), true)
  await resize('close')
  await w.until('!document.querySelector(".updates[open]")')
  await app.main.evaluate('globalThis.__releaseVersion()')
  await click('updates')
  await finished()
  assert.equal(await w.js('window.planaria.updates.get().then(s=>s.tools.find(t=>t.id==="gcloud").installed)'), '3.0.0')
  assert.equal(existsSync(marker), false)
  pass('A pending version check leaves the main window usable and survives minimize, restore, maximize and close')
} catch (error) {
  await w?.shot('failed-updates').catch(() => {})
  throw error
} finally { await app.close() }

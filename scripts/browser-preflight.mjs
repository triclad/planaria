// Optional, sign-in-free Mac acceptance for the negative path. Let Chrome
// create every profile file itself and use the installed native Claude CLI.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'
import { listingId } from './browser-extension-fixture.mjs'
import { hashFile, packageFolder } from './release-policy.mjs'

const [, , candidate, appPath, cli] = process.argv
if (process.platform !== 'darwin' || !candidate || packageFolder(candidate) === 'dist' || !appPath || !cli)
  throw Error('Supply the Mac build directory, Chrome for Testing app and native claude executable.')
const chrome = realpathSync(appPath)
assert.equal(basename(chrome), 'Google Chrome for Testing.app')
assert.equal(basename(cli), 'claude')
const binary = join(chrome, 'Contents/MacOS/Google Chrome for Testing')
const meta = JSON.parse(readFileSync(join(candidate, 'mac-package.json'), 'utf8'))
const contents = resolve(candidate, 'mac-arm64/Planaria.app/Contents')
assert.equal(hashFile(join(contents, 'Resources/app.asar')), meta.appSha256)
const shots = mkdtempSync(join(candidate, 'browser-preflight-'))
// Keep Chromium’s temporary Unix socket path well below the macOS path limit.
const home = realpathSync(mkdtempSync('/private/tmp/planaria-preflight-'))
const bin = join(home, 'bin')
const data = join(home, 'app-data')
const root = join(home, 'Library/Application Support/Google/Chrome')
const sandbox = join(home, 'tmp')
const id = randomUUID()
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })

let app
try {
  for (const dir of [bin, data, sandbox]) mkdirSync(dir, { mode: 0o700 })
  symlinkSync(realpathSync(cli), join(bin, 'claude'))
  for (const name of Object.keys(process.env)) {
    if (!['USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ'].includes(name)) delete process.env[name]
  }
  Object.assign(process.env, { HOME: home, USERPROFILE: home, TMPDIR: sandbox, SHELL: '/bin/zsh', ZDOTDIR: home,
    PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: join(home, '.config'), CLAUDE_CONFIG_DIR: join(home, 'cli-version'),
    DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
  const run = (file, args) => execFileSync(file, args, {
    cwd: home, timeout: 25000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
  })
  const version = (file, args) => {
    const number = run(file, args).match(/\d+\.\d+\.\d+(?:\.\d+)?/)
    assert.ok(number)
    return number[0]
  }
  const chromeVersion = version(binary, ['--version'])
  const claudeVersion = version(join(bin, 'claude'), ['--version'])
  const child = spawn(binary, ['--headless', '--user-data-dir=' + root,
    '--no-first-run', '--disable-background-networking', '--disable-sync', '--disable-component-update',
    '--disable-default-apps', '--no-default-browser-check', '--use-mock-keychain',
    '--host-resolver-rules=MAP * ~NOTFOUND', 'about:blank'], { cwd: home, stdio: 'ignore' })
  const exit = once(child, 'exit')
  try {
    for (let i = 0; i < 100 && child.exitCode === null; i++) {
      if (existsSync(join(root, 'Local State')) && existsSync(join(root, 'Default', 'Preferences'))) break
      await pause(120)
    }
  } finally {
    // Only the child started above, never a system browser or one matched by name.
    if (child.exitCode === null) child.kill('SIGTERM')
    await exit
  }
  const cache = JSON.parse(readFileSync(join(root, 'Local State'), 'utf8')).profile.info_cache
  assert.ok(cache.Default && !cache.Default.user_name)
  assert.ok(existsSync(join(root, 'Default', 'Preferences')))
  assert.equal(existsSync(join(root, 'Default', 'Extensions', listingId)), false)
  write(join(data, 'profiles.json'), [{ id, name: 'Blank studio', directory: 'Default' }])
  write(join(data, 'language.json'), { setting: 'zh-CN' })
  app = await launch({ command: join(contents, 'MacOS/Planaria'), home, shots, answer: 'decline' })
  const local = await app.attach()
  assert.equal(await app.main.evaluate('process.getBuiltinModule("os").homedir()'), home)
  await local.click(undefined, '[data-profile-slot="0"]')
  const w = await app.profileWindow()
  const see = selector => w.until('document.querySelector(' + JSON.stringify(selector) + ')', selector, 15)
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await w.click(undefined, '[data-action=browser-center]')
  await see('[data-chrome=linked]')
  await see('[data-claude-extension=missing] [data-action=claude-extension]:enabled')
  await see('[data-claude=signed-out]')
  for (const action of ['launch-claude-browser']) await see('[data-action=' + action + ']:disabled')
  await w.shot('no-extension')
  const state = await w.js('window.planaria.claudeBrowser.inspect().then(x=>[x.chrome,x.claude.state,x.extension.state,!!x.review])')
  assert.deepEqual(state, ['linked', 'signed-out', 'missing', false])
  for (const action of ['launch']) {
    const denied = await w.js('window.planaria.claudeBrowser.' + action + '("invalid").then(()=>false, e=>String(e).includes("changed"))')
    assert.equal(denied, true)
  }
  assert.equal(await w.js('window.planaria.sessions.list().then(s=>s.length)'), 0)
  assert.deepEqual(await app.asked(), [])
  write(join(shots, 'results.json'), { version: meta.version, appSha256: meta.appSha256, chromeVersion, claudeVersion,
    nativeCLI: true, chromeGeneratedProfile: true, headlessChromeForTesting: true,
    extension: 'missing', cli: 'signed-out', installEnabled: true, canStart: false,
    reviewIssued: false, invalidReviewRejected: true, approvals: 0, sessions: 0, modelCalls: 0 })
  console.log('PASS  Fresh Chrome profile and installed Claude CLI · no review, approval or session · ' + shots)
} finally {
  try { await app?.close() } finally { rmSync(home, { recursive: true, force: true, maxRetries: 2 }) }
}

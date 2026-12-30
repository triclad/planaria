// Local development, a versioned Mac build, repeatable acceptance, and an explicit promotion decision.
// None of these commands publishes a file or contacts an account provider on the user's behalf.
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { withCheckedMac } from './check-mac.mjs'
import { stageDownload } from './mac-download.mjs'
import { releasePage } from './release-page.mjs'
import { checkStartup, privateFolder, readJson, runAssisted, saveFile, trialOptions, withLock } from './assisted-trial.mjs'
import { automaticPassed, buildInputs, checkCandidate, checkWalk, flows, hashFile, languages, packageFolder,
  reasons, releaseBlockers, releaseSteps, requiredCases, single, summary, testInputs, versionOf } from './release-policy.mjs'

const mode = process.argv[2]
const string = { type: 'string' }, flag = { type: 'boolean' }
const commands = {
  local: { built: flag, full: flag },
  mac: { output: string, 'prebuilt-launchkit': flag },
  verify: { manifest: string },
  assist: { manifest: string, plan: flag, profile: string, services: string },
  gate: { manifest: string, 'stage-url': string, 'update-url': string }
}
if (!Object.hasOwn(commands, mode)) throw new Error('Choose local, mac, verify, assist or gate.')
const { values: options } = parseArgs({ args: process.argv.slice(3), options: commands[mode] })
const version = versionOf()
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
// Only packing may use Apple credentials. Desktop tests should not inherit user or CI credentials.
const inherited = ['PATH', 'HOME', 'USER', 'LOGNAME', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'SHELL',
  'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'CI', 'JAVA_HOME',
  'PLANARIA_CHROME', 'PLANARIA_PASSWORD_STORE', 'PLANARIA_KEEP_SANDBOX', 'PLANARIA_SHOW_QA', 'PNPM_HOME', 'COREPACK_HOME', 'XDG_CACHE_HOME']
const env = Object.fromEntries(inherited.filter(name => process.env[name]).map(name => [name, process.env[name]]))

function run(file, args, { signing = false, capture = false, timeout = 600000, extra = {} } = {}) {
  const result = spawnSync(file, args, { encoding: 'utf8', env: signing ? process.env : { ...env, ...extra }, timeout,
    maxBuffer: 16 * 1024 * 1024, stdio: capture ? 'pipe' : 'inherit' })
  if (result.error || result.status !== 0) {
    if (capture) console.error(((result.stdout ?? '') + (result.stderr ?? '')).slice(-3200))
    throw new Error(basename(file) + ' failed' + (result.signal ? ' (' + result.signal + ')' : '') + '.')
  }
  return result.stdout ?? ''
}

function unitTests() {
  const temp = mkdtempSync(join(tmpdir(), 'planaria-vitest-'))
  try {
    const path = join(temp, 'tests.json')
    run(pnpm, ['test', '--reporter=default', '--reporter=json', '--outputFile.json=' + path])
    const result = readJson(path, 64 * 1024 * 1024)
    if (!result.success || result.numFailedTests || result.numFailedTestSuites || !result.numPassedTests ||
        result.numPassedTests + result.numPendingTests + (result.numTodoTests ?? 0) !== result.numTotalTests)
      throw new Error('A complete Vitest run is required.')
    return { cases: result.numPassedTests, skipped: result.numTotalTests - result.numPassedTests }
  } finally { rmSync(temp, { recursive: true, force: true }) }
}

function walk(root, id, executable) {
  const target = privateFolder(join(root, id))
  const binary = executable ? [executable] : []
  let output
  if (id === 'workbench') {
    output = run(process.execPath, ['scripts/workbench-walk.mjs', target, ...binary], { capture: true })
  } else if (id === 'launch') {
    // The Android part needs Google's SDK and a long build. The walkthrough workflow covers it.
    output = run(process.execPath, ['scripts/walkthrough.mjs', target, ...binary, '--no-android'], { capture: true })
  } else if (id === 'domain') {
    output = run(process.execPath, ['scripts/domain-walk.mjs', target, ...binary], { capture: true })
  } else if (id === 'guided') {
    output = run(process.execPath, ['scripts/guided-walk.mjs', target], { capture: true, extra: executable ? { PLANARIA_APP: executable } : {} })
  } else if (/^(terminal|updates|menu|signin|browser|panes)-/.test(id)) {
    const [flow, ...rest] = id.split('-')
    output = run(process.execPath, ['scripts/' + flow + '-walk.mjs', target, rest.join('-'), ...binary], { capture: true })
  } else {
    const [flow, ...rest] = id.split('-')
    run(process.execPath, ['scripts/infrastructure-walk.mjs', target, rest.join('-'), ...binary,
      ...(flow === 'infrastructure' ? [] : ['--' + flow])], { capture: true })
    output = readFileSync(join(target, 'result.txt'), 'utf8')
  }
  checkWalk(id, output)
  if (/^(terminal|updates|menu|signin|browser|panes)-/.test(id) || ['launch', 'domain', 'guided'].includes(id))
    saveFile(join(target, 'result.txt'), output.split(/\r?\n/).filter(line => line.startsWith('PASS  ')).join('\n') + '\n')
}

function local() {
  if (!options.built) run(pnpm, ['build'])
  const root = privateFolder(join('dist', 'account-tests', randomUUID()))
  const steps = (options.full ? languages : ['zh-CN']).flatMap(lang => Object.keys(flows).map(flow => flow + '-' + lang))
  let total = 0
  for (const id of [...steps, ...Object.keys(single)]) {
    console.log('Testing ' + id)
    walk(root, id)
    total += requiredCases(id)
  }
  console.log('PASS · ' + total + ' local UI scenarios · simulated accounts only · ' + root)
}

function pack() {
  const output = packageFolder(options.output ?? 'dist/' + version + '-' + randomUUID().slice(0, 8))
  if (output === 'dist' || existsSync(output)) throw new Error('Choose an unused candidate folder under dist.')
  privateFolder('dist')
  mkdirSync(output, { mode: 0o700 })
  const source = buildInputs()
  run(pnpm, ['build'])
  if (source !== buildInputs()) throw new Error('Source changed during build.')
  run(process.execPath, ['scripts/pack-mac.mjs', '--output=' + output,
    ...(options['prebuilt-launchkit'] ? ['--prebuilt-launchkit'] : [])], { signing: true, timeout: 2400000 })
  return join(output, 'mac-package.json')
}

function loadCandidate(manifest) {
  const root = packageFolder(dirname(manifest))
  if (manifest !== join(root, 'mac-package.json') || !lstatSync('dist').isDirectory() || !lstatSync(root).isDirectory())
    throw new Error('Expected a local mac-package.json in the candidate folder.')
  const meta = readJson(manifest)
  if (meta.dmg !== join(root, 'Planaria-' + version + '-arm64.dmg') || !lstatSync(meta.dmg).isFile())
    throw new Error('Missing candidate DMG beside this manifest.')
  const zip = meta.dmg.replace(/\.dmg$/, '.zip')
  if (!meta.update || !lstatSync(zip).isFile() || lstatSync(zip).size !== meta.update.size ||
    createHash('sha512').update(readFileSync(zip)).digest('base64') !== meta.update.sha512)
    throw new Error('Missing or changed application update ZIP.')
  const candidate = checkCandidate(meta, version, buildInputs(), hashFile(meta.dmg), meta.appSha256)
  return { meta, candidate, suiteSha256: testInputs(), folder: join(root, 'verification') }
}

function verifiedCopy(meta, work) {
  return withCheckedMac(meta, app => {
    const asar = join(app, 'Contents', 'Resources', 'app.asar')
    if (!lstatSync(asar).isFile() || hashFile(asar) !== meta.appSha256) throw new Error('Application checksum mismatch.')
    return work(join(app, 'Contents', 'MacOS', 'Planaria'))
  })
}

async function release(manifest) {
  const { meta, candidate, suiteSha256, folder } = loadCandidate(manifest)
  const file = join(folder, 'summary.json')
  const unchanged = () => {
    const current = loadCandidate(manifest)
    if (current.suiteSha256 !== suiteSha256 || JSON.stringify(current.candidate) !== JSON.stringify(candidate))
      throw new Error('The build or test suite changed. Repeat verification.')
  }
  const read = () => {
    const report = readJson(file, 32768)
    if (report.suiteSha256 !== suiteSha256 || !automaticPassed(report, candidate))
      throw new Error('Run pnpm qa:verify --manifest=' + manifest + ' for this package and test suite first.')
    return report
  }
  const save = report => {
    const body = JSON.stringify(report, null, 2) + '\n'
    saveFile(file, body)
    saveFile(join(folder, 'VERIFICATION.md'), summary(report, candidate))
    saveFile(join(folder, 'index.html'), releasePage(report, manifest, folder))
  }
  const archive = report => {
    const attempt = report.assisted?.request.nonce ?? report.runId
    saveFile(join(privateFolder(join(folder, 'history')), attempt + '.json'), JSON.stringify(report, null, 2) + '\n')
  }
  const verdict = report => {
    const blocked = releaseBlockers(report, candidate)
    console.log('Manifest · ' + manifest + '\nReport · ' + join(folder, 'index.html'))
    console.log(blocked.length ? 'BLOCKED · 暂不可公开发布' : 'READY · 可交由发布负责人复核')
    for (const code of blocked) console.log('- ' + reasons[code])
    return !blocked.length
  }
  if (mode === 'gate') {
    if (existsSync(join(folder, '.verification-lock'))) throw new Error('Verification is in progress.')
    const report = read()
    if (releaseBlockers(report, candidate).length) { verdict(report); process.exitCode = 1; return }
    // Do not trust the signed flag in a local JSON file alone.
    const confirm = action => withLock(folder, () => {
      unchanged()
      if (JSON.stringify(read()) !== JSON.stringify(report)) throw new Error('This acceptance record has changed.')
      action()
    })
    verifiedCopy(meta, () => confirm(() => {}))
    if (options['update-url'] && !options['stage-url']) throw new Error('Provide --stage-url alongside --update-url.')
    if (options['stage-url'] !== undefined) await stageDownload(options['stage-url'], meta.dmg, report, confirm, options['update-url'])
    verdict(report)
    return
  }
  if (mode === 'assist' && options.plan) {
    read()
    const { services } = trialOptions(options.profile, options.services)
    console.log('Planaria ' + version + ' · ' + services.join(' / ') + '\nDMG SHA-256 · ' + candidate.packageSha256)
    console.log('计划预览。未创建档案、启动浏览器或发起授权。')
    return
  }
  return withLock(privateFolder(folder), () => {
    if (mode === 'assist') {
      const settings = trialOptions(options.profile, options.services)
      if (process.env.CI) throw new Error('The account owner must be present for live verification.')
      const report = read()
      delete report.assisted
      save(report)
      const assisted = verifiedCopy(meta, app => runAssisted(app, candidate, settings))
      unchanged()
      report.assisted = assisted
      save(report)
      archive(report)
      verdict(report)
      return
    }
    const runId = randomUUID()
    const report = { schema: 1, candidate, suiteSha256, runId, startedAt: Date.now(), steps: [] }
    const shots = privateFolder(join(folder, 'screenshots', runId))
    let current
    const start = id => {
      if (releaseSteps[report.steps.length] !== id) throw new Error('Unexpected verification order.')
      current = { id, ok: false, cases: 0 }
      report.steps.push(current)
      save(report)
      console.log('Testing ' + id)
    }
    const passed = (extra = {}) => {
      Object.assign(current, { ok: true, cases: requiredCases(current.id) }, extra)
      console.log('PASS · ' + current.id + ' · ' + current.cases)
      save(report)
    }
    try {
      start('typecheck')
      run(pnpm, ['typecheck'])
      passed()
      start('tests')
      passed(unitTests())
      start('mac-image')
      run('hdiutil', ['verify', meta.dmg], { capture: true })
      passed()
      start('mac-signature')
      verifiedCopy(meta, app => {
        passed()
        start('assisted-startup')
        checkStartup(app, candidate)
        passed()
        for (const id of releaseSteps.slice(report.steps.length)) {
          start(id)
          walk(shots, id, app)
          passed()
        }
      })
      unchanged()
      report.completedAt = Date.now()
      if (!automaticPassed(report, candidate)) throw new Error('Incomplete automatic checks.')
      console.log('PASS · automatic verification')
    } finally {
      save(report)
      archive(report)
      verdict(report)
    }
  })
}

try {
  if (mode === 'local') local()
  else {
    if (process.platform !== 'darwin') throw new Error('Mac verification requires macOS.')
    await release(mode === 'mac' ? pack() : options.manifest ?? 'dist/mac-package.json')
  }
} catch (error) {
  console.error('BLOCKED · ' + error.message)
  process.exitCode = 1
}

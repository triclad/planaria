// No driver, debugging port, browser control, inherited service credentials or screenshots in this mode.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { trialSelection, trialServices, validReceipt, validTrial } from '../src/main/domain/account-trial.ts'

export function privateFolder(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const stat = lstatSync(path)
  if (!stat.isDirectory() || process.getuid && stat.uid !== process.getuid()) throw new Error('Expected a local, private directory.')
  return path
}

export function saveFile(path, body) {
  const scratch = path + '.' + randomUUID()
  writeFileSync(scratch, body, { flag: 'wx', mode: 0o600 })
  renameSync(scratch, path)
}

export function readJson(path, limit = 8192) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > limit) throw new Error('Invalid verification file.')
  return JSON.parse(readFileSync(path, 'utf8'))
}

// Keep a second trial or re-verification from changing the request under an open window.
export function withLock(root, work) {
  const lock = join(root, '.verification-lock')
  if (existsSync(lock)) throw new Error('Another verification owns this folder. Check the running process before retrying.')
  writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
  try { return work() } finally { unlinkSync(lock) }
}

export function trialOptions(profile = 'acceptance', services) {
  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(profile)) throw new Error('Use a short test profile label, without names or paths.')
  return { profile, services: trialSelection(services === undefined ? trialServices : services.split(',')) }
}

export function trialEnvironment(base, env = process.env) {
  const keep = ['LANG', 'LC_CTYPE', 'LC_ALL', 'TZ', '__CF_USER_TEXT_ENCODING']
  return {
    ...Object.fromEntries(keep.filter(key => env[key]).map(key => [key, env[key]])),
    PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: join(base, 'home'), USERPROFILE: join(base, 'home'), TMPDIR: join(base, 'tmp')
  }
}

function launch(executable, candidate, base, services, startup) {
  const data = privateFolder(join(base, 'app-data'))
  const env = trialEnvironment(base)
  privateFolder(env.HOME)
  privateFolder(env.TMPDIR)
  const { version, appSha256, packageSha256 } = candidate
  const request = { kind: 'assisted', nonce: randomUUID(), startedAt: Date.now(), version, packageSha256, appSha256, services }
  if (!validTrial(request)) throw new Error('Invalid trial request.')
  saveFile(join(data, 'trial-request.json'), JSON.stringify(request) + '\n')
  const args = ['--user-data-dir=' + data, '--planaria-trial=' + request.nonce]
  if (startup) args.push('--planaria-trial-startup')
  const child = spawnSync(executable, args, { env, stdio: 'ignore', cwd: env.HOME, ...(startup ? { timeout: 45000 } : {}) })
  if (child.status !== 0 || child.error) throw new Error('The isolated acceptance window did not finish normally.')
  const path = join(data, 'trial-' + request.nonce + '.json')
  if (startup) {
    if (readFileSync(join(data, 'trial-ready'), 'utf8') !== request.nonce || existsSync(path))
      throw new Error('The startup check needs an empty overview and no receipt.')
    return
  }
  if (!existsSync(path)) throw new Error('No approval recorded. Reopen this test profile to continue.')
  const receipt = readJson(path, 2048)
  if (!validReceipt(receipt, request, Date.now())) throw new Error('Invalid test receipt.')
  return { request, receipt }
}

export function checkStartup(executable, candidate) {
  const base = mkdtempSync(join(tmpdir(), 'planaria-qa-startup-'))
  try { launch(executable, candidate, base, trialServices, true) }
  finally { rmSync(base, { force: true, recursive: true }) }
}

export function runAssisted(executable, candidate, { services, profile }) {
  if (process.env.CI) throw new Error('Assisted verification requires the account owner at the Mac.')
  const root = privateFolder(join(homedir(), 'Library', 'Application Support', 'Planaria QA'))
  const base = privateFolder(join(root, profile))
  return withLock(base, () => launch(executable, candidate, base, services, false))
}

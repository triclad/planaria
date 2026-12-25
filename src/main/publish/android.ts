import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { StepStop } from '../domain/publish'
import { androidFiles, gradleChecksum, gradleVersion } from './android-template'
import { pathOf, type RunCommand } from './commands'

const windows = process.platform === 'win32'
const exe = (name: string) => name + (windows ? '.exe' : '')

export interface Toolchain { java: string; sdk: string }
/** Android Studio brings its own Java. Look where its installer puts things on each system, then at the usual variables. */
export function findToolchain(env: NodeJS.ProcessEnv = process.env, home = homedir(), platform = process.platform): Toolchain | undefined {
  const local = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
  const programs = env.ProgramFiles ?? env.PROGRAMFILES ?? 'C:\\Program Files'
  const javas = platform === 'darwin' ? ['/Applications/Android Studio.app/Contents/jbr/Contents/Home', join(home, 'Applications/Android Studio.app/Contents/jbr/Contents/Home')]
    : platform === 'win32' ? [join(programs, 'Android', 'Android Studio', 'jbr'), join(local, 'Programs', 'Android Studio', 'jbr')]
    : [join(home, 'android-studio', 'jbr'), '/opt/android-studio/jbr', '/usr/local/android-studio/jbr', '/snap/android-studio/current/jbr']
  const sdks = platform === 'darwin' ? [join(home, 'Library', 'Android', 'sdk')] : platform === 'win32' ? [join(local, 'Android', 'Sdk')] : [join(home, 'Android', 'Sdk')]
  const suffix = platform === 'win32' ? '.exe' : ''
  const java = [...javas, env.JAVA_HOME_17_X64, env.JAVA_HOME_17_arm64, env.JAVA_HOME].filter((dir): dir is string => !!dir)
    .find(dir => ['java', 'keytool', 'jarsigner', 'jar'].every(tool => existsSync(join(dir, 'bin', tool + suffix))) && javaVersion(dir) >= 17)
  // An SDK whose licences were never accepted cannot build, and accepting them is the owner's step.
  const sdk = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, ...sdks].filter((dir): dir is string => !!dir)
    .find(dir => existsSync(join(dir, 'licenses', 'android-sdk-license')))
  return java && sdk ? { java, sdk } : undefined
}
function javaVersion(dir: string): number {
  try { return Number(/JAVA_VERSION="(\d+)/.exec(readFileSync(join(dir, 'release'), 'utf8'))?.[1] ?? 0) } catch { return 0 }
}

/** Add the native project once. An existing android folder belongs to the owner and is left alone. */
export function addAndroidProject(cwd: string, name: string, appId: string): boolean {
  const root = join(cwd, 'android')
  if (existsSync(root)) {
    if (!lstatSync(root).isDirectory() || !existsSync(join(root, 'app', 'build.gradle.kts'))) throw new StepStop('unexpected')
    return false
  }
  for (const [path, body] of Object.entries(androidFiles(name, appId))) {
    const file = join(root, ...path.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body, { flag: 'wx' })
  }
  return true
}
/** The ID the project really builds with. */
export function projectAppId(cwd: string): string | undefined {
  try { return /applicationId\s*=\s*"([^"]+)"/.exec(readFileSync(join(cwd, 'android', 'app', 'build.gradle.kts'), 'utf8'))?.[1] } catch { return }
}

export interface Vault { protect(value: string): Buffer; reveal(value: Buffer): string }
export interface AndroidOptions { env: NodeJS.ProcessEnv; run: RunCommand; log(text: string): void; signal: AbortSignal; fetch: typeof fetch }

/** One upload key per product. The key file stays in the profile and its password in the system keychain. */
export async function signingKey(dir: string, java: string, vault: Vault | undefined, options: AndroidOptions): Promise<{ file: string; password: string; created: boolean }> {
  const file = join(dir, 'upload.jks')
  const secret = join(dir, 'upload.password')
  if (!vault) throw new StepStop('no-keychain')
  const list = (password: string) => options.run(join(java, 'bin', exe('keytool')), ['-list', '-keystore', file, '-alias', 'upload', '-storepass:env', 'PLANARIA_KEY_PASSWORD'],
    { cwd: dir, env: { ...options.env, PLANARIA_KEY_PASSWORD: password }, signal: options.signal })
  if (existsSync(file) || existsSync(secret)) {
    let password: string
    try { password = vault.reveal(readFileSync(secret)) } catch { throw new StepStop('key-lost') }
    if (!existsSync(file) || (await list(password)).code) throw new StepStop('key-lost')
    return { file, password, created: false }
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const password = randomBytes(24).toString('base64url')
  writeFileSync(secret, vault.protect(password), { mode: 0o600, flag: 'wx' })
  const { code } = await options.run(join(java, 'bin', exe('keytool')), ['-genkeypair', '-keystore', file, '-alias', 'upload', '-keyalg', 'RSA', '-keysize', '4096',
    '-validity', '10950', '-storetype', 'PKCS12', '-dname', 'CN=Upload key', '-storepass:env', 'PLANARIA_KEY_PASSWORD', '-keypass:env', 'PLANARIA_KEY_PASSWORD'],
    { cwd: dir, env: { ...options.env, PLANARIA_KEY_PASSWORD: password }, signal: options.signal, log: options.log })
  if (code || (await list(password)).code) {
    // Nothing was signed with this key yet, so removing the half-made pair is safe.
    rmSync(secret, { force: true }); rmSync(file, { force: true })
    throw new StepStop('unexpected')
  }
  return { file, password, created: true }
}

/** The pinned Gradle release, checked against its published checksum and unpacked with Java's own tool. */
export async function gradle(root: string, java: string, options: AndroidOptions): Promise<string> {
  const home = join(root, 'gradle-' + gradleVersion)
  const launcher = join(home, 'lib', 'gradle-gradle-cli-main-' + gradleVersion + '.jar')
  if (existsSync(launcher)) return launcher
  const temp = join(root, 'gradle.' + randomUUID())
  try {
    mkdirSync(temp, { recursive: true, mode: 0o700 })
    const response = await options.fetch('https://services.gradle.org/distributions/gradle-' + gradleVersion + '-bin.zip', { signal: AbortSignal.any([options.signal, AbortSignal.timeout(600_000)]) })
    if (!response.ok) throw new Error('Gradle: HTTP ' + response.status)
    const body = Buffer.from(await response.arrayBuffer())
    if (createHash('sha256').update(body).digest('hex') !== gradleChecksum) throw new Error('Gradle: checksum differs')
    writeFileSync(join(temp, 'gradle.zip'), body)
    const { code } = await options.run(join(java, 'bin', exe('jar')), ['xf', 'gradle.zip'], { cwd: temp, env: options.env, signal: options.signal })
    if (code) throw new Error('Gradle: cannot unpack')
    rmSync(home, { recursive: true, force: true })
    renameSync(join(temp, 'gradle-' + gradleVersion), home)
    return launcher
  } catch (error) {
    options.log(String(error))
    throw new StepStop(options.signal.aborted ? 'stopped' : 'offline', { service: 'Gradle' })
  } finally { rmSync(temp, { recursive: true, force: true }) }
}

export interface Bundle { file: string; bytes: number; version: number }
/** Build the release bundle, then prove that the owner's key signed it. */
export async function buildBundle(cwd: string, out: string, tools: Toolchain, launcher: string, key: { file: string; password: string }, version: number, cache: string, options: AndroidOptions): Promise<Bundle> {
  const project = join(cwd, 'android')
  const built = join(project, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab')
  rmSync(built, { force: true })
  const env: NodeJS.ProcessEnv = { ...options.env, JAVA_HOME: tools.java, ANDROID_HOME: tools.sdk, GRADLE_USER_HOME: cache,
    PATH: [join(tools.java, 'bin'), pathOf(options.env)].join(delimiter),
    PLANARIA_KEYSTORE: key.file, PLANARIA_KEY_PASSWORD: key.password, PLANARIA_VERSION_CODE: String(version), PLANARIA_VERSION_NAME: '1.' + (version - 1) }
  // Started through Java directly: the wrapper script needs a shell, which differs between systems.
  const { code } = await options.run(join(tools.java, 'bin', exe('java')), ['-Dorg.gradle.appname=gradle', '-jar', launcher, '--no-daemon', '--console=plain', ':app:bundleRelease'],
    { cwd: project, env, signal: options.signal, timeout: 45 * 60_000, log: options.log })
  if (code || !existsSync(built)) throw new StepStop('gradle')
  const { code: signed, output } = await options.run(join(tools.java, 'bin', exe('jarsigner')), ['-J-Duser.language=en', '-verify', '-keystore', key.file, '-storepass:env', 'PLANARIA_KEY_PASSWORD', built, 'upload'],
    { cwd: project, env, signal: options.signal })
  if (signed || !/jar verified/i.test(output)) { options.log(output.slice(-1500)); throw new StepStop('bundle') }
  mkdirSync(out, { recursive: true })
  const file = join(out, 'app-release.aab')
  copyFileSync(built, file)
  return { file, bytes: lstatSync(file).size, version }
}

/** Store page drafts. The owner reviews them; nothing here answers Google's questions about data or content. */
export function listingText(name: string, description: string, appId: string): string {
  const cut = (text: string, limit: number) => Array.from(text).slice(0, limit).join('')
  const short = cut(description.split('\n').map(line => line.trim()).find(Boolean) ?? name, 80)
  return ['DRAFT · Check every line before you paste it into Play Console.', '', 'App name (up to 30 characters)', cut(name, 30), '',
    'Short description (up to 80 characters)', short, '', 'Full description (up to 4,000 characters)', cut(description, 4000), '',
    'App ID', appId, '', 'Still needed from you', '- At least two screenshots from a phone', '- A public privacy policy address',
    '- Your own answers under App content (data safety, content rating, target audience, ads)', ''].join('\n')
}
export function artwork(name: string): { icon: string; banner: string } {
  const title = name.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const mark = '<path fill="#f7f6ee" d="M128 256a128 128 0 1 1 128 128H128Z"/>'
  const page = (body: string) => '<!doctype html><meta charset="utf-8"><style>*{margin:0;box-sizing:border-box}body{overflow:hidden;background:#16655a;color:#f7f6ee;font-family:system-ui,sans-serif}</style>' + body
  return {
    icon: page('<svg width="512" height="512" viewBox="0 0 512 512">' + mark + '</svg>'),
    banner: page('<div style="width:1024px;height:500px;display:flex;align-items:center;gap:56px;padding:0 88px"><svg width="220" height="220" viewBox="100 100 312 312" style="flex:none">' + mark +
      '</svg><h1 style="font-size:72px;line-height:1.1;overflow-wrap:anywhere">' + title + '</h1></div>')
  }
}

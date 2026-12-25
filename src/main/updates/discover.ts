import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { readFile } from 'node:fs/promises'
import { protectedTool } from '../integrations/tool-privacy'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { toolNames, newer, type ToolId, type ToolVersion } from '../domain/updates'
import { agentEnvironment } from '../agents/environment'
import { localToolEnvironment, profileProgram } from '../integrations/tool-folders'
import { directCommand, findProgram, type Result } from '../publish/commands'
import { findToolchain } from '../publish/android'
import { gradleVersion } from '../publish/android-template'
import { wrangler } from '../publish/tool'
import { terraformVersion } from '../release/launchkit'
import { maximum, packages, registry, stableVersion } from './versions'

export const managed: Partial<Record<ToolId, string>> = { managedTerraform: terraformVersion, managedWrangler: wrangler, gradle: gradleVersion }
export const systemEnvironment = () => agentEnvironment(localToolEnvironment())
const mobile: Partial<Record<ToolId, string>> = { android: 'platform-tools', buildTools: 'build-tools',
  sdkmanager: 'cmdline-tools', platforms: 'platforms', ndk: 'ndk' }

export interface Found {
  id: ToolId
  file?: string
  installed?: string
  source?: ToolVersion['source']
  sdk?: string
  java?: string
  incompatible?: boolean
  protected?: boolean
}
export function androidRoot(env: NodeJS.ProcessEnv) {
  const home = env.HOME || env.USERPROFILE || homedir()
  return [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, join(home, 'Library', 'Android', 'sdk'),
    join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Android', 'Sdk'), join(home, 'Android', 'Sdk')]
    .find((dir): dir is string => !!dir && resolve(dir) === dir && existsSync(dir))
}

function property(file: string, pattern: RegExp) {
  try {
    const info = lstatSync(file)
    if (info.isFile() && info.size <= 65536 && !protectedTool(file)) return stableVersion(pattern.exec(readFileSync(file, 'utf8'))?.[1])
  } catch { /* A component can be absent or not readable. */ }
}

function jsonField(file: string, name: string) {
  try {
    const info = lstatSync(file)
    if (!info.isFile() || info.size > 65536 || protectedTool(file)) return
    const value = JSON.parse(readFileSync(file, 'utf8'))?.[name]
    if (typeof value === 'string') return value
  } catch { /* No local metadata. */ }
}

function cachedPnpm(env: NodeJS.ProcessEnv) {
  const home = env.HOME || env.USERPROFILE || homedir()
  const cache = env.XDG_CACHE_HOME || env.LOCALAPPDATA || join(home, '.cache')
  const root = env.COREPACK_HOME || join(cache, 'node', 'corepack')
  if (!isAbsolute(root)) return
  const selected = stableVersion(jsonField(join(root, 'lastKnownGood.json'), 'pnpm')?.split('+')[0])
  if (!selected) return
  const manifest = join(root, 'v1', 'pnpm', selected, 'package.json')
  if (jsonField(manifest, 'name') === 'pnpm' && jsonField(manifest, 'version') === selected) return selected
}

function entries(dir: string) {
  if (protectedTool(dir)) return []
  try { return readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name) }
  catch { return [] }
}

export function androidComponent(root: string, id: ToolId) {
  const sub = mobile[id]
  if (!sub) return
  const dir = join(root, sub)
  const folders = id === 'android' ? [''] : entries(dir)
  const all = folders.map(folder => {
    const revision = property(join(dir, folder, 'source.properties'), /^Pkg\.Revision\s*=\s*([\d.]+)\s*$/m)
    if (!revision) return
    return id === 'platforms' ? stableVersion(folder.replace(/^android-/, '')) : revision
  })
  return maximum(all)
}

export function installSource(id: ToolId, path: string): ToolVersion['source'] {
  const normalized = path.replaceAll('\\', '/')
  if (/\/(?:Cellar|Caskroom)\//.test(normalized)) return 'Homebrew'
  const pkg = packages[id]
  if (pkg && normalized.includes('/node_modules/' + pkg + '/') && !/\/(?:\.pnpm|\.bun|\.yarn)\//.test(normalized)) return 'npm'
  if (id === 'claude' && normalized.includes('/.local/share/claude/versions/') ||
      id === 'opencode' && normalized.includes('/.opencode/bin/') ||
      id === 'gcloud' && normalized.includes('/google-cloud-sdk/bin/') && !normalized.startsWith('/usr/')) return 'native'
  return 'system'
}

/** Inspect known tools only. The project directory and arbitrary package scripts are never used as a search path. */
export function locate(id: ToolId, env: NodeJS.ProcessEnv): Found {
  if (managed[id]) return { id, installed: managed[id] }
  if (mobile[id]) {
    const sdk = androidRoot(env)
    if (sdk && protectedTool(sdk)) return { id, protected: true }
    const installed = sdk ? androidComponent(sdk, id) : undefined
    return { id, sdk, installed, source: installed ? 'SDK Manager' : undefined }
  }
  if (id === 'xcode') {
    const app = '/Applications/Xcode.app/Contents'
    const installed = property(join(app, 'version.plist'), /<key>CFBundleShortVersionString<\/key>\s*<string>([\d.]+)<\/string>/)
    return { id, installed, source: installed ? 'system' : undefined }
  }
  if (id === 'java') {
    if ([env.JAVA_HOME, env.JAVA_HOME_17_X64, env.JAVA_HOME_17_arm64].some(dir => dir && protectedTool(dir)))
      return { id, protected: true }
    const java = findToolchain(env)?.java ?? env.JAVA_HOME ?? [
      '/Applications/Android Studio.app/Contents/jbr/Contents/Home', '/opt/android-studio/jbr',
      join(env.ProgramFiles || 'C:\\Program Files', 'Android', 'Android Studio', 'jbr')
    ].find(dir => existsSync(join(dir, 'release')))
    if (java) {
      const installed = property(join(java, 'release'), /^JAVA_VERSION="([\d.]+)/m)
      if (installed) return { id, installed, java, source: 'system' }
    }
  }
  const name = id === 'python' && process.platform !== 'win32' ? 'python3' : id
  const file = id === 'gh' || id === 'gcloud' ? profileProgram(id, env) : findProgram(name, env)
  if (!file) return { id }
  const actual = realpathSync(file)
  const found: Found = { id, file, source: installSource(id, actual) }
  if (protectedTool(file)) return { ...found, protected: true }
  if (id === 'gcloud') found.installed = property(join(dirname(dirname(actual)), 'VERSION'), /^([\d.]+)/)
  if (id === 'pnpm' && actual.replaceAll('\\', '/').includes('/corepack/dist/')) {
    found.source = 'Corepack'
    found.installed = cachedPnpm(env)
  }
  if (id === 'flutter' || id === 'dart') {
    const dir = dirname(dirname(actual))
    const cache = join(dir, 'bin', 'cache')
    const manifest = join(cache, 'flutter.version.json')
    // Flutter's bin/dart launcher reports the bundled Dart SDK. The root version file belongs to Flutter.
    if (id === 'dart' && (existsSync(join(cache, 'dart-sdk')) || existsSync(manifest) || existsSync(join(dir, 'bin', 'flutter')))) {
      found.source = 'Flutter'
      found.installed = property(join(cache, 'dart-sdk', 'version'), /^([\d.]+)/) ??
        stableVersion(jsonField(manifest, 'dartSdkVersion'))
    } else {
      found.installed = (id === 'flutter' ? stableVersion(jsonField(manifest, 'flutterVersion')) : undefined)
        ?? property(join(dir, 'version'), /^([\d.]+)/)
    }
  }
  return found
}

export function parseVersion(id: ToolId, text: string) {
  const clean = text.replace(/\x1b\[[\d;]*m/g, '').trim().slice(0, 4096)
  const patterns: Partial<Record<ToolId, RegExp>> = {
    gcloud: /Google Cloud (?:SDK|CLI)\s+([\d.]+)/i, gh: /gh version\s+([\d.]+)/i,
    git: /git version\s+([\d.]+)/i, java: /(?:openjdk|java)(?: version)?\s+"?([\d.]+)/i,
    aws: /aws-cli\/([\d.]+)/i, az: /azure-cli\s+([\d.]+)/i, python: /Python\s+([\d.]+)/,
    terraform: /Terraform v([\d.]+)/i
  }
  return stableVersion((patterns[id] ?? /(?:^|\s|\/)v?(\d+(?:\.\d+){1,3})(?=\s|$|[+(])/m).exec(clean)?.[1])
}

const execute = promisify(execFile)
async function versionOutput(tool: Found, env: NodeJS.ProcessEnv, home: string, signal: AbortSignal): Promise<Result | undefined> {
  // These wrappers can bootstrap an SDK or package manager even for --version.
  if (!tool.file || tool.id === 'flutter' || tool.source === 'Flutter' || tool.source === 'Corepack') return
  // Avoid macOS developer-tool installer prompts and Windows Store aliases during a passive check.
  if (process.platform === 'darwin' && /^(git|python3|java)$/.test(basename(tool.file)) && dirname(tool.file) === '/usr/bin' &&
      (tool.id === 'java' || !existsSync('/Library/Developer/CommandLineTools') && !existsSync('/Applications/Xcode.app'))) return
  if (/\\WindowsApps\\/i.test(tool.file)) return
  const command = directCommand(tool.file, env)
  if (!command) return
  const allowed: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home,
    XDG_CONFIG_HOME: home, PATH: env.PATH ?? env.Path, SystemRoot: env.SystemRoot ?? env.SYSTEMROOT, LANG: 'C',
    CI: '1', NO_COLOR: '1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    COREPACK_ENABLE_NETWORK: '0', npm_config_update_notifier: 'false', CHECKPOINT_DISABLE: '1', DO_NOT_TRACK: '1',
    GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false', VERCEL_TELEMETRY_DISABLED: '1', WRANGLER_SEND_METRICS: 'false',
    AZURE_CORE_COLLECT_TELEMETRY: 'no', AZURE_CONFIG_DIR: home, AWS_CLI_AUTO_PROMPT: 'off',
    CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true', CLOUDSDK_CONFIG: home, CLOUDSDK_CORE_DISABLE_PROMPTS: '1',
    CLOUDSDK_CORE_DISABLE_USAGE_REPORTING: 'true', CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK: 'true' }
  const { stdout, stderr } = await execute(command.file, [...command.args, tool.id === 'java' ? '-version' : '--version'],
    { cwd: home, windowsHide: true, env: allowed, maxBuffer: 65536, timeout: 5500, signal })
  return { code: 0, output: stdout + '\n' + stderr }
}

// Coalesce repeated checks while macOS is still waiting for the same consent.
const pendingReads = new Map<string, Promise<string | undefined>>()
let lastMetadata: { stamp: string; installed: string } | undefined
export async function protectedCloudVersion(file: string, signal: AbortSignal, manual: boolean, read = (path: string) => readFile(path, 'utf8')) {
  if (signal.aborted) return
  const path = join(dirname(dirname(realpathSync(file))), 'VERSION')
  const info = lstatSync(path)
  if (!info.isFile() || !info.size || info.size > 128) return
  // Retain the version for daily scans in this app session only. A moved or
  // updated SDK needs another manual check. Never cache permission decisions.
  const stamp = JSON.stringify([path, info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs])
  if (!manual) return lastMetadata?.stamp === stamp ? lastMetadata.installed : undefined
  let pending = pendingReads.get(stamp)
  if (!pending) {
    pending = read(path).then(text => stableVersion(text.trim()), () => undefined).finally(() => pendingReads.delete(stamp))
    pendingReads.set(stamp, pending)
  }
  const limit = AbortSignal.any([signal, AbortSignal.timeout(6000)])
  let cancel: () => void
  const stopped = new Promise<undefined>(resolve => {
    cancel = () => resolve(undefined)
    limit.addEventListener('abort', cancel, { once: true })
  })
  try {
    const installed = await Promise.race([pending, stopped])
    if (installed) lastMetadata = { stamp, installed }
    else if (lastMetadata?.stamp === stamp) lastMetadata = undefined
    return installed
  }
  finally { limit.removeEventListener('abort', cancel!) }
}

export function toolState(found: Found, latest?: string, manual = false): ToolVersion {
  const { id, installed, source } = found
  if (found.protected && !installed) return { id, source, state: 'unknown',
    versionHint: id !== 'gcloud' ? 'direct' : manual ? 'unreadable' : 'manual' }
  const state = managed[id] ? 'managed' : found.incompatible ? 'incompatible' : !installed ? found.file ? 'unknown' : 'missing'
    : !latest ? 'offline' : newer(latest, installed) ? 'available' : 'current'
  return { id, installed, source, latest, state }
}

export async function discover(get: typeof fetch, signal: AbortSignal, env = systemEnvironment(), all = false) {
  const home = mkdtempSync(join(tmpdir(), 'planaria-versions-'))
  const latest = registry(get, signal)
  const ids = (Object.keys(toolNames) as ToolId[]).filter(id => id !== 'xcode' || process.platform === 'darwin')
  const results = new Map<ToolId, ToolVersion>()
  const queue = [...ids]
  async function worker() {
    for (let id; !signal.aborted && (id = queue.shift());) {
      try {
        const found = locate(id, env)
        if (found.protected) {
          // Never execute a program from a protected folder as part of a background scan.
          if (id === 'gcloud' && found.file)
            found.installed = await protectedCloudVersion(found.file, signal, all).catch(() => undefined)
          if (!found.installed) {
            results.set(id, toolState(found, undefined, all))
            continue
          }
        } else if (!found.installed && found.file) {
          const result = await versionOutput(found, env, home, signal).catch(error => {
            // Apple Silicon without a compatible executable, or another unsupported binary format.
            if (error?.errno === -86 || ['EBADARCH', 'ENOEXEC'].includes(error?.code)) found.incompatible = true
            return undefined
          })
          if (result) found.installed = parseVersion(id, result.output)
        }
        const remote = managed[id] || !all && !found.installed ? undefined : await latest(found).catch(() => undefined)
        results.set(id, toolState(found, remote))
      } catch { results.set(id, { id, state: 'unknown' }) }
    }
  }
  try {
    await Promise.all(Array.from({ length: 4 }, worker))
    signal.throwIfAborted()
    return ids.map(id => results.get(id)!)
  } finally { rmSync(home, { recursive: true, force: true, maxRetries: 2 }) }
}

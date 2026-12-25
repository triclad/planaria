import { accessSync, constants, lstatSync, readFileSync } from 'node:fs'
import { basename, delimiter, dirname, isAbsolute, join, normalize, sep } from 'node:path'
import { protectedLocation } from './tool-privacy'

/**
 * Finder does not read the Cloud SDK installer's shell startup lines. Read only literal
 * SDK locations. Never source a script, start a shell, enumerate Downloads or import PATH.
 */
type Shell = { home: string; shell: string }
const hostShell = Symbol('system shell for Cloud SDK discovery')
type ShellEnvironment = NodeJS.ProcessEnv & { [hostShell]?: Shell }

/** Object spreads keep this hint, but child processes and JSON never get it as an environment variable. */
export function useSystemShell(env: ShellEnvironment, system: NodeJS.ProcessEnv) {
  if (system.HOME && !system.PLANARIA_PROFILE_ID)
    env[hostShell] = { home: system.HOME, shell: basename(system.SHELL || '') }
}

function trusted(path: string, directory = false) {
  const stat = lstatSync(path)
  if (directory ? !stat.isDirectory() : !stat.isFile()) return
  if ((stat.uid !== 0 && stat.uid !== process.getuid?.()) || (stat.mode & 0o022) !== 0) return
  return stat
}

// Check every component below HOME without following symlinks into unrelated folders.
function trustedTree(home: string, directory: string) {
  for (let dir = directory; dir !== home; dir = dirname(dir)) {
    if (!dir.startsWith(home + sep) || !trusted(dir, true)) return false
  }
  return true
}

function text(path: string, limit: number, home?: string) {
  try {
    if (home && !trustedTree(home, dirname(path))) return
    const stat = trusted(path)
    if (stat && stat.size > 0 && stat.size <= limit) return readFileSync(path, 'utf8')
  } catch { /* Absent or inaccessible shell configuration is normal. */ }
}

// Google install.sh emits a single-line guard followed by ". '/path/path.zsh.inc'".
// Fish usually puts its source command on the next line. Ignore comments, aliases and shell expressions.
function location(line: string) {
  const raw = line.trim()
  if (!raw.includes('google-cloud-sdk') || raw.length > 4096) return
  const include = /^(?:if\s+\[\s+-[fr]\s+[^\];&|]+\s+\]\s*;\s*then\s+)?(?:source|\.)\s+(.+?\/path\.(?:fish|bash|zsh)\.inc["']?)(?:\s*;\s*fi)?\s*;?\s*(?:#.*)?$/.exec(raw)
  if (include) return include[1]
  const fish = /^fish_add_path\s+(?:--(?:prepend|append|path|move|global|universal)\s+)*(.+?\/google-cloud-sdk\/bin["']?)\s*(?:#.*)?$/.exec(raw)
  if (fish) return fish[1]
  const path = /^(?:export\s+)?PATH=(.+?)\s*;?\s*(?:#.*)?$/.exec(raw)?.[1]
  if (!path) return
  const value = unquote(path) ?? path
  return value.split(':').find(item => /\/google-cloud-sdk\/bin["']?$/.test(item))
}

function unquote(value: string) {
  if (!/^["']/.test(value)) return value
  if (value.at(-1) === value[0]) return value.slice(1, -1)
}

// macOS may block open(2) for an unbounded time while asking for access. For
// a protected SDK only inspect the layout, ownership, permissions and sizes here.
// The update center reads its version asynchronously on a manual check.
function versionFile(root: string) {
  const file = join(root, 'VERSION')
  const info = trusted(file)
  if (!info || info.size < 3 || info.size > 128) return false
  return protectedLocation(file) || /^\d{1,8}(?:\.\d{1,8}){1,3}$/.test(readFileSync(file, 'utf8').trim())
}

function installed(raw: string, home: string) {
  if (/^'[$~]/.test(raw) || raw.startsWith('"~')) return
  const literal = unquote(raw)
  if (!literal) return
  const path = literal.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/)/, () => home)
  if (!path.startsWith(home + sep) || normalize(path) !== path || path.includes(delimiter) ||
      /[\p{C}'"$`;&|<>\\]/u.test(path)) return
  const last = basename(path)
  const root = dirname(path)
  if (basename(root) !== 'google-cloud-sdk') return
  const bin = join(root, 'bin')
  const program = join(bin, 'gcloud')
  try {
    if (!trustedTree(home, bin) || !trusted(join(root, 'lib'), true) ||
        !trusted(program)?.size || !trusted(join(root, 'lib', 'gcloud.py'))?.size ||
        (last !== 'bin' && !trusted(path)) ||
        !versionFile(root)) return
    accessSync(program, constants.X_OK)
    return program
  } catch { /* Partial installations and removed paths must not count as installed. */ }
}

export function shellGcloud(env: ShellEnvironment) {
  if (process.platform === 'win32') return
  const host = env[hostShell] ?? (!env.PLANARIA_PROFILE_ID && env.HOME
    ? { home: env.HOME, shell: basename(env.SHELL || '') } : undefined)
  if (!host || !isAbsolute(host.home) || host.home === '/' || normalize(host.home) !== host.home) return
  const { home, shell } = host
  const zsh = ['.zshrc', '.zprofile', '.zshenv']
  const bash = ['.bash_profile', '.bashrc', '.profile']
  const fish = ['.config/fish/config.fish']
  const files = shell === 'fish' ? fish : shell === 'zsh' ? zsh : shell === 'bash' ? bash : [...zsh, ...bash, ...fish]
  let candidates = 0
  for (const file of files) {
    const source = text(join(home, file), 256 * 1024, home)
    if (!source) continue
    for (const line of source.split(/\r?\n/)) {
      const raw = location(line)
      if (!raw) continue
      if (++candidates > 24) return
      const program = installed(raw, home)
      if (program) return program
    }
  }
}

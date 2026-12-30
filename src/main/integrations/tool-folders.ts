// Where the official installers of Git and of the GitHub and Google Cloud command-line tools put them. An app started from the
// desktop does not see what an installer added to a terminal's search path, and an owner who has just installed one
// should not have to restart anything.
import { randomUUID } from 'node:crypto'
import { accessSync, constants, existsSync, lstatSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, delimiter, dirname, isAbsolute, join, win32 } from 'node:path'
import { findProgram, pathOf } from '../publish/commands'
import { shellGcloud } from './shell-sdk'

export function toolFolders(home: string, parent: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string[] {
  if (platform === 'win32') {
    const { join } = win32
    const programs = [parent.ProgramFiles, parent['ProgramFiles(x86)'], parent.LOCALAPPDATA].filter((v): v is string => !!v)
    return [...programs.flatMap(dir => [join(dir, 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin'), join(dir, 'GitHub CLI')]), ...gitFolders(parent, platform)]
  }
  return [join(home, 'google-cloud-sdk', 'bin'), '/usr/local/google-cloud-sdk/bin', '/usr/lib/google-cloud-sdk/bin', '/opt/homebrew/share/google-cloud-sdk/bin', '/snap/bin']
}

/** A program started from the desktop gets no language settings, and a shell without them counts bytes instead of letters: it
 * puts the cursor in the wrong place as soon as a line holds Chinese. Terminal apps set one too. */
export function textLocale(system: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): { LANG?: string } {
  if (platform === 'win32' || system.LANG || system.LC_ALL || system.LC_CTYPE) return {}
  return { LANG: platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' }
}

/** Installer paths for the Local desktop. Keep the same lookup order in the inventory,
 * its shortcut commands and new interactive terminals, even when started from Finder. */
export function localToolEnvironment(system: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const home = system.HOME || system.USERPROFILE
  const key = system.PATH === undefined && system.Path !== undefined ? 'Path' : 'PATH'
  const paths = [...(system[key] ?? '').split(delimiter), ...(home ? [join(home, '.local', 'bin'), ...toolFolders(home, system)] : []),
    '/opt/homebrew/bin', '/usr/local/bin']
  return { ...system, ...textLocale(system), [key]: [...new Set(paths.filter(isAbsolute))].join(delimiter) }
}

/** Where Git's Windows installer puts it: for everybody, or for one person. */
export function gitFolders(parent: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string[] {
  if (platform !== 'win32') return []
  return [parent.ProgramFiles, parent.LOCALAPPDATA && win32.join(parent.LOCALAPPDATA, 'Programs')]
    .filter((v): v is string => !!v).map(dir => win32.join(dir, 'Git', 'cmd'))
}

/** The search path of the program that started Planaria, plus the folder of a Git installed since then. */
export function withGit(parent: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  const name = Object.keys(parent).find(key => key.toUpperCase() === 'PATH') ?? 'PATH'
  const known = (parent[name] ?? '').split(win32.delimiter)
  const more = gitFolders(parent, platform).filter(dir => !known.some(at => at.replace(/\\$/, '').toLowerCase() === dir.toLowerCase()))
  return more.length ? { ...parent, [name]: [...known, ...more].filter(Boolean).join(win32.delimiter) } : parent
}

/**
 * How to start gcloud. On Windows it is a .cmd file, which Node.js refuses to start without a shell, so start the
 * Python that Google ships next to it with the same script the .cmd file runs.
 */
export function gcloudCommand(env: NodeJS.ProcessEnv, windows = process.platform === 'win32'): { file: string; args: string[] } {
  const exe = profileProgram('gcloud', env)
  if (!windows) return { file: exe ?? 'gcloud', args: [] }
  for (const dir of exe ? [dirname(exe)] : (env.PATH ?? env.Path ?? '').split(delimiter).filter(isAbsolute)) {
    const root = join(dir, '..')
    const python = join(root, 'platform', 'bundledpython', 'python.exe')
    const script = join(root, 'lib', 'gcloud.py')
    if (existsSync(join(dir, 'gcloud.cmd')) && existsSync(python) && existsSync(script)) return { file: python, args: [script] }
  }
  return { file: 'gcloud', args: [] }
}

/** Whether a tool is installed where this profile looks. */
export const hasTool = (name: 'gh' | 'gcloud', env: NodeJS.ProcessEnv) => !!profileProgram(name, env)

export type ProfileTool = 'gcloud' | 'gh'

/** Only accept the file the user picked in the native chooser. Never search Downloads or
 * add an arbitrary folder of sibling programs to PATH. Re-confirm replacements after upgrades. */
function selectedFile(name: ProfileTool, path: string) {
  const expected = process.platform === 'win32' ? (name === 'gh' ? 'gh.exe' : 'gcloud.cmd') : name
  if (!isAbsolute(path) || basename(path) !== expected || /[\p{C}]/u.test(path)) return
  const file = realpathSync(path)
  const stat = statSync(file)
  if (!stat.isFile() || !stat.size) return
  accessSync(file, constants.X_OK)
  if (name === 'gcloud') {
    const root = dirname(dirname(file))
    if (!existsSync(join(root, 'lib', 'gcloud.py'))) return
    if (process.platform === 'win32' && !existsSync(join(root, 'platform', 'bundledpython', 'python.exe'))) return
  }
  return { path, file, dev: stat.dev, ino: stat.ino, mtime: stat.mtimeMs, size: stat.size }
}

function preference(name: ProfileTool, env: NodeJS.ProcessEnv) {
  const home = env.HOME
  if (!home || !isAbsolute(home) || basename(home) !== 'home') return
  const config = name === 'gh' ? env.GH_CONFIG_DIR : env.CLOUDSDK_CONFIG
  if (config !== join(home, '.config', name)) return
  return join(dirname(home), name + '-program.json')
}

export async function rememberProgram(name: ProfileTool, env: NodeJS.ProcessEnv, path: string,
  confirm: (resolved: string) => Promise<boolean>) {
  const save = preference(name, env)
  const picked = selectedFile(name, path)
  if (!save || !picked) throw new Error('Select an installed command-line tool.')
  if (!await confirm(picked.file)) return false
  const data = JSON.stringify(picked)
  if (JSON.stringify(selectedFile(name, path)) !== data) throw new Error('The selected program changed. Select it again.')
  const temp = save + '.' + randomUUID()
  writeFileSync(temp, data, { flag: 'wx', mode: 0o600 })
  renameSync(temp, save)
  return true
}

export function resolveTool(name: ProfileTool, env: NodeJS.ProcessEnv): { file: string; source: 'selected' | 'path' | 'shell' } | undefined {
  const record = preference(name, env)
  if (record && existsSync(record)) {
    try {
      const info = lstatSync(record)
      if (!info.isFile() || info.size > 16384) return
      const raw = readFileSync(record, 'utf8')
      const picked = JSON.parse(raw)
      if (typeof picked?.path === 'string' && JSON.stringify(selectedFile(name, picked.path)) === raw) return { file: picked.file, source: 'selected' }
    } catch { /* an updated or removed program needs a new selection */ }
    return
  }
  const file = findProgram(name, env)
  if (file) return { file, source: 'path' }
  const sdk = name === 'gcloud' && shellGcloud(env)
  if (sdk) return { file: sdk, source: 'shell' }
}

export function profileProgram(name: ProfileTool, env: NodeJS.ProcessEnv): string | undefined {
  return resolveTool(name, env)?.file
}

/** Only interactive terminals need the SDK bin directory on their PATH. Passive checks use
 * the exact gcloud file, and never search that directory for unrelated tools. */
export function interactiveToolEnvironment(env: NodeJS.ProcessEnv) {
  if (process.platform === 'win32') return env
  const program = resolveTool('gcloud', env)
  if (program?.source !== 'shell') return env
  return { ...env, PATH: [pathOf(env), dirname(program.file)].filter(Boolean).join(delimiter) }
}

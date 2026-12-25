import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { findProgram } from '../publish/commands'

// A desktop launch does not source nvm. Resolve only the default installation, without
// running dotfiles, interpreting alias values as paths, or mixing CLIs from other versions.
function defaultNodeBin(home: string) {
  try {
    const base = join(home, '.nvm')
    const file = join(base, 'alias', 'default')
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.size > 64) return
    const value = readFileSync(file, 'utf8').trim()
    const selector = /^(?:node|stable)$/.test(value) ? '' : /^v?(\d{1,5}(?:\.\d{1,5}){0,2})$/.exec(value)?.[1]
    if (selector === undefined) return
    const versions = join(base, 'versions', 'node')
    const [version] = readdirSync(versions, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && /^v\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(entry.name))
      .map(entry => entry.name)
      .filter(name => !selector || name === 'v' + selector || name.startsWith('v' + selector + '.'))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    if (!version) return
    const bin = join(versions, version, 'bin')
    if (findProgram('node', { PATH: bin })) return bin
  } catch { /* nvm is optional */ }
}

/** Shared by the welcome screen, profile checks and profile terminals. Keep all profile
 * settings intact. The installer paths are fallbacks, never a source of account settings. */
export function agentEnvironment(base: NodeJS.ProcessEnv, home = homedir()): NodeJS.ProcessEnv {
  if (process.platform === 'win32' || !isAbsolute(home) || home.includes(delimiter)) return base
  const extra = [join(home, '.local', 'bin'), join(home, '.opencode', 'bin'),
    '/opt/homebrew/bin', '/opt/homebrew/opt/node@24/bin', '/usr/local/bin']
  const node = defaultNodeBin(home)
  if (node) extra.push(node)
  const path = [...(base.PATH ?? '').split(delimiter).filter(isAbsolute), ...extra]
  return { ...base, PATH: [...new Set(path)].join(delimiter) }
}

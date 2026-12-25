import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { join } from 'node:path'
import { defaultChromeDataDirs } from './lanes'
import { claudeExtensionId as id } from './profiles'
import type { ClaudeExtension } from '../domain/claude-browser'

const unknown: ClaudeExtension = { state: 'unknown' }
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT'
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

// Chrome stores the extension registration in Secure Preferences or Preferences,
// depending on the platform. Read only in the verified profile, never return
// preferences to the renderer, and never inspect extension storage or cookies.
async function metadata(file: string, limit: number) {
  const stat = await lstat(file)
  if (!stat.isFile() || stat.size > limit) throw Error('Unsupported metadata')
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const current = await handle.stat()
    if (!current.isFile() || current.ino !== stat.ino || current.size > limit) throw Error('Metadata changed')
    const value: unknown = JSON.parse(await handle.readFile('utf8'))
    if (!record(value)) throw Error('Invalid metadata')
    return value
  } finally { await handle.close() }
}

async function registration(directory: string) {
  for (const name of ['Secure Preferences', 'Preferences']) {
    try {
      const { extensions } = await metadata(join(directory, name), 16 * 1024 * 1024)
      if (record(extensions) && record(extensions.settings) && Object.hasOwn(extensions.settings, id))
        return extensions.settings[id]
    } catch (e) {
      if (!missing(e)) throw e
    }
  }
}

function supported(version: string) {
  const [major, minor = 0, patch = 0] = version.split('.').map(Number)
  // https://code.claude.com/docs/en/chrome#prerequisites
  return major > 1 || (major === 1 && (minor > 0 || patch >= 36))
}

/** A disk preflight, not proof of a running extension or a Claude login.
 * Do not infer enabled from a leftover version folder or a similar extension. */
export async function inspectClaudeExtension(directory: string, root = defaultChromeDataDirs()[0]): Promise<ClaudeExtension> {
  if (!/^(?:Default|Profile [0-9]+)$/.test(directory)) return unknown
  const profile = join(root, directory)
  try {
    if (!(await lstat(profile)).isDirectory()) return unknown
    const extensions = join(profile, 'Extensions')
    const installation = join(extensions, id)
    for (const folder of [extensions, installation]) {
      const stat = await lstat(folder).catch(e => { if (!missing(e)) throw e })
      if (!stat) return { state: 'missing' }
      if (!stat.isDirectory()) return unknown
    }
    const entry = await registration(profile)
    if (!record(entry)) return unknown
    // Older releases use state=1, newer ones omit state and use an empty
    // disable_reasons list. Explicit disable/block signals always win.
    const reasons = entry.disable_reasons
    if ((entry.state !== undefined && entry.state !== 1) || entry.blacklist || entry.blocklist_state ||
        entry.blacklist_state || entry.did_escalate_permissions || entry.blocklist ||
        (reasons !== undefined && (Array.isArray(reasons) ? reasons.length !== 0 : reasons !== 0)))
      return { state: 'disabled' }
    if (entry.state !== 1 && reasons === undefined) return unknown
    if (entry.from_webstore !== true || typeof entry.path !== 'string') return unknown
    // Never follow an arbitrary absolute path from the settings file.
    const parts = entry.path.replaceAll('\\', '/').split('/')
    if (parts.length !== 2 || parts[0] !== id) return unknown
    const version = /^(\d{1,5}(?:\.\d{1,5}){0,3})_\d+$/.exec(parts[1])?.[1]
    if (!version || version.split('.').some(n => Number(n) > 65535)) return unknown
    const versionDir = join(installation, parts[1])
    if (!(await lstat(versionDir)).isDirectory()) return unknown
    const manifest = await metadata(join(versionDir, 'manifest.json'), 1024 * 1024)
    if (manifest.version !== version || manifest.manifest_version !== 3 ||
        (record(entry.manifest) && entry.manifest.version !== version)) return unknown
    return { state: supported(version) ? 'installed' : 'outdated', version }
  } catch { return unknown }
}

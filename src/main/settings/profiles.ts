import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChromeProfile } from '../browser/profiles'
import type { SessionProfile } from '../domain/model'

interface Record extends SessionProfile {
  // A non-secret, random installation identifier, unique to the extension's Chrome profile.
  installation?: string
  // A profile-scoped comparison of the Claude account and organization, never a credential.
  claudeIdentity?: string
}
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

/** Profile IDs are random. Neither a display name nor a Chrome directory is used as a path. */
export class ProfileRegistry {
  private readonly file: string
  private rows: Record[]

  constructor(root: string) {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    this.file = join(root, 'profiles.json')
    try {
      this.rows = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!Array.isArray(this.rows) || this.rows.some((p) => !uuid.test(p.id))) throw new Error('Invalid profile registry')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      this.rows = []
    }
  }

  private save(rows: Record[]) {
    writeFileSync(this.file + '.tmp', JSON.stringify(rows, null, 2), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    this.rows = rows
  }

  list(): SessionProfile[] {
    return this.rows.map(({ installation, claudeIdentity, ...profile }) => profile)
  }

  create(name: string, chrome?: ChromeProfile): SessionProfile {
    const label = name.trim()
    if (!label || label.length > 100 || /[\x00-\x1f]/.test(label)) throw new Error('Choose a short profile name')
    const existing = this.list().find((p) => chrome
      ? p.directory === chrome.directory && p.email?.toLowerCase() === chrome.email?.toLowerCase()
      : !p.directory && p.name.toLowerCase() === label.toLowerCase())
    if (existing) return existing
    const profile = { id: randomUUID(), name: label, directory: chrome?.directory, email: chrome?.email }
    this.save([...this.rows, profile])
    return profile
  }

  /** Linking is explicit and keeps the ID, slot and all account/project data. Trust
   * in either extension must not transfer to a newly selected browser. */
  linkChrome(id: string, chrome: ChromeProfile): SessionProfile {
    const previous = this.rows.find(r => r.id === id)
    if (!previous || !/^(?:Default|Profile [0-9]+)$/.test(chrome.directory)) throw new Error('Unknown profile')
    const same = (p: Record) => p.directory === chrome.directory &&
      (p.email ?? '').toLowerCase() === (chrome.email ?? '').toLowerCase()
    if (this.rows.some(p => p.id !== id && same(p))) throw new Error('This Chrome profile is already linked. Choose another one.')
    if (!same(previous)) {
      const updated: Record = { id, name: previous.name, directory: chrome.directory, email: chrome.email }
      this.save(this.rows.map(p => p.id === id ? updated : p))
    }
    return this.list().find(p => p.id === id)!
  }

  claudeIdentity(id: string): string | undefined {
    return this.rows.find(p => p.id === id)?.claudeIdentity
  }

  rememberClaude(profile: SessionProfile, identity: string) {
    const current = this.rows.find(p => p.id === profile.id)
    if (!current?.directory || current.directory !== profile.directory || current.email !== profile.email ||
        !/^[a-f0-9]{64}$/.test(identity)) throw new Error('Chrome profile unavailable or changed. Refresh the list.')
    this.save(this.rows.map(p => p.id === profile.id ? { ...p, claudeIdentity: identity } : p))
  }

  paired(id: string): boolean {
    return this.rows.some((p) => p.id === id && !!p.installation)
  }

  /** First explicit consent pairs the profile. Never silently move it to another browser. */
  bind(id: string, installation: unknown): boolean {
    if (typeof installation !== 'string' || !uuid.test(installation)) return false
    const target = this.rows.find((p) => p.id === id)
    if (!target) return false
    if (target.installation) return target.installation === installation
    if (this.rows.some((p) => p.installation === installation)) return false
    this.save(this.rows.map((p) => p.id === id ? { ...p, installation } : p))
    return true
  }
}

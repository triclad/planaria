// Remembers which sites the owner has signed in to in this profile's Chrome, and opens the ones that are left.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ConnectionView } from '../domain/accounts'
import type { ServiceView } from '../domain/infrastructure'
import { isSite, parseSiteMarks, prepareView, siteIds, sites, type PrepareView, type SiteId, type SiteMark, type SiteMarks } from '../domain/prepare'
import { boundedFile } from '../release/manifest'

export interface PrepareHost {
  chrome(): { directory?: string; email?: string }
  services(): ServiceView[]
  connections(): ConnectionView[]
  /** Only the Chrome that is linked to this profile. */
  open(url: string): Promise<void>
  /** Asks the owner, then checks the saved accounts with each service's own tool. */
  verify(): Promise<void>
  now?(): number
}

export class Preparation {
  private readonly file: string
  private opening = false
  constructor(root: string, private host: PrepareHost) { this.file = join(root, 'prepare.json') }

  /** Sign-ins belong to one Chrome. After another one is linked, they have to be confirmed again. */
  private chrome() {
    const { directory, email } = this.host.chrome()
    return directory && createHash('sha256').update(JSON.stringify([directory, (email ?? '').toLowerCase()])).digest('hex')
  }
  private marks(): SiteMarks {
    if (!existsSync(this.file)) return {}
    try {
      const saved = JSON.parse(boundedFile(this.file, 8192))
      const marks = parseSiteMarks(saved.sites)
      if (saved.chrome === this.chrome()) return marks
      return Object.fromEntries(Object.entries(marks).map(([id, { needed }]) => [id, needed === undefined ? {} : { needed }]))
    } catch { return {} } // Only reminders; the owner confirms again.
  }
  private mark(id: SiteId, change: SiteMark) {
    const marks = this.marks()
    marks[id] = { ...marks[id], ...change }
    const temp = this.file + '.' + randomUUID()
    writeFileSync(temp, JSON.stringify({ version: 1, chrome: this.chrome(), sites: marks }), { mode: 0o600, flag: 'wx' })
    renameSync(temp, this.file)
  }
  private site(input: unknown): SiteId {
    if (!isSite(input)) throw new Error('Choose a supported service.')
    return input
  }
  private now() { return (this.host.now ?? Date.now)() }

  view(): PrepareView {
    return prepareView(!!this.host.chrome().directory, this.marks(), this.host.services(), this.host.connections())
  }
  private async show(ids: SiteId[]) {
    if (this.opening) return this.view()
    this.opening = true
    try {
      for (const id of ids) {
        const chrome = this.chrome()
        await this.host.open(sites[id].page)
        // Looking at a page again does not undo what the owner confirmed.
        if (this.chrome() === chrome && this.marks()[id]?.web !== 'confirmed') this.mark(id, { web: 'opened', at: this.now() })
      }
    } finally { this.opening = false }
    return this.view()
  }
  /** The window names a site. It never sends an address. */
  open(input: unknown) { return this.show([this.site(input)]) }
  /** Every needed site that is not confirmed yet, one tab each. */
  openRest() {
    const rows = this.view().rows
    return this.show(siteIds.filter(id => rows.some(row => row.id === id && row.needed && row.web !== 'confirmed')))
  }
  confirm(input: unknown, signedIn: unknown) {
    const id = this.site(input)
    if (!this.chrome()) throw new Error('Choose a Chrome profile first')
    this.mark(id, signedIn === true ? { web: 'confirmed', at: this.now() } : { web: undefined, at: undefined })
    return this.view()
  }
  need(input: unknown, needed: unknown) {
    this.mark(this.site(input), { needed: needed === true })
    return this.view()
  }
  async check() {
    await this.host.verify()
    return this.view()
  }
}

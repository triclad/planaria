// Remembers how far the owner is with each new account of this profile and opens the provider's page in its Chrome.
import { randomUUID } from 'node:crypto'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Connection, ConnectionView } from '../domain/accounts'
import { isResource, openingKind, openingMail, openingRows, openings, parseMarks, type OpeningMark, type OpeningsView } from '../domain/openings'
import type { ResourceId } from '../domain/resources'
import { boundedFile } from '../release/manifest'

export interface OpeningsHost {
  profile(): { linked: boolean; email?: string }
  connections(): ConnectionView[]
  /** The same rules as an account typed in by hand. */
  save(connection: Connection): void
  open(url: string): Promise<void>
  now?(): number
}

export class AccountOpenings {
  private readonly file: string
  constructor(root: string, private host: OpeningsHost) { this.file = join(root, 'openings.json') }

  private marks() {
    if (!existsSync(this.file)) return {}
    try { return parseMarks(JSON.parse(boundedFile(this.file, 8192))) } catch { return {} } // Only a reminder; start again.
  }
  private mark(id: ResourceId, step?: OpeningMark['step']) {
    const marks = this.marks()
    if (step) marks[id] = { step, at: (this.host.now ?? Date.now)() }
    else delete marks[id]
    const temp = this.file + '.' + randomUUID()
    writeFileSync(temp, JSON.stringify(marks), { mode: 0o600, flag: 'wx' })
    renameSync(temp, this.file)
  }
  /** An account that is already here is never replaced from this window. */
  private vacant(input: unknown): ResourceId {
    if (!isResource(input)) throw new Error('Choose a supported service.')
    if (this.host.connections().some(row => row.id === input)) throw new Error('Account changed. Reopen Accounts & connections.')
    return input
  }

  view(): OpeningsView {
    return { rows: openingRows(this.marks(), this.host.connections()), ...this.host.profile() }
  }
  /** The window names a service and a listed page. It never sends an address. */
  async open(input: unknown, choice: unknown = 0) {
    const id = this.vacant(input)
    const page = Number.isInteger(choice) ? openings[id].pages[choice as number] : undefined
    if (!page) throw new Error('Choose a supported service.')
    await this.host.open(page.url)
    // Reopening the page does not take an application back.
    if (this.marks()[id]?.step !== 'review') this.mark(id, 'opened')
    return this.view()
  }
  async mail(input: unknown) {
    const id = this.vacant(input)
    const url = openingMail(id)
    if (!url || !this.host.profile().linked || !this.host.profile().email) throw new Error('Choose a Chrome profile first')
    await this.host.open(url)
  }
  /** The owner has applied and the provider is still looking at it. */
  review(input: unknown) {
    const id = this.vacant(input)
    if (!openings[id].review) throw new Error('Choose a supported service.')
    this.mark(id, 'review')
    return this.view()
  }
  reset(input: unknown) {
    this.mark(this.vacant(input))
    return this.view()
  }
  /** Links the name the owner gives. It stays unverified, because nothing has been read from the provider. */
  finish(input: unknown, account: unknown) {
    const id = this.vacant(input)
    if (openingKind(id) !== 'manual') throw new Error('Choose a supported service.')
    this.host.save({ id, via: 'browser', account: typeof account === 'string' ? account.trim() : '' })
    this.mark(id)
    return this.view()
  }
}

import { randomUUID } from 'node:crypto'
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inventoryLifetimeMs, isNative, type AccountsView, type Connection, type ConnectionView, type Inventory, type NativeId } from '../domain/accounts'
import { providers, resourceIds, type ResourceId } from '../domain/resources'
import { translate, type Language, type Parameters } from '../domain/language'
import { connectionMessages } from '../domain/locales/connection'
import type { ProfileRuntime } from '../terminals/profile-env'
import { boundedFile, digest, ReleaseError, requireRelease } from '../release/manifest'
import { googleIdentity } from './ga4'
import { discoverGitHub } from './github-discovery'
import { discoverGoogle } from './google-discovery'

type Row = { connection: Connection; revision: string; endpoint?: string }
/** `earlier` is a passed check from before a restart: when it was, without the list it returned. */
type Check = { revision: string; checkedAt: number; inventory?: Inventory; earlier?: true }
interface Host {
  language(): Language
  changed(): void
  /** Explicit edits and checks in Accounts also retire the infrastructure panel's older readings. */
  invalidate?(id: ResourceId, edited: boolean): void
  busy(): boolean
  approve(title: string, detail: string): Promise<boolean>
  verifyBrowser(): Promise<void>
  login(id: NativeId, done: () => void): string
}

const changed = 'Account changed. Reopen Accounts & connections.'
const unavailable = 'Wait for the current sign-in, verification or release operation.'
const invalid = 'Check the connection method and public account identifier.'
const missing = 'Select a server configured in Profile setup.'
const elsewhere = 'Sign in to Cloudflare in the infrastructure profile.'

function service(id: unknown): asserts id is ResourceId {
  requireRelease(typeof id === 'string' && Object.hasOwn(providers, id), 'Choose a supported service.')
}

export function parseConnection(input: unknown): Connection {
  requireRelease(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).every(k => ['id','via','account','server','serviceAccount','quotaProject'].includes(k)), invalid)
  const { id, via, account, server, serviceAccount, quotaProject } = input as Connection
  service(id)
  requireRelease(typeof account === 'string' && account.length <= 254 &&
    /^[\p{L}\p{N}][\p{L}\p{N}._+@-]*$/u.test(account) &&
    !/^(gh[pousr]_|github_pat_|glpat-|ph[cx]_|sk-|AKIA|AIza|ya29\.|eyJ[\w-]+\.)/i.test(account), invalid)
  if (via === 'native') {
    requireRelease(isNative(id) && server === undefined, invalid)
    if (id === 'cloudflare') {
      requireRelease(/^[^@]+@[^@]+$/.test(account) && serviceAccount === undefined && quotaProject === undefined, invalid)
      return { id, via, account: account.toLowerCase() }
    }
    if (id !== 'github') return { id, via, ...googleIdentity({ account, serviceAccount, quotaProject }) }
    requireRelease(/^[a-z0-9][a-z0-9_-]{0,38}$/i.test(account) && serviceAccount === undefined && quotaProject === undefined,
      'Enter the expected GitHub login.')
    return { id, via, account: account.toLowerCase() }
  }
  requireRelease(serviceAccount === undefined && quotaProject === undefined, invalid)
  if (via === 'mcp') {
    requireRelease(typeof server === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(server), missing)
    return { id, via, account, server }
  }
  requireRelease(via === 'browser' && server === undefined, invalid)
  return { id, via, account }
}

export async function inspect(env: NodeJS.ProcessEnv, connection: Connection) {
  const { id, via, account } = connection
  requireRelease(via === 'native' && isNative(id), invalid)
  requireRelease(id !== 'cloudflare', elsewhere)
  return id === 'github' ? discoverGitHub(env, account) : discoverGoogle(env, id, connection)
}

// Only non-secret account preferences persist. A verified list is local to this
// profile process and cannot authorize a release, write or subsequent API call.
export class AccountCenter {
  private readonly path: string
  private readonly checks = new Map<ResourceId, Check>()
  private pending = false
  private signingIn = false

  constructor(private runtime: ProfileRuntime, private host: Host, private discoverTargets = inspect) {
    this.path = join(runtime.root, 'connections.json')
    this.recall()
  }

  get loginActive() { return this.signingIn }

  private t(key: string, params?: Parameters) {
    return translate(this.host.language(), connectionMessages, key, params)
  }

  private rows(): Row[] {
    if (!existsSync(this.path)) return []
    try {
      const data = JSON.parse(boundedFile(this.path, 32768))
      if (!Array.isArray(data) || data.length > resourceIds.length) throw new Error()
      const seen = new Set<ResourceId>()
      return data.map(({ connection: input, revision, endpoint }) => {
        const connection = parseConnection(input)
        if (seen.has(connection.id) || typeof revision !== 'string' || !/^[a-f0-9-]{36}$/.test(revision)) throw new Error()
        seen.add(connection.id)
        if (connection.via !== 'mcp') return { connection, revision }
        if (typeof endpoint !== 'string' || !/^[a-f0-9]{64}$/.test(endpoint)) throw new Error()
        return { connection, revision, endpoint }
      })
    } catch {
      throw new ReleaseError('Invalid profile connection settings. Check connections.json.')
    }
  }

  private current(id: ResourceId, revision: string): Row {
    service(id)
    const row = this.rows().find(r => r.connection.id === id)
    requireRelease(row && row.revision === revision, changed)
    return row
  }

  private get checksPath() { return join(this.runtime.root, 'connection-checks.json') }
  /** Which saved accounts passed a check, and when. No account name, list or credential is in this file. */
  private recall() {
    try {
      if (!existsSync(this.checksPath)) return
      const data: unknown = JSON.parse(boundedFile(this.checksPath, 8192))
      if (!Array.isArray(data)) return
      for (const { id, revision, checkedAt } of data) {
        if (Object.hasOwn(providers, id) && typeof revision === 'string' && Number.isSafeInteger(checkedAt) && checkedAt > 0 && checkedAt <= Date.now())
          this.checks.set(id, { revision, checkedAt, earlier: true })
      }
    } catch { this.checks.clear() }
  }
  private remember() {
    const passed = [...this.checks].filter(([, check]) => check.inventory || check.earlier)
      .map(([id, { revision, checkedAt }]) => ({ id, revision, checkedAt }))
    const file = this.checksPath + '.' + randomUUID()
    try {
      writeFileSync(file, JSON.stringify(passed), { mode: 0o600, flag: 'wx' })
      renameSync(file, this.checksPath)
    } catch {
      // Without a current record, nothing may look connected after a restart.
      for (const path of [file, this.checksPath]) try { rmSync(path, { force: true }) } catch { /* the folder is not writable */ }
    }
  }

  private discardChecks(id: ResourceId) {
    this.checks.delete(id)
    // Google-backed inventories describe the previous CLI identity until a fresh verification.
    if (id === 'gcp') {
      this.checks.delete('firebase')
      this.checks.delete('ga4')
    }
    this.remember()
  }
  private write(rows: Row[], id: ResourceId, fromInfrastructure = false) {
    const file = this.path + '.' + randomUUID()
    writeFileSync(file, JSON.stringify(rows), { mode: 0o600, flag: 'wx' })
    renameSync(file, this.path)
    this.discardChecks(id)
    if (!fromInfrastructure) this.host.invalidate?.(id, true)
    this.host.changed()
    return this.view()
  }

  private describe({ connection, revision, endpoint }: Row): ConnectionView {
    const { id, server, via } = connection
    const row = { ...connection, revision }
    if (via === 'mcp' && !this.runtime.prefs.servers.some(s => s.name === server && digest(s.url) === endpoint))
      return { ...row, status: 'stale' }
    if (via === 'browser' && !this.runtime.profile.directory)
      return { ...row, status: 'unverified', reviewOnly: true }
    const check = this.checks.get(id)
    if (!check || check.revision !== revision) return { ...row, status: 'unverified' }
    const { checkedAt, inventory } = check
    if (check.earlier) return { ...row, status: 'expired', checkedAt }
    if (!inventory) return { ...row, status: 'failed' }
    const age = Date.now() - checkedAt
    if (age < 0 || age >= inventoryLifetimeMs) {
      return { ...row, status: 'expired', checkedAt }
    }
    return { ...row, status: 'verified', checkedAt, inventory }
  }

  view(): AccountsView {
    return {
      connections: this.rows().map(row => this.describe(row)),
      servers: this.runtime.prefs.servers.map(s => ({ name: s.name, host: new URL(s.url).host }))
    }
  }

  private idle() {
    requireRelease(!this.host.busy() && !this.pending && !this.signingIn, unavailable)
  }

  save(input: unknown, revision?: string) {
    this.idle()
    const connection = parseConnection(input)
    const { id, via } = connection
    const rows = this.rows()
    requireRelease(rows.find(r => r.connection.id === id)?.revision === revision, changed)
    const row: Row = { connection, revision: randomUUID() }
    if (via === 'mcp') {
      const server = this.runtime.prefs.servers.find(s => s.name === connection.server)
      requireRelease(server, missing)
      row.endpoint = digest(server.url)
    }
    // An expected public username is enough to prepare a review. This never signs in,
    // binds Chrome or grants tab access. Product adoption checks the profile separately.
    return this.write([...rows.filter(r => r.connection.id !== id), row], id)
  }

  async forget(id: ResourceId, revision: string) {
    this.idle()
    const { connection } = this.current(id, revision)
    if (!await this.host.approve(this.t('Forget this profile default?'), [
      this.runtime.profile.name, providers[id].name, connection.account, connection.serviceAccount,
      this.t('Product bindings and provider authorizations will remain in place.')
    ].filter(Boolean).join('\n'))) return this.view()
    this.idle()
    this.current(id, revision)
    return this.write(this.rows().filter(r => r.connection.id !== id), id)
  }

  async discover(id: ResourceId, revision: string, signal?: AbortSignal) {
    this.idle()
    const { connection } = this.current(id, revision)
    requireRelease(connection.via === 'native' && isNative(id), invalid)
    this.pending = true
    try {
      if (!await this.host.approve(this.t('Verify account and list resources?'), [
        this.runtime.profile.name, providers[id].name, connection.account,
        connection.serviceAccount && this.t('Service account · {name}', { name: connection.serviceAccount }),
        connection.quotaProject && this.t('Quota project · {name}', { name: connection.quotaProject }),
        this.t('Read resource names and IDs. This uses API quota. Results stay in memory for up to 15 minutes. No write access is granted.')
      ].filter(Boolean).join('\n'))) return this.view()
      signal?.throwIfAborted()
      this.current(id, revision)
      requireRelease(!this.host.busy(), unavailable)
      const siblings = (['firebase', 'ga4'] as const).flatMap(other => { const check = this.checks.get(other); return check ? [[other, check] as const] : [] })
      this.discardChecks(id)
      this.host.invalidate?.(id, false)
      this.host.changed()
      try {
        const inventory = await this.discoverTargets(this.runtime.env, connection)
        this.current(id, revision)
        this.checks.set(id, { revision, inventory, checkedAt: Date.now() })
        // The same Google account passed again, so what was signed in through it still is. Its lists are read again.
        if (id === 'gcp') for (const [other, check] of siblings) if (check.inventory || check.earlier)
          this.checks.set(other, { revision: check.revision, checkedAt: check.checkedAt, earlier: true })
        this.remember()
      } catch (error) {
        this.checks.set(id, { revision, checkedAt: Date.now() })
        throw error instanceof ReleaseError ? error : new ReleaseError('Account verification failed. Check sign-in and access.')
      } finally {
        this.host.changed()
      }
      return this.view()
    } finally {
      this.pending = false
    }
  }

  /**
   * The infrastructure profile has just read this account itself, so it becomes the default together with what was
   * seen. Without an inventory an earlier list is dropped: the account can no longer be read.
   */
  keep(input: Connection, inventory?: Inventory) {
    const connection = parseConnection(input)
    const { id } = connection
    const rows = this.rows()
    const known = rows.find(r => r.connection.id === id)
    const same = known && JSON.stringify(parseConnection(known.connection)) === JSON.stringify(connection)
    const revision = same ? known.revision : randomUUID()
    if (!same) this.write([...rows.filter(r => r.connection.id !== id), { connection, revision }], id, true)
    if (inventory) { this.checks.set(id, { revision, inventory, checkedAt: Date.now() }); this.remember() }
    else this.discardChecks(id)
    this.host.changed()
  }

  // Re-read the authoritative account and inventory immediately before a product adopts a target.
  selection(id: ResourceId, revision: string, target: string) {
    this.idle()
    const row = this.current(id, revision)
    const current = this.describe(row)
    requireRelease(!current.reviewOnly, 'Choose a Chrome profile first')
    requireRelease(current.status !== 'stale', changed)
    if (current.via === 'native') requireRelease(current.inventory?.resources.some(item => item.target === target && !item.readOnly),
      'Verify this account again and select a listed resource.')
    return row.connection
  }

  async login(id: ResourceId) {
    this.idle()
    service(id)
    requireRelease(id !== 'cloudflare', elsewhere)
    requireRelease(isNative(id) && this.runtime.browserLauncher && this.runtime.profile.directory, 'Choose a Chrome profile first')
    const row = this.rows().find(r => r.connection.id === id)
    const command = id === 'github' ? 'gh auth login --web' : 'gcloud auth login --no-launch-browser'
    const profile = this.runtime.profile
    if (!await this.host.approve(this.t('Start CLI sign-in?'), [
      profile.name, profile.directory, row?.connection.account, command,
      this.t('This can change the active CLI account for this profile. Open terminal links in the linked Chrome and verify the identity before granting access.')
    ].filter(Boolean).join('\n'))) return
    await this.host.verifyBrowser()
    this.idle()
    this.signingIn = true
    const owner = id === 'github' ? 'github' : 'gcp'
    this.discardChecks(owner)
    this.host.invalidate?.(owner, false)
    this.host.changed()
    const done = () => { this.signingIn = false; this.host.changed() }
    try { return this.host.login(id, done) }
    catch { done(); throw new ReleaseError('Account sign-in failed. Check that the CLI is installed.') }
  }
}

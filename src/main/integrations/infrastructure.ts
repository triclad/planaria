// The infrastructure profile at work: signs in, looks, remembers the owner's defaults and hands them to products.
// The rules are in domain/infrastructure.ts. Accounts live where they always did (AccountCenter, connections.json), so
// the accounts page, the resources of a product, releases and reports all see the same sign-in. This file adds only
// the default target of each service, in infrastructure.json.
import { randomUUID } from 'node:crypto'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { finding, type Finding, type Registrar } from '../domain/enrollment'
import { verificationPage } from '../domain/verification'
import type { PagePurpose } from '../domain/embedded-page'
import { linkChromeFirst } from '../domain/account-browser'
import type { Connection, ConnectionView, Inventory } from '../domain/accounts'
import type { BootstrapInput } from '../domain/bootstrap'
import {
  connected, connectionOf, checkScope, googleService, registrationPage, inheritance, isService, judge, pages, signupPages, consolePages, type PageId, parseChecklist, productTarget, relation, serviceIds, services, settle, type ConnectOptions,
  type InfrastructureView, type Offer, type Reading, type ServiceBinding, type ServiceId, type ServiceView, type SigningView, type Target
} from '../domain/infrastructure'
import type { AccountAction } from '../domain/workbench'
import type { Product } from '../domain/model'
import type { ManifestView } from '../domain/release'
import type { Binding } from '../domain/resources'
import { boundedFile } from '../release/manifest'
import { googleIdentity } from './ga4'
import { readerApis, readerOf, Unreadable, type InfrastructureTools, type ToolContext } from './infrastructure-tools'

export interface InfrastructureHost {
  locate?(name: 'gh' | 'gcloud'): Promise<boolean>
  /** The accounts this profile already has, and where a checked one is kept. */
  connections(): (Connection & Partial<Pick<ConnectionView, 'status' | 'checkedAt'>>)[]
  keep(connection: Connection, inventory?: Inventory): void
  products(): Product[]
  bindings(product: string): Binding[]
  bind(product: string, connection: Connection, target: string): void
  manifest(product: Product): ManifestView | undefined
  /** owner/repository of the checkout's origin on GitHub. */
  repository(product: Product): Promise<string | undefined>
  /** The Cloudflare account a product's website is online in, from the launch guide. */
  hosted(product: Product): string | undefined
  /** The service account of the guided setup, when this profile has one. */
  serviceAccount?(): string | undefined
  /** Another part of the profile is using these sign-ins right now. */
  busy(): boolean
  approve(title: string, detail: string): Promise<boolean>
  open(url: string, purpose?: PagePurpose, code?: string): Promise<void>
  /** Invoked only for a validated URL from a live provider command. */
  authorize?(url: string): Promise<void>
  /** Whether the window has a Chrome of its own. Without one, only a sign-in on another device can start. */
  linked?(): boolean
  inline?: boolean
  dismissLogin?(): void
  text(key: string, params?: Record<string, string | number>): string
  changed(): void
  now?(): number
}
interface Saved { account: string; target?: Target; serviceAccount?: string }
interface SigningIn { stop: AbortController; view: SigningView; page?: string; bring(code: string): void }

const wait = 'Wait for the current sign-in or check to end.'
const plain = (value: unknown, max: number) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\p{C}]/u.test(value)

export class InfrastructureCenter {
  private readonly file: string
  private readonly planFile: string
  private readonly readings = new Map<ServiceId, Reading>()
  private readonly revisions = new Map<ServiceId, number>()
  private readonly looking = new Map<ServiceId, Promise<void>>()
  private readonly signing = new Map<ServiceId, SigningIn>()
  private readonly approvedGoogle = new Map<ServiceId, ToolContext>()
  private changing = false
  private readonly following = new Map<ServiceId, ReturnType<typeof setInterval>>()
  private readonly now: () => number

  constructor(root: string, private host: InfrastructureHost, private tools: InfrastructureTools) {
    this.file = join(root, 'infrastructure.json')
    this.planFile = join(root, 'connection-plan.json')
    this.now = host.now ?? (() => Date.now())
  }

  pausedPlan() {
    if (!existsSync(this.planFile)) return
    try { return parseChecklist(JSON.parse(boundedFile(this.planFile, 1024))) }
    catch { return }
  }
  savePlan(input: unknown) {
    const plan = input === null ? null : parseChecklist(input)
    if (plan === undefined) throw new Error('Invalid service checklist.')
    if (!plan && !existsSync(this.planFile)) return
    const temp = this.planFile + '.' + randomUUID()
    writeFileSync(temp, JSON.stringify(plan), { mode: 0o600, flag: 'wx' })
    renameSync(temp, this.planFile)
    this.host.changed()
  }

  // ── What is decided ────────────────────────────────────────────────────────────────────────────────────
  private saved(): Partial<Record<ServiceId, Saved>> {
    if (!existsSync(this.file)) return {}
    try {
      const rows = JSON.parse(boundedFile(this.file, 32768)).services
      const result: Partial<Record<ServiceId, Saved>> = {}
      for (const id of serviceIds) {
        const row = rows?.[id]
        if (!row || !plain(row.account, 254)) continue
        const { target } = row
        const good = target && plain(target.id, 180) && plain(target.label, 200)
        result[id] = { account: row.account, ...(good ? { target: { id: target.id, label: target.label,
          ...(/^G-[A-Z0-9]{4,16}$/.test(target.measurementId ?? '') ? { measurementId: target.measurementId } : {}) } } : {}) }
      }
      return result
    } catch { return {} } // Unreadable defaults are asked for again. Accounts are kept elsewhere.
  }
  private store(id: ServiceId, binding?: ServiceBinding) {
    const rows = this.saved()
    if (binding) rows[id] = { account: binding.account, ...(binding.target ? { target: binding.target } : {}) }
    else delete rows[id]
    const temp = this.file + '.' + randomUUID()
    writeFileSync(temp, JSON.stringify({ version: 1, services: rows }, null, 1), { mode: 0o600, flag: 'wx' })
    renameSync(temp, this.file)
  }
  /** The account comes from the profile's accounts. A default that belonged to another account does not count. */
  binding(id: ServiceId): ServiceBinding | undefined {
    const connection = this.host.connections().find(row => row.id === id && row.via === 'native')
    if (!connection) return
    if (googleService(id) && this.binding('gcp')?.account !== connection.account) return
    const row = this.saved()[id]
    return { account: connection.account, ...(connection.serviceAccount ? { serviceAccount: connection.serviceAccount } : {}),
      ...(connection.quotaProject ? { quotaProject: connection.quotaProject } : {}),
      ...(row?.target && row.account === connection.account ? { target: row.target } : {}) }
  }
  private bindings() { return Object.fromEntries(serviceIds.flatMap(id => { const row = this.binding(id); return row ? [[id, row]] : [] })) as Partial<Record<ServiceId, ServiceBinding>> }
  private context(id: ServiceId): ToolContext {
    const binding = this.binding(id)
    if (id === 'gcp') return { account: binding?.account, project: binding?.quotaProject, serviceAccount: binding?.serviceAccount }
    if (!googleService(id)) return { account: binding?.account }
    const google = this.binding('gcp')
    const approved = this.approvedGoogle.get(id)
    if (approved && approved.account === google?.account) return approved
    const project = binding?.quotaProject ?? (id === 'ga4' ? google?.target?.id : undefined)
    return { account: google?.account, project, serviceAccount: binding?.serviceAccount }
  }
  private keep(id: ServiceId, binding: ServiceBinding, inventory?: Inventory) {
    this.host.keep(connectionOf(id, binding, this.binding('gcp')?.target?.id), inventory)
    this.store(id, binding)
  }

  // ── What is true now ───────────────────────────────────────────────────────────────────────────────────
  /** Even a new connection with the same public name cannot reuse an earlier verification. */
  invalidate(input: unknown, edited = false) {
    if (!isService(input)) return
    for (const id of serviceIds) {
      if (id !== input && !(input === 'gcp' && googleService(id))) continue
      this.revisions.set(id, (this.revisions.get(id) ?? 0) + 1)
      this.readings.delete(id)
      this.approvedGoogle.delete(id)
    }
    if (edited) {
      const old = this.saved()[input]
      if (old && old.account !== this.binding(input)?.account) this.store(input, undefined)
    }
    this.host.changed()
  }
  /** Explicit batch check. Opening a panel or returning to the window uses the local view instead. */
  async refresh(force = false) {
    const due = serviceIds.filter(id => {
      const reading = this.readings.get(id)
      // A previously missing program may have been installed meanwhile.
      return force || judge(this.binding(id), reading, this.now()) === 'unchecked' || reading?.trouble === 'tool'
    })
    await Promise.all(due.filter(id => !googleService(id)).map(id => this.look(id)))
    await Promise.all(serviceIds.filter(id => googleService(id) && (due.includes(id) || due.includes('gcp'))).map(id => this.look(id)))
    return this.view()
  }
  async check(input: unknown) {
    const id = this.service(input)
    await this.look(id)
    if (id === 'gcp') await this.refreshGoogleServices()
    return this.view()
  }
  /** Explicitly check native sessions in this profile, including ones set up in its terminal.
   * Never use a global account, replace an alternative connection, install a CLI or start OAuth. */
  async inspectLocal(input: unknown = serviceIds) {
    const scope = checkScope(input)
    if (this.busy || this.looking.size || this.host.busy()) throw new Error(wait)
    const snapshot = () => JSON.stringify([this.host.connections(), this.bindings(), [...this.revisions], [...this.approvedGoogle]])
    const before = snapshot()
    const candidates = scope.filter(id => {
      const connection = this.host.connections().find(row => row.id === id)
      if (connection && (connection.via !== 'native' || !this.binding(id))) return false
      if (this.approvedGoogle.has(id)) return false
      return googleService(id) ? !!connection : this.tools[id].installed?.() !== false
    })
    if (!candidates.length) return null
    const detail = candidates.map(id => {
      const { account, serviceAccount, project } = this.context(id)
      return [services[id].name, account, serviceAccount, project && this.host.text('API quota · {project}', { project })].filter(Boolean).join(' · ')
    })
    detail.push(this.host.text('Check existing sign-ins in this profile and list available resources. This uses API quota. Verified sign-ins will be linked here. No login, account switch or default selection.'))
    this.changing = true
    try {
      if (!await this.host.approve(this.host.text('Read this profile’s local configuration?'), detail.join('\n'))) return false
      if (snapshot() !== before || this.host.busy() || this.looking.size) throw new Error(wait)
      await Promise.all(candidates.filter(id => !googleService(id)).map(id => this.look(id, true)))
      if (candidates.includes('gcp')) await this.refreshGoogleServices()
      if (connected(this.serviceViews().find(row => row.id === 'gcp')))
        await Promise.all(candidates.filter(googleService).map(id => this.look(id)))
      return true
    } finally { this.changing = false; this.host.changed() }
  }

  /** Only existing connections can be checked together. A retry or a new grant belongs to its own card. */
  async verifySaved(scope: readonly ServiceId[] = serviceIds) {
    if (this.busy || this.looking.size || this.host.busy()) throw new Error(wait)
    const snapshot = () => JSON.stringify([this.bindings(), [...this.revisions], [...this.approvedGoogle]])
    const before = snapshot()
    const saved = serviceIds.filter(id => scope.includes(id) && this.binding(id) && !this.approvedGoogle.has(id))
    if (!saved.length) return
    const detail = saved.map(id => {
      const { account, serviceAccount, project } = this.context(id)
      return [services[id].name, account, serviceAccount, project && this.host.text('API quota · {project}', { project })].filter(Boolean).join(' · ')
    })
    detail.push(this.host.text('Only these saved accounts will be checked. This uses API quota. No sign-in or default will change.'))
    this.changing = true
    try {
      if (!await this.host.approve(this.host.text('Check saved accounts?'), detail.join('\n'))) return
      if (snapshot() !== before || this.host.busy() || this.looking.size) throw new Error(wait)
      await Promise.all(saved.filter(id => !googleService(id)).map(id => this.look(id)))
      if (saved.includes('gcp')) await this.refreshGoogleServices()
      if (connected(this.serviceViews().find(row => row.id === 'gcp')))
        await Promise.all(saved.filter(googleService).map(id => this.look(id)))
    } finally { this.changing = false; this.host.changed() }
  }
  private async refreshGoogleServices() {
    // A Google Cloud action is not a request to read other services. Recompute their local prerequisites,
    // and drop a previous inventory on a failed/mismatched sign-in without contacting either provider.
    const google = this.binding('gcp')
    const valid = google && ['ready', 'choose', 'no-target'].includes(judge(google, this.readings.get('gcp'), this.now()))
    for (const id of ['firebase', 'ga4'] as const) {
      if (!valid) {
        this.invalidate(id)
        this.readings.set(id, { at: this.now(), accounts: [], targets: [], trouble: 'needs-google' })
      } else if (!this.binding(id) && !this.approvedGoogle.has(id)) {
        this.readings.set(id, { at: this.now(), accounts: [], targets: [], trouble: 'signed-out' })
      } else if (this.readings.get(id)?.trouble === 'needs-google') this.readings.delete(id)
    }
    this.host.changed()
  }

  /** Build the checklist locally. No provider call, CLI execution, login, product read or saved change. */
  connectionPlan(profile = this.bindings()) {
    const rows = this.serviceViews(profile)
    const google = rows.find(row => row.id === 'gcp')
    return rows.map((row): ServiceView => {
      const { id, account } = row
      // A default for new products is never a preselected grant to consume quota on a new service.
      if (googleService(id) && !account && !this.approvedGoogle.has(id)) row.quotaProject = undefined
      if (row.signing || row.checking) return row
      // Only the Google list is old: this account passed through the same sign-in, and a check reads Google Cloud again first.
      const older = row.state === 'unchecked' && row.passedAt !== undefined && google?.state === 'unchecked' && google.passedAt !== undefined
      if (googleService(id) && !connected(google) && !older) {
        return { id, account, target: row.target, state: 'trouble', trouble: 'needs-google', accounts: [], targets: [] }
      }
      if (row.state !== 'unchecked' && row.trouble !== 'tool' && row.trouble !== 'needs-google' && row.state !== 'signed-out') return row
      if (this.tools[id].installed?.() === false) return { ...row, state: 'trouble', trouble: 'tool' }
      return { ...row, state: account ? 'unchecked' : 'signed-out', trouble: undefined }
    })
  }

  /** A user can check one existing profile login without opening OAuth or refreshing siblings. */
  async verifyService(input: unknown) {
    const id = this.service(input)
    this.idle(id)
    if (this.busy || this.looking.has(id)) throw new Error(wait)
    const before = this.context(id)
    const revision = this.revisions.get(id)
    const binding = this.binding(id)
    if (!binding && !this.approvedGoogle.has(id)) return
    const google = () => this.serviceViews().find(row => row.id === 'gcp')
    // After a while or a restart, Google Cloud itself has to be read again. The same yes covers it.
    const first = googleService(id) && google()?.state === 'unchecked' && google()?.passedAt !== undefined
    const valid = () => revision === this.revisions.get(id) && JSON.stringify(before) === JSON.stringify(this.context(id)) &&
      JSON.stringify(binding) === JSON.stringify(this.binding(id)) &&
      (!googleService(id) || first || connected(google()))
    if (!valid()) throw new Error('Sign in to Google Cloud first.')
    this.changing = true
    try {
      const detail = [before.account, before.serviceAccount, first && services.gcp.name,
        before.project && this.host.text('API quota · {project}', { project: before.project }),
        this.host.text('List visible resources for this service. This uses API quota. Results stay in memory for 15 minutes.')
      ].filter(Boolean).join('\n')
      if (!await this.host.approve(this.host.text('Check {service} access?', { service: services[id].name }), detail)) return
      if (!valid() || this.host.busy() || this.looking.has(id)) throw new Error(wait)
      if (first) {
        await this.look('gcp')
        if (!connected(google())) { await this.refreshGoogleServices(); throw new Error('Sign in to Google Cloud first.') }
      }
      await this.look(id)
      if (id === 'gcp') await this.refreshGoogleServices()
    } finally { this.changing = false; this.host.changed() }
  }
  // Only the main-process enrollment controller can use a single approved group of registrations.
  // Capture the original method and identity without including an inventory in the grant.
  enrollmentStamp(id: Registrar) {
    const row = this.host.connections().find(item => item.id === id)
    return JSON.stringify([this.revisions.get(id), row?.via, row?.account, this.binding(id)])
  }
  get enrollmentBusy() { return this.busy || this.looking.size > 0 || this.host.busy() }
  enrollmentResult(id: Registrar): Finding {
    if (this.host.connections().some(c => c.id === id && c.via !== 'native')) return { kind: 'issue', reason: 'alternative' }
    return finding(this.serviceViews().find(row => row.id === id)!, this.now())
  }
  async enrollmentCheck(id: Registrar, signal: AbortSignal): Promise<Finding> {
    if (signal.aborted || this.enrollmentBusy) return { kind: 'issue', reason: 'busy' }
    if (this.host.connections().some(c => c.id === id && c.via !== 'native')) return { kind: 'issue', reason: 'alternative' }
    const revision = this.revisions.get(id)
    this.changing = true
    try {
      await this.look(id, true, signal)
      if (signal.aborted || revision !== this.revisions.get(id)) return { kind: 'issue', reason: 'changed' }
      if (id === 'gcp') await this.refreshGoogleServices()
      return this.enrollmentResult(id)
    } finally { this.changing = false; this.host.changed() }
  }
  async enrollmentLogin(id: Registrar, elsewhere: boolean, signal: AbortSignal): Promise<Finding> {
    if (signal.aborted || this.enrollmentBusy) return { kind: 'issue', reason: 'busy' }
    if (this.host.connections().some(c => c.id === id && c.via !== 'native')) return { kind: 'issue', reason: 'alternative' }
    const revision = this.revisions.get(id)
    await this.signIn(id, { elsewhere, signal })
    if (signal.aborted || revision !== this.revisions.get(id)) return { kind: 'issue', reason: 'changed' }
    return this.enrollmentResult(id)
  }
  reopenEnrollment(id: Registrar) {
    const active = this.signing.get(id)
    if (!active || active.stop.signal.aborted) return
    if (active.view.browser) return this.showVerification(id, active)
    if (active.page && !active.view.elsewhere) return this.host.open(active.page, 'login', active.view.code)
  }
  private look(id: ServiceId, granted = false, signal?: AbortSignal): Promise<void> {
    if (this.signing.has(id)) return Promise.resolve()
    const running = this.looking.get(id)
    if (running) return running
    const work = this.read(id, granted, signal).finally(() => { this.looking.delete(id); this.host.changed() })
    this.looking.set(id, work)
    this.host.changed()
    return work
  }
  private async read(id: ServiceId, granted: boolean, signal?: AbortSignal) {
    const before = JSON.stringify(this.context(id))
    const revision = this.revisions.get(id)
    let reading: Reading
    let inventory: Inventory | undefined
    try {
      const context = this.context(id)
      if (googleService(id)) {
        if (!context.account || !['ready', 'choose', 'no-target'].includes(judge(this.binding('gcp'), this.readings.get('gcp'), this.now())))
          throw new Unreadable('needs-google')
        if (!this.binding(id) && this.approvedGoogle.get(id)?.account !== context.account)
          throw new Unreadable('signed-out')
      } else if (!granted && !this.binding(id)) {
        // Opening the page, changing focus or checking everything must never import another sign-in.
        throw new Unreadable(this.tools[id].installed?.() === false ? 'tool' : 'signed-out')
      }
      const { inventory: seen, ...answer } = await this.tools[id].read(context)
      inventory = seen ?? { resources: answer.targets.map(row => ({ target: row.id, label: row.label })), truncated: !!answer.partial }
      reading = { at: this.now(), ...answer, inventory }
    } catch (error) {
      const known = error instanceof Unreadable ? error.known : {}
      reading = { at: this.now(), account: known.account, accounts: known.accounts ?? [], targets: [], trouble: error instanceof Unreadable ? error.trouble : 'unexpected' }
    }
    // The owner changed the account while the service was answering, so this answer is about something else.
    if (signal?.aborted || revision !== this.revisions.get(id) || before !== JSON.stringify(this.context(id))) return
    this.readings.set(id, reading)
    const old = this.binding(id)
    const next = settle(old, reading)
    if (next && !reading.trouble && next.account === reading.account) {
      if (googleService(id)) {
        next.quotaProject = this.context(id).project
        next.serviceAccount = this.context(id).serviceAccount
      }
      this.keep(id, next, inventory)
      this.approvedGoogle.delete(id)
    } else if (old) this.host.keep(connectionOf(id, old, this.binding('gcp')?.target?.id))
  }
  private async remember(id: ServiceId, target: Target): Promise<Target> {
    return await this.tools[id].chosen?.(target, this.context(id)).catch(() => target) ?? target
  }

  /** The list of a service for the accounts page and the resources of a product. */
  async inventory(input: unknown): Promise<Inventory> {
    const id = this.service(input)
    await this.look(id)
    const reading = this.readings.get(id)
    if (!reading?.inventory || reading.trouble || reading.account !== this.binding(id)?.account) throw new Error('Open the infrastructure profile to see what is missing.')
    return reading.inventory
  }

  // ── The owner's acts ───────────────────────────────────────────────────────────────────────────────────
  private service(input: unknown): ServiceId {
    if (!isService(input)) throw new Error('Choose a supported service.')
    return input
  }
  get busy() { return this.signing.size > 0 || this.changing }
  private idle(id: ServiceId) {
    if (this.host.busy() || this.changing || this.signing.has(id)) throw new Error(wait)
  }
  async locate(input: unknown) {
    const id = this.service(input)
    if ((id !== 'github' && id !== 'gcp') || this.connectionPlan().find(row => row.id === id)?.trouble !== 'tool' || !this.host.locate) throw new Error(wait)
    this.idle(id)
    if (this.busy) throw new Error(wait)
    this.changing = true
    try {
      if (!await this.host.locate(id === 'github' ? 'gh' : 'gcloud')) return this.view()
    } finally { this.changing = false; this.host.changed() }
    if (this.binding(id)) {
      this.readings.delete(id)
      this.host.changed()
      return this.view()
    }
    return this.check(id)
  }

  /** Each request counts for a project of the owner. gcloud’s own project has neither service switched on. */
  private quotaScope(id: 'firebase' | 'ga4', quota?: string) {
    const google = this.binding('gcp')
    const status = this.readings.get('gcp')
    if (!google || !status || this.signing.has('gcp') || !['choose', 'ready', 'no-target'].includes(judge(google, status, this.now())))
      throw new Error('Sign in to Google Cloud first.')
    const project = quota ?? this.context(id).project
    if (!project || typeof project !== 'string' || !status.targets.some(row => row.id === project))
      throw new Error('Choose a verified Google Cloud project for API quota.')
    return { account: google.account, project }
  }

  /** A foreground AI task may request only the owner's chosen step. It never handles provider input. */
  async onboard(id: ServiceId, action: AccountAction): Promise<'requested' | 'manual'> {
    const row = this.connectionPlan().find(item => item.id === id)
    if (!row || row.checking || row.signing || this.busy || this.host.busy() ||
        this.host.connections().some(item => item.id === id && item.via !== 'native')) return 'manual'
    if (action === 'signup') {
      const page = registrationPage(id)
      if (!page || row.account) return 'manual'
      await this.openPage(page)
    } else {
      if (row.trouble === 'tool' || row.trouble === 'needs-google' || row.state === 'wrong-account') return 'manual'
      if (action === 'verify') {
        if (!row.account) return 'manual'
        await this.verifyService(id)
      } else {
        if (action !== 'login' || googleService(id) && !row.quotaProject || connected(row)) return 'manual'
        // Hand over to the normal native confirmation and sign-in UI. Never leave a model waiting for OAuth.
        void this.connect(id, googleService(id) ? { quotaProject: row.quotaProject ?? '' } : {})
          .catch(() => this.host.changed())
      }
    }
    return 'requested'
  }

  /** A retry only presents the current challenge. It must not restart the CLI or replace a device code. */
  private async showVerification(id: ServiceId, mine: SigningIn) {
    const active = () => this.signing.get(id) === mine && !mine.stop.signal.aborted
    if (!active() || !mine.page || !this.host.authorize || mine.view.browser === 'opening') return
    const view = mine.view
    view.browser = 'opening'
    this.host.changed()
    try {
      if (verificationPage(id, mine.page)) {
        await this.host.authorize(mine.page)
        view.browser = 'waiting'
      } else view.browser = 'failed'
    } catch { view.browser = 'failed' }
    if (active() && mine.view === view) this.host.changed()
  }

  /** The renderer can request a connection, never approve it or supply a provider URL. */
  async connect(input: unknown, options: ConnectOptions = {}) {
    const id = this.service(input)
    const elsewhere = options.elsewhere === true && id !== 'firebase' && id !== 'github'
    const workflows = id === 'github' && options.workflows === true
    if (this.signing.get(id)?.view.elsewhere === (elsewhere || !!this.host.inline && !this.host.authorize && (id === 'gcp' || id === 'ga4')))
      return this.signIn(id, { elsewhere })
    if (this.host.busy() || this.changing || (this.signing.size && !this.signing.has(id))) throw new Error(wait)
    const scope = () => {
      if (!googleService(id)) return
      const firstQuota = !this.binding(id) && !this.approvedGoogle.has(id)
      return this.quotaScope(id, options.quotaProject ?? (firstQuota ? '' : undefined))
    }
    const requested = scope()
    const binding = this.binding(id)
    const firstCheck = !binding && (!this.readings.has(id) || this.readings.get(id)?.trouble === 'signed-out')
    const quotaChange = requested && !!binding && requested.project !== binding.quotaProject
    const detail = [
      this.host.text(services[id].asks), requested?.account,
      this.host.connections().some(c => c.id === id && c.via !== 'native') &&
        this.host.text('Your current connection method will be replaced only after a successful check.'),
      requested?.project && this.host.text('API quota · {project}', { project: requested.project }),
      workflows && this.host.text('Allow GitHub workflow changes'),
      this.host.text('Only this profile will be connected. No default will be selected.')
    ].filter(Boolean).join('\n')
    this.changing = true
    try {
      if (!await this.host.approve(this.host.text('Connect {service}?', { service: services[id].name }), detail)) return this.view()
      if (JSON.stringify(requested) !== JSON.stringify(scope()) || JSON.stringify(binding) !== JSON.stringify(this.binding(id))) throw new Error(wait)
      const reuse = quotaChange || firstCheck && (!googleService(id) || this.tools[id].existingLogin?.())
      if (reuse && !options.replace && !elsewhere && !workflows && !this.signing.has(id)) {
        // Reuse a session that belongs to this profile only after the user has accepted this service.
        await this.looking.get(id)
        if (JSON.stringify(requested) !== JSON.stringify(scope())) throw new Error(wait)
        if (requested) this.approvedGoogle.set(id, { ...requested, serviceAccount: binding?.serviceAccount })
        await this.look(id, true)
        const trouble = this.readings.get(id)?.trouble
        if (quotaChange || trouble !== 'signed-out' && trouble !== 'expired') {
          if (id === 'gcp') await this.refreshGoogleServices()
          return this.view()
        }
      }
    } finally { this.changing = false; this.host.changed() }
    return this.signIn(id, { elsewhere, workflows, replace: options.replace === true, quotaProject: requested?.project })
  }

  /**
   * Start the provider's own sign-in. Pressing it again brings its page back; asking for the other way ends the one
   * that waits. `replace` means the owner wants another account for this profile, whichever signs in now.
   */
  async signIn(input: unknown, { elsewhere = false, replace = false, workflows = false, quotaProject, signal, open = this.host.open }: ConnectOptions & { signal?: AbortSignal; open?: InfrastructureHost['open'] } = {}): Promise<InfrastructureView> {
    const id = this.service(input)
    // A dedicated guide supplies its own browser. Google OAuth never enters a webview.
    const external = open === this.host.open && !!this.host.authorize
    const googleLogin = id === 'gcp' || id === 'ga4'
    if (this.host.inline && !external && open === this.host.open && googleLogin) elsewhere = true
    // Firebase uses the Google sign-in this profile already has, so no page opens for it.
    if (!elsewhere && id !== 'firebase' && open === this.host.open && this.host.linked?.() === false) throw new Error(linkChromeFirst)
    const waiting = this.signing.get(id)
    if (waiting && waiting.view.elsewhere === elsewhere) {
      if (waiting.view.browser) await this.showVerification(id, waiting)
      else if (waiting.page && !elsewhere && !waiting.stop.signal.aborted) await open(waiting.page, 'login', waiting.view.code)
      return this.view()
    }
    if (waiting) { waiting.stop.abort(); this.signing.delete(id) }
    if (this.signing.size) throw new Error(wait)
    this.idle(id)
    if (googleService(id)) {
      const google = this.binding('gcp')
      if (!google) throw new Error('Sign in to Google Cloud first.')
      this.approvedGoogle.set(id, { account: google.account, project: quotaProject ?? (id === 'ga4' ? this.context(id).project : undefined) })
    }
    let bring = (_: string) => {}
    const answer = new Promise<string>(done => { bring = done })
    const mine: SigningIn = { stop: new AbortController(), view: { elsewhere, preparing: true }, bring }
    const cancel = () => mine.stop.abort()
    if (signal?.aborted) cancel()
    else signal?.addEventListener('abort', cancel, { once: true })
    this.signing.set(id, mine)
    this.host.changed()
    await this.looking.get(id)
    let trouble: Reading['trouble']
    try {
      if (mine.stop.signal.aborted) throw new Unreadable('cancelled')
      await this.tools[id].signIn({
        elsewhere, workflows, signal: mine.stop.signal, answer, observeBrowser: external,
        show: ({ page, code, wantsCode, alreadyOpen }) => {
          if (mine.stop.signal.aborted || this.signing.get(id) !== mine) return
          if (external && ((!elsewhere && (id === 'github' || googleLogin)) ||
              (elsewhere && id === 'cloudflare' && verificationPage(id, page)))) {
            const valid = verificationPage(id, page)
            mine.page = valid ? page : undefined
            mine.view = { elsewhere, ...(valid && code ? { page, code } : {}) }
            if (!valid || alreadyOpen || elsewhere) {
              mine.view.browser = !valid ? 'failed' : alreadyOpen ? 'waiting' : 'available'
              this.host.changed()
            } else void this.showVerification(id, mine)
            return
          }
          mine.page = page
          mine.view = { elsewhere, ...(code ? { code } : {}), ...(wantsCode ? { wantsCode } : {}), ...(elsewhere || code ? { page } : {}) }
          this.host.changed()
          if (!elsewhere) void open(page, 'login', code).catch(() => { mine.view = { ...mine.view, page }; this.host.changed() })
        }
      }, this.context(id))
    } catch (error) { trouble = error instanceof Unreadable ? error.trouble : 'unexpected' }
    finally { signal?.removeEventListener('abort', cancel) }
    if (this.signing.get(id) !== mine) return this.view() // The other way took over.
    this.signing.delete(id)
    if (!elsewhere && !mine.view.browser && open === this.host.open) this.host.dismissLogin?.()
    if (trouble || mine.stop.signal.aborted) this.approvedGoogle.delete(id)
    if (signal?.aborted) { this.host.changed(); return this.view() }
    // Cancelling does not start another provider request. Recheck a saved identity only on the owner's next action.
    // The enrollment dialog offers a retry on refusal. Preserve its account revision and report a failed check.
    if ((!signal && trouble === 'cancelled') || mine.stop.signal.aborted) {
      const prior = this.binding(id)
      this.invalidate(id)
      if (prior) this.host.keep(connectionOf(id, prior, this.binding('gcp')?.target?.id))
      else this.readings.set(id, { at: this.now(), accounts: [], targets: [], trouble: 'signed-out' })
      this.host.changed()
      return this.view()
    }
    if (trouble) {
      this.readings.set(id, { at: this.now(), accounts: this.readings.get(id)?.accounts ?? [], targets: [], trouble })
      const prior = this.binding(id)
      if (prior) this.host.keep(connectionOf(id, prior, this.binding('gcp')?.target?.id))
      if (id === 'gcp') await this.refreshGoogleServices()
      this.host.changed()
      return this.view()
    }
    // The CLI owns device polling or its loopback callback. Only a successful exit triggers
    // the identity and inventory check, even while the browser is in the foreground.
    await this.look(id, true, signal)
    const seen = this.readings.get(id)
    if (replace && seen?.account && !seen.trouble && this.binding(id)?.account !== seen.account) {
      this.rebind(id, seen.account)
      await this.look(id)
    }
    if (id === 'gcp') await this.refreshGoogleServices()
    return this.view()
  }
  cancel(input: unknown) {
    const id = this.service(input)
    this.signing.get(id)?.stop.abort()
    return this.view()
  }
  /** The code that Google's page shows after a sign-in on another device. It goes to Google's tool and nowhere else. */
  bring(input: unknown, code: unknown) {
    const waiting = this.signing.get(this.service(input))
    const value = typeof code === 'string' ? code.trim() : ''
    if (!waiting?.view.wantsCode) throw new Error('This sign-in has ended. Start it again.')
    if (!/^[\x21-\x7e]{8,512}$/.test(value)) throw new Error('Copy the whole code from the page, without spaces.')
    waiting.view = { elsewhere: true }
    waiting.bring(value)
    this.host.changed()
    return this.view()
  }

  /** The profile's account is now this one. Its reading is judged again; products keep what they had. */
  private rebind(id: ServiceId, account: string) {
    const reading = this.readings.get(id)
    const next = reading && settle({ account }, reading)
    this.keep(id, next ?? { account }, reading && !reading.trouble && reading.account === account
      ? reading.inventory : undefined)
    // Never transfer a service grant or an inventory to a different Google identity.
    if (id === 'gcp') {
      this.approvedGoogle.clear()
      this.readings.delete('firebase')
      this.readings.delete('ga4')
    }
    this.host.changed()
  }
  /** Use an account that is already signed in here: go back to the bound one, or make another one the profile's. */
  async useAccount(input: unknown, account: unknown): Promise<InfrastructureView> {
    const id = this.service(input)
    if (googleService(id) || this.busy) throw new Error(wait)
    this.idle(id)
    const reading = this.readings.get(id)
    if (typeof account !== 'string' || !reading?.accounts.includes(account)) throw new Error('Choose an account from the list.')
    const old = this.binding(id)
    this.changing = true
    try {
      if (old && old.account !== account && !await this.host.approve(this.host.text('Use {account} for {service} in this profile?', { account, service: services[id].name }),
        this.host.text('New products will use it. Products that are already set up keep {old} until you change them.', { old: old.account }))) return this.view()
      if (reading.account !== account) await this.tools[id].use?.(account).catch(error => {
        this.readings.set(id, { ...reading, targets: [], at: this.now(), trouble: error instanceof Unreadable ? error.trouble : 'unexpected' })
      })
      if (this.readings.get(id)?.trouble) return this.view()
      if (old?.account !== account) this.rebind(id, account)
    } finally { this.changing = false; this.host.changed() }
    await this.look(id)
    if (id === 'gcp') await this.refreshGoogleServices()
    return this.view()
  }
  /** The default for new products. Only something the account really showed can be chosen. */
  async choose(input: unknown, target: unknown): Promise<InfrastructureView> {
    const id = this.service(input)
    this.idle(id)
    const binding = this.binding(id)
    if (target === null && binding?.target) {
      if (this.busy) throw new Error(wait)
      this.changing = true
      try {
        const title = this.host.text('Clear the {service} default?', { service: services[id].name })
        const detail = [binding.account, binding.target.id, this.host.text('New products will have no default for this service. Existing products and CLI settings stay as they are.')].join('\n')
        if (!await this.host.approve(title, detail)) return this.view()
        if (JSON.stringify(this.binding(id)) !== JSON.stringify(binding)) throw new Error(wait)
        this.store(id, { ...binding, target: undefined })
      } finally { this.changing = false; this.host.changed() }
      return this.view()
    }
    const reading = this.readings.get(id)
    const state = judge(binding, reading, this.now())
    const found = reading?.targets.find(row => row.id === target)
    if (!binding || !found || !['choose', 'ready'].includes(state)) throw new Error('Check this service again, then choose from the list.')
    this.changing = true
    try { this.keep(id, { ...binding, target: await this.remember(id, found) }, reading?.inventory) }
    finally { this.changing = false; this.host.changed() }
    return this.view()
  }
  /** Read Analytics as a service account instead of as the person. Google plans to end the other way. */
  async readThrough(serviceAccount: unknown, quotaProject?: string): Promise<InfrastructureView> {
    this.idle('ga4')
    if (this.busy) throw new Error(wait)
    const scope = this.quotaScope('ga4', quotaProject)
    const identity = googleIdentity({ account: scope.account, serviceAccount: serviceAccount === null ? undefined : serviceAccount })
    this.changing = true
    try {
      if (!await this.host.approve(this.host.text('Connect {service}?', { service: services.ga4.name }),
        [this.host.text(services.ga4.asks), scope.account, identity.serviceAccount, this.host.text('API quota · {project}', { project: scope.project! })].filter(Boolean).join('\n'))) return this.view()
      await this.looking.get('ga4')
      if (JSON.stringify(scope) !== JSON.stringify(this.quotaScope('ga4', quotaProject))) throw new Error(wait)
      this.approvedGoogle.set('ga4', { ...scope, serviceAccount: identity.serviceAccount })
      await this.look('ga4')
      return this.view()
    } finally { this.changing = false; this.host.changed() }
  }
  /** Make a service account that only reads Analytics. The owner still adds it in Analytics, where Planaria may not. */
  async setUpReader(quotaProject?: string): Promise<InfrastructureView> {
    this.idle('ga4')
    if (this.busy) throw new Error(wait)
    const { prepare } = this.tools.ga4
    if (!prepare) throw new Error('There is nothing to repair here.')
    const scope = this.quotaScope('ga4', quotaProject)
    const same = () => JSON.stringify(scope) === JSON.stringify(this.quotaScope('ga4', quotaProject))
    this.changing = true
    this.host.changed()
    try {
      if (!await this.host.approve(this.host.text('Set up reading access to Analytics in {project}?', { project: scope.project }), [
        this.host.text('Switches on four free Google interfaces: {names}', { names: readerApis.join(', ') }),
        this.host.text('Creates the service account {reader}. It gets no permission in the project and no key file.', { reader: readerOf(scope.project) }),
        this.host.text('{account} may act through it to read.', { account: scope.account }),
        this.host.text('It is free. To undo it, delete the service account in the Google Cloud console. This can take a few minutes.')
      ].join('\n'))) return this.view()
      if (!same()) throw new Error(wait)
      await this.looking.get('ga4')
      const serviceAccount = await prepare.call(this.tools.ga4, scope)
      if (!same()) throw new Error(wait)
      this.approvedGoogle.set('ga4', { ...scope, serviceAccount })
      await this.look('ga4')
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error
      // The words name the project, so the choice stays with the reading.
      this.approvedGoogle.set('ga4', { ...scope, serviceAccount: this.binding('ga4')?.serviceAccount })
      this.readings.set('ga4', { at: this.now(), account: scope.account, accounts: [], targets: [], trouble: error.trouble })
    } finally { this.changing = false; this.host.changed() }
    return this.view()
  }
  /** Turn on the two Analytics interfaces in the owner's project, or add Firebase to it. */
  async fix(input: unknown): Promise<InfrastructureView> {
    const id = this.service(input)
    this.idle(id)
    const { fix } = this.tools[id]
    const context = this.context(id)
    const trouble = this.readings.get(id)?.trouble
    const known = id === 'ga4' && trouble === 'api-off' || id === 'firebase' && (trouble === 'firebase-off' || trouble === 'firebase-terms')
    if (!known || !fix || !context.project) throw new Error('There is nothing to repair here.')
    const scope = this.quotaScope(id, context.project)
    this.changing = true
    this.host.changed()
    try {
      if (id === 'firebase') {
        if (!await this.host.approve(this.host.text('Add Firebase to {project}?', { project: context.project }), [
          context.account, 'firebase.googleapis.com',
          this.host.text('Google also switches on Firebase’s own interfaces and creates a browser API key and service accounts for it.'),
          this.host.text('This cannot be fully undone.'),
          this.host.text('Adding it is free. If the project has billing, it gets Firebase’s pay-as-you-go plan.')
        ].filter(Boolean).join('\n'))) return this.view()
      } else if (!await this.host.approve(this.host.text('Turn on two Google Analytics interfaces in {project}?', { project: context.project }),
        'analyticsadmin.googleapis.com\nanalyticsdata.googleapis.com\n' + this.host.text('This changes a setting of your Google Cloud project. It is free, and you can turn it off again in the Google Cloud console.'))) return this.view()
      if (JSON.stringify(scope) !== JSON.stringify(this.quotaScope(id, context.project)) ||
        JSON.stringify(context) !== JSON.stringify(this.context(id)) || this.readings.get(id)?.trouble !== trouble) throw new Error(wait)
      await fix.call(this.tools[id], context)
    } catch (error) {
      this.readings.set(id, { at: this.now(), account: context.account, accounts: [], targets: [], trouble: error instanceof Unreadable ? error.trouble : 'unexpected' })
      return this.view()
    } finally { this.changing = false; this.host.changed() }
    await this.look(id)
    return this.view()
  }
  async openPage(input: unknown) {
    if (typeof input !== 'string' || !Object.hasOwn(pages, input)) throw new Error('Unknown page.')
    const page = input as PageId
    await this.host.open(pages[page], signupPages.includes(page) ? 'signup' : consolePages.includes(page) ? 'login' : 'help')
    if (page === 'firebaseHome') this.follow('firebase')
    if (page === 'ga4New') this.follow('ga4')
  }
  /** Whether the owner is finishing something on the provider's page that an approved check here can see. */
  private unfinished(id: 'firebase' | 'ga4') {
    const reading = this.readings.get(id)
    if (!reading) return false
    if (id === 'firebase') return reading.trouble === 'firebase-off' || reading.trouble === 'firebase-terms' || !reading.trouble && !!this.binding(id) && !reading.targets.length
    return !!this.context(id).serviceAccount && (reading.trouble === 'reader-waits' || !reading.trouble && !reading.targets.length)
  }
  /** After the page was opened, look again every 20 seconds for ten minutes, until the change is there. */
  private follow(id: 'firebase' | 'ga4') {
    clearInterval(this.following.get(id))
    this.following.delete(id)
    if (!this.unfinished(id)) return
    let left = 30
    const timer = setInterval(() => {
      if (this.looking.has(id)) return
      if (!left-- || !this.unfinished(id)) { clearInterval(timer); if (this.following.get(id) === timer) this.following.delete(id); return }
      if (!this.busy && !this.host.busy()) void this.look(id).catch(() => {})
    }, 20_000)
    timer.unref?.()
    this.following.set(id, timer)
  }

  // ── Products ───────────────────────────────────────────────────────────────────────────────────────────
  /** What a new product with this slug would use. */
  offer(slug: string): Offer {
    return serviceIds.flatMap(id => {
      const { account, target } = this.binding(id) ?? {}
      return account && target ? [{ id, account, target: productTarget(id, target, slug), label: id === 'github' ? productTarget(id, target, slug) : target.label }] : []
    })
  }
  /**
   * Write into launch.yaml what the owner left empty. The project goes in only once the guided setup has made its
   * service account, because Launchkit expects that account as soon as a project is named.
   */
  fill(input: BootstrapInput): BootstrapInput {
    if (input?.infrastructure === false || typeof input?.slug !== 'string') return input
    const offer = this.offer(input.slug.trim())
    const repo = offer.find(row => row.id === 'github')?.target
    const property = offer.find(row => row.id === 'ga4')?.target
    const project = this.host.serviceAccount?.() ? offer.find(row => row.id === 'gcp')?.target : undefined
    return { ...input, repo: input.repo || repo, property: input.property || property, project: input.project || project }
  }
  /** Copy the profile's choices into a product, for every service it has nothing for. */
  async adopt(productId: unknown): Promise<InfrastructureView> {
    const product = this.host.products().find(row => row.id === productId)
    if (!product) throw new Error('Unknown product in this profile.')
    const profile = this.bindings()
    for (const { id, target } of inheritance(profile, product.id, this.host.bindings(product.id), this.manifest(product), await this.host.repository(product), this.host.hosted(product)))
      this.host.bind(product.id, connectionOf(id, profile[id]!, profile.gcp?.target?.id), target)
    this.host.changed()
    return this.view()
  }
  /** Give one product its own target, or the profile's again. */
  async assign(productId: unknown, input: unknown, target: unknown): Promise<InfrastructureView> {
    const id = this.service(input)
    const product = this.host.products().find(row => row.id === productId)
    const binding = this.binding(id)
    if (!product || !binding) throw new Error('Unknown product in this profile.')
    const reading = this.readings.get(id)
    const state = judge(binding, reading, this.now())
    const found = target === null ? binding.target : ['choose', 'ready'].includes(state) ? reading?.targets.find(row => row.id === target) : undefined
    if (!found) throw new Error('Check this service again, then choose from the list.')
    const old = this.host.bindings(product.id).find(row => row.id === id)
    // An existing repository keeps its name when only its owner is confirmed again.
    const repository = id === 'github' ? this.manifest(product)?.repo ?? await this.host.repository(product) : undefined
    const place = repository && repository.split('/')[0].toLowerCase() === found.id.toLowerCase() ? repository : productTarget(id, found, product.id)
    const before = old?.target ?? (id === 'cloudflare' ? this.host.hosted(product) : undefined)
    if (old?.target === place && relation(id, binding, old) !== 'own') return this.view()
    if (before && before !== place && !await this.host.approve(this.host.text('Change {service} for {product}?', { service: services[id].name, product: product.name }),
      before + ' → ' + place + '\n' + this.host.text('What is already online stays where it is. The next launch and the next report use the new one.'))) return this.view()
    this.host.bind(product.id, connectionOf(id, binding, this.binding('gcp')?.target?.id), place)
    this.host.changed()
    return this.view()
  }
  private manifest(product: Product) { try { return this.host.manifest(product) } catch { return } }

  /** For the launch guide: the Cloudflare account this product is bound to, by the name the owner knows. */
  hosting(productId: string): { id: string; name: string } | undefined {
    const own = this.host.bindings(productId).find(row => row.id === 'cloudflare' && row.via === 'native')
    if (!own) return
    const known = [this.binding('cloudflare')?.target, ...this.readings.get('cloudflare')?.targets ?? []].find(row => row?.id === own.target)
    return { id: own.target, name: known?.label ?? own.target }
  }
  /** Whether the last check of a service listed this resource. */
  sees(id: ServiceId, target: string): boolean {
    return this.binding(id)?.target?.id === target || !this.readings.get(id)?.trouble && !!this.readings.get(id)?.targets.some(row => row.id === target)
  }
  /** For the launch guide: the property's own numbers, so the owner does not have to look them up. */
  counting(productId: string): { measurementId: string; propertyId: string; label: string } | undefined {
    const own = this.host.bindings(productId).find(row => row.id === 'ga4' && row.via === 'native')
    const target = this.binding('ga4')?.target
    return own && target?.measurementId && target.id === own.target ? { measurementId: target.measurementId, propertyId: target.id, label: target.label } : undefined
  }

  /** For the launch guide: makes the number for a product that has none. The product's own Firebase project comes first. */
  counter(productId: string): { project: string; make(site: { name: string; url: string }): Promise<{ measurementId: string; propertyId: string; label: string }> } | undefined {
    const account = this.binding('gcp')?.account, { count } = this.tools.firebase
    const project = this.host.bindings(productId).find(row => row.id === 'firebase' && row.via === 'native')?.target ?? this.binding('firebase')?.target?.id
    return account && project && count ? { project, make: site => count.call(this.tools.firebase, { account, project }, site) } : undefined
  }

  serviceViews(profile = this.bindings()): ServiceView[] {
    const connections = this.host.connections()
    return serviceIds.map((id): ServiceView => {
      const binding = profile[id]
      const reading = this.readings.get(id)
      const state = !binding && reading?.account && !reading.trouble ? 'unchecked' : judge(binding, reading, this.now())
      const live = reading && state !== 'unchecked' ? reading : undefined
      const trusted = !!live && !live.trouble && !!binding && live.account === binding.account
      const signing = this.signing.get(id)
      const passed = binding && connections.find(row => row.id === id && row.via === 'native' && row.account === binding.account &&
        (row.status === 'verified' || row.status === 'expired'))?.checkedAt
      return {
        id, state, ...(passed ? { passedAt: passed } : {}), ...(state === 'trouble' ? { trouble: reading?.trouble } : {}), account: binding?.account, target: binding?.target,
        ...(binding?.serviceAccount ? { serviceAccount: binding.serviceAccount } : {}),
        ...(googleService(id) ? { quotaProject: this.context(id).project } : {}),
        ...(state === 'wrong-account' ? { seen: reading?.account } : {}),
        accounts: live?.accounts ?? [], targets: trusted ? live.targets : [], partial: trusted ? live.partial : undefined, checkedAt: reading?.at,
        ...(!signing && trusted && live.inventory ? { inventory: live.inventory } : {}),
        ...(this.looking.has(id) ? { checking: true } : {}), ...(signing ? { signing: signing.view } : {})
      }
    })
  }
  view(local = false): InfrastructureView {
    const profile = this.bindings()
    const rows = local ? this.connectionPlan(profile) : this.serviceViews(profile)
    return {
      services: rows, ready: rows.filter(row => row.state === 'ready').length,
      products: this.host.products().map(product => {
        const own = this.host.bindings(product.id)
        const cells = serviceIds.map(id => { const row = own.find(b => b.id === id); return [id, { relation: relation(id, profile[id], row), ...(row ? { target: row.target } : {}) }] as const })
        return { id: product.id, name: product.name, services: Object.fromEntries(cells) as InfrastructureView['products'][number]['services'],
          open: inheritance(profile, product.id, own, this.manifest(product), undefined, this.host.hosted(product)).length }
      })
    }
  }
  close() {
    for (const { stop } of this.signing.values()) stop.abort()
    for (const timer of this.following.values()) clearInterval(timer)
    this.following.clear()
  }
}

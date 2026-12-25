// Buys a domain for a live site and points it there. Only the owner starts a purchase: the window sends one message
// after the owner pressed the button, and then the operating system's own question names the same figures, which no
// page script, prompt or agent can answer. Agents get no tool, address or file that leads here.
import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, renameSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import {
  candidates, connectSteps, domainLink, domainName, isOpen, money, offer, purchaseStop, quoteLife, samePrice, terms,
  domainStarted, type Connection, type DomainPlan, type DomainStop, type DomainView, type Offer, type Purchase, type Quote
} from '../domain/own-domain'
import { boundedFile, digest } from '../release/manifest'
import type { PublishTarget } from './guide'
import { CloudflareError, Registrar, type Transport } from './registrar'

/** The live site, as the launch guide published it. */
export interface Home { account: string; accountName: string; site: string; url: string }
export interface DeskHost {
  root: string
  home(target: PublishTarget): Home | undefined
  /** Whether the address serves the live version, and how many pages differ in detail. */
  seen(target: PublishTarget, url: string, signal: AbortSignal): Promise<{ different: string[] } | undefined>
  net: Transport
  /** The Cloudflare key, in the system keychain. */
  key: { has(): boolean; get(): string | undefined; set(value: string): void; remove(): void }
  /** The operating system's own question. True only when the owner pressed `accept`. */
  approve(title: string, detail: string, accept: string): Promise<boolean>
  open(url: string): Promise<void>
  text(key: string, params?: Record<string, string | number>): string
  changed(): void
  /** Milliseconds between looks at an order and at the new address, and before an unanswered order counts as lost. */
  pace?: { order: number[]; seen: number[]; lost: number }
  now?(): number
}
interface Stored { plan?: DomainPlan; purchases: Purchase[]; connection?: Connection; stop?: DomainStop }
interface Lane { file: string; stored: Stored; offers?: Offer[]; quote?: Quote; busy?: DomainView['busy']; abort?: AbortController }

export const deskPace = {
  order: [0, 2000, 3000, 5000, 10_000, 15_000, 30_000, 30_000, 60_000, 60_000, 60_000],
  seen: [0, 10_000, 20_000, 30_000, ...Array(14).fill(60_000)],
  lost: 180_000
}
// One order per name and account in this process, whatever window or product asks.
const ordering = new Set<string>()

export class DomainDesk {
  private lanes = new Map<string, Lane>()
  private readonly dir: string
  private readonly pace: NonNullable<DeskHost['pace']>
  private readonly now: () => number
  constructor(private host: DeskHost) {
    this.dir = join(host.root, 'domains')
    this.pace = host.pace ?? deskPace
    this.now = host.now ?? Date.now
  }

  // ── State ──
  private lane(target: PublishTarget): Lane {
    const file = join(this.dir, digest(JSON.stringify([target.product, target.addedAt])) + '.json')
    let lane = this.lanes.get(file)
    if (lane) return lane
    let stored: Stored = { purchases: [] }
    if (existsSync(file)) {
      // An unreadable record may hide an order, so it is never treated as "nothing was bought".
      try { stored = JSON.parse(boundedFile(file)) } catch { throw new Error('The record of your domain orders cannot be read. Nothing was bought or changed.') }
      if (!Array.isArray(stored.purchases)) throw new Error('The record of your domain orders cannot be read. Nothing was bought or changed.')
    }
    const last = stored.purchases[0]
    if (last?.state === 'sending') last.state = 'unknown'
    if (stored.connection?.state === 'working') { stored.connection.state = 'stopped'; stored.stop = { code: 'stopped' } }
    lane = { file, stored }
    this.lanes.set(file, lane)
    return lane
  }
  /** Reaches the disk before it returns: an order may only leave once its record would survive a power cut. */
  private save(lane: Lane) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const temp = lane.file + '.' + randomUUID() + '.tmp'
    const handle = openSync(temp, 'wx', 0o600)
    try { writeSync(handle, JSON.stringify(lane.stored, null, 1)); fsyncSync(handle) } finally { closeSync(handle) }
    renameSync(temp, lane.file)
    this.host.changed()
  }
  view(target: PublishTarget): DomainView {
    const lane = this.lane(target)
    const home = this.host.home(target)
    const purchase = lane.stored.purchases[0]
    const quote = lane.quote && this.now() - lane.quote.at < quoteLife ? lane.quote : undefined
    // An open order is always the news, unless its owner must first replace the key to look it up.
    const stop = lane.busy ? undefined : isOpen(purchase) && lane.stored.stop?.code !== 'key' ? purchaseStop(purchase) : lane.stored.stop
    return {
      ...(lane.stored.plan ? { plan: lane.stored.plan } : {}),
      ...(home ? { site: { url: home.url, account: home.accountName } } : {}), key: this.host.key.has(),
      ...(lane.offers ? { offers: lane.offers } : {}), ...(quote ? { quote } : {}), ...(purchase ? { purchase } : {}),
      ...(lane.stored.connection ? { connection: lane.stored.connection } : {}), ...(lane.busy ? { busy: lane.busy } : {}), ...(stop ? { stop } : {})
    }
  }
  /** The owner sets a domain up, or goes on without one. Nothing leaves this computer, and either can be changed later. */
  plan(target: PublishTarget, value: unknown): DomainView {
    if (value !== 'wanted' && value !== 'skipped') throw new Error('Choose whether you want your own domain.')
    const lane = this.lane(target)
    if (value === 'skipped') {
      if (lane.busy) throw new Error('Wait until the current step has finished.')
      if (domainStarted({ purchase: lane.stored.purchases[0], connection: lane.stored.connection })) throw new Error('This product already has a domain or an open order.')
      delete lane.offers
      delete lane.quote
      delete lane.stored.stop
    }
    lane.stored.plan = value
    this.save(lane)
    return this.view(target)
  }
  /** The owner's own address once it was seen to work, for the journey. */
  address(target: Pick<PublishTarget, 'product' | 'addedAt'>): string | undefined {
    try {
      const { connection } = this.lane(target as PublishTarget).stored
      return connection?.state === 'works' ? 'https://' + connection.domain : undefined
    } catch { return }
  }

  private cloudflare(target: PublishTarget) {
    const home = this.host.home(target)
    if (!home) throw new Error('Publish the site first.')
    const key = this.host.key.get()
    if (!key) throw new Error('Save the Cloudflare key first.')
    return { home, cloud: new Registrar(this.host.net, key, home.account) }
  }
  /** One piece of work per product at a time. What goes wrong becomes one plain sentence with a next step. */
  private async work(target: PublishTarget, kind: NonNullable<DomainView['busy']>, task: (lane: Lane, signal: AbortSignal) => Promise<DomainStop | void>): Promise<DomainView> {
    const lane = this.lane(target)
    if (lane.busy) throw new Error('Wait until the current step has finished.')
    lane.busy = kind
    lane.abort = new AbortController()
    delete lane.stored.stop
    this.host.changed()
    try {
      const stop = await task(lane, lane.abort.signal)
      if (stop) lane.stored.stop = stop
    } catch (error) {
      if (!(error instanceof CloudflareError)) throw error
      lane.stored.stop = error.kind === 'key' ? { code: 'key', params: { missing: error.message } } : error.kind === 'offline' ? { code: 'offline' } :
        { code: lane.stored.connection?.state === 'working' ? 'connect' : 'answer', params: { detail: error.message } }
    } finally {
      lane.busy = undefined
      lane.abort = undefined
      if (lane.stored.connection?.state === 'working') lane.stored.connection.state = 'stopped'
      this.save(lane)
    }
    return this.view(target)
  }
  stop(target: PublishTarget) { this.lane(target).abort?.abort() }
  close() { for (const lane of this.lanes.values()) lane.abort?.abort() }
  async openLink(target: PublishTarget, id: unknown) {
    const home = this.host.home(target)
    if (!home) throw new Error('Publish the site first.')
    await this.host.open(domainLink(id, home.account))
  }

  // ── The key ──
  /** Kept only when it can read what is needed. `null` forgets it. */
  async saveKey(target: PublishTarget, value: unknown): Promise<DomainView> {
    if (value === null) { this.host.key.remove(); this.host.changed(); return this.view(target) }
    const key = typeof value === 'string' ? value.trim() : ''
    if (!/^[A-Za-z0-9_-]{30,200}$/.test(key)) throw new Error('Paste the whole key that Cloudflare showed you. It is one long word.')
    const home = this.host.home(target)
    if (!home) throw new Error('Publish the site first.')
    return this.work(target, 'check', async () => {
      const missing = await new Registrar(this.host.net, key, home.account).missing(home.site)
      const names = { registrar: 'Registrar Domains (Admin)', pages: 'Cloudflare Pages (Edit)', zone: 'Zone (Edit)' }
      if (missing.length) return { code: 'key', params: { missing: missing.map(id => names[id]).join(', ') } }
      this.host.key.set(key)
    })
  }

  // ── Looking ──
  async search(target: PublishTarget, input: unknown): Promise<DomainView> {
    const names = candidates(input)
    const { cloud } = this.cloudflare(target)
    return this.work(target, 'search', async lane => {
      lane.quote = undefined
      lane.offers = undefined
      const rows = (await cloud.check(names)).map(row => offer(row)).filter((o): o is Offer => !!o && names.includes(o.domain))
      const offers = names.flatMap(name => rows.find(o => o.domain === name) ?? [])
      // A name that is not for sale may already be the owner's, bought here before or on Cloudflare's own page.
      for (const o of offers) if (o.state === 'taken' && (names.length === 1 || o.domain === lane.stored.purchases[0]?.domain) &&
        ((await cloud.registration(o.domain))?.status === 'active' || await cloud.zone(o.domain))) o.state = 'mine'
      lane.offers = offers
    })
  }
  /** The live price of one name, for the owner to read in full. Nothing is reserved. */
  async choose(target: PublishTarget, input: unknown): Promise<DomainView> {
    const domain = domainName(input)
    if (!domain) throw new Error('Choose a domain from the list.')
    const { cloud } = this.cloudflare(target)
    return this.work(target, 'search', async lane => {
      lane.quote = undefined
      return this.quote(cloud, lane, domain)
    })
  }
  private async quote(cloud: Registrar, lane: Lane, domain: string): Promise<DomainStop | void> {
    const { years, special } = terms(await cloud.schema(domain.slice(domain.indexOf('.') + 1)))
    if (special) return { code: 'special', params: { domain } }
    const found = (await cloud.check([domain])).map(row => offer(row, years)).find(o => o?.domain === domain)
    if (found?.state !== 'free' || !found.price) return { code: 'gone', params: { domain } }
    lane.quote = { id: randomUUID(), domain, price: found.price, at: this.now() }
  }

  // ── Buying ──
  /**
   * The owner pressed the button under the figures of one quote and accepted the agreement. The system's question
   * repeats the figures, then the price is read again, then the order is written down, and only then it leaves, once.
   */
  async buy(target: PublishTarget, input: unknown): Promise<DomainView> {
    const { quote: id, renew, agreed } = (input ?? {}) as Record<string, unknown>
    const { home, cloud } = this.cloudflare(target)
    const quote = this.view(target).quote
    if (!quote || quote.id !== id) throw new Error('This price is out of date. Look at the price again.')
    if (typeof renew !== 'boolean') throw new Error('Choose whether the domain renews by itself.')
    if (agreed !== true) throw new Error('Read and accept the registration agreement first.')
    const { domain } = quote
    // Another product, or this one before it was removed and added again, may have ordered the same name.
    if (isOpen(this.lane(target).stored.purchases[0]) || this.records().some(r => !r || isOpen(r.purchases[0]) && r.purchases[0].domain === domain))
      throw new Error('An earlier order is not settled yet. Check that one first.')
    const name = home.account + '/' + domain
    if (ordering.has(name)) throw new Error('This domain is being ordered in another window.')
    ordering.add(name)
    try {
      return await this.work(target, 'buy', async (lane, signal) => {
        const t = this.host.text
        const { price: cost } = quote
        const yes = await this.host.approve(t('Buy {domain} for {total}?', { domain, total: money(cost) }), [
          t('Term: {years} year(s)', { years: cost.years }),
          t('Charged now: {total}', { total: money(cost) }),
          t('Later: {renewal} {currency} a year', { renewal: cost.renewal, currency: cost.currency }),
          t(renew ? 'Renews by itself every year until you turn that off' : 'Does not renew by itself; you lose the name after the term unless you renew it'),
          t('Paid with the default payment method of the Cloudflare account {name}', { name: home.accountName }),
          t('It cannot be refunded.')
        ].join('\n'), t('Buy now'))
        if (!yes) return { code: 'declined' }
        if (signal.aborted) return { code: 'stopped' }

        // Everything the owner agreed to must still be true at this moment.
        // The order is read before the domain: one that finishes between the two looks then shows up as the domain.
        const earlier = await cloud.workflow(domain)
        const owned = await cloud.registration(domain)
        lane.quote = undefined
        if (owned || earlier && ['waiting', 'action', 'unknown'].includes(earlier.state)) {
          lane.offers = [{ domain, state: 'mine' }]
          return { code: 'yours', params: { domain } }
        }
        const again = await this.quote(cloud, lane, domain)
        if (again) return again
        const fresh = lane.quote as Quote | undefined
        if (!fresh || !samePrice(fresh.price, cost)) return { code: 'changed', params: { before: money(cost), after: fresh ? money(fresh.price) : '?' } }
        if (signal.aborted) return { code: 'stopped' }
        lane.quote = undefined

        const purchase: Purchase = { id: randomUUID(), domain, account: home.account, price: cost, renew, confirmedAt: this.now(), state: 'sending', ...(earlier?.created ? { before: earlier.created } : {}) }
        lane.stored.purchases = [purchase, ...lane.stored.purchases].slice(0, 20)
        this.save(lane)
        const answer = await cloud.order(domain, cost.years, renew)
        if (answer.kind === 'accepted') Object.assign(purchase, { state: answer.workflow.state, detail: answer.workflow.detail })
        else Object.assign(purchase, { state: answer.kind, detail: answer.detail })
        this.save(lane)
        return this.settle(target, cloud, lane, purchase, signal)
      })
    } finally { ordering.delete(name) }
  }

  /** Follow an order to its end by looking only. Nothing in here can buy. */
  private async settle(target: PublishTarget, cloud: Registrar, lane: Lane, purchase: Purchase, signal: AbortSignal): Promise<DomainStop | void> {
    for (const wait of this.pace.order) {
      if (wait) await pause(wait, signal)
      if (signal.aborted) break
      try { await this.inquire(cloud, purchase) } catch (error) {
        // No connection or a refused key says nothing about the order, so its state stays as it is.
        if (!(error instanceof CloudflareError)) throw error
        if (error.kind === 'key') { this.save(lane); return { code: 'key', params: { missing: error.message } } }
      }
      this.save(lane)
      if (purchase.state !== 'waiting' && purchase.state !== 'unknown') break
    }
    if (purchase.state === 'bought') return this.connect(target, cloud, lane, purchase.domain, signal)
    return isOpen(purchase) ? undefined : purchaseStop(purchase)
  }
  private async inquire(cloud: Registrar, purchase: Purchase) {
    const { domain } = purchase
    const registration = await cloud.registration(domain)
    if (registration && registration.status !== 'registration_pending') {
      Object.assign(purchase, { state: 'bought', expires: registration.expires, renews: registration.renews })
      delete purchase.detail
      return
    }
    if (registration) { purchase.state = 'waiting'; return }
    const workflow = await cloud.workflow(domain)
    // The result of an older order for the same name says nothing about this one.
    if (workflow && !(purchase.before && workflow.created === purchase.before)) {
      if (workflow.state !== 'unknown') Object.assign(purchase, { state: workflow.state, detail: workflow.detail ?? purchase.detail })
      return
    }
    if (purchase.state !== 'unknown' || this.now() - purchase.confirmedAt < this.pace.lost) return
    // No order, no domain, and the registry still sells the name: the order never arrived.
    if ((await cloud.check([domain])).map(row => offer(row)).some(o => o?.domain === domain && o.state === 'free')) purchase.state = 'lapsed'
  }

  /** Go on from wherever it stopped: look the order up, or finish connecting. Never buys. */
  async check(target: PublishTarget): Promise<DomainView> {
    const { cloud } = this.cloudflare(target)
    return this.work(target, 'check', async (lane, signal) => {
      const purchase = lane.stored.purchases[0]
      // An order is looked up in the account that placed it, even when the site has since moved to another one.
      if (isOpen(purchase)) return this.settle(target, new Registrar(this.host.net, this.host.key.get()!, purchase.account), lane, purchase, signal)
      const domain = lane.stored.connection?.domain ?? (purchase?.state === 'bought' ? purchase.domain : undefined)
      if (domain) return this.connect(target, cloud, lane, domain, signal)
    })
  }

  // ── Connecting ──
  /** Use a domain that is already in the owner's Cloudflare account. */
  async use(target: PublishTarget, input: unknown): Promise<DomainView> {
    const domain = domainName(input)
    if (!domain) throw new Error('Choose a domain from the list.')
    const { home, cloud } = this.cloudflare(target)
    return this.work(target, 'check', async (lane, signal) => {
      if (!await this.host.approve(this.host.text('Show this site at {domain}?', { domain }), home.url + '\n' + this.host.text('Planaria adds the domain to your site and one entry to its DNS. It costs nothing.'), this.host.text('Connect'))) return
      return this.connect(target, cloud, lane, domain, signal)
    })
  }
  /** Every part looks first and adds only what is missing, so it can run again at any time. */
  private async connect(target: PublishTarget, cloud: Registrar, lane: Lane, domain: string, signal: AbortSignal): Promise<DomainStop | void> {
    const home = this.host.home(target)
    const connection: Connection = lane.stored.connection = { domain, done: [], state: 'working', at: this.now() }
    const done = (step: typeof connectSteps[number]) => { connection.done.push(step); connection.at = this.now(); this.save(lane) }
    this.save(lane)
    const project = home && await cloud.project(home.site)
    // The live site must be this project: another project of the same name is somebody's other work.
    if (!project || 'https://' + project.host !== home.url) return { code: 'site' }
    let zone = await cloud.zone(domain)
    if (!zone) {
      try { await cloud.createZone(domain) } catch (error) { if (!(error instanceof CloudflareError) || error.kind === 'key') throw error }
      // Registering a domain prepares it too, so both can happen at once. What counts is that it is there.
      zone = await cloud.zone(domain)
      if (!zone) return { code: 'connect', params: { detail: domain + ': DNS zone' } }
    }
    done('zone')
    if (!project.domains.includes(domain)) await cloud.attach(home.site, domain)
    done('attach')
    const records = await cloud.records(zone, domain)
    if (!records.some(r => r.type === 'CNAME' && r.content === project.host)) {
      if (records.length) return { code: 'dns', params: { domain, detail: records.map(r => r.type + ' ' + r.content).join(', ') } }
      await cloud.point(zone, domain, project.host)
    }
    done('dns')
    for (const wait of this.pace.seen) {
      if (wait) await pause(wait, signal)
      if (signal.aborted) return { code: 'stopped' }
      const found = await this.host.seen(target, 'https://' + domain, signal).catch(() => undefined)
      if (!found) continue
      connection.changed = found.different.length || undefined
      connection.state = 'works'
      done('seen')
      this.forget()
      return
    }
    return { code: 'slow' }
  }
  /** The key can spend money, so it goes as soon as no order and no connection of this profile needs it. */
  private forget() {
    if (!this.records().some(r => !r || isOpen(r.purchases[0]) || !!r.connection && r.connection.state !== 'works')) this.host.key.remove()
  }
  /** The records of every product in this profile; undefined stands for one that cannot be read. */
  private records(): (Stored | undefined)[] {
    const names = existsSync(this.dir) ? readdirSync(this.dir).filter(name => name.endsWith('.json')) : []
    return names.map(name => {
      const file = join(this.dir, name)
      try {
        const stored = this.lanes.get(file)?.stored ?? JSON.parse(boundedFile(file)) as Stored
        return Array.isArray(stored.purchases) ? stored : undefined
      } catch { return }
    })
  }
}

const pause = (ms: number, signal: AbortSignal) => new Promise<void>(done => {
  if (signal.aborted) return done()
  const timer = setTimeout(end, ms)
  function end() { clearTimeout(timer); signal.removeEventListener('abort', end); done() }
  signal.addEventListener('abort', end, { once: true })
})

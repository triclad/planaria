import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { candidates, connectTitles, domainHelps, domainLink, domainLinks, domainName, domainStarted, isOpen, keyRows, offer, price, purchaseState, quoteLife, samePrice, terms, type DomainHelp, type Purchase } from '../src/main/domain/own-domain'
import { ownDomainMessages } from '../src/main/domain/locales/own-domain'
import { translate } from '../src/main/domain/language'
import { DomainDesk, type DeskHost } from '../src/main/publish/domain-desk'
import type { PublishTarget } from '../src/main/publish/guide'
import { Registrar, transport } from '../src/main/publish/registrar'
import { FakeRegistrar, standInKey } from './helpers/registrar.mjs'

const account = 'a'.repeat(32)
const target: PublishTarget = { product: 'paper-kite', name: 'Paper kite', addedAt: '2026-12-01T00:00:00Z', cwd: '/nowhere', starter: true }

function setup(over: Partial<DeskHost> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'own domain-'))
  const cloud = new FakeRegistrar({ account, site: 'paper-kite', host: 'paper-kite-k1t.pages.dev' })
  let key: string | undefined
  let clock = 1_000_000
  const questions: string[] = []
  const approve = vi.fn(async (title: string, detail: string, accept: string) => { questions.push([title, detail, accept].join('\n')); return true })
  const seen = vi.fn(async (): Promise<{ different: string[] } | undefined> => ({ different: [] }))
  const host: DeskHost = {
    root, home: () => ({ account, accountName: 'Paper Kite Studio', site: 'paper-kite', url: 'https://paper-kite-k1t.pages.dev' }), seen,
    net: transport(cloud.fetch, cloud.fetch), key: { has: () => !!key, get: () => key, set: v => { key = v }, remove: () => { key = undefined } },
    approve, open: vi.fn(async () => {}), text: (k, params) => translate('en', ownDomainMessages, k, params), changed() {},
    pace: { order: [0, 1, 1, 1], seen: [0, 1, 1], lost: 1000 }, now: () => clock, ...over
  }
  const make = () => new DomainDesk(host)
  return { root, cloud, host, approve, seen, questions, desk: make(), make, key: () => key, later: (ms: number) => { clock += ms } }
}
/** A desk with a saved key and the full price of one name on the owner's screen. */
async function priced(over: Partial<DeskHost> = {}, domain = 'paperkite.app') {
  const kit = setup(over)
  await kit.desk.saveKey(target, standInKey)
  const view = await kit.desk.choose(target, domain)
  return { ...kit, quote: view.quote!, order: (extra = {}) => kit.desk.buy(target, { quote: view.quote!.id, renew: false, agreed: true, ...extra }) }
}
const posts = (cloud: FakeRegistrar) => cloud.calls.filter(c => c === 'POST /accounts/' + account + '/registrar/registrations').length

describe('own domain · rules', () => {
  it('has Chinese text for everything the owner reads', () => {
    const keys = [...Object.values(domainHelps as Record<string, DomainHelp>).flatMap(h => [h.title, ...h.steps]), ...Object.values(connectTitles), ...keyRows.map(r => r.why)]
    const source = ['src/main/publish/domain-desk.ts', 'src/main/publish/registrar.ts', 'src/main/domain/own-domain.ts', 'src/renderer/src/OwnDomain.tsx'].map(f => readFileSync(f, 'utf8')).join('\n')
    for (const [, text] of source.matchAll(/(?:\bt\(|host\.text\(|new Error\()'((?:[^'\\]|\\.)+)'/g)) keys.push(text)
    const windows = ['src/main/publish/domain-desk.ts', 'src/renderer/src/OwnDomain.tsx'].map(f => readFileSync(f, 'utf8')).join('\n')
    // Both sides of a choice, and the labels in the panel's tables. Names of Cloudflare's own permissions stay as they are.
    for (const [, text] of windows.matchAll(/(?:\? |: )'([A-Z][^']+)'/g)) if (!/\((?:Admin|Edit)\)$/.test(text)) keys.push(text)
    expect(keys.length).toBeGreaterThan(110)
    expect([...new Set(keys)].filter(key => !Object.hasOwn(ownDomainMessages, key))).toEqual([])
    for (const [key, texts] of Object.entries(ownDomainMessages)) for (const text of texts)
      expect([...text.matchAll(/\{\w+\}/g)].map(String).sort(), key).toEqual([...key.matchAll(/\{\w+\}/g)].map(String).sort())
  })
  it('reads names the way people type them', () => {
    expect(domainName(' https://Paperkite.app/about ')).toBe('paperkite.app')
    expect(domainName('kite.co.uk.')).toBe('kite.co.uk')
    expect(domainName('drächen.com')).toBe('xn--drchen-cua.com')
    for (const bad of ['', 'kite', 'a b.com', 'me@kite.app', '-x.com', 'x.pages.dev', '127.0.0.1', 'kite.app:80', 'a\\b.com', 5, null]) expect(domainName(bad), String(bad)).toBeUndefined()
    expect(candidates('Paper Kite')[0]).toBe('paper-kite.com')
    expect(candidates('paperkite.app')).toEqual(['paperkite.app'])
    for (const bad of ['', '!!', 'x.pages.dev']) expect(() => candidates(bad)).toThrow('Type a name')
  })
  it('keeps prices exact and refuses what it cannot read', () => {
    const p = price({ currency: 'USD', registration_cost: '8.2', renewal_cost: '12.20' })!
    expect(p).toEqual({ currency: 'USD', first: '8.20', renewal: '12.20', years: 1, total: '8.20' })
    expect(price({ currency: 'USD', registration_cost: '70.10', renewal_cost: '70.20' }, 2)!.total).toBe('140.30')
    expect(samePrice(p, { ...p, renewal: '12.21' })).toBe(false)
    for (const bad of [undefined, {}, { currency: 'USD', registration_cost: '8.20' }, { currency: 'usd', registration_cost: '8', renewal_cost: '8' }, { currency: 'USD', registration_cost: 8.2, renewal_cost: 8.2 },
      { currency: 'USD', registration_cost: '0', renewal_cost: '8' }, { currency: 'USD', registration_cost: '-1', renewal_cost: '8' }, { currency: 'USD', registration_cost: '1e3', renewal_cost: '8' }]) expect(price(bad)).toBeUndefined()
  })
  it('sells only standard names with a readable price', () => {
    const pricing = { currency: 'USD', registration_cost: '8.20', renewal_cost: '12.20' }
    expect(offer({ name: 'k.app', registrable: true, tier: 'standard', pricing })?.state).toBe('free')
    expect(offer({ name: 'k.app', registrable: true, tier: 'premium', pricing })?.state).toBe('premium')
    expect(offer({ name: 'k.app', registrable: true, tier: 'new-tier', pricing })?.state).toBe('dashboard')
    expect(offer({ name: 'k.app', registrable: true, tier: 'standard' })?.state).toBe('dashboard')
    expect(offer({ name: 'k.uk', registrable: false, reason: 'extension_not_supported_via_api' })?.state).toBe('dashboard')
    expect(offer({ name: 'k.app', registrable: false, reason: 'domain_unavailable' })?.state).toBe('taken')
    expect(offer({ name: '<b>', registrable: true })).toBeUndefined()
    expect(terms({ properties: { years: { minimum: 2 } } })).toEqual({ years: 2, special: false })
    expect(terms({ required: ['domain_name', 'contacts', 'contact_extensions'] }).special).toBe(true)
    expect(terms(undefined)).toEqual({ years: 1, special: false })
    expect(purchaseState('something new')).toBe('unknown')
  })
  it('opens only pages it builds itself', () => {
    for (const id of domainLinks) expect(domainLink(id, account)).toMatch(/^https:\/\/(?:dash|www)\.cloudflare\.com\//)
    expect(() => domainLink('https://evil.test', account)).toThrow('Unknown page')
    expect(() => domainLink('payment', '../x')).toThrow()
  })
})

describe('own domain · optional', () => {
  it('starts undecided, can be skipped and taken up again, and remembers the choice', async () => {
    const { desk, make, cloud, approve } = setup()
    expect(desk.view(target).plan).toBeUndefined()
    expect(desk.plan(target, 'skipped').plan).toBe('skipped')
    expect(make().view(target).plan).toBe('skipped')
    expect(desk.plan(target, 'wanted').plan).toBe('wanted')
    expect(make().view(target).plan).toBe('wanted')
    for (const bad of [undefined, null, '', 'later', true]) expect(() => desk.plan(target, bad)).toThrow('Choose whether')
    // A choice about the panel looks nothing up and asks for nothing.
    expect(cloud.calls).toEqual([])
    expect(approve).not.toHaveBeenCalled()
  })
  it('drops an open price when skipped, so an old quote cannot be bought', async () => {
    const { desk, order, cloud } = await priced()
    const view = desk.plan(target, 'skipped')
    expect(view.quote ?? view.offers).toBeUndefined()
    await expect(order()).rejects.toThrow('out of date')
    expect(cloud.orders).toEqual([])
  })
  it('never hides a domain that is bought', async () => {
    const { desk, order } = await priced()
    const bought = await order()
    expect(domainStarted(bought)).toBe(true)
    expect(() => desk.plan(target, 'skipped')).toThrow('already has a domain')
  })
  it('never hides an order that is still open', () => {
    expect(domainStarted({ purchase: { state: 'unknown' } as Purchase })).toBe(true)
    expect(domainStarted({ purchase: { state: 'waiting' } as Purchase })).toBe(true)
    expect(domainStarted({})).toBe(false)
  })
})

describe('own domain · buying', () => {
  it('goes from a word to a working address, buys once and forgets the key', async () => {
    const { desk, cloud, questions, key, host } = setup()
    await desk.saveKey(target, standInKey)
    const found = await desk.search(target, 'paper kite')
    expect(found.offers?.map(o => [o.domain, o.state]).slice(0, 2)).toEqual([['paper-kite.com', 'taken'], ['paper-kite.app', 'free']])
    const { quote } = await desk.choose(target, 'paper-kite.app')
    expect(cloud.orders).toEqual([])
    const view = await desk.buy(target, { quote: quote!.id, renew: true, agreed: true })
    expect(questions).toEqual(['Buy paper-kite.app for 8.20 USD?\nTerm: 1 year(s)\nCharged now: 8.20 USD\nLater: 12.20 USD a year\nRenews by itself every year until you turn that off\n' +
      'Paid with the default payment method of the Cloudflare account Paper Kite Studio\nIt cannot be refunded.\nBuy now'])
    expect(cloud.orders).toEqual([{ domain_name: 'paper-kite.app', years: 1, auto_renew: true }])
    expect(view.purchase).toMatchObject({ state: 'bought', renews: true, expires: '2027-12-22T06:00:00Z' })
    expect(view.connection).toMatchObject({ domain: 'paper-kite.app', state: 'works', done: ['zone', 'attach', 'dns', 'seen'] })
    expect(cloud.attached).toEqual(['paper-kite.app'])
    expect([...cloud.records.values()].flat()).toEqual([expect.objectContaining({ type: 'CNAME', name: 'paper-kite.app', content: 'paper-kite-k1t.pages.dev', proxied: true })])
    expect(view.stop).toBeUndefined()
    expect(key()).toBeUndefined()
    expect(desk.address(target)).toBe('https://paper-kite.app')
    expect(new DomainDesk(host).address(target)).toBe('https://paper-kite.app')
  })

  it('orders nothing without the owner’s answer, the agreement, a renewal choice and a current quote', async () => {
    const { desk, cloud, quote, order, approve, later } = await priced()
    for (const [extra, text] of [[{ agreed: false }, 'agreement'], [{ agreed: 'yes' }, 'agreement'], [{ renew: undefined }, 'renews'], [{ quote: 'other' }, 'out of date']] as const)
      await expect(order(extra), text).rejects.toThrow(text)
    await expect(desk.buy(target, null)).rejects.toThrow('out of date')
    expect(approve).not.toHaveBeenCalled()
    approve.mockResolvedValueOnce(false)
    const view = await order()
    expect(view.stop?.code).toBe('declined')
    expect(view.quote?.id).toBe(quote.id)
    later(quoteLife)
    await expect(order()).rejects.toThrow('out of date')
    expect(cloud.orders).toEqual([])
    expect(posts(cloud)).toBe(0)
  })

  it('stops when any part of the price moved after the owner confirmed it', async () => {
    for (const change of [{ registration_cost: '8.21' }, { renewal_cost: '60.00' }, { currency: 'EUR' }]) {
      const { cloud, order, quote } = await priced()
      cloud.pricing = { ...cloud.pricing, ...change }
      const view = await order()
      expect(view.stop?.code).toBe('changed')
      expect(view.quote?.id).not.toBe(quote.id)
      expect(cloud.orders).toEqual([])
    }
  })
  it('stops when the name was taken, became premium or already belongs to the owner', async () => {
    const taken = await priced(); taken.cloud.taken.add('paperkite.app')
    expect((await taken.order()).stop?.code).toBe('gone')
    const premium = await priced(); premium.cloud.rows['paperkite.app'] = { name: 'paperkite.app', registrable: true, tier: 'premium', pricing: premium.cloud.pricing }
    expect((await premium.order()).stop?.code).toBe('gone')
    // Bought in the browser while this panel was open.
    const own = await priced(); own.cloud.register('paperkite.app', false)
    const view = await own.order()
    expect([view.stop?.code, view.offers]).toEqual(['yours', [{ domain: 'paperkite.app', state: 'mine' }]])
    const under = await priced(); under.cloud.flow('paperkite.app', 'in_progress')
    expect((await under.order()).stop?.code).toBe('yours')
    for (const kit of [taken, premium, own, under]) expect(kit.cloud.orders).toEqual([])
  })

  it('looks an unanswered order up and never sends a second one', async () => {
    for (const mode of ['never-answered', 'busy'] as const) {
      const { cloud, order } = await priced()
      cloud.mode = mode
      const view = await order()
      expect([mode, view.purchase?.state, view.connection?.state]).toEqual([mode, 'bought', 'works'])
      expect(cloud.orders).toHaveLength(1)
    }
  })
  it('keeps an order that got no answer closed to a second purchase until it is settled', async () => {
    const { desk, cloud, order, later, make } = await priced()
    cloud.mode = 'never-arrived'
    const view = await order()
    expect([view.purchase?.state, view.stop?.code]).toEqual(['unknown', 'unknown'])
    expect(posts(cloud)).toBe(1)
    // Trying again, a new quote, a restart and another product all meet the same open order.
    const again = (await desk.choose(target, 'paperkite.app')).quote!
    await expect(desk.buy(target, { quote: again.id, renew: false, agreed: true })).rejects.toThrow('not settled')
    const restarted = make()
    expect(restarted.view(target).stop?.code).toBe('unknown')
    const other = { ...target, product: 'second' }
    const theirs = (await restarted.choose(other, 'paperkite.app')).quote!
    await expect(restarted.buy(other, { quote: theirs.id, renew: false, agreed: true })).rejects.toThrow('not settled')
    expect(posts(cloud)).toBe(1)
    // Only time, no trace at Cloudflare and a name that is still for sale together mean that nothing was bought.
    later(5000)
    expect((await desk.check(target)).stop?.code).toBe('lapsed')
    cloud.mode = 'ok'
    const fresh = (await desk.choose(target, 'paperkite.app')).quote!
    expect((await desk.buy(target, { quote: fresh.id, renew: false, agreed: true })).purchase?.state).toBe('bought')
    expect(posts(cloud)).toBe(2)
  })
  it('stays unsure while the name is not for sale or Cloudflare cannot be asked', async () => {
    const { desk, cloud, order, later } = await priced()
    cloud.mode = 'never-arrived'
    await order()
    later(5000)
    cloud.taken.add('paperkite.app')
    expect((await desk.check(target)).stop?.code).toBe('unknown')
    cloud.denied.add('registrar')
    expect((await desk.check(target)).stop?.code).toBe('key')
    expect(desk.view(target).purchase?.state).toBe('unknown')
  })
  it('does not take an older order’s failure for this order’s answer', async () => {
    const kit = await priced()
    kit.cloud.flow('paperkite.app', 'failed', { created_at: '2026-12-20T00:00:00Z', error: { code: 'x', message: 'old failure' } })
    kit.cloud.mode = 'never-arrived'
    expect((await kit.order()).purchase).toMatchObject({ state: 'unknown', before: '2026-12-20T00:00:00Z' })
  })
  it('writes the order down before it leaves, and a crash leaves it open', async () => {
    const kit = await priced()
    let onDisk = ''
    const { fetch } = kit.cloud
    kit.host.net.once = async (input, init) => {
      if (String(input).endsWith('/registrar/registrations')) {
        const dir = join(kit.root, 'domains')
        onDisk = readFileSync(join(dir, readdirSync(dir).find(f => f.endsWith('.json'))!), 'utf8')
      }
      return fetch(input, init)
    }
    await kit.order()
    expect(JSON.parse(onDisk).purchases[0]).toMatchObject({ domain: 'paperkite.app', state: 'sending', price: { total: '8.20' } })
    // Planaria was killed at that moment: the next start must look, not offer a new purchase.
    const dir = join(kit.root, 'domains')
    writeFileSync(join(dir, readdirSync(dir).find(f => f.endsWith('.json'))!), onDisk)
    const next = kit.make()
    expect(isOpen(next.view(target).purchase)).toBe(true)
    await kit.desk.saveKey(target, standInKey)
    expect((await next.check(target)).purchase?.state).toBe('bought')
    expect(kit.cloud.orders).toHaveLength(1)
  })
  it('refuses to buy when its own record cannot be read', async () => {
    const kit = await priced()
    await kit.order()
    const dir = join(kit.root, 'domains')
    writeFileSync(join(dir, readdirSync(dir).find(f => f.endsWith('.json'))!), '{"purch')
    expect(() => kit.make().view(target)).toThrow('cannot be read')
  })
  it('follows slow orders, asks for the owner’s part and explains a refusal', async () => {
    const slow = await priced(); slow.cloud.mode = 'slow'; slow.cloud.looks = 2
    expect((await slow.order()).purchase?.state).toBe('bought')
    const long = await priced(); long.cloud.mode = 'slow'; long.cloud.looks = 99
    expect((await long.order()).stop?.code).toBe('waiting')
    long.cloud.looks = 0
    expect((await long.desk.check(target)).connection?.state).toBe('works')
    const action = await priced(); action.cloud.mode = 'action'
    expect((await action.order()).stop).toEqual({ code: 'action', params: { domain: 'paperkite.app', detail: 'k***@example.invalid' } })
    const refused = await priced(); refused.cloud.mode = 'refused'
    const view = await refused.order()
    expect(view.stop).toMatchObject({ code: 'refused', params: { detail: expect.stringContaining('No registrant contact') } })
    // A clear no closes the order, so the owner may decide again.
    refused.cloud.mode = 'ok'
    const next = (await refused.desk.choose(target, 'paperkite.app')).quote!
    expect((await refused.desk.buy(target, { quote: next.id, renew: false, agreed: true })).purchase?.state).toBe('bought')
    for (const kit of [slow, long, action]) expect(kit.cloud.orders).toHaveLength(1)
  })
  it('one press is one order, even when pressed twice', async () => {
    const { cloud, order } = await priced()
    const both = await Promise.allSettled([order(), order()])
    expect(both.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(cloud.orders).toHaveLength(1)
  })
  it('sends the longest term a registry insists on, and leaves endings with extra questions to Cloudflare', async () => {
    const kit = setup()
    kit.cloud.schemas.ai = { properties: { years: { minimum: 2 } } }
    kit.cloud.schemas.us = { required: ['domain_name', 'contact_extensions'] }
    await kit.desk.saveKey(target, standInKey)
    expect((await kit.desk.choose(target, 'kite.us')).stop?.code).toBe('special')
    const { quote } = await kit.desk.choose(target, 'kite.ai')
    expect(quote?.price).toMatchObject({ years: 2, total: '20.40' })
    await kit.desk.buy(target, { quote: quote!.id, renew: false, agreed: true })
    expect(kit.cloud.orders).toEqual([{ domain_name: 'kite.ai', years: 2, auto_renew: false }])
  })
})

describe('own domain · key and connection', () => {
  it('keeps a key only when it can read what is needed', async () => {
    const { desk, cloud, key } = setup()
    await expect(desk.saveKey(target, 'short')).rejects.toThrow('whole key')
    expect((await desk.saveKey(target, 'x'.repeat(40))).stop?.code).toBe('key')
    cloud.denied.add('registrar').add('zone')
    expect((await desk.saveKey(target, standInKey)).stop?.params?.missing).toBe('Registrar Domains (Admin), Zone (Edit)')
    expect(key()).toBeUndefined()
    cloud.denied.clear()
    expect((await desk.saveKey(target, standInKey)).key).toBe(true)
    expect(JSON.stringify(desk.view(target))).not.toContain(standInKey)
    expect((await desk.saveKey(target, null)).key).toBe(false)
  })
  it('never writes the key to its own files', async () => {
    const kit = await priced()
    await kit.order()
    const dir = join(kit.root, 'domains')
    for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file), 'utf8')).not.toContain(standInKey)
  })
  it('connects a domain the owner already has, after asking, and buys nothing', async () => {
    const { desk, cloud, questions, approve } = setup()
    cloud.register('kite.dev', true)
    await desk.saveKey(target, standInKey)
    expect((await desk.search(target, 'kite.dev')).offers).toEqual([{ domain: 'kite.dev', state: 'mine' }])
    approve.mockResolvedValueOnce(false)
    expect((await desk.use(target, 'kite.dev')).connection).toBeUndefined()
    expect((await desk.use(target, 'kite.dev')).connection?.state).toBe('works')
    expect(questions[0]).toContain('Show this site at kite.dev?')
    expect(cloud.orders).toEqual([])
  })
  it('leaves other DNS entries alone and goes on once the owner removed them', async () => {
    const { desk, cloud } = setup()
    cloud.register('kite.dev', true)
    cloud.zones.set('kite.dev', '9'.repeat(32))
    cloud.records.set('9'.repeat(32), [{ type: 'A', name: 'kite.dev', content: '192.0.2.7' }, { type: 'MX', name: 'kite.dev', content: 'mail.example' }])
    await desk.saveKey(target, standInKey)
    expect((await desk.use(target, 'kite.dev')).stop).toEqual({ code: 'dns', params: { domain: 'kite.dev', detail: 'A 192.0.2.7' } })
    expect(cloud.records.get('9'.repeat(32))).toHaveLength(2)
    cloud.records.set('9'.repeat(32), [])
    expect((await desk.check(target)).connection?.state).toBe('works')
    expect(cloud.attached).toEqual(['kite.dev'])
  })
  it('says so while the new address does not answer, keeps the key, and can look again', async () => {
    const { order, seen, desk, key, cloud } = await priced()
    seen.mockResolvedValue(undefined)
    const view = await order()
    expect([view.stop?.code, view.connection?.state, view.purchase?.state]).toEqual(['slow', 'stopped', 'bought'])
    expect(key()).toBe(standInKey)
    seen.mockResolvedValue({ different: ['/index.html'] })
    expect((await desk.check(target)).connection).toMatchObject({ state: 'works', changed: 1 })
    expect([...cloud.records.values()].flat()).toHaveLength(1)
    expect(cloud.orders).toHaveLength(1)
  })
  it('does not touch a project that is not the live site', async () => {
    const { order, cloud } = await priced()
    cloud.host = 'someone-else.pages.dev'
    expect((await order()).stop?.code).toBe('site')
    expect(cloud.attached).toEqual([])
  })
  it('needs a live site', async () => {
    const { desk } = setup({ home: () => undefined })
    expect(desk.view(target).site).toBeUndefined()
    await expect(desk.search(target, 'kite')).rejects.toThrow('Publish the site first')
  })
})

describe('own domain · network', () => {
  it('reads over the second path when the first fails, and orders over the path that worked, once', async () => {
    const cloud = new FakeRegistrar({ account, site: 's', host: 's.pages.dev' })
    const broken = vi.fn(async () => { throw new TypeError('no proxy') })
    const net = transport(broken as unknown as typeof fetch, cloud.fetch)
    const registrar = new Registrar(net, standInKey, account)
    await registrar.check(['kite.app'])
    expect(broken).toHaveBeenCalledTimes(1)
    expect((await registrar.order('kite.app', 1, false)).kind).toBe('accepted')
    expect(broken).toHaveBeenCalledTimes(1)
    const once = vi.fn(async () => { throw new TypeError('reset') })
    const second = vi.fn(cloud.fetch)
    expect((await new Registrar(transport(once as unknown as typeof fetch, second), standInKey, account).order('b.app', 1, false)).kind).toBe('unknown')
    expect([once.mock.calls.length, second.mock.calls.length]).toEqual([1, 0])
  })
  it('counts only a clear refusal as a refusal', async () => {
    const answers: [number, string][] = [[400, 'refused'], [403, 'refused'], [429, 'refused'], [408, 'unknown'], [409, 'unknown'], [500, 'unknown'], [503, 'unknown'], [200, 'unknown']]
    for (const [status, kind] of answers) {
      const request = vi.fn(async () => Response.json({ success: false, errors: [{ message: 'no' }] }, { status })) as unknown as typeof fetch
      expect((await new Registrar({ read: request, once: request }, standInKey, account).order('kite.app', 1, false)).kind, String(status)).toBe(kind)
      expect(request).toHaveBeenCalledTimes(1)
    }
  })
})

describe('own domain · who can buy', () => {
  it('has one call that spends money, one caller of it, and one message that leads there', () => {
    const files = readdirSync('src', { recursive: true, withFileTypes: true }).filter(f => f.isFile() && /\.tsx?$/.test(f.name)).map(f => join(f.parentPath, f.name))
    const uses = (pattern: RegExp) => files.filter(f => pattern.test(readFileSync(f, 'utf8'))).map(f => f.replaceAll('\\', '/')).sort()
    expect(uses(/\.order\(domain/)).toEqual(['src/main/publish/domain-desk.ts'])
    expect(uses(/\bdesk\.buy\(/)).toEqual(['src/main/index.ts'])
    expect(uses(/domains:buy/)).toEqual(['src/main/index.ts', 'src/preload/index.ts'])
    // Nothing an agent can reach knows the module, the key or its name.
    for (const file of uses(/DomainDesk|cloudflare-domain|publish\/registrar/)) expect(file).toMatch(/^src\/main\/(?:index|publish\/(?:domain-desk|registrar))\.ts$/)
    expect(readFileSync('src/main/publish/domain-desk.ts', 'utf8').match(/cloud\.order\(/g)).toHaveLength(1)
    expect(existsSync('src/renderer/src/OwnDomain.tsx')).toBe(true)
  })
})

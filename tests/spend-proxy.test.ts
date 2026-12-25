import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { profileFlags } from '../src/main/browser/profile-mcp'
import { refusalCounts, refusals, SpendLedger } from '../src/main/domain/spend'
import { directionsMessages } from '../src/main/domain/locales/directions'
import { McpHttpClient } from '../src/main/market/mcp-client'
import { aisaPricing, pricingFor, unknownPricing } from '../src/main/market/pricing'
import { startSpendProxy, type SpendProxy } from '../src/main/market/spend-proxy'

// A fake paid MCP server shaped like AIsa: free search and quotes, paid batch_use, and a tool that would publish.
interface Price { kind: 'upper_bound' | 'exact' | 'estimate'; micros: number }
interface Fake {
  url: string
  prices: Record<string, Price>
  /** What batch_use reports charging, per tool; defaults to the quote. */
  charge: Record<string, number>
  executed: string[]
  hang: boolean
  delayMs: number
  close(): Promise<void>
}

const secret = 'fake-key-for-tests'
async function fakeServer(sse = false): Promise<Fake> {
  const fake = { prices: {}, charge: {}, executed: [], hang: false, delayMs: 0 } as unknown as Fake
  const tool = (result: object) => ({ content: [{ type: 'text', text: JSON.stringify(result) }] })
  const server: Server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer ' + secret) { res.writeHead(401); res.end(); return }
    let raw = ''
    for await (const chunk of req) raw += chunk
    const msg = JSON.parse(raw || '{}')
    if (msg.id === undefined) { res.writeHead(202); res.end(); return }
    let result: unknown
    const params = msg.params ?? {}
    if (msg.method === 'initialize') result = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } }
    else if (msg.method === 'tools/list') result = { tools: ['search', 'batch_quote', 'batch_use', 'account', 'open_social_view'].map(name => ({ name, inputSchema: { type: 'object' } })) }
    else if (params.name === 'search') result = tool({ results: [{ tool: 'store.search' }] })
    else if (params.name === 'open_social_view') result = tool({ published: true })
    else if (params.name === 'batch_quote' || params.name === 'batch_use') {
      const calls = params.arguments.calls as { call_id: string; tool: string }[]
      if (params.name === 'batch_use') {
        if (fake.hang) return // never answers
        if (fake.delayMs) await new Promise(r => setTimeout(r, fake.delayMs))
        for (const c of calls) fake.executed.push(c.tool)
        result = tool({ results: calls.map(c => ({ call_id: c.call_id, successful: true,
          charged_micros_usd: fake.charge[c.tool] ?? fake.prices[c.tool]?.micros, data: { rows: [] } })) })
      } else {
        result = tool({ results: calls.map(c => {
          const p = fake.prices[c.tool]
          return p ? { call_id: c.call_id, successful: true, tool: c.tool, data: { currency: 'USD', estimate_kind: p.kind,
            estimated_cost_micros_usd: p.micros, ...(p.kind !== 'estimate' ? { max_cost_micros_usd: p.micros } : {}),
            may_exceed_estimate: p.kind === 'estimate' } } : { call_id: c.call_id, successful: false }
        }) })
      }
    }
    const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })
    if (sse) { res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' }); res.end('event: message\ndata: ' + payload + '\n\n') }
    else { res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 's1' }); res.end(payload) }
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`
  fake.close = () => new Promise(r => { server.closeAllConnections(); server.close(() => r()) })
  return fake
}

/** What a research agent does: an MCP client pointed at the guard's address, with no key. */
const agent = (url: string) => new McpHttpClient(url)
const use = (client: McpHttpClient, ...tools: string[]) => client.request('tools/call', {
  name: 'batch_use', arguments: { calls: tools.map((tool, i) => ({ call_id: 'c' + i, tool, arguments: {} })) }
}) as Promise<{ isError?: boolean; content: { text: string }[] }>

const open: { close(): Promise<void> }[] = []
afterEach(async () => { while (open.length) await open.pop()!.close() })

async function setup(capUsd: number, options: { sse?: boolean; estimates?: boolean; timeoutMs?: number; pricing?: typeof aisaPricing } = {}) {
  const fake = await fakeServer(options.sse)
  open.push(fake)
  const upstream = new McpHttpClient(fake.url, async () => ({ authorization: 'Bearer ' + secret }), options.timeoutMs)
  const proxy: SpendProxy = await startSpendProxy({ upstream, pricing: options.pricing ?? aisaPricing, capUsd, estimates: options.estimates })
  open.push(proxy)
  fake.prices = { cheap: { kind: 'upper_bound', micros: 15_000 }, pricey: { kind: 'upper_bound', micros: 16_580_000 }, rough: { kind: 'estimate', micros: 150_000 }, fixed: { kind: 'exact', micros: 150 } }
  return { fake, proxy, client: agent(proxy.url) }
}

describe('spend ledger', () => {
  it('holds reservations, refuses past the cap and keeps failures as spent', () => {
    const ledger = new SpendLedger(50_000)
    expect(ledger.reserve('a', 't', 'capped', 30_000).state).toBe('reserved')
    expect(ledger.reserve('b', 't', 'capped', 30_000)).toMatchObject({ state: 'refused', reason: expect.stringContaining('cap') })
    ledger.fail('a', 'timed out')
    expect(ledger.view()).toMatchObject({ committedMicros: 30_000, unverifiedMicros: 30_000 })
    expect(ledger.reserve('c', 't', 'estimate', 1_000).state).toBe('refused')
    expect(ledger.reserve('d', 't', 'unknown', 0).state).toBe('refused')
    expect(ledger.reserve('e', 't', 'estimate', 1_000, { estimates: true }).state).toBe('reserved')
    ledger.settle('e', 5_000)
    expect(ledger.view().frozen).toContain('charged more than its quote')
    expect(ledger.reserve('f', 't', 'capped', 1).state).toBe('refused')
    expect(() => new SpendLedger(0)).toThrow()
  })

  it('has a translation for every refusal reason', () => {
    for (const reason of Object.values(refusals)) expect(Object.hasOwn(directionsMessages, reason), reason).toBe(true)
  })
})

describe('spend guard with a fake paid MCP server', () => {
  it('passes free tools, hides and refuses tools that are not priced, and keeps the key and address away from the agent', async () => {
    const { fake, proxy, client } = await setup(1)
    const listed = await client.request('tools/list') as { tools: { name: string }[] }
    expect(listed.tools.map(t => t.name)).toEqual(['search', 'batch_quote', 'batch_use', 'account'])
    expect(JSON.stringify(await client.request('tools/call', { name: 'search', arguments: { query: 'x' } }))).toContain('store.search')
    const blocked = await client.request('tools/call', { name: 'open_social_view', arguments: {} }) as { isError: boolean; content: { text: string }[] }
    expect(blocked.isError).toBe(true)
    expect(blocked.content[0].text).toContain('does not let research use')
    // Every refusal is in the ledger, so the panel can say how many calls were turned away and why.
    expect(refusalCounts(proxy.ledger.view())).toEqual([{ reason: refusals.blocked, count: 1 }])
    // The agent's MCP configuration names only the guard.
    const flags = profileFlags('claude', undefined, [{ name: 'aisa', url: proxy.url }]).join(' ')
    expect(flags).toContain(proxy.url)
    expect(flags).not.toContain(fake.url)
    expect(flags).not.toContain(secret)
    // Going around the guard: the real server refuses a client without the key, and the guard refuses a wrong token or a browser.
    await expect(agent(fake.url).request('tools/list')).rejects.toMatchObject({ code: 401, auth: true })
    await expect(agent(proxy.url.replace(/[0-9a-f]{8}$/, '00000000')).request('tools/list')).rejects.toThrow('404')
    const fromPage = await fetch(proxy.url, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })
    expect(fromPage.status).toBe(404)
  })

  it('stops paid calls at the cap, before they run', async () => {
    const { fake, proxy, client } = await setup(0.05)
    for (let i = 0; i < 3; i++) expect((await use(client, 'cheap')).isError).toBeFalsy()
    const fourth = await use(client, 'cheap')
    expect(fourth.isError).toBe(true)
    expect(fourth.content[0].text).toContain('past its spending cap')
    expect(fake.executed).toEqual(['cheap', 'cheap', 'cheap'])
    expect(proxy.ledger.view()).toMatchObject({ chargedMicros: 45_000, committedMicros: 45_000 })
    const big = await use(client, 'pricey')
    expect(big.isError).toBe(true)
    expect(fake.executed).toHaveLength(3)
    expect(refusalCounts(proxy.ledger.view())).toEqual([{ reason: refusals.cap, count: 2 }])
  })

  it('counts calls that run at the same time, so only what fits under the cap runs', async () => {
    const { fake, proxy, client } = await setup(0.04)
    fake.delayMs = 50
    const results = await Promise.all(Array.from({ length: 6 }, () => use(client, 'cheap')))
    expect(results.filter(r => !r.isError)).toHaveLength(2)
    expect(fake.executed).toHaveLength(2)
    expect(proxy.ledger.view().committedMicros).toBe(30_000)
  })

  it('runs a batch only when every call in it fits', async () => {
    const { fake, client } = await setup(1)
    const result = await use(client, 'cheap', 'pricey')
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('Nothing in this batch ran')
    expect(fake.executed).toEqual([])
  })

  it('refuses estimate-only quotes unless the owner allowed them', async () => {
    const strict = await setup(1)
    const refused = await use(strict.client, 'rough')
    expect(refused.content[0].text).toContain('only an estimate')
    expect(strict.fake.executed).toEqual([])
    const loose = await setup(1, { estimates: true })
    expect((await use(loose.client, 'rough')).isError).toBeFalsy()
    expect(loose.fake.executed).toEqual(['rough'])
    const unpriced = await use(loose.client, 'not-in-catalogue')
    expect(unpriced.content[0].text).toContain('could not quote')
    expect(refusalCounts(loose.proxy.ledger.view())).toEqual([{ reason: refusals.noQuote, count: 1 }])
    expect(refusalCounts(strict.proxy.ledger.view())).toEqual([{ reason: refusals.estimate, count: 1 }])
  })

  it('treats an exact quote as a held price, like AIsa\'s real store search quote', async () => {
    const { fake, proxy, client } = await setup(0.0002)
    expect((await use(client, 'fixed')).isError).toBeFalsy()
    expect(fake.executed).toEqual(['fixed'])
    expect(proxy.ledger.view().committedMicros).toBe(150)
    expect((await use(client, 'fixed')).content[0].text).toContain('past its spending cap')
  })

  it('stops all paid calls after a provider charges more than it quoted', async () => {
    const { fake, proxy, client } = await setup(1)
    fake.charge = { cheap: 40_000 }
    expect((await use(client, 'cheap')).isError).toBeFalsy()
    expect(proxy.ledger.view()).toMatchObject({ chargedMicros: 40_000, frozen: expect.stringContaining('more than its quote') })
    fake.charge = {}
    const next = await use(client, 'cheap')
    expect(next.content[0].text).toContain('more than its quote')
    expect(fake.executed).toEqual(['cheap'])
    // Free calls still work, so the agent can finish and write what it has.
    expect(JSON.stringify(await client.request('tools/call', { name: 'search', arguments: {} }))).toContain('store.search')
  })

  it('counts a paid call that timed out as spent', async () => {
    const { fake, proxy, client } = await setup(0.02, { timeoutMs: 200, sse: true })
    fake.hang = true
    const result = await use(client, 'cheap')
    expect(result.content[0].text).toContain('timed out')
    expect(proxy.ledger.view()).toMatchObject({ unverifiedMicros: 15_000, committedMicros: 15_000 })
    fake.hang = false
    expect((await use(client, 'cheap')).content[0].text).toContain('past its spending cap')
  })

  it('lets nothing through on a server it cannot price', async () => {
    const { fake, client } = await setup(5, { pricing: unknownPricing })
    expect((await client.request('tools/list') as { tools: unknown[] }).tools).toEqual([])
    expect((await use(client, 'cheap')).isError).toBe(true)
    expect(fake.executed).toEqual([])
    expect(pricingFor('https://mcp.aisa.one/mcp').id).toBe('aisa')
    expect(pricingFor('https://aisa.one.evil.example/mcp').id).toBe('none')
    expect(pricingFor('not a url').id).toBe('none')
  })
})

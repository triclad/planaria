import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { refusalCounts, refusals } from '../src/main/domain/spend'
import { ResearchGuards } from '../src/main/market/guards'
import { McpHttpClient } from '../src/main/market/mcp-client'
import { canonicalResource, discover, signIn, SignInNeeded } from '../src/main/market/oauth'
import { aisaPricing } from '../src/main/market/pricing'
import { McpSignIns } from '../src/main/market/sign-ins'
import { startSpendProxy } from '../src/main/market/spend-proxy'
import { SecretStore } from '../src/main/settings/secrets'

// A fake MCP server that signs in like the MCP authorization spec: 401 with resource metadata, an authorization server
// with dynamic registration, PKCE and refresh tokens, and AIsa-style free and paid tools behind it.
interface Fake {
  base: string
  mcp: string
  /** Access tokens the MCP endpoint accepts right now. */
  valid: Set<string>
  refreshes: Map<string, string>
  lifetime: number
  revoked: string[]
  executed: string[]
  pkce: boolean
  s256: boolean
  resourceClaim?: string
  deny: boolean
  close(): Promise<void>
}

async function read(req: IncomingMessage) { let raw = ''; for await (const c of req) raw += c; return raw }

async function fakeOAuthServer(): Promise<Fake> {
  const fake = { valid: new Set(), refreshes: new Map(), lifetime: 3600, revoked: [], executed: [], pkce: true, s256: true, deny: false } as unknown as Fake
  const codes = new Map<string, { challenge: string; redirect: string; client: string; resource: string }>()
  const clients = new Set<string>()
  const issue = () => {
    const access = 'at-' + randomBytes(6).toString('hex'), refresh = 'rt-' + randomBytes(6).toString('hex')
    fake.valid.add(access); fake.refreshes.set(refresh, access)
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: fake.lifetime }
  }
  const json = (res: import('node:http').ServerResponse, status: number, body: object, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body))
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', fake.base)
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp')
      return json(res, 200, { resource: fake.resourceClaim ?? fake.mcp, authorization_servers: [fake.base + '/as'], scopes_supported: ['tools'] })
    if (url.pathname === '/.well-known/oauth-authorization-server/as')
      return json(res, 200, { issuer: fake.base + '/as', authorization_endpoint: fake.base + '/as/authorize', token_endpoint: fake.base + '/as/token',
        registration_endpoint: fake.base + '/as/register', revocation_endpoint: fake.base + '/as/revoke', code_challenge_methods_supported: fake.s256 ? ['S256'] : ['plain'] })
    if (url.pathname === '/as/register') {
      const body = JSON.parse(await read(req))
      if (body.token_endpoint_auth_method !== 'none' || !body.redirect_uris?.[0]?.startsWith('http://127.0.0.1:')) return json(res, 400, { error: 'invalid_client_metadata' })
      const id = 'client-' + clients.size; clients.add(id)
      return json(res, 201, { client_id: id, redirect_uris: body.redirect_uris })
    }
    if (url.pathname === '/as/authorize') {
      const p = url.searchParams
      const redirect = new URL(p.get('redirect_uri')!)
      if (fake.deny) redirect.searchParams.set('error', 'access_denied')
      else {
        const code = 'code-' + randomBytes(4).toString('hex')
        codes.set(code, { challenge: p.get('code_challenge')!, redirect: p.get('redirect_uri')!, client: p.get('client_id')!, resource: p.get('resource')! })
        redirect.searchParams.set('code', code)
      }
      redirect.searchParams.set('state', p.get('state')!)
      res.writeHead(302, { location: redirect.toString() }); return res.end()
    }
    if (url.pathname === '/as/token') {
      const p = new URLSearchParams(await read(req))
      if (p.get('grant_type') === 'authorization_code') {
        const c = codes.get(p.get('code')!)
        codes.delete(p.get('code')!)
        const verified = createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url') === c?.challenge
        if (!c || (fake.pkce && !verified) || c.redirect !== p.get('redirect_uri') || c.client !== p.get('client_id') || c.resource !== fake.mcp || p.get('resource') !== fake.mcp)
          return json(res, 400, { error: 'invalid_grant' })
        return json(res, 200, issue())
      }
      if (p.get('grant_type') === 'refresh_token') {
        const old = fake.refreshes.get(p.get('refresh_token') ?? '')
        if (!old) return json(res, 400, { error: 'invalid_grant' })
        fake.refreshes.delete(p.get('refresh_token')!); fake.valid.delete(old)
        return json(res, 200, issue())
      }
      return json(res, 400, { error: 'unsupported_grant_type' })
    }
    if (url.pathname === '/as/revoke') {
      const p = new URLSearchParams(await read(req))
      fake.revoked.push(p.get('token')!); fake.refreshes.delete(p.get('token')!); fake.valid.delete(p.get('token')!)
      res.writeHead(200); return res.end()
    }
    if (url.pathname === '/mcp') {
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
      if (!token || !fake.valid.has(token)) {
        await read(req)
        res.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${fake.base}/.well-known/oauth-protected-resource/mcp", scope="tools"` }); return res.end()
      }
      const msg = JSON.parse(await read(req) || '{}')
      if (msg.id === undefined) { res.writeHead(202); return res.end() }
      const tool = (r: object) => ({ content: [{ type: 'text', text: JSON.stringify(r) }] })
      const p = msg.params ?? {}
      let result: unknown = {}
      if (msg.method === 'tools/list') result = { tools: ['AISA_SEARCH_TOOL', 'AISA_BATCH_QUOTE', 'AISA_BATCH_USE'].map(name => ({ name })) }
      else if (p.name === 'AISA_SEARCH_TOOL') result = tool({ results: [] })
      else if (p.name === 'AISA_BATCH_QUOTE') result = tool({ results: p.arguments.calls.map((c: { call_id: string }) => ({ call_id: c.call_id, successful: true,
        data: { currency: 'USD', estimate_kind: 'upper_bound', max_cost_micros_usd: 15_000, estimated_cost_micros_usd: 15_000, may_exceed_estimate: false } })) })
      else if (p.name === 'AISA_BATCH_USE') {
        for (const c of p.arguments.calls) fake.executed.push(c.tool)
        result = tool({ results: p.arguments.calls.map((c: { call_id: string }) => ({ call_id: c.call_id, successful: true })) })
      }
      return json(res, 200, { jsonrpc: '2.0', id: msg.id, result })
    }
    res.writeHead(404); res.end()
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  fake.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  fake.mcp = fake.base + '/mcp'
  fake.close = () => new Promise(r => { server.closeAllConnections(); server.close(() => r()) })
  return fake
}

/** The owner's browser: follow the sign-in page's redirect back to Planaria's loopback address. */
const browser = (opened: string[]) => async (url: string) => {
  opened.push(url)
  const answer = await fetch(url, { redirect: 'manual' })
  void fetch(answer.headers.get('location')!).catch(() => undefined)
}

const cipher = { available: () => true, encrypt: (t: string) => Buffer.from(t).reverse(), decrypt: (d: Buffer) => Buffer.from(d).reverse().toString() }
const closing: { close(): Promise<void> }[] = []
afterEach(async () => { while (closing.length) await closing.pop()!.close() })

async function setup() {
  const fake = await fakeOAuthServer()
  closing.push(fake)
  const root = mkdtempSync(join(tmpdir(), 'oauth-'))
  const store = new SecretStore(root, cipher, 'oauth')
  const opened: string[] = []
  let clock = Date.now()
  const deps = { open: browser(opened), allowLoopbackHttp: true, now: () => clock, waitMs: 5000 }
  const signIns = new McpSignIns({ get: k => store.get(k), set: (k, v) => store.set(k, v), remove: k => store.remove(k) }, deps)
  const server = { name: 'aisa', url: fake.mcp }
  return { fake, root, store, opened, signIns, server, deps, tick: (ms: number) => { clock += ms } }
}

describe('MCP sign-in', () => {
  it('signs in with discovery, registration, PKCE and a resource indicator, and keeps tokens encrypted on this computer', async () => {
    const { fake, root, opened, signIns, server } = await setup()
    expect(signIns.status(server)).toBe('signed-out')
    expect(await signIns.signIn(server)).toBe('signed-in')
    expect(signIns.status(server)).toBe('signed-in')
    const page = new URL(opened[0])
    expect(page.pathname).toBe('/as/authorize')
    expect(page.searchParams.get('code_challenge_method')).toBe('S256')
    expect(page.searchParams.get('resource')).toBe(fake.mcp)
    expect(page.searchParams.get('scope')).toBe('tools')
    expect(page.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/)
    const files = readdirSync(join(root, 'oauth'))
    expect(files).toEqual(['aisa.bin'])
    const raw = readFileSync(join(root, 'oauth', 'aisa.bin')).toString()
    for (const token of fake.valid) expect(raw).not.toContain(token)
    // The tokens are for this address only: another address with the same name is signed out.
    expect(signIns.status({ name: 'aisa', url: fake.base + '/other' })).toBe('signed-out')
  })

  it('runs research through the guard with the sign-in, renews it before and after it expires, and keeps the cap on every call', async () => {
    const { fake, signIns, server, tick } = await setup()
    await signIns.signIn(server)
    const proxy = await startSpendProxy({ upstream: new McpHttpClient(fake.mcp, signIns.auth(server)), pricing: aisaPricing, capUsd: 0.04 })
    closing.push(proxy)
    const agent = new McpHttpClient(proxy.url)
    const use = () => agent.request('tools/call', { name: 'AISA_BATCH_USE', arguments: { calls: [{ call_id: 'a', tool: 'store.search', arguments: {} }] } }) as Promise<{ isError?: boolean; content: { text: string }[] }>
    expect((await use()).isError).toBeFalsy()
    // Close to expiry: renewed before the call.
    tick(3600_000 - 30_000)
    const before = [...fake.valid]
    expect((await use()).isError).toBeFalsy()
    expect([...fake.valid]).not.toEqual(before)
    // The server drops the token early: a 401 renews once and the call still runs once.
    fake.valid.clear()
    const third = await use()
    expect(third.content[0].text).toContain('past its spending cap')
    expect(fake.executed).toHaveLength(2)
    expect(refusalCounts(proxy.ledger.view())).toEqual([{ reason: refusals.cap, count: 1 }])
    expect(proxy.ledger.view().committedMicros).toBe(30_000)
  })

  it('stops with a plain message when the sign-in cannot be renewed, and gives the held money back', async () => {
    const { fake, signIns, server } = await setup()
    await signIns.signIn(server)
    const proxy = await startSpendProxy({ upstream: new McpHttpClient(fake.mcp, signIns.auth(server)), pricing: aisaPricing, capUsd: 1 })
    closing.push(proxy)
    const agent = new McpHttpClient(proxy.url)
    // Quote succeeds, then the server forgets every token and refresh token before the paid call.
    const quoteFirst = agent.request('tools/call', { name: 'AISA_SEARCH_TOOL', arguments: {} })
    await quoteFirst
    fake.valid.clear(); fake.refreshes.clear()
    const result = await agent.request('tools/call', { name: 'AISA_BATCH_USE', arguments: { calls: [{ call_id: 'a', tool: 't', arguments: {} }] } }) as { isError: boolean; content: { text: string }[] }
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('sign in to this server again')
    expect(fake.executed).toEqual([])
    expect(proxy.ledger.view().committedMicros).toBe(0)
    expect(refusalCounts(proxy.ledger.view())).toEqual([{ reason: refusals.signIn, count: 1 }])
    expect(signIns.status(server)).toBe('expired')
    await expect(signIns.auth(server).headers()).rejects.toBeInstanceOf(SignInNeeded)
  })

  it('signs out on this computer and at the server', async () => {
    const { fake, root, signIns, server } = await setup()
    await signIns.signIn(server)
    const tokens = [...fake.valid, ...fake.refreshes.keys()]
    await signIns.signOut(server)
    expect(signIns.status(server)).toBe('signed-out')
    expect(readdirSync(join(root, 'oauth'))).toEqual([])
    expect(fake.revoked.sort()).toEqual(tokens.sort())
    await expect(new McpHttpClient(fake.mcp, signIns.auth(server)).request('tools/list')).rejects.toMatchObject({ auth: true })
  })

  it('refuses unsafe or mismatched sign-in servers and reports a cancelled sign-in', async () => {
    const { fake, deps } = await setup()
    fake.deny = true
    await expect(signIn(fake.mcp, deps)).rejects.toThrow('Sign-in was cancelled.')
    fake.deny = false
    fake.s256 = false
    await expect(signIn(fake.mcp, deps)).rejects.toThrow('PKCE')
    fake.s256 = true
    fake.resourceClaim = 'https://evil.example/mcp'
    await expect(discover(fake.mcp, deps)).rejects.toThrow('different address')
    fake.resourceClaim = undefined
    await expect(discover(fake.mcp, { ...deps, allowLoopbackHttp: false })).rejects.toThrow('https')
    expect(canonicalResource('https://Tools.AIsa.one/mcp/?x=1#y')).toBe('https://tools.aisa.one/mcp')
  })

  it('rejects an answer that does not match the sign-in it started, and times out', async () => {
    const { fake, deps } = await setup()
    const forged = { ...deps, open: async (url: string) => {
      const redirect = new URL(url).searchParams.get('redirect_uri')!
      void fetch(redirect + '?code=stolen&state=wrong').catch(() => undefined)
    } }
    await expect(signIn(fake.mcp, forged)).rejects.toThrow('did not match')
    await expect(signIn(fake.mcp, { ...deps, waitMs: 200, open: async () => undefined })).rejects.toThrow('timed out')
  })

  it('shows a sign-in the server refuses as expired, and a refused key as a key problem, before research starts', async () => {
    const { fake, root, signIns, server } = await setup()
    await signIns.signIn(server)
    const guards = new ResearchGuards(root, s => signIns.auth(s))
    await guards.check(server)
    // The server drops the token and the refresh token: the check says the sign-in expired, and so does the row.
    fake.valid.clear(); fake.refreshes.clear()
    await expect(guards.check(server)).rejects.toThrow('The sign-in to this MCP server has expired')
    expect(signIns.status(server)).toBe('expired')
    const keyed = new ResearchGuards(root, () => ({ headers: async () => ({ authorization: 'Bearer wrong' }) }))
    await expect(keyed.check(server)).rejects.toThrow('refused the saved API key')
    await expect(new ResearchGuards(root, s => signIns.auth(s)).check({ name: 'aisa', url: fake.base + '/nothing' })).rejects.toThrow()
  })

  it('lets the owner open the sign-in page again or cancel while Planaria waits', async () => {
    const { fake, store } = await setup()
    const opened: string[] = []
    const signIns = new McpSignIns({ get: k => store.get(k), set: (k, v) => store.set(k, v), remove: k => store.remove(k) },
      { open: async url => { opened.push(url) }, allowLoopbackHttp: true, waitMs: 10_000 })
    const server = { name: 'aisa', url: fake.mcp }
    expect(await signIns.reopen(server)).toBe(false)
    expect(signIns.cancel(server)).toBe(false)
    const waiting = signIns.signIn(server)
    while (!opened.length) await new Promise(r => setTimeout(r, 10))
    await expect(signIns.signIn(server)).rejects.toThrow('already waiting')
    expect(await signIns.reopen(server)).toBe(true)
    expect(opened).toEqual([opened[0], opened[0]])
    expect(signIns.cancel(server)).toBe(true)
    await expect(waiting).rejects.toThrow('Sign-in was cancelled.')
    expect(signIns.status(server)).toBe('signed-out')
    // Nothing is left waiting: the callback address is closed and a new sign-in can start.
    const redirect = new URL(opened[0]).searchParams.get('redirect_uri')!
    await expect(fetch(redirect)).rejects.toThrow()
    expect(await signIns.reopen(server)).toBe(false)
  })

  it('reports a missing sign-in before research starts', async () => {
    const { signIns, server } = await setup()
    await expect(signIns.auth(server).headers()).rejects.toThrow('Sign in to this MCP server first')
  })
})

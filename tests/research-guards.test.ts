import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ResearchGuards } from '../src/main/market/guards'
import { McpHttpClient } from '../src/main/market/mcp-client'
import { SignInNeeded } from '../src/main/market/oauth'
import { SecretStore, type Cipher } from '../src/main/settings/secrets'

const job = '6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b'

async function upstream() {
  const seen: (string | undefined)[] = []
  const server = createServer(async (req, res) => {
    seen.push(req.headers.authorization)
    let raw = ''
    for await (const chunk of req) raw += chunk
    const msg = JSON.parse(raw || '{}')
    if (msg.id === undefined) { res.writeHead(202); res.end(); return }
    const result = msg.method === 'tools/list' ? { tools: [{ name: 'lookup' }] } : msg.method === 'initialize' ? { capabilities: {} } : { content: [{ type: 'text', text: '{"ok":true}' }] }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, seen, close: () => new Promise<void>(r => { server.closeAllConnections(); server.close(() => r()) }) }
}

describe('research guards', () => {
  it('runs one guard per job, sends the saved key upstream, keeps the ledger outside the job folder and closes with the session', async () => {
    const root = mkdtempSync(join(tmpdir(), 'guards-'))
    const fake = await upstream()
    const guards = new ResearchGuards(root, server => ({ headers: async (): Promise<Record<string, string>> => server.name === 'other' ? { authorization: 'Bearer k-123' } : {} }))
    expect(guards.capped({ url: fake.url })).toBe(false)
    expect(guards.capped({ url: 'https://mcp.aisa.one/mcp' })).toBe(true)
    await expect(guards.start({ job: '../x', server: { name: 'other', url: fake.url }, capUsd: 1, estimates: false, uncapped: true })).rejects.toThrow()
    const proxy = await guards.start({ job, server: { name: 'other', url: fake.url }, capUsd: 1, estimates: false, uncapped: true })
    expect(proxy.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f]{48}$/)
    const client = new McpHttpClient(proxy.url)
    expect(JSON.stringify(await client.request('tools/call', { name: 'lookup', arguments: {} }))).toContain('ok')
    expect(fake.seen.every(h => h === 'Bearer k-123')).toBe(true)
    const file = join(root, 'market-research', 'ledgers', job + '.json')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ capMicros: 1e6, committedMicros: 0 })
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
    await guards.stop(job)
    await expect(new McpHttpClient(proxy.url).request('tools/list')).rejects.toThrow()
    // After a restart the ledger is read back from disk.
    expect(new ResearchGuards(root, () => ({ headers: async () => ({}) })).ledger(job)).toMatchObject({ capMicros: 1e6 })
    expect(guards.ledger('../../etc')).toBeUndefined()
    // Without a sign-in the guard does not start, so research never begins half signed in.
    const unsigned = new ResearchGuards(root, () => ({ headers: async () => { throw new SignInNeeded(false) } }))
    await expect(unsigned.start({ job, server: { name: 'other', url: fake.url }, capUsd: 1, estimates: false, uncapped: true }))
      .rejects.toThrow('Sign in to this MCP server first')
    await fake.close()
  })
})

describe('secret store', () => {
  const cipher = (available = true): Cipher => ({
    available: () => available,
    encrypt: text => Buffer.from([...Buffer.from(text)].map(b => b ^ 0x5a)),
    decrypt: data => Buffer.from([...data].map(b => b ^ 0x5a)).toString()
  })
  it('stores keys encrypted, reads them back in the main process only and refuses without a keychain', () => {
    const root = mkdtempSync(join(tmpdir(), 'secrets-'))
    const store = new SecretStore(root, cipher())
    expect(store.has('aisa')).toBe(false)
    store.set('aisa', '  sk-test-value  ')
    expect(store.has('aisa')).toBe(true)
    expect(store.get('aisa')).toBe('sk-test-value')
    const raw = readFileSync(join(root, 'secrets', 'aisa.bin'))
    expect(raw.toString()).not.toContain('sk-test-value')
    if (process.platform !== 'win32') expect(statSync(join(root, 'secrets')).mode & 0o777).toBe(0o700)
    for (const bad of ['', 'two words', 'a\nb', 42]) expect(() => store.set('aisa', bad)).toThrow('one line')
    expect(() => store.set('../x', 'k')).toThrow('plain name')
    store.remove('aisa')
    expect(store.has('aisa')).toBe(false)
    expect(() => new SecretStore(root, cipher(false)).set('aisa', 'k')).toThrow('keychain')
    expect(readdirSync(join(root, 'secrets'))).toEqual([])
  })
})

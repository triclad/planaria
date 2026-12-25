import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { refusals, SpendLedger, usd, type LedgerView } from '../domain/spend'
import { McpCallError, type McpClient } from './mcp-client'
import type { Pricing } from './pricing'

// The spend guard. A research agent gets only this loopback address, with a random token in the path. Planaria holds
// the real server's address and key and calls it itself: free tools pass through, paid ones are quoted and reserved in
// the ledger first, and anything else is refused. So the cap is kept by the program, not by the agent's good behaviour.

export interface SpendProxyOptions {
  upstream: McpClient
  pricing: Pricing
  capUsd: number
  /** Let estimate-only quotes through, held at their estimate. Off unless the owner chose it. */
  estimates?: boolean
  onChange?(view: LedgerView): void
  now?(): number
}

export interface SpendProxy { url: string; ledger: SpendLedger; close(): Promise<void> }

const maxBody = 1_000_000
const text = (message: string, isError = true) => ({ content: [{ type: 'text', text: message }], isError })

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > maxBody) throw new Error('too large')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export async function startSpendProxy(options: SpendProxyOptions): Promise<SpendProxy> {
  const ledger = new SpendLedger(Math.round(options.capUsd * 1e6), options.now)
  const token = randomBytes(24).toString('hex')
  const path = '/mcp/' + token
  const changed = () => options.onChange?.(ledger.view())

  function signInText(tool: string, record = true) {
    if (record) ledger.refuse(randomUUID(), tool, refusals.signIn)
    changed()
    return text('The owner needs to sign in to this server again in Planaria. The call did not run. Stop and write what you have.')
  }

  async function callTool(name: unknown, args: unknown) {
    if (typeof name !== 'string') return text('Name a tool.')
    const input = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
    const route = options.pricing.route(name)
    if (route === 'blocked') {
      ledger.refuse(randomUUID(), name, refusals.blocked)
      changed()
      return text(`Planaria does not let research use ${name}. It may charge without a quote or change something.`)
    }
    if (route === 'free') {
      try { return await options.upstream.request('tools/call', { name, arguments: input }) }
      catch (error) { if (error instanceof McpCallError && error.auth) return signInText(name); throw error }
    }
    // Paid: quote first, reserve every call or none, then run.
    let priced
    try { priced = await options.pricing.quote(options.upstream, input, name) }
    catch (error) {
      if (error instanceof McpCallError && error.auth) return signInText(name)
      ledger.refuse(randomUUID(), name, refusals.noQuote)
      changed()
      return text('Planaria could not get a price quote, so the call did not run: ' + (error as Error).message)
    }
    if (!Array.isArray(priced)) {
      ledger.refuse(randomUUID(), name, refusals.noQuote)
      changed()
      return text(priced.error + ' The call did not run.')
    }
    const batch = randomUUID()
    const held: string[] = []
    for (const call of priced) {
      const entry = ledger.reserve(batch + ':' + call.id, call.tool, call.kind, call.amount, { estimates: options.estimates })
      if (entry.state === 'refused') {
        for (const id of held) ledger.release(id)
        changed()
        const view = ledger.view()
        return text(`${entry.reason} Nothing in this batch ran. Spent or held so far: $${usd(view.committedMicros).toFixed(3)} of $${usd(view.capMicros).toFixed(2)}.`)
      }
      held.push(entry.id)
    }
    changed()
    try {
      const result = await options.upstream.request('tools/call', { name, arguments: input })
      const charged = options.pricing.charged(result)
      for (const call of priced) ledger.settle(batch + ':' + call.id, charged.get(call.id))
      return result
    } catch (error) {
      // The server refused the sign-in, so the call did not run: give the held money back to the cap.
      if (error instanceof McpCallError && error.auth) {
        for (const id of held) ledger.release(id, refusals.signIn)
        return signInText(name, false)
      }
      const reason = error instanceof McpCallError && error.timeout ? 'timed out' : 'failed'
      for (const id of held) ledger.fail(id, reason)
      return text(`The paid call ${reason}. Planaria counts it as spent until you check the provider's account.`)
    } finally { changed() }
  }

  async function handle(message: { id?: unknown; method?: unknown; params?: Record<string, unknown> }) {
    switch (message.method) {
      case 'initialize': return {
        protocolVersion: typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} }, serverInfo: { name: 'planaria-spend-guard', version: '0.1.0' },
        instructions: 'Paid calls are quoted and held against a spending cap by Planaria before they run.'
      }
      case 'ping': return {}
      case 'tools/list': {
        const listed = await options.upstream.request('tools/list', message.params) as { tools?: { name?: string }[] }
        return { ...listed, tools: (listed?.tools ?? []).filter(t => typeof t?.name === 'string' && options.pricing.route(t.name) !== 'blocked') }
      }
      case 'tools/call': return callTool(message.params?.name, message.params?.arguments)
      default: throw new McpCallError('Method not found', -32601)
    }
  }

  const expected = Buffer.from(path)
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, payload?: object) => {
      res.writeHead(status, payload ? { 'content-type': 'application/json' } : {})
      res.end(payload ? JSON.stringify(payload) : undefined)
    }
    // Only this token's path, a loopback Host and no browser Origin: a web page cannot reach the guard.
    const requested = Buffer.from((req.url ?? '').split('?')[0])
    const host = req.headers.host ?? ''
    if (requested.length !== expected.length || !timingSafeEqual(requested, expected) ||
      !/^(?:127\.0\.0\.1|localhost):\d+$/.test(host) || req.headers.origin) return send(404)
    if (req.method === 'DELETE') return send(200)
    if (req.method !== 'POST') return send(405)
    let message
    try { message = JSON.parse(await body(req)) } catch { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) }
    if (!message || typeof message !== 'object' || Array.isArray(message))
      return send(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } })
    if (message.id === undefined) return send(202)
    try { send(200, { jsonrpc: '2.0', id: message.id, result: await handle(message) }) }
    catch (error) {
      send(200, { jsonrpc: '2.0', id: message.id, error: { code: error instanceof McpCallError && error.code ? error.code : -32603,
        message: error instanceof McpCallError ? error.message : 'Internal error' } })
    }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}${path}`, ledger,
    close: () => new Promise<void>(resolve => {
      server.closeAllConnections?.()
      server.close(() => resolve())
      void options.upstream.close()
    })
  }
}

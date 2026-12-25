import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { BrowserAgent, SessionProfile } from '../domain/model'
import { TabCommands, liveTools } from './tab-commands'

const key = () => randomBytes(24).toString('base64url')
const host = '127.0.0.1'
const tool = 'read_selection'
const serverName = 'planaria_tab'

export interface TabRequest {
  productId: string
  account: string
  origin: string
  code: string
  live: boolean
  checkingProfile?: boolean
}

async function mcp(msg: Record<string, unknown>, origin: string, selection: string, commands: TabCommands | undefined, signal: AbortSignal, review: boolean) {
  const reply = { jsonrpc: '2.0', id: msg.id }
  if (msg.method === 'initialize') {
    return { ...reply, result: {
      protocolVersion: '2025-06-18', capabilities: { tools: {} },
      serverInfo: { name: serverName, version: '0.1.0' }
    } }
  }
  if (msg.method === 'ping') return { ...reply, result: {} }
  const tools = review ? liveTools.filter(t => ['snapshot', 'scroll', 'click'].includes(t.name)) : liveTools
  if (msg.method === 'tools/list') return { ...reply, result: { tools: commands ? tools : [{
    name: tool, description: 'Read only the text the user approved in their signed-in tab.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  }] } }
  if (msg.method === 'tools/call' && commands) {
    const params = msg.params as { name?: unknown; arguments?: Record<string, unknown> }
    if (review && !tools.some(t => t.name === params?.name)) return { ...reply, error: { code: -32602, message: 'Unavailable during access review' } }
    const result = await commands.call(params?.name, params?.arguments ?? {}, signal)
    return { ...reply, result: { content: [{ type: 'text', text: result.text }], isError: result.isError } }
  }
  if (msg.method === 'tools/call' && (msg.params as { name?: unknown })?.name === tool) {
    return { ...reply, result: { content: [{ type: 'text', text: JSON.stringify({ origin, selection }) }] } }
  }
  return { ...reply, error: { code: -32601, message: 'Unknown method or tool' } }
}

/** Separate credentials for pairing, the extension controller and the local agent. */
export async function createTabShare(productId: string, account: string, url: string, live = false,
  binding?: {
    profile: SessionProfile
    bind: (installation: unknown) => boolean
    openCheck?: (port: number, marker: string) => Promise<void>
    /** An access review has no text-entry tool, even if the extension offers it. */
    review?: boolean
  }) {
  const review = binding?.review === true
  // The random page identifier alone cannot connect. A separate one-time code and user consent are required.
  const marker = binding?.openCheck ? randomBytes(16).toString('hex') : undefined
  const site = URL.parse(url)
  if (!site || site.protocol !== 'https:' || site.username || site.password) throw new Error('Enter an HTTPS site URL without credentials')
  if (!account) throw new Error('Save the expected account first')
  const origin = site.origin
  const sender = key()
  const agentKey = key()
  const controller = key()
  const commands = live ? new TabCommands() : undefined
  let boundExtension: string | undefined
  let lastPoll = 0
  let selection = ''
  let phase: 'pending' | 'ready' | 'active' | 'closed' = 'pending'
  let port: number
  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, (req, res) => {
    void handle(req, res).catch(() => { res.writeHead(400).end() })
  })

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store')
    if (marker && req.headers.host === host + ':' + port && req.method === 'GET' &&
        req.url === '/planaria-profile/' + marker) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" })
      res.end('<!doctype html><meta name="color-scheme" content="light dark"><title>Planaria</title>' +
        '<h1>Planaria · Verify this Chrome profile</h1><p>Keep this page open. In this Chrome profile, switch to the signed-in site and click the Planaria extension.</p>' +
        '<p>Check the site account before approving. Once connected, you can close this page.</p>')
      return
    }
    const extension = /^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin ?? '')
    const allowed = () => {
      if (req.headers.host !== host + ':' + port) return false
      if (req.url === '/mcp') return phase === 'active' && !req.headers.origin &&
        req.headers.authorization === 'Bearer ' + agentKey
      if (commands && boundExtension && req.headers.origin === boundExtension &&
          req.headers.authorization === 'Bearer ' + controller) {
        return (phase === 'active' || phase === 'ready') && ['/poll', '/claim', '/result', '/disconnect'].includes(req.url ?? '')
      }
      return phase === 'pending' && extension && (req.url === '/check' || req.url === (live ? '/connect' : '/share')) &&
        req.headers.authorization === 'Bearer ' + sender
    }
    if (!allowed()) { res.writeHead(403).end(); return }
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return }
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') { res.writeHead(415).end(); return }
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 64 * 1024) { res.writeHead(413).end(); return }
    }
    if (!allowed()) { res.writeHead(403).end(); return }
    const msg = JSON.parse(body)
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) { res.writeHead(400).end(); return }
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/mcp') {
      if (msg.id === undefined) { res.writeHead(202).end(); return }
      const abort = new AbortController()
      res.on('close', () => abort.abort())
      const reply = await mcp(msg, origin, selection, commands, abort.signal, review)
      if (!res.destroyed) res.end(JSON.stringify(reply))
      return
    }
    if (msg.origin !== origin) { res.writeHead(403).end(); return }
    if (req.url === '/check') {
      res.end(JSON.stringify({ productId, account, origin, live, review: review || undefined,
        profile: binding?.profile, checkingProfile: marker ? true : undefined }))
      return
    }
    if (binding && phase === 'pending') {
      if (!commands && (typeof msg.selection !== 'string' || !msg.selection.trim() || msg.selection.length > 12000)) {
        res.writeHead(400).end()
        return
      }
      if ((marker && msg.marker !== marker) || msg.profileId !== binding.profile.id || !binding.bind(msg.installation)) {
        res.writeHead(403).end()
        return
      }
    }
    if (commands) {
      if (req.url === '/connect') {
        boundExtension = req.headers.origin
        phase = 'ready'
        lastPoll = Date.now()
        res.end(JSON.stringify({ controller }))
      } else if (req.url === '/disconnect') {
        res.end('{}')
        close()
      } else if (req.url === '/poll') {
        lastPoll = Date.now()
        res.end(JSON.stringify(commands.poll()))
      } else {
        const ok = req.url === '/claim' ? commands.claim(msg.id) : commands.finish(msg.id, msg.text, msg.isError === true)
        res.writeHead(ok ? 200 : 409).end('{}')
      }
      return
    }
    if (typeof msg.selection !== 'string' || !msg.selection.trim() || msg.selection.length > 12000) {
      res.writeHead(400).end()
      return
    }
    selection = msg.selection
    phase = 'ready'
    res.end('{}')
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, host, () => resolve())
  })
  port = (server.address() as { port: number }).port
  const request: TabRequest = { productId, account, origin, live, code: port + '.' + sender }
  let timer = setTimeout(close, 5 * 60_000)
  const watchdog = live ? setInterval(() => {
    if (lastPoll && Date.now() - lastPoll > 15000) close()
  }, 3000) : undefined
  function close(): void {
    if (phase === 'closed') return
    clearTimeout(timer)
    clearInterval(watchdog)
    commands?.cancel('Tab disconnected')
    phase = 'closed'
    selection = ''
    server.close()
    server.closeAllConnections()
  }
  function activate(agent: BrowserAgent) {
    if (phase !== 'ready') throw new Error('Share or connect the tab first. Generate a new code if it expired.')
    phase = 'active'
    clearTimeout(timer)
    timer = setTimeout(close, 15 * 60_000)
    const endpoint = 'http://' + host + ':' + port + '/mcp'
    // Only a reference to the short-lived capability goes in the process arguments.
    const config = { mcpServers: { [serverName]: {
      type: 'http', url: endpoint, headers: { Authorization: 'Bearer ${PLANARIA_TAB_KEY}' }
    } } }
    const flags = agent === 'claude'
      ? ['--mcp-config', JSON.stringify(config), '--strict-mcp-config']
      : ['-c', 'mcp_servers.planaria_tab.url=' + JSON.stringify(endpoint),
        '-c', 'mcp_servers.planaria_tab.bearer_token_env_var="PLANARIA_TAB_KEY"']
    return { flags, env: { PLANARIA_TAB_KEY: agentKey }, onEnd: close, onStop: close, sharedOrigin: origin, liveTab: live }
  }
  if (marker && binding?.openCheck) {
    try {
      await binding.openCheck(port, marker)
      request.checkingProfile = true
    } catch (e) {
      close()
      throw e
    }
  }
  return { request, ready: () => phase === 'ready', activate, close }
}

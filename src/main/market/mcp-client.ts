// A small MCP client for the Streamable HTTP transport: JSON-RPC over POST, answered as JSON or as an event stream.
// Planaria's spend guard uses it to reach the paid server itself, so the agent never gets that server's address or key.

export class McpCallError extends Error {
  /** `auth`: the server refused the sign-in, so the request did not run. */
  constructor(message: string, readonly code?: number, readonly timeout = false, readonly auth = false) { super(message) }
}

/** How the client signs its requests: headers to add, and what to try once when the server answers 401. */
export interface McpAuth {
  headers(): Promise<Record<string, string>>
  /** Renew the sign-in after a 401. True when a retry is worth making. */
  unauthorized?(): Promise<boolean>
  /** The server refused the sign-in for good (a 401 that renewing did not fix), so it should show as expired. */
  rejected?(): Promise<void>
}

export interface McpClient {
  request(method: string, params?: unknown): Promise<unknown>
  close(): Promise<void>
}

export class McpHttpClient implements McpClient {
  private session?: string
  private nextId = 1
  private ready?: Promise<void>
  private auth: McpAuth
  constructor(private url: string, auth: McpAuth | (() => Promise<Record<string, string>>) = async () => ({}), private timeoutMs = 120_000) {
    this.auth = typeof auth === 'function' ? { headers: auth } : auth
  }

  private async signed(): Promise<Record<string, string>> {
    try { return await this.auth.headers() }
    catch (error) { throw new McpCallError((error as Error).message, undefined, false, true) }
  }

  private async post(body: object, id?: number, retried = false): Promise<unknown> {
    const headers = await this.signed()
    let response: Response
    try {
      response = await fetch(this.url, {
        method: 'POST', signal: AbortSignal.timeout(this.timeoutMs), redirect: 'error',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream',
          ...(this.session ? { 'mcp-session-id': this.session } : {}), ...headers },
        body: JSON.stringify(body)
      })
    } catch (error) {
      const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      throw new McpCallError(timeout ? 'The MCP server did not answer in time.' : 'Cannot reach the MCP server.', undefined, timeout)
    }
    // A 401 means the server did not run the request. Renew the sign-in once and try again.
    if (response.status === 401) {
      await response.body?.cancel().catch(() => undefined)
      if (!retried && await this.auth.unauthorized?.().catch(() => false)) return this.post(body, id, true)
      await this.auth.rejected?.().catch(() => undefined)
      throw new McpCallError('Sign in to this MCP server again in Directions.', 401, false, true)
    }
    const session = response.headers.get('mcp-session-id')
    if (session) this.session = session
    if (id === undefined) return
    if (!response.ok) throw new McpCallError('The MCP server answered HTTP ' + response.status + '.')
    const text = await response.text()
    const type = response.headers.get('content-type') ?? ''
    const messages = type.includes('text/event-stream')
      ? text.split(/\r?\n\r?\n/).map(event => event.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n')).filter(Boolean)
      : [text]
    for (const raw of messages) {
      let message: { id?: unknown; result?: unknown; error?: { code?: number; message?: string } }
      try { message = JSON.parse(raw) } catch { continue }
      if (message.id !== id) continue
      if (message.error) throw new McpCallError(String(message.error.message ?? 'MCP error'), message.error.code)
      return message.result
    }
    throw new McpCallError('The MCP server sent no answer to the request.')
  }

  private start() {
    this.ready ??= (async () => {
      const id = this.nextId++
      await this.post({ jsonrpc: '2.0', id, method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'planaria-spend-guard', version: '0.1.0' } } }, id)
      await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' })
    })().catch(error => { this.ready = undefined; throw error })
    return this.ready
  }

  async request(method: string, params?: unknown) {
    await this.start()
    const id = this.nextId++
    return this.post({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) }, id)
  }

  async close() {
    if (!this.session) return
    const headers = await this.auth.headers().catch(() => ({}))
    await fetch(this.url, { method: 'DELETE', headers: { 'mcp-session-id': this.session, ...headers }, signal: AbortSignal.timeout(5000) }).catch(() => undefined)
  }
}

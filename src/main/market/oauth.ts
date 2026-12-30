import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

// Sign-in to an MCP server the way the MCP authorization spec describes it: discover the server's authorization server
// (RFC 9728 protected resource metadata, then RFC 8414 / OpenID metadata), register Planaria as a public client
// (RFC 7591), and run an authorization code flow with PKCE (S256) and a resource indicator (RFC 8707). The owner signs
// in in their own browser; the code comes back to a one-time loopback address on this computer. Tokens never reach the
// agent: the spend guard adds them to the requests it sends upstream itself.

export class SignInNeeded extends Error {
  constructor(readonly expired: boolean) {
    super(expired ? 'The sign-in to this MCP server has expired. Sign in again in Directions.' : 'Sign in to this MCP server first. Use Sign in next to the server in Directions.')
  }
}

export interface OAuthTokens {
  accessToken: string
  refreshToken?: string
  /** Epoch ms; absent when the server gave no lifetime. */
  expiresAt?: number
  scope?: string
  clientId: string
  tokenEndpoint: string
  revocationEndpoint?: string
  issuer: string
  /** The MCP server these tokens are for. They are never sent anywhere else. */
  resource: string
}

export interface OAuthDeps {
  fetch?: typeof fetch
  /** Open the owner's browser at the sign-in page. */
  open(url: string): Promise<void>
  now?(): number
  /** Tests only: accept http:// endpoints on 127.0.0.1. Real servers must use https. */
  allowLoopbackHttp?: boolean
  /** How long to wait for the owner to finish signing in. */
  waitMs?: number
  /** Aborting it stops waiting for the owner, as if they had cancelled in the browser. */
  signal?: AbortSignal
  /** Ask only for these permissions instead of everything the server offers. */
  scope?: string
}

interface Discovery {
  resource: string
  issuer: string
  authorizationEndpoint: string
  tokenEndpoint: string
  registrationEndpoint?: string
  revocationEndpoint?: string
  scope?: string
}

const b64url = (buf: Buffer) => buf.toString('base64url')
const now = (deps: OAuthDeps) => deps.now?.() ?? Date.now()

/** The MCP server's address as a resource identifier: no fragment, no query, lower-case host. */
export function canonicalResource(url: string) {
  const u = new URL(url)
  u.hash = ''
  u.search = ''
  return u.origin.toLowerCase() + (u.pathname === '/' ? '' : u.pathname.replace(/\/$/, ''))
}

/** Check an address the server published. `what` is only for reading the code: messages stay fixed so they translate. */
function endpoint(value: unknown, deps: OAuthDeps, _what: string): string {
  if (typeof value !== 'string') throw new Error('The sign-in server published an address Planaria cannot use.')
  let u: URL
  try { u = new URL(value) } catch { throw new Error('The sign-in server published an address Planaria cannot use.') }
  const loopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost'
  if (u.username || u.password || !(u.protocol === 'https:' || (deps.allowLoopbackHttp && loopback && u.protocol === 'http:')))
    throw new Error('Planaria signs in only over https.')
  return u.toString()
}

async function getJson(deps: OAuthDeps, url: string): Promise<Record<string, unknown> | undefined> {
  try {
    const response = await (deps.fetch ?? fetch)(url, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15_000) })
    if (!response.ok) return
    const body = await response.json()
    return body && typeof body === 'object' ? body as Record<string, unknown> : undefined
  } catch { return }
}

function wellKnown(base: string, suffix: string) {
  const u = new URL(base)
  const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '')
  return [u.origin + '/.well-known/' + suffix + path, ...(path ? [u.origin + '/.well-known/' + suffix] : [])]
}

/** Find where to sign in for an MCP server. `challenge` is the WWW-Authenticate header of a 401 from it, if any. */
export async function discover(serverUrl: string, deps: OAuthDeps, challenge?: string): Promise<Discovery> {
  const resource = canonicalResource(serverUrl)
  endpoint(serverUrl, deps, 'MCP address')
  const hinted = /resource_metadata="([^"]+)"/.exec(challenge ?? '')?.[1]
  const scope = /scope="([^"]+)"/.exec(challenge ?? '')?.[1]
  let metadata: Record<string, unknown> | undefined
  for (const url of [...(hinted ? [endpoint(hinted, deps, 'resource metadata')] : []), ...wellKnown(serverUrl, 'oauth-protected-resource')]) {
    metadata = await getJson(deps, url)
    if (metadata) break
  }
  let issuer: string
  if (metadata) {
    if (typeof metadata.resource !== 'string' || canonicalResource(metadata.resource) !== resource && !resource.startsWith(canonicalResource(metadata.resource) + '/'))
      throw new Error('The MCP server described itself as a different address. Planaria did not sign in.')
    const servers = Array.isArray(metadata.authorization_servers) ? metadata.authorization_servers : []
    issuer = endpoint(servers[0], deps, 'sign-in server').replace(/\/$/, '')
  } else issuer = new URL(serverUrl).origin // Older servers: the MCP server's own origin signs in.
  let as: Record<string, unknown> | undefined
  for (const url of [...wellKnown(issuer, 'oauth-authorization-server'), ...wellKnown(issuer, 'openid-configuration'), issuer + '/.well-known/openid-configuration']) {
    as = await getJson(deps, url)
    if (as) break
  }
  if (!as) throw new Error('Cannot find how to sign in to this MCP server.')
  if (typeof as.issuer !== 'string' || as.issuer.replace(/\/$/, '') !== issuer) throw new Error('The sign-in server named a different issuer. Planaria did not sign in.')
  const methods = as.code_challenge_methods_supported
  if (!Array.isArray(methods) || !methods.includes('S256')) throw new Error('The sign-in server does not support PKCE (S256), so Planaria will not sign in.')
  const scopes = Array.isArray(metadata?.scopes_supported) ? (metadata!.scopes_supported as unknown[]).filter((s): s is string => typeof s === 'string') : []
  return {
    resource, issuer,
    authorizationEndpoint: endpoint(as.authorization_endpoint, deps, 'sign-in page'),
    tokenEndpoint: endpoint(as.token_endpoint, deps, 'token address'),
    ...(as.registration_endpoint !== undefined ? { registrationEndpoint: endpoint(as.registration_endpoint, deps, 'registration address') } : {}),
    ...(as.revocation_endpoint !== undefined ? { revocationEndpoint: endpoint(as.revocation_endpoint, deps, 'sign-out address') } : {}),
    ...(scope ?? (scopes.length ? scopes.join(' ') : undefined) ? { scope: scope ?? scopes.join(' ') } : {})
  }
}

async function postForm(deps: OAuthDeps, url: string, form: Record<string, string>) {
  const response = await (deps.fetch ?? fetch)(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(form).toString()
  })
  const body = await response.json().catch(() => ({})) as Record<string, unknown>
  return { ok: response.ok, body }
}

function tokens(body: Record<string, unknown>, base: Omit<OAuthTokens, 'accessToken' | 'refreshToken' | 'expiresAt' | 'scope'>, deps: OAuthDeps, previousRefresh?: string): OAuthTokens {
  if (typeof body.access_token !== 'string' || !body.access_token || typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer')
    throw new Error('The sign-in server sent no usable token.')
  const life = typeof body.expires_in === 'number' && Number.isFinite(body.expires_in) && body.expires_in > 0 ? body.expires_in : undefined
  const refresh = typeof body.refresh_token === 'string' && body.refresh_token ? body.refresh_token : previousRefresh
  return {
    ...base, accessToken: body.access_token,
    ...(refresh ? { refreshToken: refresh } : {}),
    ...(life ? { expiresAt: now(deps) + life * 1000 } : {}),
    ...(typeof body.scope === 'string' ? { scope: body.scope } : {})
  }
}

/** Wait for one request on a loopback address, then close it. A service that wants the exact address beforehand gets a fixed port. */
export function callback(deps: OAuthDeps, port = 0): Promise<{ redirect: string; result: Promise<URLSearchParams>; close(): void }> {
  return new Promise((resolve, reject) => {
    let done: (params: URLSearchParams) => void, fail: (error: Error) => void
    const result = new Promise<URLSearchParams>((ok, no) => { done = ok; fail = no })
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/oauth/callback') { res.writeHead(404); res.end(); return }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end('<!doctype html><meta charset="utf-8"><title>Planaria</title><p>You can close this tab and return to Planaria.</p>')
      done(url.searchParams)
    })
    const timer = setTimeout(() => fail(new Error('Sign-in timed out. Start it again when you are ready.')), deps.waitMs ?? 5 * 60_000)
    const cancelled = () => fail(new Error('Sign-in was cancelled.'))
    if (deps.signal?.aborted) cancelled()
    deps.signal?.addEventListener('abort', cancelled, { once: true })
    const close = () => { clearTimeout(timer); deps.signal?.removeEventListener('abort', cancelled); server.closeAllConnections?.(); server.close() }
    result.finally(close).catch(() => undefined)
    server.on('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({
      redirect: `http://127.0.0.1:${(server.address() as AddressInfo).port}/oauth/callback`, result, close
    }))
  })
}

/** Sign in to an MCP server in the owner's browser and return the tokens. */
export async function signIn(serverUrl: string, deps: OAuthDeps): Promise<OAuthTokens> {
  // Ask the server first: a 401 says where its resource metadata is and which scope it wants.
  let challenge: string | undefined
  try {
    const probe = await (deps.fetch ?? fetch)(serverUrl, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'planaria', version: '0.1.0' } } })
    })
    challenge = probe.headers.get('www-authenticate') ?? undefined
  } catch { throw new Error('Cannot reach the MCP server to sign in.') }
  const found = await discover(serverUrl, deps, challenge)
  const loop = await callback(deps)
  try {
    if (!found.registrationEndpoint) throw new Error('This MCP server does not let new apps register, so Planaria cannot sign in to it.')
    const registered = await (deps.fetch ?? fetch)(found.registrationEndpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ client_name: 'Planaria', redirect_uris: [loop.redirect], grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'], token_endpoint_auth_method: 'none' })
    })
    const client = await registered.json().catch(() => ({})) as { client_id?: unknown }
    if (!registered.ok || typeof client.client_id !== 'string' || !client.client_id) throw new Error('The sign-in server did not register Planaria.')
    const verifier = b64url(randomBytes(32))
    const state = b64url(randomBytes(16))
    const url = new URL(found.authorizationEndpoint)
    for (const [k, v] of Object.entries({
      response_type: 'code', client_id: client.client_id, redirect_uri: loop.redirect, state, resource: found.resource,
      code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', ...(deps.scope ?? found.scope ? { scope: deps.scope ?? found.scope! } : {})
    })) url.searchParams.set(k, v)
    if (deps.signal?.aborted) throw new Error('Sign-in was cancelled.')
    await deps.open(url.toString())
    const params = await loop.result
    if (params.get('state') !== state) throw new Error('The sign-in answer did not match this sign-in. Start it again.')
    if (params.get('error')) throw new Error(params.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : 'The sign-in server refused the sign-in.')
    const code = params.get('code')
    if (!code) throw new Error('The sign-in server sent no code.')
    const answer = await postForm(deps, found.tokenEndpoint, {
      grant_type: 'authorization_code', code, redirect_uri: loop.redirect, client_id: client.client_id, code_verifier: verifier, resource: found.resource
    })
    if (!answer.ok) throw new Error('The sign-in server refused the sign-in.')
    return tokens(answer.body, { clientId: client.client_id, tokenEndpoint: found.tokenEndpoint, issuer: found.issuer, resource: found.resource,
      ...(found.revocationEndpoint ? { revocationEndpoint: found.revocationEndpoint } : {}) }, deps)
  } finally { loop.close() }
}

/** Get a new access token. Throws SignInNeeded(expired) when the server no longer accepts the refresh token. */
export async function refresh(current: OAuthTokens, deps: OAuthDeps): Promise<OAuthTokens> {
  if (!current.refreshToken) throw new SignInNeeded(true)
  const answer = await postForm(deps, current.tokenEndpoint, {
    grant_type: 'refresh_token', refresh_token: current.refreshToken, client_id: current.clientId, resource: current.resource
  }).catch(() => undefined)
  if (!answer) throw new Error('Cannot reach the sign-in server to renew the sign-in.')
  if (!answer.ok) throw new SignInNeeded(true)
  const { accessToken: _a, refreshToken: _r, expiresAt: _e, scope: _s, ...base } = current
  return tokens(answer.body, base, deps, current.refreshToken)
}

/** Tell the sign-in server to forget the tokens, where it offers that. Best effort: sign-out on this computer happens anyway. */
export async function revoke(current: OAuthTokens, deps: OAuthDeps) {
  if (!current.revocationEndpoint) return
  for (const [token, hint] of [[current.refreshToken, 'refresh_token'], [current.accessToken, 'access_token']] as const)
    if (token) await postForm(deps, current.revocationEndpoint, { token, token_type_hint: hint, client_id: current.clientId }).catch(() => undefined)
}

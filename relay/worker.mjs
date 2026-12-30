// Planaria's sign-in relay: a small Cloudflare Worker at connect.planaria.dev.
//
// Networks such as LinkedIn, Threads and Instagram hand out a sign-in only to an app that knows its own secret. A secret inside
// a desktop app is no secret, so it lives here. The relay turns the code of a finished sign-in into the owner's sign-in and
// returns it to the Planaria that asked. It keeps nothing, logs nothing and never sees a post: Planaria posts directly.
//
//   1. Planaria makes a random secret and sends its hash to /start. It gets the network's sign-in page.
//   2. The network sends the browser to /callback, which passes the code on to 127.0.0.1 on the owner's computer.
//   3. Planaria sends code and secret to /token. Only the Planaria that started can finish, so a code alone is worth nothing.

const networks = {
  x: { authorize: 'https://x.com/i/oauth2/authorize', token: 'https://api.x.com/2/oauth2/token', scope: 'tweet.read tweet.write users.read media.write offline.access', pkce: true, basic: true },
  linkedin: { authorize: 'https://www.linkedin.com/oauth/v2/authorization', token: 'https://www.linkedin.com/oauth/v2/accessToken', scope: 'openid profile w_member_social' },
  youtube: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', pkce: true,
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly', more: { access_type: 'offline', prompt: 'consent' } },
  threads: { authorize: 'https://threads.com/oauth/authorize', token: 'https://graph.threads.com/oauth/access_token', scope: 'threads_basic,threads_content_publish', long: ['https://graph.threads.com/access_token', 'th_exchange_token'] },
  // New Meta apps sign in to Instagram through a saved configuration, which holds the permissions, and with the app's main ID.
  instagram: { authorize: 'https://www.facebook.com/v27.0/dialog/oauth', token: 'https://graph.facebook.com/v27.0/oauth/access_token', config: 'INSTAGRAM_CONFIG', query: true },
  bluesky: { authorize: 'https://bsky.social/oauth/authorize', token: 'https://bsky.social/oauth/token', par: 'https://bsky.social/oauth/par', issuer: 'https://bsky.social', scope: 'atproto transition:generic', pkce: true }
}
const lasts = 15 * 60_000
const text = new TextEncoder()
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const unb64 = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
const hash = async value => b64(await crypto.subtle.digest('SHA-256', text.encode(value)))
const hmacKey = env => crypto.subtle.importKey('raw', text.encode(env.STATE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
const mac = async (env, value) => b64(await crypto.subtle.sign('HMAC', await hmacKey(env), text.encode(value)))
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
class Refusal extends Error { constructor(status, code, more = {}) { super(code); this.status = status; this.more = more } }

const isOpen = (id, env) => Object.hasOwn(networks, id) && !!env.STATE_KEY && (id === 'bluesky' ? !!env.BLUESKY_KEY : !!env[id.toUpperCase() + '_ID'] && !!env[id.toUpperCase() + '_SECRET'] && (!networks[id].config || !!env[networks[id].config]))
const clientId = (id, env) => id === 'bluesky' ? env.ORIGIN + '/bluesky/client.json' : env[id.toUpperCase() + '_ID']
const back = (id, env) => env.ORIGIN + '/callback/' + id

async function readState(id, value, env) {
  const [body, sign] = typeof value === 'string' && value.length < 1000 ? value.split('.') : []
  try {
    if (body && sign && await crypto.subtle.verify('HMAC', await hmacKey(env), unb64(sign), text.encode('state.' + body))) {
      const state = JSON.parse(new TextDecoder().decode(unb64(body)))
      if (state.n === id && state.e > Date.now()) return state
    }
  } catch { /* refused below */ }
  throw new Refusal(400, 'state')
}

/** Bluesky knows an app by its public address and a signature instead of a shared secret. */
async function assertion(env) {
  const { kid, ...jwk } = JSON.parse(env.BLUESKY_KEY), id = clientId('bluesky', env), now = Math.floor(Date.now() / 1000)
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const head = b64(text.encode(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid }))) + '.' + b64(text.encode(JSON.stringify({ iss: id, sub: id, aud: networks.bluesky.issuer, jti: crypto.randomUUID(), iat: now, exp: now + 60 })))
  return { client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: head + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(head))) }
}

/** One request to a network's own sign-in address. A refusal and a network that is down are told apart. */
async function ask(id, url, form, env, web, proof) {
  const flow = networks[id], secret = env[id.toUpperCase() + '_SECRET'], headers = { accept: 'application/json', ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }
  if (form && id === 'bluesky') Object.assign(form, { client_id: clientId(id, env) }, await assertion(env))
  else if (form && flow.basic) { headers.authorization = 'Basic ' + btoa(encodeURIComponent(clientId(id, env)) + ':' + encodeURIComponent(secret)) }
  else if (form) Object.assign(form, { client_id: clientId(id, env), client_secret: secret })
  if (proof) headers.dpop = proof
  let response
  try { response = await web(url, { method: form ? 'POST' : 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(20_000), ...(form ? { body: new URLSearchParams(form).toString() } : {}) }) } catch { throw new Refusal(502, 'unreachable') }
  const body = await response.json().catch(() => undefined), nonce = response.headers.get('dpop-nonce')
  if (body?.error === 'use_dpop_nonce' && nonce) throw new Refusal(400, 'nonce', { nonce })
  if (response.status === 400) throw new Refusal(400, 'refused')
  if (!response.ok || !body) throw new Refusal(502, 'unreachable')
  return body
}
const signedIn = body => {
  const row = body
  if (typeof row?.access_token !== 'string') throw new Refusal(502, 'unreachable')
  return { access_token: row.access_token, ...(row.refresh_token ? { refresh_token: row.refresh_token } : {}), ...(row.expires_in ? { expires_in: Number(row.expires_in) } : {}), ...(typeof row.sub === 'string' ? { sub: row.sub } : {}) }
}

async function start(input, env, web, proof) {
  const { network: id, challenge, port } = input
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Refusal(400, 'request')
  const flow = networks[id], body = b64(text.encode(JSON.stringify({ n: id, c: challenge, p: port, e: Date.now() + lasts, r: crypto.randomUUID() }))), state = body + '.' + await mac(env, 'state.' + body)
  const ask4 = { response_type: 'code', client_id: clientId(id, env), redirect_uri: back(id, env), ...(flow.config ? { config_id: env[flow.config] } : { scope: flow.scope }), state, ...flow.more,
    ...(flow.pkce ? { code_challenge: await hash(await mac(env, 'pkce.' + body)), code_challenge_method: 'S256' } : {}) }
  if (!flow.par) return { url: flow.authorize + '?' + new URLSearchParams(ask4), state }
  const pushed = await ask(id, flow.par, ask4, env, web, proof)
  if (typeof pushed.request_uri !== 'string') throw new Refusal(502, 'unreachable')
  return { url: flow.authorize + '?' + new URLSearchParams({ client_id: clientId(id, env), request_uri: pushed.request_uri }), state }
}

async function finish(input, env, web, proof) {
  const { network: id, code, secret } = input, state = await readState(id, input.state, env), flow = networks[id]
  if (typeof code !== 'string' || !code || code.length > 4000 || typeof secret !== 'string' || await hash(secret) !== state.c) throw new Refusal(400, 'state')
  if (flow.query) return signedIn(await ask(id, flow.token + '?' + new URLSearchParams({ client_id: clientId(id, env), client_secret: env[id.toUpperCase() + '_SECRET'], redirect_uri: back(id, env), code }), undefined, env, web))
  const first = signedIn(await ask(id, flow.token, { grant_type: 'authorization_code', code: code.replace(/#_$/, ''), redirect_uri: back(id, env),
    ...(flow.pkce ? { code_verifier: await mac(env, 'pkce.' + input.state.split('.')[0]) } : {}) }, env, web, proof))
  if (!flow.long) return first
  // Meta's first sign-in ends after an hour. This one lasts 60 days, and Planaria renews it without the relay.
  return signedIn(await ask(id, flow.long[0] + '?' + new URLSearchParams({ grant_type: flow.long[1], client_secret: env[id.toUpperCase() + '_SECRET'], access_token: first.access_token }), undefined, env, web))
}

async function callback(id, params, env) {
  const state = await readState(id, params.get('state'), env), to = new URL('http://127.0.0.1:' + state.p + '/oauth/callback'), code = params.get('code')
  to.searchParams.set('state', params.get('state'))
  const { issuer } = networks[id]
  if (code && (!issuer || params.get('iss') === issuer)) to.searchParams.set('code', code); else to.searchParams.set('error', 'access_denied')
  return new Response(null, { status: 302, headers: { location: to.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })
}

export async function handle(request, env, web = fetch) {
  const url = new URL(request.url), id = url.pathname.split('/')[2]
  try {
    if (request.method === 'GET') {
      if (url.pathname === '/networks') return answer({ networks: Object.keys(networks).filter(n => isOpen(n, env)) })
      if (url.pathname === '/bluesky/client.json' && isOpen('bluesky', env)) {
        const { kid, x, y } = JSON.parse(env.BLUESKY_KEY)
        return answer({ client_id: clientId('bluesky', env), client_name: 'Planaria', application_type: 'web', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: networks.bluesky.scope, redirect_uris: [back('bluesky', env)],
          token_endpoint_auth_method: 'private_key_jwt', token_endpoint_auth_signing_alg: 'ES256', dpop_bound_access_tokens: true, jwks: { keys: [{ kty: 'EC', crv: 'P-256', use: 'sig', alg: 'ES256', kid, x, y }] } })
      }
      if (url.pathname === '/callback/' + id && isOpen(id, env)) return await callback(id, url.searchParams, env)
    }
    if (request.method === 'POST' && ['/start', '/token', '/refresh'].includes(url.pathname)) {
      const raw = await request.text()
      let input
      try { input = raw.length < 20_000 ? JSON.parse(raw) : undefined } catch { input = undefined }
      if (!input || typeof input !== 'object') throw new Refusal(400, 'request')
      if (!isOpen(input.network, env)) throw new Refusal(404, 'closed')
      const proof = input.network === 'bluesky' ? request.headers.get('dpop') : undefined
      if (proof === null) throw new Refusal(400, 'request')
      if (url.pathname === '/start') return answer(await start(input, env, web, proof))
      if (url.pathname === '/token') return answer(await finish(input, env, web, proof))
      if (typeof input.refresh_token !== 'string' || !input.refresh_token) throw new Refusal(400, 'request')
      return answer(signedIn(await ask(input.network, networks[input.network].token, { grant_type: 'refresh_token', refresh_token: input.refresh_token }, env, web, proof)))
    }
    return answer({ error: 'not found' }, 404)
  } catch (error) {
    return error instanceof Refusal ? answer({ error: error.message, ...error.more }, error.status) : answer({ error: 'failed' }, 500)
  }
}
export default { fetch: (request, env) => handle(request, env) }

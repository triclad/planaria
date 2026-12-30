// Stand-ins for Floniks, X, Bluesky, Meta Ads and TikTok Ads, loaded into the app's main process by growth-walk.mjs.
// Planaria's own sign-in relay runs here for real. The others answer in the shapes the real services document and keep a list of what they were asked. No request leaves the computer.
const { createHash, generateKeyPairSync } = require('node:crypto')
const { readFileSync } = require('node:fs')
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })

module.exports = function standIns({ net, picture }) {
  const seen = { tools: [], posts: [], uploads: [], scopes: {}, unknown: [] }
  const servers = {
    'floniks.com': { resource: 'https://floniks.com/api/v1/mcp', issuer: 'https://floniks.com', token: 'floniks-token' },
    'business-api.tiktok.com': { resource: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-flat', issuer: 'https://business-api.tiktok.com/sign-in', token: 'tiktok-token' },
    'mcp.facebook.com': { resource: 'https://mcp.facebook.com/ads', issuer: 'https://www.facebook.com/ads', token: 'meta-token' }
  }
  const codes = new Map()
  const oauth = Object.entries(servers).map(([host, server]) => ({ ...server, host, authorize: server.issuer + '/authorize', exchange: server.issuer + '/token', register: server.issuer + '/register' }))
  let status = 'PAUSED', pushed
  const relay = import('../relay/worker.mjs'), key = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })
  const env = { ORIGIN: 'https://connect.planaria.dev', STATE_KEY: 'walk', X_ID: 'x-app', X_SECRET: 'x-app-secret', BLUESKY_KEY: JSON.stringify({ ...key, kid: 'walk' }) }
  const did = 'did:plc:papkite234567abcdefghijk', wantsNonce = init => { const proof = new Headers(init.headers).get('dpop'); return !proof || !JSON.parse(Buffer.from(proof.split('.')[1], 'base64url')).nonce }
  const nonceFirst = code => new Response(JSON.stringify({ error: 'use_dpop_nonce' }), { status: code, headers: { 'dpop-nonce': 'n1', 'www-authenticate': 'DPoP error="use_dpop_nonce"' } })
  const tools = {
    list_model_aliases: args => ({ items: [{ id: 'paper_one', name: 'Paper One', type: args.type, description: 'Quiet pictures', default_credit_cost: 40 }, { id: 'paper_two', name: 'Paper Two', type: args.type, credit_cost: 80 }] }),
    get_model_params: args => ({ modelId: args.modelId, parameters: { basic: [{ name: 'aspect_ratio', type: 'string', default: '1:1', enum: ['1:1', '9:16', '16:9'] }, { name: 'image_size', type: 'string', default: '1K', enum: ['1K', '2K'] }] } }),
    quote_single_task: args => ({ creditCost: args.parameters.image_size === '2K' ? 80 : 40, isEstimate: true }),
    get_credit_balance: () => ({ subscription_credit: 500, onetime_purchase_credit: 60 }),
    single_task: () => ({ taskId: 'task-1', creditCost: 80 }),
    get_task: () => ({ status: 2000, terminal: true, step: 'done', progress: 100, outputs: [{ media_file_type: 'image', media_file: [{ id: '1', url: 'https://cdn.floniks.example/made.png', mimeType: 'image/png' }] }] }),
    auth_advertiser_get: () => ({ list: [{ advertiser_id: '7001', advertiser_name: 'Kite' }] }),
    advertiser_info_get: () => ({ list: [{ advertiser_id: '7001', name: 'Kite on TikTok', currency: 'USD', status: 'STATUS_ENABLE' }] }),
    identity_get: () => ({ identity_list: [{ identity_id: 'tt-1', identity_type: 'TT_USER', display_name: 'Paper Kite' }] }),
    ads_get_ad_accounts: () => ({ ad_accounts: [{ ad_account_id: '1001', ad_account_name: 'Kite ads', account_status: 'ACTIVE', is_ads_mcp_enabled: true, has_payment_method: true, currency: 'USD', currency_offset: 100 }] }),
    ads_get_user_pages: () => ({ pages: [{ page_id: '2001', page_name: 'Paper Kite' }] }),
    ads_create_upload_url: () => ({ upload_url: 'https://rupload.facebook.com/file/1', upload_headers: { Authorization: 'OAuth short-lived' } }),
    ads_finalize_upload: () => ({ hash: 'f00d' }), ads_create_creative: () => ({ creative_id: '3001' }), ads_create_campaign: () => ({ campaign_id: '4001', status: 'PAUSED' }),
    ads_create_ad_set: () => ({ ad_set_id: '5001' }), ads_create_ad: () => ({ ad_id: '6001' }),
    ads_update_entity: args => { if (/PAUSED/.test(args.fields)) status = 'PAUSED'; return { success: true } }, ads_activate_entity: () => { status = 'ACTIVE'; return { success: true } },
    ads_get_ad_entities: () => ({ data: [{ id: '4001', effective_status: status, amount_spent: '66.00', impressions: 5200, link_click: 40 }] })
  }
  async function answer(input, init = {}) {
    const url = new URL(String(input)), body = init.body, server = oauth.find(s => s.host === url.hostname)
    if (url.origin === env.ORIGIN) return (await relay).handle(new Request(url, init), env, answer)
    for (const s of oauth) {
      if (url.pathname.startsWith('/.well-known/oauth-protected-resource') && url.hostname === s.host) return json({ resource: s.resource, authorization_servers: [s.issuer] })
      if (url.pathname.startsWith('/.well-known/oauth-authorization-server') && url.hostname === new URL(s.issuer).hostname)
        return json({ issuer: s.issuer, authorization_endpoint: s.authorize, token_endpoint: s.exchange, registration_endpoint: s.register, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] })
      if (url.href === s.register) return json({ client_id: 'planaria-walk', redirect_uris: JSON.parse(body).redirect_uris, token_endpoint_auth_method: 'none' }, 201)
      if (url.href === s.exchange) {
        const form = new URLSearchParams(String(body)), challenge = codes.get(form.get('code'))
        if (!challenge || createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== challenge) return json({ error: 'invalid_grant' }, 400)
        return json({ access_token: s.token, token_type: 'Bearer', expires_in: 3600 })
      }
    }
    if (server && url.href === server.resource) {
      if (new Headers(init.headers).get('authorization') !== 'Bearer ' + server.token) return json({}, 401)
      const message = JSON.parse(body)
      if (message.id === undefined) return new Response(null, { status: 202 })
      if (message.method === 'initialize') return json({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'stand-in', version: '1' } } })
      const { name, arguments: args } = message.params
      seen.tools.push([name, args])
      return json({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: JSON.stringify(tools[name](args)) }, { type: 'text', text: '{"rateLimit":{"remaining":9}}' }] } })
    }
    if (url.hostname === 'cdn.floniks.example') return new Response(readFileSync(picture))
    if (url.href === 'https://api.x.com/2/oauth2/token') {
      const form = new URLSearchParams(String(body)), challenge = codes.get(form.get('code'))
      if (!challenge || createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== challenge) return json({ error: 'invalid_request' }, 400)
      return json({ token_type: 'bearer', access_token: 'x-token', refresh_token: 'x-again', expires_in: 7200 })
    }
    if (url.hostname === 'api.x.com') {
      if (new Headers(init.headers).get('authorization') !== 'Bearer x-token') return json({ title: 'Unauthorized' }, 401)
      if (url.pathname === '/2/users/me') return json({ data: { id: '77', name: 'Paper Kite', username: 'paperkite' } })
      if (url.pathname.endsWith('/initialize') || url.pathname.endsWith('/finalize')) return json({ data: { id: '70' } })
      if (url.pathname.endsWith('/append')) { seen.uploads.push([url.hostname, body.get('media').size]); return new Response(null, { status: 204 }) }
      if (url.pathname === '/2/tweets') { seen.posts.push(['x', JSON.parse(body), Date.now()]); return json({ data: { id: '9001' } }, 201) }
    }
    if (url.hostname === 'bsky.social') {
      if (wantsNonce(init)) return nonceFirst(400)
      const form = new URLSearchParams(String(body))
      if (url.pathname === '/oauth/par') { pushed = form; return json({ request_uri: 'urn:walk:1' }, 201) }
      if (createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== pushed.get('code_challenge')) return json({ error: 'invalid_grant' }, 400)
      return json({ access_token: 'bluesky-token', refresh_token: 'bluesky-again', token_type: 'DPoP', expires_in: 1800, sub: did })
    }
    if (url.hostname === 'plc.directory') return json({ id: did, service: [{ id: '#atproto_pds', serviceEndpoint: 'https://kite.host.bsky.network' }] })
    if (url.hostname === 'kite.host.bsky.network') {
      if (wantsNonce(init)) return nonceFirst(401)
      if (url.pathname.endsWith('getSession')) return json({ did, handle: 'paperkite.example' })
      if (url.pathname.endsWith('uploadBlob')) { seen.uploads.push([url.hostname, body.length]); return json({ blob: { $type: 'blob', ref: { $link: 'x' }, mimeType: 'image/jpeg', size: body.length } }) }
      if (url.pathname.endsWith('createRecord')) { seen.posts.push(['bluesky', JSON.parse(body).record, Date.now()]); return json({ uri: 'at://' + did + '/app.bsky.feed.post/3kabc', cid: 'c' }) }
    }
    if (url.hostname === 'rupload.facebook.com') { seen.uploads.push([url.hostname, body.length]); return json({ completion_token: 'done' }) }
  }
  const real = globalThis.fetch, wrapped = other => async (input, init) => {
    const reply = await answer(input, init)
    if (reply) return reply
    if (new URL(String(input)).hostname !== '127.0.0.1') seen.unknown.push(String(input))
    return other(input, init)
  }
  globalThis.fetch = wrapped(real)
  net.fetch = wrapped(net.fetch.bind(net))
  /** The owner in the linked Chrome: agrees on the sign-in page, which sends the browser back to the app. */
  async function visit(address) {
    const url = new URL(address)
    if (url.hostname === 'bsky.social') {
      seen.scopes['bsky.social'] = pushed.get('scope')
      return follow(pushed.get('redirect_uri') + '?' + new URLSearchParams({ code: 'bluesky-code', state: pushed.get('state'), iss: 'https://bsky.social' }))
    }
    const server = [...oauth, { host: 'x.com', authorize: 'https://x.com/i/oauth2/authorize', issuer: 'https://x.com' }].find(s => address.startsWith(s.authorize + '?'))
    if (!server) return
    seen.scopes[server.host] = url.searchParams.get('scope')
    const code = 'code-' + codes.size
    codes.set(code, url.searchParams.get('code_challenge'))
    const back = new URL(url.searchParams.get('redirect_uri'))
    back.searchParams.set('code', code); back.searchParams.set('state', url.searchParams.get('state')); back.searchParams.set('iss', server.issuer)
    await follow(back.href)
  }
  /** The browser goes through the relay and ends on this computer. */
  async function follow(address) {
    const reply = address.startsWith(env.ORIGIN) ? await (await relay).handle(new Request(address), env) : undefined
    void real(reply ? reply.headers.get('location') : address)
  }
  return { seen, visit }
}

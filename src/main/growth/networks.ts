import { networkNames, type Creative, type NetworkId } from '../domain/growth'
import { proof, SignedOut } from './signin'
import { find, idIn, isRow, lost, text, Told, type Row } from './tools'

// Each network's own API, called from this computer with the owner's own sign-in. Everything up to the last request of a
// post can fail safely; when the answer to that last one is lost, the post may be public, and nothing sends it again.

/** What signs one account in. Kept in the system keychain only. */
export interface Secret { access: string; refresh?: string; expires?: number; renewed?: number
  /** Bluesky only: the key that proves each request, and the server that keeps the account. */
  key?: JsonWebKey; did?: string; server?: string }
export interface Web { fetch: typeof fetch; wait(ms: number): Promise<void>; now(): number }
export interface Outgoing {
  text: string
  media?: { kind: Creative['kind']; made: boolean; mime: string; bytes: Buffer
    /** The picture, made smaller or turned into a JPEG where the network asks for it. */
    picture(max: number, jpeg?: boolean): { bytes: Buffer; mime: string }
    /** A public address of the file, for networks that fetch it themselves. */
    address(jpeg: boolean): Promise<string> }
}
export interface Published { id: string; url?: string }

const pathPart = /^[A-Za-z0-9_:.-]{1,200}$/
const part = (value: string | undefined, service: string) => { if (!value || !pathPart.test(value)) throw lost(service); return value }

/** One conversation with one network. Its errors never contain what signs the account in. */
export class Line {
  readonly name: string
  private nonce?: string
  constructor(network: NetworkId, private web: Web, private secret: Secret) { this.name = networkNames[network] }
  /** 'last' marks the request that makes the post public. */
  async send(url: string, init: RequestInit & { last?: boolean; timeout?: number } = {}): Promise<Response> {
    const { last, timeout = 60_000, ...rest } = init
    const go = async () => {
      const headers = new Headers(rest.headers), { key, access } = this.secret
      if (key) { headers.set('authorization', 'DPoP ' + access); headers.set('dpop', proof(key, rest.method ?? 'GET', url, this.nonce, access)) }
      try { return await this.web.fetch(url, { ...rest, headers, redirect: 'error', signal: AbortSignal.timeout(timeout) }) } catch {
        throw last ? lost(this.name) : new Told('Cannot reach {service}. Nothing was posted.', { service: this.name })
      }
    }
    let response = await go()
    const nonce = this.secret.key && response.headers.get('dpop-nonce')
    if (nonce) this.nonce = nonce
    // The server first names a number that each proof must hold. It did nothing yet, so asking again is safe.
    if (nonce && response.status === 401 && response.headers.get('www-authenticate')?.includes('use_dpop_nonce')) response = await go()
    if (response.ok || response.status === 308) return response
    if (response.status === 401) throw new SignedOut('Connect {service} again.', { service: this.name })
    if (last && response.status >= 500) throw lost(this.name)
    const body = await response.text().catch(() => '')
    let said: unknown
    try { const value: unknown = JSON.parse(body); said = [find(value, r => typeof r.detail === 'string')?.detail, find(value, r => typeof r.error_user_msg === 'string')?.error_user_msg, find(value, r => typeof r.message === 'string')?.message, find(value, r => typeof r.error_description === 'string')?.error_description].find(Boolean) } catch { said = undefined }
    throw new Told('{service} said: {reason}', { service: this.name, reason: this.clean(typeof said === 'string' ? said : 'error ' + response.status) })
  }
  async json(url: string, init: RequestInit & { last?: boolean; timeout?: number } = {}): Promise<unknown> {
    const response = await this.send(url, init), body: unknown = await response.json().catch(() => undefined)
    if (body === undefined) throw init.last ? lost(this.name) : new Told('{service} said: {reason}', { service: this.name, reason: 'no readable answer' })
    return body
  }
  private clean(said: string) {
    for (const value of [this.secret.access, this.secret.refresh]) if (value) said = said.replaceAll(value, '…')
    return said.slice(0, 300)
  }
  bearer(more: Record<string, string> = {}) { return { authorization: 'Bearer ' + this.secret.access, ...more } }
  jsonBody(value: unknown, more: Record<string, string> = {}) { return { method: 'POST', body: JSON.stringify(value), headers: this.bearer({ 'content-type': 'application/json', ...more }) } }
}
const stuck = (service: string) => new Told('{service} is still working on the file. Nothing was posted. Try again in a few minutes.', { service })
const refused = (service: string) => new Told('{service} refused the file. Nothing was posted.', { service })
/** Upload addresses come from an answer. The file and the sign-in go to the network's own hosts only. */
const own = (url: unknown, hosts: RegExp, service: string) => {
  try { const u = new URL(String(url)); if (u.protocol === 'https:' && !u.username && !u.password && !u.port && hosts.test(u.hostname)) return u.href } catch { /* refused below */ }
  throw refused(service)
}

/** Bluesky's own servers. The sign-in is not sent to any other address that an account may name. */
const blueskyServers = /(^|\.)(host\.bsky\.network|bsky\.social)$/
export async function blueskyServer(web: Web, did: unknown) {
  const service = networkNames.bluesky, unknown = new Told('{service} did not say which account this is.', { service })
  if (typeof did !== 'string' || !/^did:plc:[a-z0-9]{10,60}$/.test(did)) throw unknown
  const response = await web.fetch('https://plc.directory/' + did, { redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => undefined)
  const entry: unknown = response?.ok ? await response.json().catch(() => undefined) : undefined
  if (!isRow(entry) || entry.id !== did) throw unknown
  try { return new URL(own(find(entry.service, r => String(r.id).endsWith('#atproto_pds'))?.serviceEndpoint, blueskyServers, service)).origin } catch { throw new Error('Only accounts kept by Bluesky itself can be connected.') }
}
const threads = 'https://graph.threads.com/v1.0', instagram = 'https://graph.facebook.com/v27.0'

/** Whose account this is, as the network says it. */
export async function whoami(network: NetworkId, web: Web, secret: Secret): Promise<{ remote: string; name: string }> {
  const line = new Line(network, web, secret), get = (url: string) => line.json(url, { headers: line.bearer() })
  let remote: unknown, name: unknown
  if (network === 'bluesky') { const row = await get(secret.server + '/xrpc/com.atproto.server.getSession'); if (isRow(row) && row.did === secret.did) { remote = row.did; name = row.handle } }
  else if (network === 'x') { const row = find(await get('https://api.x.com/2/users/me'), r => typeof r.username === 'string'); remote = row?.id; name = row && '@' + String(row.username) }
  else if (network === 'linkedin') { const row = await get('https://api.linkedin.com/v2/userinfo'); if (isRow(row)) { remote = row.sub; name = row.name } }
  else if (network === 'youtube') { const row = find(await get('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true'), r => isRow(r.snippet) && typeof r.id === 'string'); remote = row?.id; name = row && (row.snippet as Row).title
    if (!row) throw new Error('This Google account has no YouTube channel yet.') }
  else {
    const query = '?' + new URLSearchParams({ fields: 'id,username', access_token: secret.access })
    let row = await line.json(network === 'threads' ? threads + '/me' + query : instagram + '/me/assigned_instagram_accounts' + query)
    if (network === 'instagram') {
      const shared = isRow(row) && Array.isArray(row.data) ? row.data : []
      if (shared.length !== 1) throw new Error('Choose exactly one Instagram account on Meta’s page, then connect again.')
      row = shared[0]
    }
    if (isRow(row)) { remote = row.id; name = row.username && '@' + String(row.username) }
  }
  if (!pathPart.test(String(remote ?? '')) || typeof name !== 'string' || !name) throw new Told('{service} did not say which account this is.', { service: line.name })
  return { remote: String(remote), name: name.slice(0, 120) }
}

type Post = (line: Line, web: Web, secret: Secret, remote: string, post: Outgoing) => Promise<Published>
const x: Post = async (line, web, _secret, _remote, { text: words, media }) => {
  const api = 'https://api.x.com/2'
  let attached: string | undefined
  if (media) {
    const video = media.kind === 'video', file = video ? media : media.picture(5_000_000)
    const begun = await line.json(api + '/media/upload/initialize', line.jsonBody({ media_type: file.mime, total_bytes: file.bytes.length, media_category: video ? 'tweet_video' : 'tweet_image' }))
    attached = idIn(begun, 'id')
    if (!attached) throw refused(line.name)
    const size = 4 * 1024 * 1024
    for (let at = 0, index = 0; at < file.bytes.length; at += size, index++) {
      const form = new FormData()
      form.set('segment_index', String(index)); form.set('media', new Blob([new Uint8Array(file.bytes.subarray(at, at + size))]), 'part')
      await line.send(api + '/media/upload/' + attached + '/append', { method: 'POST', headers: line.bearer(), body: form, timeout: 300_000 })
    }
    let state: unknown = await line.json(api + '/media/upload/' + attached + '/finalize', { method: 'POST', headers: line.bearer() })
    for (let tries = 0; ; tries++) {
      const step = find(state, r => isRow(r.processing_info))?.processing_info as Row | undefined
      if (!step || step.state === 'succeeded') break
      if (step.state === 'failed') throw refused(line.name)
      if (tries >= 60) throw stuck(line.name)
      await web.wait(5000)
      state = await line.json(api + '/media/upload?' + new URLSearchParams({ command: 'STATUS', media_id: attached }), { headers: line.bearer() })
    }
  }
  const answer = await line.json(api + '/tweets', { ...line.jsonBody({ text: words, ...(attached ? { media: { media_ids: [attached] } } : {}), ...(media?.made ? { made_with_ai: true } : {}) }), last: true })
  const id = part(idIn(answer, 'id'), line.name)
  return { id, url: 'https://x.com/i/status/' + id }
}

/** Bluesky links only what is marked, counted in bytes. */
export const linkMarks = (words: string) => [...words.matchAll(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]}，。；：！？）】]/g)].map(m => {
  const byteStart = Buffer.byteLength(words.slice(0, m.index))
  return { index: { byteStart, byteEnd: byteStart + Buffer.byteLength(m[0]) }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }] }
})
const bluesky: Post = async (line, web, secret, did, { text: words, media }) => {
  const api = secret.server + '/xrpc/com.atproto.repo.'
  let embed: Row | undefined
  if (media) {
    const file = media.kind === 'video' ? media : media.picture(1_000_000)
    const blob = find(await line.json(api + 'uploadBlob', { method: 'POST', headers: { 'content-type': file.mime }, body: new Uint8Array(file.bytes), timeout: 600_000 }), r => isRow(r.blob))?.blob
    if (!blob) throw refused(line.name)
    embed = media.kind === 'video' ? { $type: 'app.bsky.embed.video', video: blob } : { $type: 'app.bsky.embed.images', images: [{ image: blob, alt: '' }] }
  }
  const facets = linkMarks(words)
  const record = { $type: 'app.bsky.feed.post', text: words, createdAt: new Date(web.now()).toISOString(), ...(facets.length ? { facets } : {}), ...(embed ? { embed } : {}) }
  const answer = await line.json(api + 'createRecord', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo: did, collection: 'app.bsky.feed.post', record }), last: true })
  const key = /\/([A-Za-z0-9]+)$/.exec(text(isRow(answer) ? answer.uri : undefined, 500))?.[1]
  if (!key) throw lost(line.name)
  return { id: key, url: 'https://bsky.app/profile/' + did + '/post/' + key }
}

const linkedin: Post = async (line, web, _secret, remote, { text: words, media }) => {
  const api = 'https://api.linkedin.com/v2', version = { 'x-restli-protocol-version': '2.0.0' }, owner = 'urn:li:person:' + remote, video = media?.kind === 'video'
  let asset: string | undefined
  if (media) {
    const file = video ? media : media.picture(8_000_000)
    const answer = await line.json(api + '/assets?action=registerUpload', line.jsonBody({ registerUploadRequest: { recipes: ['urn:li:digitalmediaRecipe:feedshare-' + (video ? 'video' : 'image')], owner,
      serviceRelationships: [{ relationshipType: 'OWNER', identifier: 'urn:li:userGeneratedContent' }] } }, version))
    asset = text(find(answer, r => /^urn:li:digitalmediaAsset:[A-Za-z0-9_-]+$/.test(text(r.asset)))?.asset)
    const target = own(find(answer, r => typeof r.uploadUrl === 'string')?.uploadUrl, /(^|\.)linkedin\.com$/, line.name)
    if (!asset) throw refused(line.name)
    await line.send(target, { method: 'PUT', headers: line.bearer({ 'content-type': file.mime }), body: new Uint8Array(file.bytes), timeout: 600_000 })
    for (let tries = 0; video; tries++) {
      const status = find(await line.json(api + '/assets/' + asset.split(':').at(-1), { headers: line.bearer(version) }), r => typeof r.recipe === 'string' && typeof r.status === 'string')?.status
      if (status === 'AVAILABLE') break
      if (status === 'CLIENT_ERROR' || status === 'SERVER_ERROR' || status === 'INCOMPLETE') throw refused(line.name)
      if (tries >= 60) throw stuck(line.name)
      await web.wait(5000)
    }
  }
  const response = await line.send(api + '/ugcPosts', { ...line.jsonBody({ author: owner, lifecycleState: 'PUBLISHED',
    specificContent: { 'com.linkedin.ugc.ShareContent': { shareCommentary: { text: words }, shareMediaCategory: asset ? video ? 'VIDEO' : 'IMAGE' : 'NONE', ...(asset ? { media: [{ status: 'READY', media: asset }] } : {}) } },
    visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' } }, version), last: true })
  const id = part(response.headers.get('x-restli-id') ?? idIn(await response.json().catch(() => undefined), 'id'), line.name)
  return { id, url: 'https://www.linkedin.com/feed/update/' + id }
}

const youtube: Post = async (line, _web, _secret, _remote, { text: words, media }) => {
  if (!media) throw refused(line.name)
  const begun = await line.send('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', line.jsonBody({
    snippet: { title: words.split('\n')[0].slice(0, 100), description: words, categoryId: '28' },
    status: { privacyStatus: 'public', selfDeclaredMadeForKids: false, ...(media.made ? { containsSyntheticMedia: true } : {}) }
  }, { 'x-upload-content-length': String(media.bytes.length), 'x-upload-content-type': media.mime }))
  const target = own(begun.headers.get('location'), /(^|\.)googleapis\.com$/, line.name)
  const answer = await line.json(target, { method: 'PUT', headers: line.bearer({ 'content-type': media.mime }), body: new Uint8Array(media.bytes), timeout: 1_800_000, last: true })
  const id = part(idIn(answer, 'id'), line.name)
  return { id, url: 'https://www.youtube.com/watch?v=' + id }
}

/** Threads and Instagram fetch the file from a public address, prepare it, and publish it with a second request. */
const meta = (base: string, make: string, publish: string, body: (words: string, address: string | undefined, video: boolean, made: boolean) => Record<string, string>, status: string, ready: string): Post =>
  async (line, web, secret, remote, { text: words, media }) => {
    const form = (values: Record<string, string>) => ({ method: 'POST', body: new URLSearchParams({ ...values, access_token: secret.access }), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    const get = (path: string, fields: string) => line.json(base + path + '?' + new URLSearchParams({ fields, access_token: secret.access }))
    const address = media && await media.address(base === instagram)
    const holder = part(idIn(await line.json(base + '/' + remote + make, form(body(words, address, media?.kind === 'video', !!media?.made))), 'id'), line.name)
    for (let tries = 0; ; tries++) {
      const row = await get('/' + holder, status), state = isRow(row) ? row[status.split(',')[0]] : undefined
      if (state === ready) break
      if (state === 'ERROR' || state === 'EXPIRED') throw refused(line.name)
      if (tries >= 60) throw stuck(line.name)
      await web.wait(5000)
    }
    const id = part(idIn(await line.json(base + '/' + remote + publish, { ...form({ creation_id: holder }), last: true }), 'id'), line.name)
    // The address of the post is only for the list here. The post is public whether or not it can be read.
    const link = await get('/' + id, 'permalink').catch(() => undefined), url = isRow(link) ? text(link.permalink, 500) : ''
    return { id, ...(/^https:\/\/www\.(threads\.(com|net)|instagram\.com)\//.test(url) ? { url } : {}) }
  }
const posts: Record<NetworkId, Post> = {
  x, bluesky, linkedin, youtube,
  threads: meta(threads, '/threads', '/threads_publish', (words, address, video, made) => ({ media_type: address ? video ? 'VIDEO' : 'IMAGE' : 'TEXT', text: words, ...(address ? { [video ? 'video_url' : 'image_url']: address } : {}), ...(made ? { is_made_with_ai: 'true' } : {}) }), 'status,error_message', 'FINISHED'),
  instagram: meta(instagram, '/media', '/media_publish', (words, address, video, made) => ({ caption: words, ...(video ? { media_type: 'REELS', video_url: address! } : { image_url: address! }), ...(made ? { is_ai_generated: 'true' } : {}) }), 'status_code', 'FINISHED')
}
export const publishPost = (network: NetworkId, web: Web, secret: Secret, remote: string, post: Outgoing) => posts[network](new Line(network, web, secret), web, secret, remote, post)

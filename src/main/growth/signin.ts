import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto'
import { networkNames, networks, type NetworkId } from '../domain/growth'
import { isRow, text, Told, type Row } from './tools'

// Signing in to a network with Planaria's own app. The relay (relay/worker.mjs) holds the app secrets that a desktop app cannot
// keep. It answers this computer only, keeps nothing and never sees a post.

export const relay = 'https://connect.planaria.dev'
export class SignedOut extends Told {}
/** The key is made on this computer and never leaves it: a stolen Bluesky sign-in is worth nothing without it. */
export const newKey = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })
const json = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
/** Proof that a request comes from the computer that signed in (DPoP, RFC 9449). */
export function proof(key: JsonWebKey, method: string, url: string, nonce?: string, access?: string) {
  const u = new URL(url), head = json({ typ: 'dpop+jwt', alg: 'ES256', jwk: { kty: key.kty, crv: key.crv, x: key.x, y: key.y } }) + '.' + json({
    jti: randomUUID(), htm: method, htu: u.origin + u.pathname, iat: Math.floor(Date.now() / 1000), ...(nonce ? { nonce } : {}), ...(access ? { ath: createHash('sha256').update(access).digest('base64url') } : {}) })
  return head + '.' + sign('sha256', Buffer.from(head), { key: createPrivateKey({ key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url')
}

const unreachable = () => new Error('Planaria’s sign-in service cannot be reached. Check the connection and try again.')
export class Relay {
  private nonce?: string
  constructor(private web: { fetch: typeof fetch }) {}

  /** The networks that Planaria has an app for. */
  async open(): Promise<NetworkId[]> {
    const response = await this.web.fetch(relay + '/networks', { redirect: 'error', signal: AbortSignal.timeout(15_000) }).catch(() => undefined)
    const body: unknown = response?.ok ? await response.json().catch(() => undefined) : undefined
    if (!isRow(body) || !Array.isArray(body.networks)) throw unreachable()
    const { networks: listed } = body
    return networks.filter(n => (listed as unknown[]).includes(n))
  }
  private async call(path: '/start' | '/token' | '/refresh', network: NetworkId, body: Row, key?: JsonWebKey): Promise<Row> {
    const service = networkNames[network]
    for (let tries = 0; ; tries++) {
      const address = 'https://bsky.social/oauth/' + (path === '/start' ? 'par' : 'token')
      const response = await this.web.fetch(relay + path, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000), body: JSON.stringify({ network, ...body }),
        headers: { 'content-type': 'application/json', ...(key ? { dpop: proof(key, 'POST', address, this.nonce) } : {}) } }).catch(() => undefined)
      const answer: unknown = await response?.json().catch(() => undefined)
      if (response?.ok && isRow(answer)) return answer
      const error = isRow(answer) ? answer.error : undefined
      if (error === 'nonce' && key && tries < 2 && isRow(answer)) { this.nonce = text(answer.nonce, 500); continue }
      if (error === 'closed') throw new Told('{service} is not open in Planaria yet.', { service })
      if (response?.status === 400 && error === 'refused') throw path === '/refresh' ? new SignedOut('Connect {service} again.', { service }) : new Told('{service} refused the sign-in. Start it again.', { service })
      throw unreachable()
    }
  }
  /** The network's sign-in page, and what only this Planaria can use to finish. */
  async start(network: NetworkId, port: number, key?: JsonWebKey) {
    const secret = randomBytes(32).toString('base64url')
    const { url, state } = await this.call('/start', network, { challenge: createHash('sha256').update(secret).digest('base64url'), port }, key)
    if (typeof url !== 'string' || !signInPages[network].test(url) || typeof state !== 'string') throw unreachable()
    return { url, state, secret }
  }
  finish(network: NetworkId, started: { state: string; secret: string }, code: string, key?: JsonWebKey) { return this.call('/token', network, { ...started, code }, key) }
  renew(network: NetworkId, refresh: string, key?: JsonWebKey) { return this.call('/refresh', network, { refresh_token: refresh }, key) }
}
/** Chrome is only ever sent to the network's own page. */
const signInPages: Record<NetworkId, RegExp> = {
  x: /^https:\/\/x\.com\/i\/oauth2\/authorize\?/, bluesky: /^https:\/\/bsky\.social\/oauth\/authorize\?/, linkedin: /^https:\/\/www\.linkedin\.com\/oauth\//,
  youtube: /^https:\/\/accounts\.google\.com\/o\/oauth2\//, threads: /^https:\/\/(www\.)?threads\.(com|net)\/oauth\/authorize\?/, instagram: /^https:\/\/www\.facebook\.com\/v\d+\.0\/dialog\/oauth\?/
}

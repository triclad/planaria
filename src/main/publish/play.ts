// Talks to the Google Play Developer API (androidpublisher v3) for one app: look at what Google holds, and put one file on
// the internal test track. Every change happens inside an edit, which counts for nothing until it is committed.
// Google does not let the API create an app or send its first file; the owner does both in Play Console.
import { createPrivateKey, createSign } from 'node:crypto'
import { draftOnly, internalTracks, playProblem, type PlayState, type ReleaseStatus } from '../domain/play'
import { StepStop } from '../domain/publish'

export const playScope = 'https://www.googleapis.com/auth/androidpublisher'
const tokenUrl = 'https://oauth2.googleapis.com/token'
const api = 'https://androidpublisher.googleapis.com'

/** Who Planaria is to Google Play: a service account the owner invited. `token` lasts minutes and is never stored. */
export interface PlayAccess { email: string; token(signal: AbortSignal): Promise<string> }

export interface ServiceKey { email: string; id: string; key: string }
/** The JSON file Google Cloud hands out for a service account. Only the three needed fields are kept. */
export function serviceKey(text: string): ServiceKey {
  const wrong = () => new Error('This is not a service account key. Choose the .json file you downloaded from Google Cloud.')
  try {
    const { type, client_email: email, private_key_id: id, private_key: key } = JSON.parse(text)
    if (type !== 'service_account' || typeof id !== 'string' || !/^[a-f0-9]{8,64}$/.test(id) ||
      typeof email !== 'string' || !/^[a-z0-9-]{1,63}@[a-z0-9.-]{1,120}\.gserviceaccount\.com$/.test(email) || typeof key !== 'string') throw wrong()
    if (createPrivateKey(key).asymmetricKeyType !== 'rsa') throw wrong()
    return { email, id, key }
  } catch { throw wrong() }
}
/** One line without spaces, as the keychain store wants it. */
export const packKey = (key: ServiceKey) => Buffer.from(JSON.stringify(key)).toString('base64url')
export function unpackKey(value: string | undefined): ServiceKey | undefined {
  try {
    const { email, id, key } = JSON.parse(Buffer.from(value!, 'base64url').toString('utf8'))
    return typeof email === 'string' && typeof id === 'string' && typeof key === 'string' ? { email, id, key } : undefined
  } catch { return }
}

const read = async (response: Response) => { try { return JSON.parse(await response.text()) as Record<string, any> } catch { return {} } }
const lost = (signal: AbortSignal) => new StepStop(signal.aborted ? 'stopped' : 'offline', { service: 'Google Play' })

/** Sign in with the key: a statement signed on this computer is exchanged for a token that only reaches Google Play. */
export function keyAccess(key: ServiceKey, request: typeof fetch, now: () => number = Date.now): PlayAccess {
  return {
    email: key.email,
    async token(signal) {
      const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
      const at = Math.floor(now() / 1000)
      const body = part({ alg: 'RS256', typ: 'JWT', kid: key.id }) + '.' + part({ iss: key.email, scope: playScope, aud: tokenUrl, iat: at, exp: at + 600 })
      const assertion = body + '.' + createSign('RSA-SHA256').update(body).sign(key.key, 'base64url')
      let response: Response
      try {
        response = await request(tokenUrl, { method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
          headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString() })
      } catch { throw lost(signal) }
      const { access_token: token } = await read(response)
      if (response.status >= 500) throw lost(signal)
      if (!response.ok || typeof token !== 'string') throw new StepStop('play-denied', { email: key.email })
      return token
    }
  }
}

const statuses: ReleaseStatus[] = ['draft', 'inProgress', 'halted', 'completed']
export interface PlayOptions { appId: string; access: PlayAccess; fetch: typeof fetch; signal: AbortSignal; log(text: string): void }

export class PlayStore {
  private token?: string
  constructor(private options: PlayOptions) {}

  private async call(method: string, path: string, body?: Buffer | object, upload = false): Promise<Record<string, any>> {
    const { appId, access, signal, log } = this.options
    try { this.token ??= await access.token(signal) } catch (error) {
      if (error instanceof StepStop) throw error
      log('Google sign-in: ' + String(error) + '\n')
      throw signal.aborted ? lost(signal) : new StepStop('play-gcloud', { email: access.email })
    }
    const file = Buffer.isBuffer(body)
    let response: Response
    try {
      response = await this.options.fetch(api + (upload ? '/upload' : '') + '/androidpublisher/v3/applications/' + encodeURIComponent(appId) + '/edits' + path, {
        method, redirect: 'error', cache: 'no-store', credentials: 'omit',
        // Google itself advises at least two minutes for a bundle; slow home connections need more.
        signal: AbortSignal.any([signal, AbortSignal.timeout(file ? 20 * 60_000 : 60_000)]),
        headers: { authorization: 'Bearer ' + this.token, ...(body ? { 'content-type': file ? 'application/octet-stream' : 'application/json' } : {}) },
        ...(body ? { body: file ? new Uint8Array(body) : JSON.stringify(body) } : {})
      })
    } catch (error) { log('Google Play: ' + String(error) + '\n'); throw lost(signal) }
    const answer = await read(response)
    if (response.ok) return answer
    const message = String(answer.error?.message ?? '').slice(0, 1000)
    log('Google Play answered ' + response.status + ' to ' + method + ' ' + path.replace(/^\/[^/:?]+/, '/…') + ': ' + message + '\n')
    if (response.status >= 500 || response.status === 429) throw lost(signal)
    if (draftOnly(message)) throw new DraftOnly()
    throw new StepStop(playProblem(response.status, message), { email: access.email, id: appId })
  }

  /** Work inside one edit. An edit that is not committed is taken back, so a look or a failure leaves nothing behind. */
  private async edit<T>(work: (id: string) => Promise<{ value: T; committed?: boolean }>): Promise<T> {
    const { id } = await this.call('POST', '', {})
    if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id)) throw new StepStop('play-refused')
    let committed = false
    try {
      const result = await work(id)
      committed = !!result.committed
      return result.value
    } finally {
      if (!committed && !this.options.signal.aborted) await this.call('DELETE', '/' + id).catch(() => undefined)
    }
  }

  private async state(edit: string): Promise<PlayState> {
    const [{ bundles }, { tracks }] = [await this.call('GET', '/' + edit + '/bundles'), await this.call('GET', '/' + edit + '/tracks')]
    const track = (Array.isArray(tracks) ? tracks : []).find(t => internalTracks.includes(t?.track))
    return {
      bundles: (Array.isArray(bundles) ? bundles : []).map(b => ({ version: Number(b?.versionCode), sha256: String(b?.sha256 ?? '') })).filter(b => Number.isSafeInteger(b.version)),
      track: track?.track ?? internalTracks[0],
      releases: (Array.isArray(track?.releases) ? track.releases : []).filter((r: any) => statuses.includes(r?.status))
        .map((r: any) => ({ status: r.status, versions: (Array.isArray(r.versionCodes) ? r.versionCodes : []).map(Number) }))
    }
  }
  look(): Promise<PlayState> { return this.edit(async id => ({ value: await this.state(id) })) }

  /**
   * Give internal testers this version. `file` is sent unless Google already holds it. An app whose setup in Play
   * Console is unfinished only takes a draft: then the release waits there for the owner's last press.
   */
  async release(version: number, name: string, file?: Buffer): Promise<ReleaseStatus> {
    for (const status of ['completed', 'draft'] as const) {
      try {
        return await this.edit(async id => {
          if (file) {
            const sent = await this.call('POST', '/' + id + '/bundles?uploadType=media', file, true)
            if (Number(sent.versionCode) !== version) throw new StepStop('play-refused')
          }
          const { track } = await this.state(id)
          await this.call('PUT', '/' + id + '/tracks/' + track, { track, releases: [{ name, versionCodes: [String(version)], status }] })
          // Without this Google would withdraw changes that are being reviewed and send them again together with this one.
          await this.call('POST', '/' + id + ':commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW')
          return { value: status, committed: true }
        })
      } catch (error) { if (!(error instanceof DraftOnly) || status === 'draft') throw error instanceof DraftOnly ? new StepStop('play-refused') : error }
    }
    throw new StepStop('play-refused')
  }
}
class DraftOnly extends Error {}

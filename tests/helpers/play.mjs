// A stand-in for Google Play: the token address and the parts of the androidpublisher v3 API the launch guide uses, with
// the rules that matter to it. Plain JavaScript, so the unit tests and scripts/walkthrough.mjs share it. Written from
// Google's published pages and known error texts, never compared with the real service.
import { createHash, createPublicKey, createVerify, generateKeyPairSync, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { inflateRawSync } from 'node:zlib'

export class FakePlay {
  /** Google knows the app only after the owner created it and uploaded a first file by hand. */
  app
  /** The service account is invited in Play Console. */
  invited = true
  apiEnabled = true
  /** The app's setup in Play Console is finished; before that the API may only leave drafts. */
  setUp = true
  inReview = false
  track = 'internal'
  bundles = []
  releases = []
  calls = []
  /** Uploads that the next committed edit would drop, for a failing upload: an error text. */
  refuse = ''
  #edits = new Map()
  #tokens = new Set()

  constructor(appId) {
    this.appId = appId
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    this.email = 'planaria@paper-kite.iam.gserviceaccount.com'
    this.publicKey = publicKey.export({ type: 'spki', format: 'pem' })
    this.keyFile = JSON.stringify({ type: 'service_account', project_id: 'paper-kite', private_key_id: 'ab'.repeat(20),
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), client_email: this.email, token_uri: 'https://elsewhere.invalid/token' }, null, 2)
  }
  /** What the owner does in Play Console: create the app and start the internal test with a file. */
  uploadByHand(file, version, status = 'completed') {
    this.app = this.appId
    this.bundles.push({ versionCode: version, sha256: createHash('sha256').update(file).digest('hex') })
    this.releases = [{ name: 'by hand', versionCodes: [String(version)], status }]
  }
  /** The owner opens the draft in Play Console and starts it. */
  startDraft() { this.releases = this.releases.filter(r => r.status === 'draft').map(r => ({ ...r, status: 'completed' })) }

  /** Answers one request: { status, body }. */
  answer(method, address, headers, body) {
    const url = new URL(address)
    const error = (status, message) => ({ status, body: { error: { code: status, message } } })
    if (url.hostname === 'oauth2.googleapis.com') {
      const [head, claims, signature] = new URLSearchParams(body.toString()).get('assertion').split('.')
      const { iss, scope, aud } = JSON.parse(Buffer.from(claims, 'base64url').toString())
      const valid = createVerify('RSA-SHA256').update(head + '.' + claims).verify(createPublicKey(this.publicKey), signature, 'base64url')
      this.calls.push('token')
      if (!valid || iss !== this.email || aud !== 'https://oauth2.googleapis.com/token' || scope !== 'https://www.googleapis.com/auth/androidpublisher')
        return { status: 400, body: { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' } }
      const token = 'ya29.' + randomUUID()
      this.#tokens.add(token)
      return { status: 200, body: { access_token: token, expires_in: 3599, token_type: 'Bearer' } }
    }
    const match = /^(\/upload)?\/androidpublisher\/v3\/applications\/([^/]+)\/edits(?:\/([\w-]+))?(?::(\w+)|\/(.*))?$/.exec(url.pathname)
    if (url.hostname !== 'androidpublisher.googleapis.com' || !match) return error(404, 'Not Found')
    const [, upload, app, id, verb, rest = ''] = match
    this.calls.push(method + ' ' + (verb ?? (rest || (id ? 'edit' : 'edits'))) + (upload ? ' (file)' : ''))
    if (!this.#tokens.has((headers.authorization ?? '').replace('Bearer ', ''))) return error(401, 'Request had invalid authentication credentials.')
    if (!this.apiEnabled) return error(403, 'Google Play Android Developer API has not been used in project 1 before or it is disabled.')
    if (!this.invited) return error(403, 'The caller does not have permission')
    if (app !== this.app) return error(404, 'Package not found: ' + app + '.')
    if (!id) {
      this.#edits.clear() // One open edit per user.
      const edit = { id: randomUUID().replaceAll('-', ''), bundles: [...this.bundles], releases: structuredClone(this.releases) }
      this.#edits.set(edit.id, edit)
      return { status: 200, body: { id: edit.id, expiryTimeSeconds: '99' } }
    }
    const edit = this.#edits.get(id)
    if (!edit) return error(400, 'This Edit has been deleted.')
    if (method === 'DELETE') { this.#edits.delete(id); return { status: 204, body: '' } }
    if (verb === 'commit') {
      if (this.inReview) return url.searchParams.get('changesInReviewBehavior') === 'ERROR_IF_IN_REVIEW' ? error(400, 'There are changes in review.') : (this.withdrawn = true, error(500, ''))
      if (!this.setUp && edit.releases.some(r => r.status !== 'draft' && !this.releases.some(old => old.versionCodes.join() === r.versionCodes.join())))
        return error(400, 'Only releases with status draft may be created on draft app.')
      Object.assign(this, { bundles: edit.bundles, releases: edit.releases })
      this.#edits.delete(id)
      return { status: 200, body: { id } }
    }
    if (rest === 'bundles' && method === 'GET') return { status: 200, body: edit.bundles.length ? { kind: 'x', bundles: edit.bundles } : { kind: 'x' } }
    if (rest === 'bundles' && upload) {
      if (this.refuse) return error(403, this.refuse)
      const versionCode = this.versionOf(body)
      if (edit.bundles.some(b => b.versionCode === versionCode)) return error(403, 'Version code ' + versionCode + ' has already been used.')
      const bundle = { versionCode, sha1: '', sha256: createHash('sha256').update(body).digest('hex') }
      edit.bundles.push(bundle)
      return { status: 200, body: bundle }
    }
    if (rest === 'tracks') return { status: 200, body: { tracks: [{ track: 'production' }, { track: this.track, releases: edit.releases }] } }
    if (rest === 'tracks/' + this.track && method === 'PUT') {
      const { releases } = JSON.parse(body.toString())
      if (releases.some(r => r.versionCodes.some(v => !edit.bundles.some(b => String(b.versionCode) === v)))) return error(400, 'Version code not found.')
      // A finished release replaces the one before; a draft waits beside it.
      edit.releases = releases[0].status === 'draft' ? [...edit.releases.filter(r => r.status !== 'draft'), ...releases] : releases
      return { status: 200, body: { track: this.track, releases } }
    }
    return error(404, 'Not Found')
  }
  /**
   * The version number of a file. The tests' small files carry it as text; a real bundle has it in its packed manifest.
   * Read in another way than Planaria reads it, so that the two check each other.
   */
  versionOf(body) {
    const text = /version=(\d+)/.exec(body.toString('latin1'))
    if (text) return Number(text[1])
    const name = 'base/manifest/AndroidManifest.xml', at = body.indexOf(name)
    const manifest = inflateRawSync(body.subarray(at + name.length + body.readUInt16LE(at - 2)))
    return Number(/versionCode\x1a[\x01-\x0a](\d+)/.exec(manifest.toString('latin1'))?.[1])
  }

  /** The same answers over HTTP on this computer, for a real app: the address it wanted stands in ?to=. */
  async serve() {
    const server = createServer(async (request, response) => {
      const parts = []
      for await (const part of request) parts.push(part)
      const { status, body } = this.answer(request.method, new URL(request.url, 'http://x').searchParams.get('to'), request.headers, Buffer.concat(parts))
      response.writeHead(status, { 'content-type': 'application/json' }).end(status === 204 ? undefined : JSON.stringify(body))
    })
    await new Promise(done => server.listen(0, '127.0.0.1', done))
    server.unref()
    return 'http://127.0.0.1:' + server.address().port
  }

  fetch = async (input, init = {}) => {
    const body = init.body === undefined ? Buffer.alloc(0) : Buffer.from(init.body)
    const { status, body: result } = this.answer(init.method ?? 'GET', String(input), init.headers ?? {}, body)
    return new Response(status === 204 ? null : JSON.stringify(result), { status })
  }
}

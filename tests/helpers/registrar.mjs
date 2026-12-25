// A stand-in for the parts of api.cloudflare.com that a domain needs. It keeps everything in memory, answers in
// Cloudflare's documented formats and counts orders. Nothing leaves the computer and nothing can be bought.
export const standInKey = 'cfat_' + 'k'.repeat(40)
export class FakeRegistrar {
  constructor({ account, site, host }) {
    this.account = account
    this.site = site
    /** The Pages address of the site, without https://. */
    this.host = host
    this.pricing = { currency: 'USD', registration_cost: '8.20', renewal_cost: '12.20' }
    this.taken = new Set(['paper-kite.com'])
    this.rows = {}                 // other answers of domain-check, by name
    this.schemas = {}              // registration schemas, by ending
    this.denied = new Set()        // 'registrar', 'order', 'pages', 'zone'
    this.registrations = new Map()
    this.workflows = new Map()
    this.zones = new Map()
    this.records = new Map()
    this.attached = []
    this.orders = []               // every order that arrived, as sent
    this.calls = []
    /** How the next order goes: ok, slow, never-answered (it arrives), never-arrived, refused, action, busy */
    this.mode = 'ok'
    this.looks = 0                 // looks before a slow order succeeds
    this.onCheck = undefined       // called before every price check
    this.now = '2026-12-22T06:00:00Z'
  }
  answer(result, status = 200) { return Response.json({ success: true, errors: [], messages: [], result }, { status }) }
  fail(status, message, code = 10000) { return Response.json({ success: false, errors: [{ code, message }], messages: [], result: null }, { status }) }
  register(domain, renew) {
    this.registrations.set(domain, { domain_name: domain, status: 'active', auto_renew: renew, created_at: this.now, expires_at: '2027-12-22T06:00:00Z', locked: true, privacy_mode: 'redaction' })
  }
  flow(domain, state, extra = {}) {
    const row = { domain_name: domain, state, completed: state === 'succeeded' || state === 'failed', created_at: this.now, updated_at: this.now, context: { domain_name: domain }, ...extra }
    this.workflows.set(domain, row)
    return row
  }
  fetch = async (input, init = {}) => {
    const url = new URL(input)
    if (url.origin !== 'https://api.cloudflare.com') throw new Error('The stand-in only knows api.cloudflare.com')
    const path = decodeURIComponent(url.pathname).replace('/client/v4', '')
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : undefined
    this.calls.push(method + ' ' + path)
    if (init.headers?.authorization !== 'Bearer ' + standInKey) return this.fail(401, 'Invalid API Token', 1000)
    const base = '/accounts/' + this.account
    const no = kind => this.denied.has(kind) && this.fail(403, 'Authentication error')
    if (path === '/zones') {
      if (no('zone')) return no('zone')
      if (method === 'GET') { const id = this.zones.get(url.searchParams.get('name')); return this.answer(id ? [{ id, name: url.searchParams.get('name'), status: 'active' }] : []) }
      if (this.zones.has(body.name)) return this.fail(400, body.name + ' already exists', 1061)
      this.zones.set(body.name, String(this.zones.size + 1).padStart(32, '0'))
      return this.answer({ id: this.zones.get(body.name), name: body.name, status: 'pending' })
    }
    const zone = /^\/zones\/([0-9a-f]{32})\/dns_records$/.exec(path)?.[1]
    if (zone) {
      const rows = this.records.get(zone) ?? []
      if (method === 'GET') return this.answer(rows.filter(r => r.name === url.searchParams.get('name')))
      this.records.set(zone, [...rows, { id: 'r' + rows.length, ...body }])
      return this.answer({ id: 'r' + rows.length, ...body })
    }
    if (!path.startsWith(base + '/')) return this.fail(403, 'Authentication error')
    const rest = path.slice(base.length)
    if (rest.startsWith('/pages/projects/')) {
      if (no('pages')) return no('pages')
      if (rest === '/pages/projects/' + this.site) return this.answer({ name: this.site, subdomain: this.host, domains: [this.host, ...this.attached] })
      if (rest === '/pages/projects/' + this.site + '/domains') {
        if (method === 'GET') return this.answer(this.attached.map(name => ({ name, status: 'active' })))
        this.attached.push(body.name)
        return this.answer({ name: body.name, status: 'initializing' })
      }
      return this.fail(404, 'Project not found', 8000007)
    }
    if (no('registrar')) return no('registrar')
    if (rest === '/registrar/registrations' && method === 'GET') return this.answer([...this.registrations.values()])
    if (rest === '/registrar/domain-check' && method === 'POST') {
      this.onCheck?.()
      return this.answer({ domains: body.domains.map(name => this.rows[name] ?? (this.taken.has(name) || this.registrations.has(name)
        ? { name, registrable: false, reason: 'domain_unavailable' } : { name, registrable: true, tier: 'standard', pricing: { ...this.pricing } })) })
    }
    const ending = /^\/registrar\/extensions\/(.+)$/.exec(rest)?.[1]
    if (ending) return this.answer({ metadata: { name: ending, tld: ending }, registration_schema: this.schemas[ending] ?? {}, transfer_schema: {} })
    if (rest === '/registrar/registrations' && method === 'POST') {
      if (no('order')) return no('order')
      if (this.mode === 'never-arrived') throw new TypeError('fetch failed')
      this.orders.push(body)
      const domain = body.domain_name
      if (this.mode === 'refused') return this.fail(400, 'No registrant contact provided and no default address book entry found')
      if (this.mode === 'slow') return this.answer(this.flow(domain, 'in_progress'), 202)
      if (this.mode === 'action') return this.answer(this.flow(domain, 'action_required', { context: { domain_name: domain, action: 'registrant_email_confirmation_pending', confirmation_sent_to: 'k***@example.invalid' } }), 202)
      this.register(domain, body.auto_renew)
      this.flow(domain, 'succeeded')
      if (this.mode === 'never-answered') throw new TypeError('terminated')
      if (this.mode === 'busy') return new Response('<html>502</html>', { status: 502 })
      return this.answer(this.workflows.get(domain), 201)
    }
    const [, domain, status] = /^\/registrar\/registrations\/([^/]+)(\/registration-status)?$/.exec(rest) ?? []
    if (domain && !status) return this.registrations.has(domain) ? this.answer(this.registrations.get(domain)) : this.fail(404, 'Domain not found')
    if (domain) {
      const row = this.workflows.get(domain)
      if (!row) return this.fail(404, 'Workflow not found')
      if (row.state === 'in_progress' && this.looks-- <= 0) { this.register(domain, this.orders.at(-1)?.auto_renew ?? false); return this.answer(this.flow(domain, 'succeeded')) }
      return this.answer(row)
    }
    return this.fail(404, 'No route for the URI', 7003)
  }
}

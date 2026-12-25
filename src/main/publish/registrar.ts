// The few Cloudflare calls a domain needs. Reading may be repeated and may fall back to a second network path. The
// order for a domain is different: it leaves once, over the path that just worked, and is never sent again from here.
import { purchaseState, type PurchaseState } from '../domain/own-domain'

const api = 'https://api.cloudflare.com/client/v4'
export interface Transport { read: typeof fetch; once: typeof fetch }

/**
 * Node's network code comes first, because it never repeats a POST that may have arrived. Chromium's follows the
 * system proxy, which some setups need. Whichever answered last is the one an order uses, with no second try.
 */
export function transport(first: typeof fetch, second: typeof fetch): Transport {
  let working = first
  return {
    read: async (input, init) => {
      try { return await working(input, init) } catch (error) {
        if (init?.signal?.aborted) throw error
        const other = working === first ? second : first
        const answer = await other(input, init)
        working = other
        return answer
      }
    },
    once: (input, init) => working(input, init)
  }
}

export class CloudflareError extends Error {
  constructor(readonly kind: 'offline' | 'key' | 'missing' | 'refused', message: string) { super(message) }
}
/** Cloudflare's own sentence, short and on one line. */
const said = (body: any, status: number) => {
  const text = (Array.isArray(body?.errors) ? body.errors : []).map((e: any) => e?.message).filter((m: unknown) => typeof m === 'string').join(' ')
  return (text || 'HTTP ' + status).replace(/[\x00-\x1f\x7f]+/g, ' ').slice(0, 300)
}

export interface Registration { status: string; expires?: string; renews?: boolean }
export interface Workflow { state: PurchaseState; created?: string; detail?: string }
/** refused: Cloudflare said no. unknown: the order may or may not have arrived. */
export type OrderAnswer = { kind: 'accepted'; workflow: Workflow } | { kind: 'refused'; detail: string } | { kind: 'unknown'; detail: string }

export class Registrar {
  constructor(private net: Transport, private key: string, readonly account: string, private timeout = 30_000) {
    if (!/^[a-f0-9]{32}$/.test(account)) throw new Error('Publish the site first.')
  }
  private init(method: string, body?: unknown, timeout = this.timeout): RequestInit {
    return { method, redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(timeout),
      headers: { authorization: 'Bearer ' + this.key, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }
  }
  private async call(method: 'GET' | 'POST', path: string, body?: unknown, write = false): Promise<any> {
    let response: Response, answer: any
    try {
      response = await (write ? this.net.once : this.net.read)(api + path, this.init(method, body))
      answer = await response.json()
    } catch (error) { throw new CloudflareError('offline', String((error as Error)?.message ?? error)) }
    if (response.ok && answer?.success === true) return answer.result
    const text = said(answer, response.status)
    if (response.status === 401 || response.status === 403) throw new CloudflareError('key', text)
    if (response.status === 404) throw new CloudflareError('missing', text)
    if (response.status >= 500 || response.status === 429) throw new CloudflareError('offline', text)
    throw new CloudflareError('refused', text)
  }
  private async find(path: string): Promise<any> {
    try { return await this.call('GET', path) } catch (error) {
      if (error instanceof CloudflareError && error.kind === 'missing') return
      throw error
    }
  }
  private at(path: string) { return '/accounts/' + this.account + path }

  // ── Registrar ──
  async check(domains: string[]): Promise<unknown[]> {
    const result = await this.call('POST', this.at('/registrar/domain-check'), { domains })
    return Array.isArray(result?.domains) ? result.domains : []
  }
  /** What the ending asks for. Unreadable means: nothing special known, and Cloudflare will say so at the order. */
  async schema(ending: string): Promise<unknown> {
    try { return (await this.find(this.at('/registrar/extensions/' + encodeURIComponent(ending))))?.registration_schema } catch (error) {
      if (error instanceof CloudflareError && error.kind === 'refused') return
      throw error
    }
  }
  async registration(domain: string): Promise<Registration | undefined> {
    const row = await this.find(this.at('/registrar/registrations/' + encodeURIComponent(domain)))
    return row && typeof row.status === 'string' ? { status: row.status, ...(typeof row.expires_at === 'string' ? { expires: row.expires_at } : {}), ...(typeof row.auto_renew === 'boolean' ? { renews: row.auto_renew } : {}) } : undefined
  }
  private workflowOf(row: any): Workflow {
    const detail = row?.error?.message ?? row?.context?.confirmation_sent_to
    return { state: purchaseState(row?.state), ...(typeof row?.created_at === 'string' ? { created: row.created_at } : {}),
      ...(typeof detail === 'string' ? { detail: detail.replace(/[\x00-\x1f\x7f]+/g, ' ').slice(0, 300) } : {}) }
  }
  async workflow(domain: string): Promise<Workflow | undefined> {
    const row = await this.find(this.at('/registrar/registrations/' + encodeURIComponent(domain) + '/registration-status'))
    return row ? this.workflowOf(row) : undefined
  }
  /**
   * Buys the domain. This is the only call that spends money. It never throws and never repeats: an answer that is not
   * clearly yes or no is `unknown`, and the caller looks the order up instead of sending another.
   */
  async order(domain: string, years: number, renew: boolean): Promise<OrderAnswer> {
    let response: Response, answer: any
    try {
      response = await this.net.once(api + this.at('/registrar/registrations'), this.init('POST', { domain_name: domain, years, auto_renew: renew }, 90_000))
      answer = await response.json()
    } catch (error) { return { kind: 'unknown', detail: String((error as Error)?.message ?? error).slice(0, 300) } }
    if (response.ok && answer?.success === true && answer.result) return { kind: 'accepted', workflow: this.workflowOf(answer.result) }
    const detail = said(answer, response.status)
    // 408, 409 and 425 can stand for an order that is already on its way.
    return response.status >= 400 && response.status < 500 && ![408, 409, 425].includes(response.status) ? { kind: 'refused', detail } : { kind: 'unknown', detail }
  }

  // ── The site ──
  async project(site: string): Promise<{ host: string; domains: string[] } | undefined> {
    const row = await this.find(this.at('/pages/projects/' + encodeURIComponent(site)))
    if (!row || typeof row.subdomain !== 'string') return
    const attached = await this.call('GET', this.at('/pages/projects/' + encodeURIComponent(site) + '/domains'))
    return { host: row.subdomain.toLowerCase(), domains: (Array.isArray(attached) ? attached : []).map((d: any) => String(d?.name).toLowerCase()) }
  }
  async attach(site: string, domain: string) { await this.call('POST', this.at('/pages/projects/' + encodeURIComponent(site) + '/domains'), { name: domain }, true) }
  async zone(domain: string): Promise<string | undefined> {
    const rows = await this.call('GET', '/zones?name=' + encodeURIComponent(domain) + '&account.id=' + this.account)
    const id = Array.isArray(rows) ? rows.find((z: any) => z?.name === domain)?.id : undefined
    return typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) ? id : undefined
  }
  async createZone(domain: string) { await this.call('POST', '/zones', { name: domain, account: { id: this.account }, type: 'full' }, true) }
  async records(zone: string, domain: string): Promise<{ type: string; content: string }[]> {
    const rows = await this.call('GET', '/zones/' + zone + '/dns_records?per_page=100&name=' + encodeURIComponent(domain))
    return (Array.isArray(rows) ? rows : []).filter((r: any) => ['A', 'AAAA', 'CNAME'].includes(r?.type)).map((r: any) => ({ type: r.type, content: String(r.content).toLowerCase().slice(0, 120) }))
  }
  async point(zone: string, domain: string, host: string) {
    await this.call('POST', '/zones/' + zone + '/dns_records', { type: 'CNAME', name: domain, content: host, proxied: true, comment: 'Planaria: website' }, true)
  }

  /** Which rows of the key are missing, as far as reading can tell. Reading cannot tell Read from Admin or Edit. */
  async missing(site: string): Promise<('registrar' | 'pages' | 'zone')[]> {
    const probe = async (work: Promise<unknown>) => {
      try { await work; return true } catch (error) {
        if (error instanceof CloudflareError && error.kind === 'offline') throw error
        return !(error instanceof CloudflareError && error.kind === 'key')
      }
    }
    const [registrar, pages, zone] = await Promise.all([probe(this.call('GET', this.at('/registrar/registrations?per_page=1'))), probe(this.project(site)), probe(this.zone('example.com'))])
    return [...(registrar ? [] : ['registrar' as const]), ...(pages ? [] : ['pages' as const]), ...(zone ? [] : ['zone' as const])]
  }
}

// A domain of the owner's own for a site that is already live: look for a name, see its price, buy it, point it at
// the site. Money moves in exactly one place and only after the owner has confirmed name, term, total, currency and
// renewal price. The rules here are pure, so they can be read and tested without a registrar.
//
// The order of steps and the price rules follow launchkit's `cloudflare.register_domain` (resources/cloudflare.py):
// check, compare again right before buying, never buy premium names, never buy a name twice, then zone, Pages, DNS.

/** Prices are Cloudflare's own decimal strings. They are compared as amounts and never pass through floating point. */
export interface Price {
  currency: string
  /** What the first year costs, and what each later year costs. */
  first: string
  renewal: string
  years: number
  /** What is charged now: the first year plus any further years the registry insists on. */
  total: string
}
export type OfferState = 'free' | 'mine' | 'taken' | 'premium' | 'dashboard' | 'unsupported' | 'frozen'
export interface Offer { domain: string; state: OfferState; price?: Price }
/** An offer the owner looks at in full before buying. It lives in memory and ends after `quoteLife`. */
export interface Quote { id: string; domain: string; price: Price; at: number }
export const quoteLife = 10 * 60_000

/**
 * sending: written to disk before the order leaves, so a crash cannot hide an order.
 * unknown: the order left and no clear answer came back. Planaria only looks from here on.
 * lapsed: the order left, no answer came, and Cloudflare knows nothing of it after a wait. Nothing was bought.
 */
export type PurchaseState = 'sending' | 'unknown' | 'waiting' | 'action' | 'bought' | 'refused' | 'lapsed'
export interface Purchase {
  id: string
  domain: string
  account: string
  price: Price
  renew: boolean
  confirmedAt: number
  state: PurchaseState
  /** When Cloudflare had an older order for this name, its time: that order's result is not this one's. */
  before?: string
  expires?: string
  /** What Cloudflare says about renewal once the domain is registered. */
  renews?: boolean
  /** Cloudflare's words for a refusal, or where it sent a confirmation email. */
  detail?: string
}
/** While one of these stands, no second order for the name may leave. */
export const isOpen = (p: Pick<Purchase, 'state'> | undefined) => !!p && ['sending', 'unknown', 'waiting', 'action'].includes(p.state)

export const connectSteps = ['zone', 'attach', 'dns', 'seen'] as const
export type ConnectStep = typeof connectSteps[number]
export const connectTitles: Record<ConnectStep, string> = {
  zone: 'Prepare the domain’s address book (DNS)', attach: 'Tell your site about the domain',
  dns: 'Point the domain at your site', seen: 'Open the domain from outside and compare it with your site'
}
export interface Connection {
  domain: string
  done: ConnectStep[]
  state: 'working' | 'stopped' | 'works'
  at: number
  /** Pages Cloudflare serves slightly changed at the domain, for example to hide email addresses from robots. */
  changed?: number
}

export const domainLinks = ['token', 'tokens', 'payment', 'contact', 'agreement', 'manage'] as const
export type DomainLink = typeof domainLinks[number]
export const agreementUrl = 'https://www.cloudflare.com/domain-registration-agreement/'
/** Public pages the panel may open. The window names one; the address is always built here. */
export function domainLink(id: unknown, account: string): string {
  if (!/^[a-f0-9]{32}$/.test(account)) throw new Error('Publish the site first.')
  const dash = 'https://dash.cloudflare.com/' + account
  switch (id) {
    // Cloudflare documents this address for a pre-filled key. It has no documented name for the registrar permission,
    // so the owner adds that one row by hand and checks the others.
    case 'token': return 'https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=' +
      encodeURIComponent(JSON.stringify([{ key: 'page', type: 'edit' }, { key: 'zone', type: 'edit' }, { key: 'dns', type: 'edit' }])) + '&name=Planaria%20domain'
    case 'tokens': return dash + '/api-tokens'
    case 'payment': return dash + '/billing/payment-info'
    case 'contact': return dash + '/domains/registrations'
    case 'manage': return dash + '/domains/registrations'
    case 'agreement': return agreementUrl
    default: throw new Error('Unknown page.')
  }
}

export interface DomainHelp { kind: 'you' | 'problem' | 'wait'; title: string; steps: string[]; open?: DomainLink[]; again?: boolean }
const help = <T extends Record<string, DomainHelp>>(catalogue: T) => catalogue
export const domainHelps = help({
  declined: { kind: 'you', title: 'Nothing was bought, because you did not confirm', steps: ['The price above is still there if you change your mind.'] },
  changed: { kind: 'you', title: 'The price changed, so nothing was bought', steps: ['It was {before} and is now {after}. Look at the new price, then decide again.'] },
  gone: { kind: 'you', title: '{domain} can no longer be bought, so nothing was charged', steps: ['Someone else may have taken it. Choose another name.'] },
  special: { kind: 'you', title: '{domain} asks for details that Planaria does not collect', steps: ['The registry of this ending wants extra details about the owner. Buy the name on Cloudflare’s own page. Then come back and search for it here: Planaria connects it.'], open: ['manage'] },
  yours: { kind: 'you', title: '{domain} is already in your Cloudflare account, so nothing was ordered', steps: ['It is registered or being registered there. Use Connect below to show your site at it.'] },
  key: { kind: 'you', title: 'Cloudflare did not accept the key', steps: ['Missing or refused: {missing}', 'Make a new key with every row of the list, then paste it here.'], open: ['token'] },
  offline: { kind: 'problem', title: 'There was no connection to Cloudflare', steps: ['Check the internet connection, VPN or proxy, then try again.', 'An order that was already sent is never sent a second time.'] },
  answer: { kind: 'problem', title: 'Cloudflare could not answer', steps: ['Cloudflare says: {detail}', 'Nothing was ordered. Try again.'] },
  refused: { kind: 'problem', title: 'Cloudflare did not accept the order for {domain}', open: ['payment', 'contact'],
    steps: ['Cloudflare says: {detail}', 'You are only charged for a domain that is registered, and this one is not.', 'The usual causes: no default payment method, no contact details, or the agreement is not accepted yet. Set them on Cloudflare’s pages, then look at the price again.'] },
  unknown: { kind: 'wait', title: 'It is not clear yet whether {domain} was bought', again: true, open: ['manage'],
    steps: ['The order was sent, but no clear answer came back. Planaria sends no second order; it only looks.', 'Do not buy the name again, here or in the browser, until this is settled.', 'Press Check again, or look for the domain on Cloudflare’s page.'] },
  waiting: { kind: 'wait', title: 'Cloudflare is still registering {domain}', again: true, steps: ['The order was accepted. Most names take under a minute; some registries take longer.', 'You can close this panel. Do not buy the name again.'] },
  action: { kind: 'you', title: 'Cloudflare needs you before it registers {domain}', again: true, open: ['manage'], steps: ['Open the email Cloudflare sent to {detail} and confirm. Or look at the domain on Cloudflare’s page.', 'Then press Check again. Do not buy the name again.'] },
  lapsed: { kind: 'you', title: 'The order for {domain} never reached Cloudflare', steps: ['Cloudflare has no order and no domain with this name in your account, and the name is still free. Nothing was bought.', 'Look at the price again if you still want it.'] },
  site: { kind: 'problem', title: 'The site was not found in this Cloudflare account', again: true, steps: ['Publish the site once more, then come back.'] },
  connect: { kind: 'problem', title: 'Cloudflare did not connect the domain yet', again: true, steps: ['Cloudflare says: {detail}', 'Your domain is safe, and the old address still works. Press Check again.'] },
  dns: { kind: 'you', title: '{domain} already points somewhere else', again: true, open: ['manage'], steps: ['Found: {detail}', 'Planaria does not remove entries it did not make. If you no longer need them, delete them on Cloudflare’s DNS page. Then press Check again.'] },
  slow: { kind: 'wait', title: 'The domain is connected but does not show your site yet', again: true, steps: ['A new domain can take up to an hour to work everywhere, sometimes a day. The old address keeps working.', 'Press Check again later.'] },
  stopped: { kind: 'you', title: 'You stopped the check', again: true, steps: ['Press Check again to go on.'] }
} satisfies Record<string, DomainHelp>)
export type DomainCode = keyof typeof domainHelps
export interface DomainStop { code: DomainCode; params?: Record<string, string | number> }

/** What the key must be allowed to do, as Cloudflare’s own page names it. */
export const keyRows = [
  { id: 'registrar', scope: 'Entire Account', name: 'Registrar Domains', level: 'Admin', why: 'look up prices and buy' },
  { id: 'pages', scope: 'Entire Account', name: 'Cloudflare Pages', level: 'Edit', why: 'connect the domain to your site' },
  { id: 'zone', scope: 'All Domains', name: 'Zone', level: 'Edit', why: 'prepare the new domain' },
  { id: 'dns', scope: 'All Domains', name: 'DNS', level: 'Edit', why: 'point the domain at your site' }
] as const
export type KeyRow = typeof keyRows[number]['id']

/** A domain is optional: until the owner asks for one, nothing about it is asked, looked up or paid. */
export type DomainPlan = 'wanted' | 'skipped'
/** An order or a connected domain exists. It stays in view, whatever the owner chose before. */
export const domainStarted = ({ purchase, connection }: Pick<DomainView, 'purchase' | 'connection'>) =>
  !!connection || isOpen(purchase) || purchase?.state === 'bought'

export interface DomainView {
  plan?: DomainPlan
  /** The live site a domain can point to. Without it the owner publishes first. */
  site?: { url: string; account: string }
  key: boolean
  offers?: Offer[]
  quote?: Quote
  purchase?: Purchase
  connection?: Connection
  busy?: 'search' | 'buy' | 'check'
  stop?: DomainStop
}

// ── Names ────────────────────────────────────────────────────────────────────────────────────────────────
const label = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/
/** A domain as registries write it, or undefined. Accepts what people paste, such as https://Kite.app/ */
export function domainName(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > 300) return
  const text = input.trim().replace(/^https?:\/\//i, '').replace(/[/?#].*$/s, '').replace(/\.$/, '')
  if (!text || /[\s@:%\\]/.test(text)) return
  let host: string
  try { host = new URL('http://' + text).hostname } catch { return }
  const parts = host.split('.')
  if (host.length > 253 || parts.length < 2 || !parts.every(p => label.test(p)) || !/[a-z]/.test(parts.at(-1)!)) return
  return /\.(?:pages|workers)\.dev$/.test(host) ? undefined : host
}
const endings = ['com', 'app', 'dev', 'net', 'org', 'co', 'io', 'ai']
/** One name when the owner typed a whole domain; otherwise the word with the usual endings. */
export function candidates(input: unknown): string[] {
  const exact = domainName(input)
  if (exact) return [exact]
  const word = typeof input === 'string' ? input.trim().toLowerCase().replace(/[\s_]+/g, '-') : ''
  const names = endings.map(ending => domainName(word + '.' + ending)).filter((n): n is string => !!n)
  if (!names.length || word.includes('.')) throw new Error('Type a name such as paper-kite, or a whole domain such as paperkite.app.')
  return names
}

// ── Money ────────────────────────────────────────────────────────────────────────────────────────────────
const unit = 10_000n
function amount(value: unknown): bigint | undefined {
  const [, whole, part = ''] = typeof value === 'string' && /^(\d{1,7})(?:\.(\d{1,4}))?$/.exec(value) || []
  return whole === undefined ? undefined : BigInt(whole) * unit + BigInt(part.padEnd(4, '0'))
}
const written = (value: bigint) => {
  const part = String(value % unit).padStart(4, '0')
  return value / unit + '.' + (part.endsWith('00') ? part.slice(0, 2) : part)
}
/** Undefined when a part is missing or malformed: a price that cannot be read exactly is never offered. */
export function price(pricing: unknown, years = 1): Price | undefined {
  const { currency, registration_cost, renewal_cost } = (pricing ?? {}) as Record<string, unknown>
  const first = amount(registration_cost), renewal = amount(renewal_cost)
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) || !first || renewal === undefined || !Number.isInteger(years) || years < 1 || years > 10) return
  return { currency, first: written(first), renewal: written(renewal), years, total: written(first + renewal * BigInt(years - 1)) }
}
export const samePrice = (a: Price, b: Price) => a.currency === b.currency && a.first === b.first && a.renewal === b.renewal && a.years === b.years && a.total === b.total
export const money = (p: Pick<Price, 'total' | 'currency'>) => p.total + ' ' + p.currency

/** Cloudflare's answer for one name. Anything unexpected counts as not for sale. */
export function offer(row: unknown, years = 1): Offer | undefined {
  const { name, registrable, tier, pricing, reason } = (row ?? {}) as Record<string, unknown>
  if (typeof name !== 'string' || domainName(name) !== name) return
  if (tier === 'premium' || reason === 'domain_premium') return { domain: name, state: 'premium' }
  if (registrable !== true) return { domain: name, state: reason === 'extension_not_supported_via_api' ? 'dashboard' : reason === 'extension_not_supported' ? 'unsupported' :
    reason === 'extension_disallows_registration' ? 'frozen' : 'taken' }
  const cost = tier === 'standard' ? price(pricing, years) : undefined
  return cost ? { domain: name, state: 'free', price: cost } : { domain: name, state: 'dashboard' }
}

/** What an ending asks for: the shortest term, and whether it wants details beyond the usual contact. */
export function terms(schema: unknown): { years: number; special: boolean } {
  const { properties, required } = (schema ?? {}) as { properties?: Record<string, { minimum?: unknown }>; required?: unknown }
  const minimum = properties?.years?.minimum
  const needs = Array.isArray(required) ? required : []
  return { years: Number.isInteger(minimum) && Number(minimum) > 1 && Number(minimum) <= 10 ? Number(minimum) : 1,
    special: needs.some(key => !['domain_name', 'contacts', 'years', 'auto_renew', 'privacy_mode'].includes(String(key))) }
}

// ── The order's life ─────────────────────────────────────────────────────────────────────────────────────
export function purchaseState(workflow: unknown): PurchaseState {
  switch (workflow) {
    case 'succeeded': return 'bought'
    case 'pending': case 'in_progress': case 'blocked': return 'waiting'
    case 'action_required': return 'action'
    case 'failed': return 'refused'
    default: return 'unknown'
  }
}
/** The one thing the panel should say about an order that is not finished. */
export function purchaseStop(p: Purchase): DomainStop | undefined {
  const params = { domain: p.domain, detail: p.detail ?? '…' }
  switch (p.state) {
    case 'sending': case 'unknown': return { code: 'unknown', params }
    case 'waiting': return { code: 'waiting', params }
    case 'action': return { code: 'action', params }
    case 'refused': return { code: 'refused', params }
    case 'lapsed': return { code: 'lapsed', params }
    case 'bought': return
  }
}

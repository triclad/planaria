// Getting one profile ready before any work: signed in on each site in its own Chrome, and allowed for each tool.
// Two different facts, shown apart. Nobody can read a site's sign-in from outside Chrome without its cookies, so the
// owner says when a site is signed in. A tool's permission is what that service's own tool answered.
import type { ConnectionView } from './accounts'
import type { ServiceView } from './infrastructure'

export const sites = {
  google: { name: 'Google', page: 'https://myaccount.google.com/' },
  github: { name: 'GitHub', page: 'https://github.com/settings/profile', grant: 'github' },
  gcp: { name: 'Google Cloud', page: 'https://console.cloud.google.com/', grant: 'gcp' },
  ga4: { name: 'Google Analytics', page: 'https://analytics.google.com/', grant: 'ga4' },
  gtm: { name: 'Google Tag Manager', page: 'https://tagmanager.google.com/' },
  cloudflare: { name: 'Cloudflare', page: 'https://dash.cloudflare.com/', grant: 'cloudflare' },
  claude: { name: 'Claude', page: 'https://claude.ai/settings' },
  firebase: { name: 'Firebase', page: 'https://console.firebase.google.com/', grant: 'firebase', optional: true },
  posthog: { name: 'PostHog', page: 'https://app.posthog.com/', grant: 'posthog', optional: true }
} as const satisfies Record<string, { name: string; page: string; grant?: 'github' | 'gcp' | 'ga4' | 'cloudflare' | 'firebase' | 'posthog'; optional?: true }>

export type SiteId = keyof typeof sites
export const siteIds = Object.keys(sites) as SiteId[]
export const isSite = (id: unknown): id is SiteId => typeof id === 'string' && Object.hasOwn(sites, id)

/** Never an account name, a cookie or anything read from a page. */
export interface SiteMark { web?: 'opened' | 'confirmed'; at?: number; needed?: boolean }
export type SiteMarks = Partial<Record<SiteId, SiteMark>>
export type GrantState = 'browser' | 'none' | 'saved' | 'checked' | 'problem'
export interface SiteRow { id: SiteId; needed: boolean; web: 'none' | 'opened' | 'confirmed'; at?: number; grant: GrantState; account?: string; ready: boolean }
export interface PrepareView { linked: boolean; rows: SiteRow[]; ready: number; needed: number }

export function parseSiteMarks(input: unknown): SiteMarks {
  const marks: SiteMarks = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return marks
  for (const id of siteIds) {
    const row = (input as SiteMarks)[id]
    if (!row || typeof row !== 'object') continue
    const web = (row.web === 'opened' || row.web === 'confirmed') && Number.isSafeInteger(row.at) && row.at! > 0
    marks[id] = { ...(web ? { web: row.web, at: row.at } : {}), ...(typeof row.needed === 'boolean' ? { needed: row.needed } : {}) }
  }
  return marks
}

export function grantOf(id: SiteId, services: readonly ServiceView[], connections: readonly ConnectionView[]): { grant: GrantState; account?: string } {
  const site = sites[id]
  if (!('grant' in site)) return { grant: 'browser' }
  const row = services.find(service => service.id === site.grant)
  if (!row) {
    const account = connections.find(connection => connection.id === site.grant)?.account
    return account ? { grant: 'saved', account } : { grant: 'none' }
  }
  if (!row.account) return { grant: 'none' }
  const grant = row.state === 'unchecked' ? 'saved' : row.state === 'ready' || row.state === 'choose' || row.state === 'no-target' ? 'checked' : 'problem'
  return { grant, account: row.account }
}

export function prepareView(linked: boolean, marks: SiteMarks, services: readonly ServiceView[], connections: readonly ConnectionView[]): PrepareView {
  const rows = siteIds.map((id): SiteRow => {
    const mark = marks[id] ?? {}
    const web = linked ? mark.web ?? 'none' : 'none'
    const grant = grantOf(id, services, connections)
    return { id, needed: mark.needed ?? !('optional' in sites[id]), web, ...(web === 'none' ? {} : { at: mark.at }), ...grant,
      ready: web === 'confirmed' && grant.grant !== 'none' && grant.grant !== 'problem' }
  })
  const needed = rows.filter(row => row.needed)
  return { linked, rows, needed: needed.length, ready: needed.filter(row => row.ready).length }
}

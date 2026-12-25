import type { BrowserAgent } from './model'
import type { ResourceIdentities, ResourceTargets } from './resources'

export const criteria = ['accessible', 'observable', 'maintainable', 'upgradable', 'monetizable'] as const
export type Criterion = typeof criteria[number]
export interface Reading {
  criterion: Criterion
  state: 'green' | 'red' | 'unknown'
  missing: string[]
}

export const plugins = {
  launchkit: { capability: 'launch.read', commands: ['offline', 'ready', 'review'] },
  templates: { capability: 'workflow.draft', commands: ['draftWeb', 'draftIos', 'draftAndroid'] },
  google: { capability: 'infra.plan', commands: ['plan'] },
  provision: { capability: 'infra.write', commands: ['apply'] },
  agent: { capability: 'agent.start', commands: ['develop', 'instrument', 'integrate', 'evidence'] },
  organization: { capability: 'workflow.dispatch', commands: ['preview', 'create'] },
  github: { capability: 'git.push', commands: ['push'] },
  delivery: { capability: 'workflow.dispatch', commands: ['deploy', 'ios', 'android'] },
  actions: { capability: 'workflow.read', commands: ['status', 'checks'] },
  browser: { capability: 'profile.open', commands: ['cloudflare', 'vercel', 'apple', 'play', 'analytics', 'gitlab', 'run'] }
} as const
export type ReleaseAction = typeof plugins[keyof typeof plugins]['commands'][number]
export type ReleaseScope = { product: string; workspace?: string }
export type ReleaseRequest = ReleaseScope & {
  action: ReleaseAction
  login?: string
  agent?: BrowserAgent
}
export type Activity = {
  at: number
  action: ReleaseAction
  phase: 'requested' | 'approved' | 'declined' | 'started' | 'failed' | 'completed' | 'pending' |
    'dispatched' | 'verified' | 'regressed' | 'launched' | 'unchanged' | 'opened' | 'cancelled'
  criterion?: Criterion
  run?: number
  commit?: string
}
export interface ManifestView {
  name: string
  slug: string
  domain?: string
  repo?: string
  project?: string
  createProject?: boolean
  agent?: string
  ops?: string
  parent?: string
  property?: string
  analyticsAccount?: string
  ios?: string
  android?: string
  events: string[]
}
export interface Organization {
  agent?: string
  ops?: string
  parent?: string
  analytics?: string
  tags?: string
}
export interface ReleaseView {
  targets?: ResourceTargets
  identities?: ResourceIdentities
  organization: Organization
  manifest?: ManifestView
  cli?: string
  /** The Launchkit that came with Planaria is in use. */
  builtIn?: boolean
  /** On this computer, or fetched by Planaria at the first plan. */
  terraform?: 'ready' | 'fetch'
  busy?: ReleaseAction
  activity: Activity[]
  report?: { at: number; online: boolean; evidence: number; readings: Reading[] }
  planned: boolean
  previewed: boolean
  run?: number
  servers: string[]
}
/** What each finding of the check means, in the words of someone who never read launch.yaml. */
export const slotNames: Record<string, string> = {
  'site.home': 'The site opens',
  'site.tls': 'The address is secure (HTTPS)',
  'site.indexable': 'Search engines may list it',
  'search.sitemaps': 'Search Console has its page list',
  'store.ios': 'Listed in the App Store',
  'store.android': 'Listed on Google Play',
  'analytics.tag': 'Visits are counted',
  'analytics.events': 'Events arrive in GA4',
  'errors.capture': 'Errors are recorded',
  'uptime.monitor': 'You hear when the site is down',
  'repo.ci': 'The code is on GitHub and its tests pass',
  'alerts.route': 'Alerts reach a person',
  'deploy.pipeline': 'New code goes online by itself',
  'deploy.preview': 'Changes can be previewed',
  'deploy.rollback': 'An earlier version can be restored',
  'monetization.model': 'How it earns is decided',
  'monetization.wired': 'Payment is connected',
  'monetization.first_revenue': 'The first income has arrived',
  // Findings Launchkit adds beside the ones a criterion needs.
  'verify.site': 'The product has a web address',
  'verify.sitemap': 'The site has a page list for search engines',
  'verify.gtm.on_page': 'Tag Manager is on the page',
  'verify.ga4.enhanced_measurement': 'GA4 records scrolls and clicks',
  'verify.gsc.property': 'Search Console knows the site',
  'verify.gsc.ga4_link': 'Search Console is linked to GA4'
}
/** Everything the Infrastructure, Repository and Delivery pages can still be waiting for, in the order to do it. */
export type NeedId = 'google-project' | 'google-agent' | 'google-ops' | 'github-sign-in' | 'github-repository'
export type NeedsPage = 'Infrastructure' | 'Repository' | 'Delivery'
export const needNames: Record<NeedId, string> = {
  'google-project': 'The Google Cloud project, as google.gcp_project in launch.yaml',
  'google-agent': 'Service account email',
  'google-ops': 'Operations project ID',
  'github-sign-in': 'This profile’s GitHub sign-in',
  'github-repository': 'The GitHub repository, as surfaces.web.repo (owner/repository) in launch.yaml'
}
/** The one place that decides what a page still needs. The page shows it and any guided setup starts from it. */
export function pageNeeds(page: NeedsPage, view: Pick<ReleaseView, 'manifest' | 'identities'>): NeedId[] {
  const { manifest: m, identities } = view
  const needs: [NeedId, unknown][] = page === 'Infrastructure'
    ? [['google-project', m?.project], ['google-agent', m?.agent], ['google-ops', m?.ops]]
    : [['github-sign-in', identities?.github?.account], ['github-repository', m?.repo]]
  return needs.filter(([, value]) => !value).map(([id]) => id)
}
export function routeSlot(slot: string) {
  if (/^(monetization|alerts|email|billing|uptime|store)\./.test(slot)) return 'owner'
  if (/^(ga4|gsc|firebase|dns|search|site\.tls|repo\.protection|analytics\.property)/.test(slot)) return 'infra'
  return 'code'
}

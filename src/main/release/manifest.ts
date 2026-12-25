import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSON_SCHEMA, load } from 'js-yaml'
import { criteria, type ManifestView, type Organization, type Reading } from '../domain/release'

export class ReleaseError extends Error {}
export function requireRelease(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ReleaseError(message)
}
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export function boundedFile(path: string, max = 262144) {
  const file = lstatSync(path)
  requireRelease(file.isFile() && file.size <= max, 'Expected a small, regular file')
  return readFileSync(path, 'utf8')
}

type Fields = Record<string, unknown>
function map(input: unknown): Fields {
  return input && typeof input === 'object' && !Array.isArray(input) ? input as Fields : {}
}
function field(value: unknown, pattern: RegExp, name: string) {
  if (value == null || value === '' || (typeof value === 'string' && value.startsWith('TODO('))) return
  requireRelease(typeof value === 'string' && pattern.test(value), 'Invalid launch.yaml field · ' + name)
  return value
}
const id = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/
const bundle = /^[\w-]+(?:\.[\w-]+)+$/
const repoName = /^[a-zA-Z0-9][\w-]{0,38}\/[a-zA-Z0-9_][\w.-]{0,99}$/
const serviceAccount = /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/
const parent = /^(organizations|folders)\/\d+$/
export function organization(input: unknown): Organization {
  const o = map(input)
  return {
    agent: field(o.agent, serviceAccount, 'google.agent'),
    ops: field(o.ops, id, 'google.ops_project'),
    parent: field(o.parent, parent, 'google.project_parent'),
    analytics: field(o.analytics, /^\d{1,20}$/, 'google.ga4.account'),
    tags: field(o.tags, /^\d{1,20}$/, 'google.gtm.account')
  }
}
export function launchEnv(o: Organization) {
  return {
    LAUNCH_AGENT: o.agent ?? '', LAUNCH_OPS_PROJECT: o.ops ?? '', LAUNCH_PROJECT_PARENT: o.parent ?? '',
    LAUNCH_GA4_ACCOUNT: o.analytics ?? '', LAUNCH_GTM_ACCOUNT: o.tags ?? ''
  }
}
export function readLaunch(cwd: string, defaults: Organization = {}) {
  const path = join(cwd, 'launch.yaml')
  let raw: string
  let spec: Fields
  try {
    raw = boundedFile(path)
    spec = map(load(raw, { schema: JSON_SCHEMA }))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
    throw new ReleaseError('Cannot read launch.yaml. Check its YAML syntax and file type.')
  }
  const product = map(spec.product)
  const slug = field(product.slug, /^[a-z][a-z0-9-]{1,28}[a-z0-9]$/, 'product.slug')
  requireRelease(spec.version === 1 && slug, 'Use launch.yaml v1 and set product.slug')
  const google = map(spec.google)
  const ga = map(google.ga4)
  const surfaces = map(spec.surfaces)
  const pages = map(map(spec.cloudflare).pages)
  const repo = field(map(surfaces.web).repo ?? map(pages.git).repo, repoName, 'surfaces.web.repo')
  const events = Object.keys(map(map(spec.analytics).events))
  requireRelease(events.length <= 500 && events.every(v => /^[a-z][a-z0-9_]{0,39}$/.test(v)), 'Invalid analytics.events')
  const manifest: ManifestView = {
    slug, repo, events,
    name: field(product.name, /^[\p{L}\p{N} _.'()+&-]{1,100}$/u, 'product.name') ?? slug,
    domain: field(product.domain, /^(?=.{1,253}$)(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/i, 'product.domain'),
    project: field(google.gcp_project, id, 'google.gcp_project'),
    createProject: typeof google.create_project === 'boolean' ? google.create_project : undefined,
    ops: field(google.ops_project, id, 'google.ops_project') ?? defaults.ops,
    parent: field(google.project_parent, parent, 'google.project_parent') ?? defaults.parent,
    agent: field(google.agent, serviceAccount, 'google.agent') ?? defaults.agent,
    property: field(String(ga.property ?? ''), /^(?:properties\/)?[1-9]\d{0,19}$/, 'google.ga4.property'),
    analyticsAccount: field(String(ga.account ?? ''), /^(?:accounts\/)?\d{1,20}$/, 'google.ga4.account') ?? defaults.analytics,
    ios: field(map(surfaces.ios).bundle_id, bundle, 'surfaces.ios.bundle_id'),
    android: field(map(surfaces.android).package, bundle, 'surfaces.android.package')
  }
  return { manifest, hash: digest(JSON.stringify([raw, defaults])), path }
}

/** Keep only the five criteria and identifiers. CLI text, fix instructions and remote responses are untrusted. */
export function readReport(raw: string, target: ManifestView): Reading[] {
  const doc = map(JSON.parse(raw))
  requireRelease(doc.kind === 'launch-readiness' && doc.version === 1 && doc.product === target.name &&
    (doc.domain ?? undefined) === target.domain && Array.isArray(doc.items), 'Report does not match this product')
  const items = doc.items.map(map)
  const readings = criteria.map((criterion): Reading => {
    const { state, missing } = map(map(doc.criteria)[criterion])
    requireRelease((state === 'red' || state === 'green' || state === 'unknown') && Array.isArray(missing), 'Invalid readiness report')
    // Supplemental verify.* failures include bracketed resource identifiers. Strip those before UI or prompt use.
    const failed = items.filter(i => i.criterion === criterion && i.status === 'fail').map(i =>
      typeof i.slot === 'string' && i.slot.startsWith('verify.') ? i.slot.split('[')[0] : i.slot)
    const slots = [...new Set([...missing, ...failed])]
    requireRelease(slots.every(s => typeof s === 'string' && /^[a-z0-9_.-]{1,80}$/i.test(s)) &&
      !(state === 'green' && slots.length), 'Invalid readiness slot')
    return { criterion, state, missing: slots }
  })
  requireRelease(doc.launched === readings.every(r => r.state === 'green'), 'Inconsistent readiness report')
  return readings
}

export function googleBinding(config: string, target: ManifestView) {
  requireRelease(target.agent && target.project && target.ops, 'Set google.agent, google.gcp_project and google.ops_project first.')
  const path = join(config, 'application_default_credentials.json')
  try {
    const adc = JSON.parse(boundedFile(path))
    const endpoint = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + target.agent + ':generateAccessToken'
    if (adc.type === 'impersonated_service_account' && adc.service_account_impersonation_url === endpoint &&
        adc.source_credentials?.type === 'authorized_user') return path
  } catch { /* Never include ADC content or parse errors in IPC. */ }
  throw new ReleaseError('Sign in to this profile with gcloud ADC impersonating the declared service account.')
}

const evidenceSlots = {
  accessible: ['site.home','site.tls','site.indexable','search.sitemaps','store.ios','store.android'],
  observable: ['analytics.tag','analytics.events','errors.capture','uptime.monitor'],
  maintainable: ['repo.ci','alerts.route'],
  upgradable: ['deploy.pipeline','deploy.preview','deploy.rollback'],
  monetizable: ['monetization.model','monetization.wired','monetization.first_revenue']
}

/** Accept only discrete findings. The agent's prose, source URLs and arbitrary fields never cross into Launchkit. */
export function evidenceItems(raw: string, slug: string) {
  const data = map(JSON.parse(raw))
  requireRelease(data.slug === slug && Array.isArray(data.items) && data.items.length && data.items.length <= 20,
    'Evidence must identify this product slug and include a short items list.')
  const seen = new Set<string>()
  return data.items.map(input => {
    const { criterion, slot, status } = map(input)
    const key = criteria.find(c => c === criterion)
    requireRelease(key && typeof slot === 'string' && evidenceSlots[key].includes(slot) && !seen.has(slot) &&
      (status === 'ok' || status === 'fail' || status === 'warn' || status === 'unknown'), 'Unknown or duplicate evidence slot')
    seen.add(slot)
    return { criterion:key, slot, status, source:'owner-reviewed' }
  })
}

import type { DiscoveredResource, Inventory, NativeIdentity } from '../domain/accounts'
import { providers } from '../domain/resources'
import { requireRelease } from '../release/manifest'
import { googleInventoryReader, invalidInventory, type GoogleDeps } from './ga4'

type Service = 'gcp' | 'firebase' | 'ga4'
type Item = Record<string, unknown>
const maxPages = 3
const maxTargets = 100
// Firebase Management uses results[], while Resource Manager returns projects[].
const listKey = { ga4: 'accountSummaries', firebase: 'results', gcp: 'projects' } as const

function records(value: unknown = []): Item[] {
  requireRelease(Array.isArray(value) && value.every(row => row && typeof row === 'object' && !Array.isArray(row)),
    invalidInventory)
  return value
}

function* targets(id: Service, page: Item): Generator<DiscoveredResource> {
  const key = listKey[id]
  // Google omits empty repeated fields. Reject an unrelated payload as a failed read.
  requireRelease(key in page || Object.keys(page).every(field => field === 'nextPageToken'), invalidInventory)
  for (const item of records(page[key])) {
    if (id === 'ga4') {
      // Only the nested property resource name is a usable report target.
      for (const property of records(item.propertySummaries)) {
        const path = property.property
        requireRelease(typeof path === 'string' && /^properties\/[1-9]\d{0,19}$/.test(path), invalidInventory)
        const target = path.slice('properties/'.length)
        yield { target, label: label(property.displayName, target) }
      }
    } else {
      if (item.state !== undefined && item.state !== 'ACTIVE') continue
      const target = item.projectId
      requireRelease(typeof target === 'string', invalidInventory)
      // Older Google accounts can return short or digit-leading project IDs. Display them
      // without weakening the rules for new targets, IAM, billing or product releases.
      const supported = providers[id].pattern.test(target)
      requireRelease(supported || /^(?=.*[a-z])[a-z0-9][a-z0-9-]{2,28}[a-z0-9]$/.test(target), invalidInventory)
      yield { target, label: label(item.displayName, target), ...(!supported ? { readOnly: true } : {}) }
    }
  }
}

function label(input: unknown, fallback: string) {
  if (input === undefined) return fallback
  requireRelease(typeof input === 'string', invalidInventory)
  // Labels are untrusted and optional. Never turn pasted credentials into UI labels.
  const clean = input.replace(/[\p{C}\s]+/gu, ' ').trim()
  if (/\b(?:bearer\s+|gh[pousr]_|github_pat_|glpat-|sk-|AIza|AKIA|ya29\.|eyJ[\w-]+\.|(?:token|password|secret|api[_-]?key)\s*[:=])/i.test(clean)) {
    return fallback
  }
  return Array.from(clean).slice(0, 120).join('') || fallback
}

export async function discoverGoogle(env: NodeJS.ProcessEnv, id: Service, identity: NativeIdentity,
  deps?: GoogleDeps): Promise<Inventory> {
  const read = await googleInventoryReader(env, id, identity, deps)
  const query = new URLSearchParams({
    pageSize: '50',
    fields: id === 'ga4' ? 'nextPageToken,accountSummaries(propertySummaries(property,displayName))'
      : 'nextPageToken,' + listKey[id] + '(projectId,displayName,state)'
  })
  if (id === 'gcp') query.set('query', 'state:ACTIVE')
  // Firebase projects.list returns active projects by default.
  const seen = new Set<string>()
  const resources = new Map<string, DiscoveredResource>()
  for (let page = 0; page < maxPages; page++) {
    const data = await read(query)
    for (const resource of targets(id, data)) {
      if (resources.has(resource.target)) continue
      if (resources.size === maxTargets) return { resources: [...resources.values()], truncated: true }
      resources.set(resource.target, resource)
    }
    const token = data.nextPageToken
    if (token === undefined || token === '') return { resources: [...resources.values()], truncated: false }
    requireRelease(typeof token === 'string' && token.length <= 4096 && !/[\p{C}]/u.test(token) && !seen.has(token),
      invalidInventory)
    if (resources.size === maxTargets) break
    seen.add(token)
    query.set('pageToken', token)
  }
  return { resources: [...resources.values()], truncated: true }
}

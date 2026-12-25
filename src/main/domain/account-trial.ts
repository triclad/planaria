// Shared by the desktop and the release CLI. Keep runtime imports out of this file for Node's type stripping.
import type { Checklist, ServiceId, ServiceView } from './infrastructure'

export const trialServices = ['gcp', 'cloudflare', 'github', 'firebase', 'ga4'] as const satisfies readonly ServiceId[]
export type TrialKind = 'sandbox' | 'assisted'
export interface TrialRequest {
  kind: TrialKind
  nonce: string
  version: string
  packageSha256: string
  appSha256: string
  startedAt: number
  services: ServiceId[]
}
export interface TrialView {
  kind: TrialKind
  version: string
  services: ServiceId[]
  resume?: Checklist
  recorded: boolean
}
export type TrialResult = { id: ServiceId; inventory: 'visible' | 'partial' | 'empty' }
export interface TrialReceipt extends TrialRequest {
  completedAt: number
  results: TrialResult[]
}

export function trialSelection(ids: readonly string[]) {
  if (!ids.length || ids.length > trialServices.length || new Set(ids).size !== ids.length ||
    ids.some(id => !trialServices.some(key => key === id))) throw new Error('Choose supported services once each.')
  return trialServices.filter(id => ids.includes(id) || id === 'gcp' && (ids.includes('ga4') || ids.includes('firebase')))
}

function exact(value: unknown, keys: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}
const fields = ['kind', 'nonce', 'version', 'packageSha256', 'appSha256', 'startedAt', 'services']
export function validTrial(input: unknown): input is TrialRequest {
  if (!exact(input, fields)) return false
  const q = input as TrialRequest
  if (!['sandbox', 'assisted'].includes(q.kind) || typeof q.nonce !== 'string' ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(q.nonce) ||
    typeof q.version !== 'string' || !/^\d+\.\d+\.\d+([-+][a-z0-9.-]+)?$/i.test(q.version) ||
    ![q.packageSha256, q.appSha256].every(x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)) ||
    !Number.isSafeInteger(q.startedAt) || q.startedAt < 1 || !Array.isArray(q.services)) return false
  try { return JSON.stringify(q.services) === JSON.stringify(trialSelection(q.services)) }
  catch { return false }
}

/** Derive the result only from the native readers. A saved identity, an open tab or a CLI exit cannot pass. */
export function trialResults(request: TrialRequest, rows: ServiceView[], now: number, lifetime: number): TrialResult[] | undefined {
  const google = rows.find(row => row.id === 'gcp')
  const results: TrialResult[] = []
  for (const id of request.services) {
    const row = rows.find(item => item.id === id)
    if (!row?.account || !row.inventory || row.target || row.signing || row.checking || row.trouble || row.seen ||
      !['choose', 'no-target'].includes(row.state) || row.checkedAt === undefined ||
      !(row.checkedAt >= request.startedAt && now >= row.checkedAt && now - row.checkedAt < lifetime)) return
    if ((id === 'firebase' || id === 'ga4') && google?.account !== row.account) return
    if (id === 'ga4' && !row.quotaProject) return
    const inventory = !row.inventory.resources.length ? 'empty' : row.inventory.truncated ? 'partial' : 'visible'
    results.push({ id, inventory })
  }
  return results
}

/** Reject results from another attempt, another binary, simulated sessions and extra fields in public evidence. */
export function validReceipt(input: unknown, request: TrialRequest, now: number): input is TrialReceipt {
  if (!validTrial(request) || !exact(input, [...fields, 'completedAt', 'results'])) return false
  const { results, completedAt, ...observed } = input as TrialReceipt
  return validTrial(observed) && fields.every(key => JSON.stringify(observed[key as keyof TrialRequest]) ===
    JSON.stringify(request[key as keyof TrialRequest])) &&
    Number.isSafeInteger(completedAt) && completedAt >= request.startedAt && completedAt <= now &&
    Array.isArray(results) && results.length === request.services.length &&
    results.every((item, i) => exact(item, ['id', 'inventory']) && item.id === request.services[i] &&
      ['visible', 'partial', 'empty'].includes(item.inventory))
}

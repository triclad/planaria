import type { Binding, ResourceId } from './resources'

export const inventoryLifetimeMs = 15 * 60_000
export const nativeIds = ['github', 'gcp', 'firebase', 'ga4', 'cloudflare'] as const
export type NativeId = typeof nativeIds[number]
export function isNative(id: ResourceId): id is NativeId {
  return nativeIds.some(key => key === id)
}
export interface NativeIdentity {
  account: string
  serviceAccount?: string
  quotaProject?: string
}
export interface DiscoveredResource {
  target: string
  label: string
  /** An existing identifier that cannot be used by the product binding / release tools. */
  readOnly?: true
}
export interface Inventory { resources: DiscoveredResource[]; truncated: boolean }

// One default per service in a profile. A product must explicitly adopt a target.
export interface Connection extends NativeIdentity {
  id: ResourceId
  via: Binding['via']
  server?: string
}
export interface ConnectionView extends Connection {
  /** `expired` is about the list only: the account passed its last check, and nothing since then says otherwise. */
  status: 'unverified' | 'verified' | 'expired' | 'stale' | 'failed'
  /** A named profile can remember the expected web identity without owning a Chrome profile. */
  reviewOnly?: boolean
  checkedAt?: number
  inventory?: Inventory
  revision: string
}
export interface AccountsView {
  connections: ConnectionView[]
  servers: { name: string; host: string }[]
}

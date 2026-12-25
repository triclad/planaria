export const standInKey: string
export type OrderMode = 'ok' | 'slow' | 'never-answered' | 'never-arrived' | 'refused' | 'action' | 'busy'
export class FakeRegistrar {
  constructor(options: { account: string; site: string; host: string })
  account: string
  site: string
  host: string
  pricing: { currency: string; registration_cost: string; renewal_cost: string }
  taken: Set<string>
  rows: Record<string, unknown>
  schemas: Record<string, unknown>
  denied: Set<string>
  registrations: Map<string, Record<string, unknown>>
  workflows: Map<string, Record<string, unknown>>
  zones: Map<string, string>
  records: Map<string, Record<string, unknown>[]>
  attached: string[]
  orders: Record<string, unknown>[]
  calls: string[]
  mode: OrderMode
  looks: number
  onCheck: (() => void) | undefined
  now: string
  register(domain: string, renew: boolean): void
  flow(domain: string, state: string, extra?: Record<string, unknown>): Record<string, unknown>
  fetch: typeof fetch
}

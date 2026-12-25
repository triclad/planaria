/** Only non-secret identifiers belong in a product's saved binding. */
export interface Ga4Binding {
  propertyId: string
  account: string
  serviceAccount?: string
  quotaProject?: string
}

const traffic = ['activeUsers', 'sessions', 'eventCount', 'keyEvents'] as const
export const ga4Templates = {
  overview: { title: 'Daily overview', dimension: 'date', metrics: traffic },
  acquisition: { title: 'Acquisition', dimension: 'sessionDefaultChannelGroup', metrics: traffic },
  events: { title: 'Events', dimension: 'eventName', metrics: ['eventCount', 'totalUsers', 'keyEvents'] },
  countries: { title: 'Countries', dimension: 'country', metrics: traffic }
} as const

export const ga4Days = [7, 28, 90] as const
export interface Ga4Config {
  template: keyof typeof ga4Templates
  days: typeof ga4Days[number]
}
export const defaultGa4Config: Ga4Config = { template: 'overview', days: 28 }

/** Transient, bounded report. rowCount is the total before the top-100 limit. */
export interface Ga4Report {
  propertyId: string
  config: Ga4Config
  at: number
  timeZone?: string
  headers: string[]
  rows: string[][]
  rowCount: number
  thresholded: boolean
  sampled: boolean
  otherRow: boolean
}

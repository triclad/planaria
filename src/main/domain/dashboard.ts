// One dashboard for a product, filled from Google Analytics 4, PostHog or BigQuery. All sources answer the same questions,
// so they share the cards. Numbers are read when the owner asks and stay in the window; only the settings are saved.
import { posthogRegions, type PosthogRegion } from './analytics'
import type { Ga4Binding } from './ga4'

export const sources = ['ga4', 'posthog', 'bigquery'] as const
export type Source = typeof sources[number]
/** Only these two answer within minutes, and only these say in which time zone they count a day. */
export const quickSources = ['ga4', 'posthog'] as const
export type QuickSource = typeof quickSources[number]
export const boardDays = [7, 28, 90] as const
export type BoardDays = typeof boardDays[number]

/** Metric names are ours. Each source maps them to its own fields. */
export const cards = {
  trend: { title: 'Visitors by day', by: 'Date', ga4: { dimension: 'date', metrics: ['activeUsers', 'screenPageViews'] } },
  channels: { title: 'Where visitors come from', by: 'Source', ga4: { dimension: 'sessionDefaultChannelGroup', metrics: ['activeUsers', 'sessions'] } },
  pages: { title: 'Most viewed pages', by: 'Page', ga4: { dimension: 'pagePath', metrics: ['screenPageViews', 'activeUsers'] } },
  events: { title: 'Events', by: 'Event', ga4: { dimension: 'eventName', metrics: ['eventCount', 'totalUsers'] } },
  devices: { title: 'Devices', by: 'Device', ga4: { dimension: 'deviceCategory', metrics: ['activeUsers', 'sessions'] } },
  countries: { title: 'Countries', by: 'Country', ga4: { dimension: 'country', metrics: ['activeUsers', 'sessions'] } }
} as const
export type CardId = keyof typeof cards
export const cardIds = Object.keys(cards) as CardId[]

/** What a number is called on the page, for both sources. */
export const metricNames: Record<string, string> = {
  activeUsers: 'Visitors', totalUsers: 'Visitors', visitors: 'Visitors', sessions: 'Sessions', screenPageViews: 'Page views',
  pageviews: 'Page views', eventCount: 'Events', events: 'Events', keyEvents: 'Key events'
}

export interface Total { metric: string; value: number; before: number }
export interface Card { id: CardId; metrics: string[]; rows: { label: string; values: number[] }[]; more: boolean }
export type BoardNote = 'thresholded' | 'sampled' | 'otherRow'
export const boardNotes: Record<BoardNote, string> = {
  thresholded: 'Google hides small numbers for privacy, so some rows may be missing.',
  sampled: 'Google used a sample of the data.',
  otherRow: 'Google combined some rows into “(other)”.'
}

export interface Board {
  source: Source
  target: string
  days: BoardDays
  at: number
  timeZone?: string
  totals: Total[]
  cards: Card[]
  notes: BoardNote[]
  /** The owner's own reports, only for the window. Another tool that asks for the dashboard does not get them. */
  own?: OwnResult[]
  /** The last day with numbers, for a source that arrives late. */
  until?: string
  /** Bytes BigQuery read for this board. It bills by them. */
  scanned?: number
}

/** The last 30 minutes. `minutes` starts with the oldest. */
export interface Live { source: QuickSource; target: string; at: number; visitors: number; minutes: number[]; lists: { id: 'pages' | 'events' | 'countries'; rows: { label: string; value: number }[] }[] }
/** One yes covers the refreshing of an open page for this long. */
export const liveMinutes = 60, liveEvery = 60_000

/** The project that pays for a query and the dataset into which Google Analytics exports. */
export interface Warehouse { project: string; dataset: string }
/** The owner's own question to BigQuery, kept with the dashboard. */
export interface Question { id: string; name: string; sql: string }
export interface Answer { id: string; name: string; at: number; columns: { name: string; number: boolean }[]; rows: (string | number | null)[][]; more: boolean; scanned: number }
export const questionLimit = 12

// ── Reports the owner puts together from the fields of the property ─────────────────────────────────────────
export const reportCharts = ['line', 'bars', 'table'] as const
export type ReportChart = typeof reportCharts[number]
export const filterMatches = ['is', 'contains', 'not'] as const
export type FilterMatch = typeof filterMatches[number]
/** Google's name of a field and what people call it. The label is saved too, so a card reads well before Google is asked. */
export interface Ga4Field { id: string; name: string }
export interface Ga4CatalogField extends Ga4Field { group: string; custom?: true }
export interface Ga4Catalog { propertyId: string; dimensions: Ga4CatalogField[]; metrics: Ga4CatalogField[] }
export interface OwnReport {
  id: string
  name: string
  chart: ReportChart
  dimension: Ga4Field
  /** The first one is drawn and decides the order. */
  metrics: Ga4Field[]
  filter?: { field: Ga4Field; match: FilterMatch; value: string }
  /** Without its own period a report follows the dashboard. */
  days?: BoardDays
}
export type NumberKind = 'number' | 'percent' | 'seconds' | 'money'
export interface OwnResult { report: OwnReport; days: BoardDays; at: number; timeZone?: string; currency?: string; notes: BoardNote[]; kinds: NumberKind[]; rows: { label: string; values: number[] }[]; more: boolean; error?: string }
/** Google answers at most ten requests for one property at a time. */
export const reportLimit = 10, reportMetrics = 4

/** Fields most sites need. They are offered before the full list of the property has been read. */
const field = (id: string, name: string): Ga4CatalogField => ({ id, name, group: 'Common' })
export const commonFields: Omit<Ga4Catalog, 'propertyId'> = {
  dimensions: [field('date', 'Date'), field('sessionDefaultChannelGroup', 'Channel'), field('sessionSource', 'Session source'), field('sessionMedium', 'Session medium'), field('sessionCampaignName', 'Campaign'),
    field('pagePath', 'Page'), field('landingPage', 'Landing page'), field('pageTitle', 'Page title'), field('eventName', 'Event name'), field('deviceCategory', 'Device'), field('browser', 'Browser'),
    field('country', 'Country'), field('city', 'City'), field('language', 'Language'), field('newVsReturning', 'New or returning'), field('hour', 'Hour')],
  metrics: [field('activeUsers', 'Active users'), field('newUsers', 'New users'), field('totalUsers', 'All users'), field('sessions', 'Sessions'), field('engagedSessions', 'Engaged sessions'), field('engagementRate', 'Engagement rate'),
    field('bounceRate', 'Bounce rate'), field('averageSessionDuration', 'Average session duration'), field('screenPageViews', 'Page views'), field('eventCount', 'Event count'), field('keyEvents', 'Key events'),
    field('sessionKeyEventRate', 'Sessions with a key event'), field('totalRevenue', 'Total revenue')]
}
const commonNames = new Map([...commonFields.dimensions, ...commonFields.metrics].map(row => [row.id, row.name]))
type Say = (key: string, params?: Record<string, string | number>) => string
/** Names of common fields are translated. Others keep the name Google gives them. */
export const fieldLabel = ({ id, name }: Ga4Field, t: Say) => commonNames.has(id) ? t(commonNames.get(id)!) : name
export const matchNames: Record<FilterMatch, string> = { is: 'is exactly', contains: 'contains', not: 'is not' }
export function describeReport({ dimension, metrics, filter, days }: OwnReport, board: BoardDays, t: Say) {
  return [metrics.map(row => fieldLabel(row, t)).join(', '), t('by {field}', { field: fieldLabel(dimension, t) }),
    ...(filter ? [fieldLabel(filter.field, t) + ' ' + t(matchNames[filter.match]) + ' “' + filter.value + '”'] : []), t('Last {days} days', { days: days ?? board })].join(' · ')
}

/** The dashboard Planaria made in the owner's PostHog project, and which chart each card became. */
export interface OnlineBoard { region: PosthogRegion; project: string; id: number; charts: Partial<Record<CardId, number>> }
export interface PosthogPlace { region: PosthogRegion; project: string }
export interface BoardSettings {
  days: BoardDays
  ga4: CardId[]
  posthog: CardId[]
  bigquery: CardId[]
  warehouse?: Warehouse
  questions?: Question[]
  reports?: OwnReport[]
  place?: PosthogPlace
  online?: OnlineBoard
  /** Which GA4 connection last gave numbers. Kept by the app itself: a page never sees or sends it. */
  proof?: string
}
export const defaultBoard: BoardSettings = { days: 28, ga4: [...cardIds], posthog: [...cardIds], bigquery: [...cardIds] }

export interface BoardView {
  settings: BoardSettings
  /** This GA4 connection has already given numbers here. */
  proven?: boolean
  binding?: Ga4Binding
  /** A PostHog personal key is saved in this profile. The key itself never reaches the window. */
  key: boolean
  /** The PostHog project named elsewhere for this product, to fill in the form. */
  suggested?: Partial<PosthogPlace>
  /** The Google sign-in that BigQuery is asked with, and the project named elsewhere for this product. */
  google?: { account: string; project?: string; dataset?: string }
}

// ── Google Analytics settings ────────────────────────────────────────────────────────────────────────────────
export const keyEventCounting = ['ONCE_PER_EVENT', 'ONCE_PER_SESSION'] as const
export const dimensionScopes = ['EVENT', 'USER'] as const
export type Ga4Change =
  | { kind: 'keyEvent'; event: string; counting: typeof keyEventCounting[number] }
  | { kind: 'dimension'; parameter: string; name: string; scope: typeof dimensionScopes[number] }
export interface Ga4Setup {
  propertyId: string
  keyEvents: { event: string; counting: string }[]
  dimensions: { parameter: string; name: string; scope: string }[]
}
export const changeKey = (change: Ga4Change) => change.kind === 'keyEvent' ? 'keyEvent:' + change.event : 'dimension:' + change.scope + ':' + change.parameter
export function hasChange(setup: Ga4Setup, change: Ga4Change) {
  return change.kind === 'keyEvent' ? setup.keyEvents.some(row => row.event === change.event)
    : setup.dimensions.some(row => row.parameter === change.parameter && row.scope === change.scope)
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const only = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every(key => keys.includes(key))
const fail = (text: string): never => { throw new Error(text) }
const reserved = /^(?:google_|ga_|firebase_|_)/

export function parseChange(input: unknown): Ga4Change {
  if (record(input) && input.kind === 'keyEvent' && only(input, ['kind', 'event', 'counting'])) {
    const { event, counting } = input
    const how = keyEventCounting.find(way => way === counting)
    if (typeof event === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(event) && !reserved.test(event) && how) return { kind: 'keyEvent', event, counting: how }
  }
  if (record(input) && input.kind === 'dimension' && only(input, ['kind', 'parameter', 'name', 'scope'])) {
    const { parameter, name } = input
    const scope = dimensionScopes.find(value => value === input.scope)
    if (scope && typeof parameter === 'string' && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(parameter) && !reserved.test(parameter) &&
      parameter.length <= (scope === 'USER' ? 24 : 40) && typeof name === 'string' && /^[\p{L}][\p{L}\p{N}_ ]{0,81}$/u.test(name.trim()))
      return { kind: 'dimension', parameter, name: name.trim(), scope }
  }
  return fail('Check the event or parameter name: letters, numbers and _ only, starting with a letter.')
}

export function parsePlace(input: unknown): PosthogPlace {
  if (!record(input) || !only(input, ['region', 'project'])) fail('Choose a PostHog region and enter the numeric project ID.')
  const { region: wanted, project } = input as Record<string, unknown>
  const region = posthogRegions.find(value => value === wanted)
  if (!region || typeof project !== 'string' || !/^[1-9]\d{0,14}$/.test(project)) return fail('Choose a PostHog region and enter the numeric project ID.')
  return { region, project }
}

export function parseWarehouse(input: unknown): Warehouse {
  if (record(input) && only(input, ['project', 'dataset']) && typeof input.project === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(input.project) &&
    typeof input.dataset === 'string' && /^analytics_[1-9]\d{0,19}$/.test(input.dataset)) return { project: input.project, dataset: input.dataset }
  return fail('Enter the Google Cloud project ID and the dataset that starts with analytics_.')
}
/** Kept as the owner wrote it. Whether it only reads is for BigQuery to say, before it runs. */
export function parseQuestion(input: unknown): Omit<Question, 'id'> {
  if (record(input) && typeof input.name === 'string' && typeof input.sql === 'string') {
    const name = input.name.trim(), sql = input.sql.trim()
    if (name && name.length <= 80 && !/[\x00-\x1f\x7f]/.test(name) && sql && sql.length <= 6000 && !/[\x00-\x08\x0b-\x1f\x7f-\x9f]|\p{Bidi_Control}/u.test(sql)) return { name, sql }
  }
  return fail('Enter a short name and one SELECT statement of up to 6,000 characters.')
}
function parseQuestions(input: unknown): Question[] {
  if (!Array.isArray(input) || input.length > questionLimit) return fail('Invalid dashboard settings.')
  return input.map(row => record(row) && typeof row.id === 'string' && /^[a-f0-9-]{36}$/.test(row.id) ? { id: row.id, ...parseQuestion(row) } : fail('Invalid dashboard settings.'))
}

const plain = (value: unknown, limit: number) => typeof value === 'string' && !!value.trim() && value.trim().length <= limit && !/[\x00-\x1f\x7f-\x9f]|\p{Bidi_Control}/u.test(value) ? value.trim() : undefined
/** Such as pagePath, customEvent:plan_type or keyEvents:sign_up. */
export const fieldId = (value: unknown): value is string => typeof value === 'string' && value.length <= 120 && /^[a-zA-Z][a-zA-Z0-9]*(?::[a-zA-Z0-9_]+)?$/.test(value)
/** Rows without an id are new. `fresh` gives them one. */
export function parseReports(input: unknown, fresh?: () => string): OwnReport[] {
  const bad = 'Give the report a name, one field to split by and one to four different numbers.'
  if (!Array.isArray(input)) return fail(bad)
  if (input.length > reportLimit) return fail('Remove an old report first.')
  const one = (value: unknown): Ga4Field => {
    const name = record(value) ? plain(value.name, 120) : undefined
    return record(value) && fieldId(value.id) && name ? { id: value.id, name } : fail(bad)
  }
  const rows = input.map((row): OwnReport => {
    if (!record(row) || !only(row, ['id', 'name', 'chart', 'dimension', 'metrics', 'filter', 'days'])) return fail(bad)
    const name = plain(row.name, 80), chart = reportCharts.find(value => value === row.chart), days = boardDays.find(value => value === row.days)
    const id = row.id === undefined ? fresh?.() : row.id
    if (!name || !chart || (row.days !== undefined && !days) || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || !Array.isArray(row.metrics) || !row.metrics.length || row.metrics.length > reportMetrics) return fail(bad)
    const dimension = one(row.dimension), metrics = row.metrics.map(one)
    if (new Set(metrics.map(metric => metric.id)).size !== metrics.length) return fail(bad)
    if (chart === 'line' && dimension.id !== 'date') return fail('A line needs the date to split by.')
    let filter: OwnReport['filter']
    if (row.filter !== undefined) {
      const match = record(row.filter) ? filterMatches.find(value => value === (row.filter as Record<string, unknown>).match) : undefined
      const value = record(row.filter) ? plain(row.filter.value, 200) : undefined
      if (!match || !value) return fail('Enter the text to filter by.')
      filter = { field: one((row.filter as Record<string, unknown>).field), match, value }
    }
    return { id, name, chart, dimension, metrics, ...(filter ? { filter } : {}), ...(days ? { days } : {}) }
  })
  return new Set(rows.map(row => row.id)).size === rows.length ? rows : fail(bad)
}

export function parseBoard(input: unknown): Pick<BoardSettings, 'days' | 'ga4' | 'posthog' | 'bigquery' | 'warehouse' | 'place'> {
  const bad = 'Choose the cards and period of this dashboard.'
  if (!record(input) || !only(input, ['days', 'ga4', 'posthog', 'bigquery', 'warehouse', 'place'])) return fail(bad)
  const days = boardDays.find(value => value === input.days) ?? fail(bad)
  const list = (value: unknown): CardId[] => Array.isArray(value) && new Set(value).size === value.length &&
    value.every(id => cardIds.includes(id)) ? value as CardId[] : fail(bad)
  return { days, ga4: list(input.ga4), posthog: list(input.posthog),
    // Settings from before BigQuery was a source have no list for it.
    bigquery: input.bigquery === undefined ? [...cardIds] : list(input.bigquery), ...(input.warehouse === undefined ? {} : { warehouse: parseWarehouse(input.warehouse) }), ...(input.place === undefined ? {} : { place: parsePlace(input.place) }) }
}

export function parseSaved(input: unknown): BoardSettings {
  if (!record(input)) return fail('Invalid dashboard settings.')
  const { online, questions, reports, proof, ...rest } = input
  if (proof !== undefined && (typeof proof !== 'string' || !/^[\w-]{1,128}$/.test(proof))) return fail('Invalid dashboard settings.')
  const settings: BoardSettings = { ...parseBoard(rest), ...(questions === undefined ? {} : { questions: parseQuestions(questions) }), ...(reports === undefined ? {} : { reports: parseReports(reports) }), ...(proof ? { proof } : {}) }
  if (online === undefined) return settings
  if (!record(online) || !Number.isSafeInteger(online.id) || !record(online.charts) ||
    !Object.entries(online.charts).every(([id, chart]) => cardIds.includes(id as CardId) && Number.isSafeInteger(chart))) return fail('Invalid dashboard settings.')
  return { ...settings, online: { ...parsePlace({ region: online.region, project: online.project }), id: online.id as number, charts: online.charts as OnlineBoard['charts'] } }
}

export const sameplace = (a?: PosthogPlace, b?: PosthogPlace) => !!a && !!b && a.region === b.region && a.project === b.project
export const posthogSite = (region: PosthogRegion) => 'https://' + region + '.posthog.com'

/** A quiet day has no row in either source. Draw it as zero instead of joining its neighbours. */
export function everyDay(rows: Card['rows']): Card['rows'] {
  if (rows.length < 2) return rows
  const known = new Map(rows.map(row => [row.label, row]))
  const out: Card['rows'] = []
  const end = Date.parse(rows[rows.length - 1].label)
  for (let day = Date.parse(rows[0].label); day <= end && out.length < 100; day += 86_400_000) {
    const label = new Date(day).toISOString().slice(0, 10)
    out.push(known.get(label) ?? { label, values: rows[0].values.map(() => 0) })
  }
  return out
}

/** Change against the days before, in percent. Nothing to compare with gives nothing. */
export const change = ({ value, before }: Total) => before > 0 ? Math.round((value - before) / before * 100) : undefined

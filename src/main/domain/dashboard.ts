// One dashboard for a product, filled from Google Analytics 4 or PostHog. Both sources answer the same questions, so
// they share the cards. Numbers are read when the owner asks and stay in the window; only the settings are saved.
import { posthogRegions, type PosthogRegion } from './analytics'
import type { Ga4Binding } from './ga4'

export const sources = ['ga4', 'posthog'] as const
export type Source = typeof sources[number]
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
export interface Board {
  source: Source
  target: string
  days: BoardDays
  at: number
  timeZone?: string
  totals: Total[]
  cards: Card[]
  notes: BoardNote[]
}

/** The dashboard Planaria made in the owner's PostHog project, and which chart each card became. */
export interface OnlineBoard { region: PosthogRegion; project: string; id: number; charts: Partial<Record<CardId, number>> }
export interface PosthogPlace { region: PosthogRegion; project: string }
export interface BoardSettings {
  days: BoardDays
  ga4: CardId[]
  posthog: CardId[]
  place?: PosthogPlace
  online?: OnlineBoard
}
export const defaultBoard: BoardSettings = { days: 28, ga4: [...cardIds], posthog: [...cardIds] }

export interface BoardView {
  settings: BoardSettings
  binding?: Ga4Binding
  /** A PostHog personal key is saved in this profile. The key itself never reaches the window. */
  key: boolean
  /** The PostHog project named elsewhere for this product, to fill in the form. */
  suggested?: Partial<PosthogPlace>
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

export function parseBoard(input: unknown): Pick<BoardSettings, 'days' | 'ga4' | 'posthog' | 'place'> {
  const bad = 'Choose the cards and period of this dashboard.'
  if (!record(input) || !only(input, ['days', 'ga4', 'posthog', 'place'])) return fail(bad)
  const days = boardDays.find(value => value === input.days) ?? fail(bad)
  const list = (value: unknown): CardId[] => Array.isArray(value) && new Set(value).size === value.length &&
    value.every(id => cardIds.includes(id)) ? value as CardId[] : fail(bad)
  return { days, ga4: list(input.ga4), posthog: list(input.posthog), ...(input.place === undefined ? {} : { place: parsePlace(input.place) }) }
}

export function parseSaved(input: unknown): BoardSettings {
  if (!record(input)) return fail('Invalid dashboard settings.')
  const { online, ...rest } = input
  const settings: BoardSettings = parseBoard(rest)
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

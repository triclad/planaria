// Reads numbers from, and builds one dashboard in, the owner's PostHog project. Shapes were taken from PostHog's published
// OpenAPI schema (https://us.posthog.com/api/schema/) and query schema on 2026-12-25.
import { cardIds, posthogSite, type Board, type BoardDays, type Card, type CardId, type OnlineBoard, type PosthogPlace, type Total } from '../domain/dashboard'
import { ReleaseError, requireRelease } from '../release/manifest'
import { boundedJson, type Fields } from './bounded-json'

type Request = (url: string, init: RequestInit) => Promise<Response>
export interface PosthogAccess extends PosthogPlace { key: string; fetch: Request }

const unexpected = 'Unexpected PostHog response. Try again.'
async function call({ region, project, key, fetch: request }: PosthogAccess, path: string, body?: Fields): Promise<Fields | undefined> {
  let response: Response
  try {
    response = await request(posthogSite(region) + '/api/projects/' + project + '/' + path, {
      method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body), credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000)
    })
  } catch { throw new ReleaseError('PostHog request failed or timed out. Check connectivity and try again.') }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if (response.status === 404) return undefined
    if (response.status === 401) throw new ReleaseError('PostHog did not accept the personal key. Create a new one and save it here.')
    if (response.status === 403) throw new ReleaseError('The PostHog key lacks a permission or cannot open this project. Check its scopes and the project ID.')
    if (response.status === 429) throw new ReleaseError('PostHog is limiting requests. Wait a minute and try again.')
    if (response.status >= 500) throw new ReleaseError('PostHog is unavailable. Try again later.')
    throw new ReleaseError('PostHog rejected the request. Check the region and project ID.')
  }
  try { return await boundedJson(response) } catch { throw new ReleaseError(unexpected) }
}

// Full days only, in the project's own time zone, the same as the GA4 cards.
const from = (days: number) => 'toStartOfDay(now()) - INTERVAL ' + days + ' DAY'
const period = (days: number) => 'timestamp >= ' + from(days) + ' AND timestamp < toStartOfDay(now())'
const top = 10
const view = "event = '$pageview'"
const listing = (label: string, days: number, metrics: string, where = '') => 'SELECT ' + label + ' AS label, ' + metrics + ' FROM events WHERE ' + period(days) + where +
  ' GROUP BY label ORDER BY 2 DESC, label LIMIT ' + (top + 1)

const queries: Record<CardId, { metrics: string[]; sql(days: BoardDays): string }> = {
  trend: { metrics: ['visitors', 'pageviews'], sql: days => 'SELECT toString(toDate(timestamp)) AS label, uniq(person_id), countIf(' + view + ') FROM events WHERE ' + period(days) + ' GROUP BY label ORDER BY label LIMIT 100' },
  channels: { metrics: ['visitors', 'pageviews'], sql: days => listing('properties.$referring_domain', days, 'uniq(person_id), count()', ' AND ' + view) },
  pages: { metrics: ['pageviews', 'visitors'], sql: days => listing('properties.$pathname', days, 'count(), uniq(person_id)', ' AND ' + view) },
  events: { metrics: ['events', 'visitors'], sql: days => listing('event', days, 'count(), uniq(person_id)') },
  devices: { metrics: ['visitors', 'pageviews'], sql: days => listing('properties.$device_type', days, 'uniq(person_id), count()', ' AND ' + view) },
  countries: { metrics: ['visitors', 'pageviews'], sql: days => listing('properties.$geoip_country_name', days, 'uniq(person_id), count()', ' AND ' + view) }
}
const totalMetrics = ['visitors', 'sessions', 'pageviews', 'events']
const totalsSql = (days: BoardDays) => {
  const now = 'timestamp >= ' + from(days), before = 'timestamp < ' + from(days)
  return 'SELECT ' + [now, before].flatMap(when => ['uniqIf(person_id, ' + when + ')', 'uniqIf(properties.$session_id, ' + when + ')',
    'countIf(' + view + ' AND ' + when + ')', 'countIf(' + when + ')']).join(', ') + ' FROM events WHERE ' + period(days * 2)
}

async function rows(access: PosthogAccess, name: string, query: string, width: number): Promise<unknown[][]> {
  const data = await call(access, 'query/', { query: { kind: 'HogQLQuery', query }, name: 'Planaria · ' + name })
  requireRelease(data, 'PostHog project not found. Check the region and project ID.')
  const { results } = data
  requireRelease(Array.isArray(results) && results.length <= 100 && results.every(row => Array.isArray(row) && row.length === width), unexpected)
  return results as unknown[][]
}
function count(value: unknown) {
  requireRelease(typeof value === 'number' && Number.isFinite(value) && value >= 0, unexpected)
  return value
}
export const plainLabel = (value: unknown) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200) : ''

export async function readPosthog(access: PosthogAccess, days: BoardDays, wanted: CardId[]): Promise<Board> {
  const [sums] = await rows(access, 'totals', totalsSql(days), totalMetrics.length * 2)
  requireRelease(sums, unexpected)
  const totals: Total[] = totalMetrics.map((metric, i) => ({ metric, value: count(sums[i]), before: count(sums[i + totalMetrics.length]) }))
  const cards: Card[] = []
  // One at a time: PostHog runs at most three queries of a project together.
  for (const id of wanted) {
    const { metrics, sql } = queries[id]
    const found = (await rows(access, id, sql(days), metrics.length + 1)).map(([label, ...values]) => ({ label: plainLabel(label), values: values.map(count) }))
    cards.push({ id, metrics, rows: id === 'trend' ? found : found.slice(0, top), more: id !== 'trend' && found.length > top })
  }
  return { source: 'posthog', target: access.project, days, at: Date.now(), totals, cards, notes: [] }
}

// ── The dashboard inside PostHog ─────────────────────────────────────────────────────────────────────────────
const visits = (math: 'dau' | 'total') => ({ kind: 'EventsNode', event: '$pageview', name: '$pageview', math })
function chart(id: CardId, days: BoardDays): Fields {
  const split = (breakdown: string, series: Fields, type = 'event') => ({ series: [series],
    breakdownFilter: { breakdown_type: type, breakdown, breakdown_limit: top }, trendsFilter: { display: 'ActionsBarValue' } })
  const parts: Record<CardId, Fields> = {
    trend: { series: [visits('dau'), visits('total')], trendsFilter: { display: 'ActionsLineGraph', showLegend: true } },
    channels: split('$referring_domain', visits('dau')),
    pages: split('$pathname', visits('total')),
    events: split('event', { kind: 'EventsNode', event: null, name: 'All events', math: 'total' }, 'hogql'),
    devices: split('$device_type', visits('dau')),
    countries: split('$geoip_country_name', visits('dau'))
  }
  return { kind: 'InsightVizNode', source: { kind: 'TrendsQuery', interval: 'day', dateRange: { date_from: '-' + days + 'd' }, ...parts[id] } }
}

export interface OnlinePlan { name: string; days: BoardDays; cards: CardId[]; titles: Record<CardId, string>; known?: OnlineBoard; saved(board: OnlineBoard): void }
/**
 * Create the dashboard, or add the charts it does not have yet. Every created item is reported at once, so a run that
 * breaks off continues later instead of starting a second dashboard. Nothing is changed or deleted.
 */
export async function buildPosthog(access: PosthogAccess, { name, days, cards, titles, known, saved }: OnlinePlan): Promise<OnlineBoard> {
  const { region, project } = access
  const created = (data: Fields | undefined) => {
    requireRelease(data, 'PostHog project not found. Check the region and project ID.')
    requireRelease(Number.isSafeInteger(data.id) && (data.id as number) > 0, unexpected)
    return data.id as number
  }
  const read = async (id: number) => {
    const data = await call(access, 'dashboards/' + id + '/')
    if (!data || data.deleted === true) return undefined
    const tiles = Array.isArray(data.tiles) ? data.tiles as Fields[] : []
    return new Set(tiles.flatMap(tile => {
      const insight = tile?.insight as Fields | null | undefined
      return insight && tile.deleted !== true && typeof insight.id === 'number' ? [insight.id] : []
    }))
  }
  let board: OnlineBoard | undefined
  const shown = known && known.region === region && known.project === project ? await read(known.id) : undefined
  if (known && shown) board = { ...known, charts: Object.fromEntries(Object.entries(known.charts).filter(([, id]) => shown.has(id!))) }
  if (!board) {
    board = { region, project, id: created(await call(access, 'dashboards/', { name, description: 'Created by Planaria.' })), charts: {} }
    saved(board)
  }
  for (const id of cardIds.filter(id => cards.includes(id) && board!.charts[id] === undefined)) {
    const made = created(await call(access, 'insights/', { name: titles[id], query: chart(id, days), dashboards: [board.id], saved: true }))
    board = { ...board, charts: { ...board.charts, [id]: made } }
    saved(board)
  }
  // PostHog calls the field that places a chart on a dashboard deprecated, so look instead of trusting the answer.
  const now = await read(board.id)
  requireRelease(now && cards.every(id => now.has(board!.charts[id]!)), 'The dashboard was created, but PostHog does not show every chart on it. Open it to check.')
  return board
}

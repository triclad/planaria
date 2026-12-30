// Reads the export of Google Analytics, and the owner's own questions, from their BigQuery. Every query is first tried
// without running: BigQuery then says for free whether it only reads and how much, and the real one may not read more.
import type { NativeIdentity } from '../domain/accounts'
import { parseWarehouse, type Answer, type Board, type BoardDays, type Card, type CardId, type Question, type Warehouse } from '../domain/dashboard'
import { dayAfter } from '../domain/loop'
import { ReleaseError, requireRelease } from '../release/manifest'
import { boundedJson, object, type Fields } from './bounded-json'
import { plainLabel } from './posthog'

type Request = (url: string, init: RequestInit) => Promise<Response>
export interface BigqueryAccess extends Warehouse { token: string; fetch: Request; identity?: NativeIdentity }
const api = 'https://bigquery.googleapis.com/bigquery/v2/projects/'
const unexpected = 'Unexpected BigQuery response. Try again.'
const top = 10

async function call({ token, identity, fetch: request }: BigqueryAccess, path: string, body?: Fields): Promise<Fields> {
  let response: Response
  try {
    response = await request(api + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(90_000),
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(identity?.quotaProject ? { 'x-goog-user-project': identity.quotaProject } : {}) } })
  } catch { throw new ReleaseError('Google request failed or timed out. Check connectivity and try again.') }
  if (!response.ok) {
    // Only the reason word is used. The message can quote the owner's data.
    const reason = await boundedJson(response).then(data => { const errors = object(data.error) && Array.isArray(data.error.errors) ? data.error.errors as Fields[] : []; return errors[0]?.reason }, () => undefined)
    if (reason === 'bytesBilledLimitExceeded') throw new ReleaseError('BigQuery would read more than was approved, so it stopped. Nothing was charged. Try again.')
    if (response.status === 401) throw new ReleaseError('Google authorization expired. Reauthorize this profile.')
    if (response.status === 404) throw new ReleaseError('BigQuery found no such project, dataset or table. Check the names.')
    if (response.status === 400) throw new ReleaseError('BigQuery rejected the query. Check its fields and tables in the BigQuery console.')
    if (response.status === 429 || reason === 'quotaExceeded' || reason === 'rateLimitExceeded') throw new ReleaseError('Google quota exceeded. Try again later.')
    if (response.status === 403) throw new ReleaseError('This Google account needs the BigQuery Job User role on the project and the Data Viewer role on the dataset.')
    throw new ReleaseError('Google service unavailable. Try again later.')
  }
  try { return await boundedJson(response) } catch { throw new ReleaseError(unexpected) }
}

const bytes = (value: unknown) => {
  requireRelease(typeof value === 'string' && /^\d{1,18}$/.test(value), unexpected)
  return Number(value)
}
/** A query that BigQuery has looked at and found to be a single SELECT. */
export interface Prepared { sql: string; location?: string; bytes: number; limit: number }
async function prepare(access: BigqueryAccess, sql: string, tables: number, location?: string): Promise<Prepared> {
  const tried = await call(access, access.project + '/queries', { query: sql, useLegacySql: false, dryRun: true, ...(location ? { location } : {}) })
  requireRelease(tried.statementType === 'SELECT', 'Only a single SELECT statement can run here. Nothing was run.')
  const estimate = bytes(tried.totalBytesProcessed)
  // Google bills at least 10 MB for every table that a query touches.
  return { sql, bytes: estimate, limit: Math.ceil(estimate * 1.1) + Math.max(1, tables) * 10 * 1024 ** 2, location: typeof tried.location === 'string' ? tried.location : location }
}
async function run(access: BigqueryAccess, { sql, location, limit }: Prepared, maxResults: number) {
  let data = await call(access, access.project + '/queries', { query: sql, useLegacySql: false, maximumBytesBilled: String(limit), maxResults, timeoutMs: 50_000, ...(location ? { location } : {}) })
  const job = object(data.jobReference) ? data.jobReference.jobId : undefined
  for (let i = 0; data.jobComplete !== true && i < 2; i++) {
    requireRelease(typeof job === 'string' && /^[\w-]{1,200}$/.test(job), unexpected)
    data = await call(access, access.project + '/queries/' + job + '?maxResults=' + maxResults + '&timeoutMs=50000' + (location ? '&location=' + encodeURIComponent(location) : ''))
  }
  requireRelease(data.jobComplete === true, 'BigQuery needs too long for this query. Choose fewer days.')
  const fields = object(data.schema) && Array.isArray(data.schema.fields) ? data.schema.fields as Fields[] : []
  const rows = data.rows ?? []
  requireRelease(fields.length && Array.isArray(rows) && rows.every(row => Array.isArray(row?.f) && row.f.length === fields.length), unexpected)
  return { fields, rows: (rows as { f: Fields[] }[]).map(row => row.f.map(cell => cell?.v)), more: Number(data.totalRows) > rows.length, scanned: data.totalBytesProcessed === undefined ? 0 : bytes(data.totalBytesProcessed) }
}

/** The newest finished day. An export arrives hours after the day ends, so it is looked up instead of assumed. */
async function newest(access: BigqueryAccess): Promise<string> {
  let page = '', last = ''
  for (let i = 0; i < 10; i++) {
    const data = await call(access, access.project + '/datasets/' + access.dataset + '/tables?maxResults=1000&fields=nextPageToken,tables(tableReference(tableId))' + (page && '&pageToken=' + encodeURIComponent(page)))
    for (const row of Array.isArray(data.tables) ? data.tables as Fields[] : []) {
      const day = /^events_(\d{8})$/.exec(String(object(row?.tableReference) ? row.tableReference.tableId : ''))?.[1]
      if (day && day > last) last = day
    }
    if (typeof data.nextPageToken !== 'string' || !data.nextPageToken) break
    page = data.nextPageToken
  }
  requireRelease(last, 'This dataset has no daily export yet. The first one arrives within a day after linking BigQuery in Google Analytics.')
  return last.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
}

const columns: Record<CardId, string> = { trend: 'day', channels: 'channel', pages: 'page', events: 'event', devices: 'device', countries: 'country' }
const metrics: Record<CardId, [string, string]> = { trend: ['visitors', 'pageviews'], channels: ['visitors', 'sessions'], pages: ['pageviews', 'visitors'], events: ['events', 'visitors'],
  devices: ['visitors', 'sessions'], countries: ['visitors', 'sessions'] }
const order = ['visitors', 'sessions', 'pageviews', 'events']
/** All cards in one pass over the tables, because BigQuery bills for what it reads. */
export function boardSql({ project, dataset }: Warehouse, days: BoardDays, wanted: CardId[], until: string): string {
  const flat = (day: string) => day.replaceAll('-', '')
  const viewed = "event_name IN ('page_view', 'screen_view')"
  const sets = ['(now)', ...wanted.map(id => '(now, ' + columns[id] + ')')]
  const kind = 'CASE ' + wanted.map(id => 'WHEN GROUPING(' + columns[id] + ") = 0 THEN '" + id + "'").join(' ') + " ELSE 'total' END"
  const label = 'CASE ' + wanted.map(id => 'WHEN GROUPING(' + columns[id] + ') = 0 THEN ' + columns[id]).join(' ') + " ELSE '' END"
  const part = (key: string) => "MAX(IF(key = '" + key + "', value.string_value, NULL))"
  const used = (id: CardId, sql: string) => wanted.includes(id) ? sql : 'CAST(NULL AS STRING)'
  return `WITH visits AS (
  SELECT event_date >= '${flat(dayAfter(until, 1 - days))}' AS now, event_date AS day, event_name AS event, user_pseudo_id AS person, ${viewed} AS viewed,
    CONCAT(user_pseudo_id, '.', (SELECT CAST(MAX(value.int_value) AS STRING) FROM UNNEST(event_params) WHERE key = 'ga_session_id')) AS session,
    ${used('channels', 'session_traffic_source_last_click.cross_channel_campaign.default_channel_group')} AS channel,
    ${used('pages', 'IF(' + viewed + ', (SELECT COALESCE(' + "REGEXP_EXTRACT(" + part('page_location') + ", r'^https?://[^/?#]+([^?#]*)'), " + part('firebase_screen') + ', ' + part('firebase_screen_class') + ') FROM UNNEST(event_params)), NULL)')} AS page,
    ${used('devices', 'device.category')} AS device, ${used('countries', 'geo.country')} AS country
  FROM \`${project}.${dataset}.events_*\`
  WHERE _TABLE_SUFFIX BETWEEN '${flat(dayAfter(until, 1 - days * 2))}' AND '${flat(until)}'
), counted AS (
  SELECT ${wanted.length ? kind : "'total'"} AS card, now, ${wanted.length ? label : "''"} AS label,
    COUNT(DISTINCT person) AS visitors, COUNT(DISTINCT session) AS sessions, COUNTIF(viewed) AS pageviews, COUNT(*) AS events
  FROM visits GROUP BY GROUPING SETS (${sets.join(', ')})
)
SELECT card, now, label, visitors, sessions, pageviews, events FROM counted
WHERE card = 'total' OR (now AND (card != 'pages' OR pageviews > 0))
QUALIFY card IN ('total', 'trend') OR ROW_NUMBER() OVER (PARTITION BY card, now ORDER BY CASE card WHEN 'pages' THEN pageviews WHEN 'events' THEN events ELSE visitors END DESC, label) <= ${top + 1}
ORDER BY card, now, label`
}

export interface BoardPlan extends Prepared { until: string }
export async function prepareBoard(access: BigqueryAccess, days: BoardDays, wanted: CardId[]): Promise<BoardPlan> {
  parseWarehouse({ project: access.project, dataset: access.dataset })
  const until = await newest(access)
  return { until, ...await prepare(access, boardSql(access, days, wanted, until), days * 2) }
}
const count = (value: unknown) => {
  requireRelease(typeof value === 'string' && /^\d{1,15}$/.test(value), unexpected)
  return Number(value)
}
export async function readBigquery(access: BigqueryAccess, plan: BoardPlan, days: BoardDays, wanted: CardId[]): Promise<Board> {
  const { rows, scanned } = await run(access, plan, 500)
  const read = rows.map(([card, now, label, ...values]) => ({ card, now: now === 'true', label: plainLabel(label), values: values.map(count) }))
  const total = (now: boolean) => read.find(row => row.card === 'total' && row.now === now)?.values ?? order.map(() => 0)
  const [after, before] = [total(true), total(false)]
  return { source: 'bigquery', target: access.project + '.' + access.dataset, days, at: Date.now(), until: plan.until, scanned, notes: [],
    totals: order.map((metric, i) => ({ metric, value: after[i], before: before[i] })),
    cards: wanted.map((id): Card => {
      const at = metrics[id].map(metric => order.indexOf(metric)), trend = id === 'trend'
      const own = read.filter(row => row.card === id).map(row => ({ label: trend ? row.label.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : row.label, values: at.map(i => row.values[i]) }))
      if (!trend) own.sort((a, b) => b.values[0] - a.values[0])
      return { id, metrics: metrics[id], rows: trend ? own : own.slice(0, top), more: !trend && own.length > top }
    }) }
}

// ── The owner's own questions ───────────────────────────────────────────────────────────────────────────────
export const prepareQuestion = (access: BigqueryAccess, { sql }: Pick<Question, 'sql'>) => prepare(access, sql, 20)
const shown = 100
export async function askQuestion(access: BigqueryAccess, { id, name }: Question, plan: Prepared): Promise<Answer> {
  const { fields, rows, more, scanned } = await run(access, plan, shown)
  const flat = fields.slice(0, 12)
  const numbers = flat.map(field => ['INTEGER', 'INT64', 'FLOAT', 'FLOAT64', 'NUMERIC', 'BIGNUMERIC'].includes(String(field?.type)) && field.mode !== 'REPEATED')
  return { id, name, at: Date.now(), more, scanned, columns: flat.map((field, i) => ({ name: plainLabel(field?.name), number: numbers[i] })),
    rows: rows.map(row => flat.map((_, i) => row[i] === null || row[i] === undefined ? null : numbers[i] && Number.isFinite(Number(row[i])) ? Number(row[i]) : plainLabel(typeof row[i] === 'string' ? row[i] : JSON.stringify(row[i])))) }
}

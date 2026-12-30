import { expect, it, vi } from 'vitest'
import { cardIds, defaultBoard, parseBoard, parseQuestion, parseSaved, parseWarehouse } from '../src/main/domain/dashboard'
import { askQuestion, boardSql, prepareBoard, prepareQuestion, readBigquery, type BigqueryAccess } from '../src/main/integrations/bigquery'
import { bigqueryToken, readGa4Live } from '../src/main/integrations/ga4'
import { readPosthogLive } from '../src/main/integrations/posthog'
import { join, resolve } from 'node:path'

type Body = Record<string, any>
const cell = (row: unknown[]) => ({ f: row.map(v => ({ v })) })
function warehouse({ type = 'SELECT', bytes = '50000000', rows = [] as unknown[][], fields = 7, status = 200, reason = '', tables = ['events_20260109', 'events_20260110', 'events_intraday_20260111', 'other'], late = 0 } = {}) {
  const calls: { url: string; body?: Body; init: RequestInit }[] = []
  let waiting = late
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body: Body | undefined = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, body, init })
    if (url.includes('/tables?')) return Response.json({ tables: tables.map(tableId => ({ tableReference: { tableId } })) })
    if (body?.dryRun) return Response.json({ statementType: type, totalBytesProcessed: bytes, location: 'EU' })
    if (status !== 200) return Response.json({ error: { errors: [{ reason }], message: 'secret row' } }, { status })
    if (waiting-- > 0) return Response.json({ jobComplete: false, jobReference: { jobId: 'job_1' } })
    return Response.json({ jobComplete: true, totalRows: String(rows.length), totalBytesProcessed: bytes, rows: rows.map(cell), schema: { fields: Array.from({ length: fields }, (_, i) => ({ name: 'c' + i, type: i ? 'INTEGER' : 'STRING' })) } })
  })
  return { calls, access: { project: 'sample-project', dataset: 'analytics_123', token: 'fictional', fetch } satisfies BigqueryAccess }
}

it('keeps settings from before BigQuery and accepts only plain names', () => {
  const old = { days: 7, ga4: ['trend'], posthog: [] }
  expect(parseBoard(old)).toEqual({ ...old, bigquery: cardIds })
  expect(parseSaved({ ...old, bigquery: ['trend'], warehouse: { project: 'sample-project', dataset: 'analytics_1' }, questions: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Revenue', sql: 'SELECT 1' }] })).toMatchObject({ bigquery: ['trend'], questions: [{ name: 'Revenue' }] })
  expect(parseBoard(defaultBoard)).toEqual(defaultBoard)
  for (const bad of [{ project: 'x`; DROP', dataset: 'analytics_1' }, { project: 'sample-project', dataset: 'users' }, { project: 'sample-project', dataset: 'analytics_1.events' }, null]) expect(() => parseWarehouse(bad)).toThrow()
  expect(() => parseQuestion({ name: 'x', sql: '' })).toThrow()
  expect(() => parseQuestion({ name: 'x', sql: 'a'.repeat(6001) })).toThrow()
})
it('tries the query first, then lets the real one read no more than that', async () => {
  const rows = [['total', 'true', '', '20', '30', '40', '90'], ['total', 'false', '', '10', '12', '14', '50'], ['trend', 'true', '20260110', '5', '6', '7', '9'],
    ['pages', 'true', '/a', '3', '3', '4', '9'], ['pages', 'true', '/b', '2', '3', '9', '9']]
  const { access, calls } = warehouse({ rows, late: 1 })
  const plan = await prepareBoard(access, 7, ['trend', 'pages'])
  expect(plan).toMatchObject({ until: '2026-01-10', bytes: 50_000_000, location: 'EU' })
  expect(calls.every(row => !row.body || row.body.dryRun)).toBe(true)
  const board = await readBigquery(access, plan, 7, ['trend', 'pages'])
  const real = calls.find(row => row.body && !row.body.dryRun)!
  expect(real.body).toMatchObject({ query: plan.sql, maximumBytesBilled: String(plan.limit), location: 'EU', useLegacySql: false })
  expect(plan.limit).toBeGreaterThanOrEqual(14 * 10 * 1024 ** 2)
  expect(calls.at(-1)!.url).toContain('/queries/job_1?')
  expect(board).toMatchObject({ source: 'bigquery', until: '2026-01-10', scanned: 50_000_000, totals: [{ metric: 'visitors', value: 20, before: 10 }, { value: 30 }, { value: 40, before: 14 }, { value: 90 }] })
  expect(board.cards[0].rows).toEqual([{ label: '2026-01-10', values: [5, 7] }])
  expect(board.cards[1].rows.map(row => row.label)).toEqual(['/b', '/a'])
})
it('runs nothing that is not one SELECT, and never repeats what BigQuery said about the data', async () => {
  for (const type of ['DELETE', 'SCRIPT', 'CREATE_TABLE_AS_SELECT', '']) {
    const { access, calls } = warehouse({ type })
    await expect(prepareQuestion(access, { sql: 'whatever' })).rejects.toThrow('Only a single SELECT')
    expect(calls).toHaveLength(1)
  }
  for (const [status, reason, text] of [[400, 'bytesBilledLimitExceeded', 'more than was approved'], [400, 'invalidQuery', 'rejected the query'], [403, 'accessDenied', 'Job User'], [404, 'notFound', 'no such project'], [403, 'quotaExceeded', 'quota'], [401, '', 'authorization'], [500, '', 'unavailable']] as const) {
    const { access } = warehouse({ status, reason }), plan = await prepareQuestion(access, { sql: 'SELECT 1' })
    const error = await askQuestion(access, { id: 'q', name: 'x', sql: 'SELECT 1' }, plan).catch(error => error as Error)
    expect((error as Error).message, reason).toContain(text)
    expect((error as Error).message).not.toContain('secret row')
  }
  await expect(prepareBoard(warehouse({ tables: ['events_intraday_20260111'] }).access, 7, [])).rejects.toThrow('no daily export')
})
it('shows the answer to an own question as numbers and plain text', async () => {
  const { access } = warehouse({ rows: [['Garden', '12.5'], [null, null]], fields: 2 })
  const answer = await askQuestion(access, { id: 'q', name: 'Revenue', sql: 'SELECT 1' }, await prepareQuestion(access, { sql: 'SELECT 1' }))
  expect(answer).toMatchObject({ name: 'Revenue', columns: [{ number: false }, { number: true }], rows: [['Garden', 12.5], [null, null]], more: false })
})
it('reads each table once and both periods with it', () => {
  const sql = boardSql({ project: 'sample-project', dataset: 'analytics_123' }, 7, cardIds, '2026-01-14')
  expect(sql.match(/FROM `/g)).toHaveLength(1)
  expect(sql).toContain("BETWEEN '20260101' AND '20260114'")
  expect(sql).toContain("event_date >= '20260108'")
  const small = boardSql({ project: 'sample-project', dataset: 'analytics_123' }, 7, ['trend'], '2026-01-14')
  for (const column of ['geo.country', 'device.category', 'page_location']) expect(small).not.toContain(column)
})
it('reads the last minutes from both services and fills quiet minutes', async () => {
  const home = resolve('test-profile', 'home'), env = { HOME: home, CLOUDSDK_CONFIG: join(home, '.config', 'gcloud'), PATH: resolve('test-bin') }, account = 'owner@example.invalid'
  const gcloud = vi.fn(async (args: string[]) => args.includes('list') ? account : 'user-token')
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/userinfo')) return Response.json({ email: account, email_verified: true })
    expect(url).toContain('/properties/12345:runRealtimeReport')
    const body: Body = JSON.parse(String(init.body)), by = body.dimensions?.[0].name
    return Response.json({ dimensionHeaders: body.dimensions, metricHeaders: body.metrics, rowCount: 1, rows: [{ ...(by ? { dimensionValues: [{ value: by === 'minutesAgo' ? '02' : 'Home' }] } : {}), metricValues: [{ value: '4' }] }] })
  })
  const live = await readGa4Live(env, { propertyId: '12345', account }, { gcloud, fetch })
  expect(live).toMatchObject({ source: 'ga4', visitors: 4, lists: [{ id: 'pages', rows: [{ label: 'Home', value: 4 }] }, { id: 'events' }, { id: 'countries' }] })
  expect(live.minutes).toHaveLength(30)
  expect(live.minutes[27]).toBe(4)
  expect(live.minutes.reduce((sum, value) => sum + value, 0)).toBe(4)
  expect(await bigqueryToken(env, { account }, { gcloud, fetch } as never)).toBe('user-token')

  const asked: string[] = []
  const access = { region: 'eu' as const, project: '4100', key: 'phx_fictional', fetch: vi.fn(async (_url: string, init: RequestInit) => {
    const sql: string = JSON.parse(String(init.body)).query.query
    asked.push(sql)
    return Response.json({ results: sql.includes('UNION ALL') ? [['pages', '/', 3], ['events', '$pageview', 5], ['countries', null, 2]] : sql.includes('AS ago') ? [[0, 2], [29, 1], [30, 1]] : [[3]] })
  }) }
  const quick = await readPosthogLive(access)
  expect(quick).toMatchObject({ source: 'posthog', visitors: 3, lists: [{ rows: [{ label: '/', value: 3 }] }, {}, { rows: [{ label: '', value: 2 }] }] })
  expect([quick.minutes[0], quick.minutes[29]]).toEqual([1, 2])
  expect(asked.every(sql => sql.includes('INTERVAL 30 MINUTE'))).toBe(true)
})

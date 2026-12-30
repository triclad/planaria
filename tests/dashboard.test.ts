import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { cardIds, cards, change, defaultBoard, commonFields, describeReport, everyDay, matchNames, metricNames, parseBoard, parseChange, parseReports, parseSaved,
  type Board, type BoardSettings, type Ga4Change, type OnlineBoard, type OwnReport } from '../src/main/domain/dashboard'
import { dashboardMessages } from '../src/main/domain/locales/dashboard'
import { DashboardCenter, type DashboardHost } from '../src/main/integrations/dashboard'
import { applyGa4Setup, fieldsRefused, readerOutside, readGa4Board, readGa4Catalog, readGa4Live, readGa4Reports, readGa4Setup } from '../src/main/integrations/ga4'
import { buildPosthog, readPosthog } from '../src/main/integrations/posthog'
import type { ProfileRuntime } from '../src/main/terminals/profile-env'

const binding = { propertyId: '12345', account: 'owner@example.invalid' }
const home = resolve('test-profile', 'home')
const env = { HOME: home, CLOUDSDK_CONFIG: join(home, '.config', 'gcloud'), PATH: resolve('test-bin') }
const editScope = 'https://www.googleapis.com/auth/analytics.edit'
const keyEvent: Ga4Change = { kind: 'keyEvent', event: 'sign_up', counting: 'ONCE_PER_EVENT' }
const dimension: Ga4Change = { kind: 'dimension', parameter: 'plan_type', name: 'Plan type', scope: 'EVENT' }

const own: OwnReport = { id: '11111111-2222-4333-8444-555555555555', name: 'Plans', chart: 'bars', dimension: { id: 'customEvent:plan_type', name: 'Plan type' }, metrics: [{ id: 'totalRevenue', name: 'Total revenue' }, { id: 'engagementRate', name: 'Engagement rate' }],
  filter: { field: { id: 'country', name: 'Country' }, match: 'not', value: 'Japan' } }

describe('dashboard settings', () => {
  it('accepts only known cards, periods and places', () => {
    const own = { days: 7, ga4: ['pages', 'trend'], posthog: [], bigquery: [], place: { region: 'eu', project: '4100' } }
    expect(parseBoard(own)).toEqual(own)
    for (const bad of [null, {}, { ...own, days: 8 }, { ...own, ga4: ['trend', 'trend'] }, { ...own, ga4: ['constructor'] }, { ...own, key: 'x' },
      { ...own, place: { region: 'eu.evil.example', project: '1' } }, { ...own, place: { region: 'us', project: '1/../2' } }]) expect(() => parseBoard(bad)).toThrow()
    const online = { region: 'eu', project: '4100', id: 9, charts: { trend: 1 } }
    expect(parseSaved({ ...own, online })).toEqual({ ...own, online })
    expect(() => parseSaved({ ...own, online: { ...online, charts: { other: 1 } } })).toThrow()
  })
  it('keeps only complete reports of the owner', () => {
    expect(parseReports([own])).toEqual([own])
    const { id: _id, ...draft } = own
    expect(parseReports([draft], () => own.id)).toEqual([own])
    expect(parseSaved({ days: 7, ga4: [], posthog: [], reports: [own] }).reports).toEqual([own])
    for (const bad of [draft, { ...own, name: '' }, { ...own, metrics: [] }, { ...own, metrics: [own.metrics[0], own.metrics[0]] }, { ...own, metrics: Array.from({ length: 5 }, (_, i) => ({ id: 'a' + i, name: 'x' })) }, { ...own, days: 8 },
      { ...own, dimension: { id: 'a/../b', name: 'x' } }, { ...own, chart: 'line' }, { ...own, filter: { ...own.filter, value: ' ' } }, { ...own, sql: 'x' }]) expect(() => parseReports([bad])).toThrow()
    expect(() => parseReports([own, own])).toThrow()
    expect(() => parseReports(Array.from({ length: 11 }, () => own))).toThrow('old report')
  })
  it('refuses names Google reserves or cannot store', () => {
    expect(parseChange(keyEvent)).toEqual(keyEvent)
    expect(parseChange({ ...dimension, name: ' Plan type ' })).toEqual(dimension)
    for (const bad of [{ ...keyEvent, event: 'sign up' }, { ...keyEvent, event: 'google_x' }, { ...keyEvent, event: 'a'.repeat(41) }, { ...keyEvent, counting: 'TWICE' },
      { ...dimension, scope: 'ITEM' }, { ...dimension, scope: 'USER', parameter: 'a'.repeat(25) }, { ...dimension, name: '' }, { ...dimension, extra: 1 }]) expect(() => parseChange(bad)).toThrow()
  })
  it('fills quiet days with zero and compares only with real numbers', () => {
    expect(everyDay([{ label: '2026-02-27', values: [2, 3] }, { label: '2026-03-02', values: [1, 1] }]).map(row => [row.label, ...row.values]))
      .toEqual([['2026-02-27', 2, 3], ['2026-02-28', 0, 0], ['2026-03-01', 0, 0], ['2026-03-02', 1, 1]])
    expect(change({ metric: 'visitors', value: 3, before: 4 })).toBe(-25)
    expect(change({ metric: 'visitors', value: 3, before: 0 })).toBeUndefined()
  })
  it('names every card and number in both Chinese scripts', () => {
    for (const text of [...Object.values(cards).flatMap(card => [card.title, card.by]), ...Object.values(metricNames), ...Object.values(matchNames), ...[...commonFields.dimensions, ...commonFields.metrics].map(row => row.name)]) expect(dashboardMessages[text], text).toHaveLength(2)
  })
})

type Body = Record<string, any>
function google(start: { keyEvents?: Body[]; customDimensions?: Body[] } = {}) {
  const state = { keyEvents: start.keyEvents ?? [], customDimensions: start.customDimensions ?? [] }
  const posts: [string, Body][] = []
  const gcloud = vi.fn(async (args: string[], _env: NodeJS.ProcessEnv) => args.includes('list') ? binding.account : 'user-token')
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body: Body | undefined = init.body ? JSON.parse(String(init.body)) : undefined
    if (url.endsWith('/userinfo')) return Response.json({ email: binding.account, email_verified: true })
    if (url.endsWith(':generateAccessToken')) return Response.json({ accessToken: 'service-token' })
    if (url.endsWith(':batchRunReports')) return Response.json({ reports: body!.requests.map((request: Body) => {
      const names = request.metrics.map((metric: Body) => metric.name), by = request.dimensions?.[0].name
      return { dimensionHeaders: request.dimensions, metricHeaders: request.metrics, rowCount: by ? 40 : 1, metadata: { timeZone: 'Asia/Singapore', subjectToThresholding: by === 'country' },
        rows: [{ ...(by ? { dimensionValues: [{ value: by === 'date' ? '20260102' : 'Example' }] } : {}), metricValues: names.map((_: string, i: number) => ({ value: String(request.dateRanges[0].endDate === 'yesterday' ? 20 + i : 10) })) }] }
    }) })
    const kind = url.includes('/keyEvents') ? 'keyEvents' : 'customDimensions'
    if (body) { posts.push([kind, body]); state[kind].push(body); return Response.json(body) }
    return Response.json(state[kind].length ? { [kind]: state[kind] } : {})
  })
  return { gcloud, fetch, posts, state }
}

describe('GA4 dashboard', () => {
  it('reads totals on their own, at most five reports in a call, and never adds up visitors', async () => {
    const deps = google()
    const board = await readGa4Board(env, binding, 28, cardIds, deps)
    const batches = deps.fetch.mock.calls.filter(([url]) => url.endsWith(':batchRunReports')).map(([, init]) => JSON.parse(String(init.body)).requests)
    expect(batches.map(part => part.length)).toEqual([5, 3])
    expect(batches[0][0].dateRanges).toEqual([{ startDate: '28daysAgo', endDate: 'yesterday' }])
    expect(batches[0][1].dateRanges).toEqual([{ startDate: '56daysAgo', endDate: '29daysAgo' }])
    expect(batches[0][0].dimensions).toBeUndefined()
    expect(board.totals[0]).toEqual({ metric: 'activeUsers', value: 20, before: 10 })
    expect(board.cards.map(card => card.id)).toEqual(cardIds)
    expect(board.cards[0].rows[0].label).toBe('2026-01-02')
    expect(board).toMatchObject({ timeZone: 'Asia/Singapore', notes: ['thresholded'], target: '12345' })
    expect(deps.gcloud.mock.calls[1][0].join()).toContain('analytics.readonly')
  })

  it('shows zeros for a new site, for which Google leaves the headers out', async () => {
    const deps = google(), answer = deps.fetch.getMockImplementation()!
    let kind: string | undefined = 'analyticsData#runReport'
    deps.fetch.mockImplementation(async (url, init) => url.endsWith(':batchRunReports') ? Response.json({ reports: JSON.parse(String(init.body)).requests.map((request: Body) =>
      ({ ...(request.dimensions ? { dimensionHeaders: request.dimensions, metricHeaders: request.metrics } : {}), metadata: { timeZone: 'Etc/GMT-8' }, kind })) })
      : url.endsWith(':runRealtimeReport') ? Response.json({ ...(JSON.parse(String(init.body)).dimensions ? { dimensionHeaders: JSON.parse(String(init.body)).dimensions, metricHeaders: JSON.parse(String(init.body)).metrics } : {}), kind: 'analyticsData#runRealtimeReport' })
      : answer(url, init))
    const board = await readGa4Board(env, binding, 28, cardIds, deps)
    expect(board.totals.every(total => total.value === 0 && total.before === 0)).toBe(true)
    expect(board.cards.every(card => card.rows.length === 0)).toBe(true)
    expect((await readGa4Live(env, binding, deps)).visitors).toBe(0)
    kind = undefined
    await expect(readGa4Board(env, binding, 28, cardIds, deps)).rejects.toThrow('Unexpected Google response')
  })

  it('lists the fields of the property with custom ones, without what the account may not see', async () => {
    const deps = google(), answer = deps.fetch.getMockImplementation()!
    deps.fetch.mockImplementation(async (url, init) => url.endsWith('/properties/12345/metadata') ? Response.json({
      dimensions: [{ apiName: 'country', uiName: 'Country', category: 'Geography' }, { apiName: 'customEvent:plan_type', uiName: 'Plan type', category: 'Custom', customDefinition: true }, { apiName: 'bad/name', uiName: 'x' }],
      metrics: [{ apiName: 'sessions', uiName: 'Sessions', category: 'Session' }, { apiName: 'advertiserAdCost', uiName: 'Cost', blockedReasons: ['NO_COST_METRICS'] }] }) : answer(url, init))
    expect(await readGa4Catalog(env, binding, deps)).toEqual({ propertyId: '12345', dimensions: [{ id: 'country', name: 'Country', group: 'Geography' }, { id: 'customEvent:plan_type', name: 'Plan type', group: 'Custom', custom: true }],
      metrics: [{ id: 'sessions', name: 'Sessions', group: 'Session' }] })
    expect(deps.fetch.mock.calls.at(-1)![1].method).toBe('GET')
  })

  it('asks for each own report alone, so that one Google refuses leaves the others', async () => {
    const deps = google(), answer = deps.fetch.getMockImplementation()!
    deps.fetch.mockImplementation(async (url, init) => {
      if (!url.endsWith(':runReport')) return answer(url, init)
      const body: Body = JSON.parse(String(init.body)), by = body.dimensions[0].name
      if (by === 'itemName') return new Response('detail', { status: 400 })
      return Response.json({ rowCount: 60, metadata: { currencyCode: 'SGD', timeZone: 'Asia/Singapore' }, dimensionHeaders: body.dimensions, metricHeaders: body.metrics.map((row: Body) => ({ ...row, type: row.name === 'totalRevenue' ? 'TYPE_CURRENCY' : 'TYPE_FLOAT' })),
        rows: [{ dimensionValues: [{ value: by === 'date' ? '20260102' : 'pro' }], metricValues: body.metrics.map((row: Body) => ({ value: row.name === 'totalRevenue' ? '-4.5' : '0.61' })) }] })
    })
    const line: OwnReport = { id: own.id.replace('1', '2'), name: 'Line', chart: 'line', dimension: { id: 'date', name: 'Date' }, metrics: [own.metrics[0]], days: 7 }
    const [first, second, third] = await readGa4Reports(env, binding, [own, line, { ...own, id: own.id.replace('1', '3'), dimension: { id: 'itemName', name: 'Item' } }], 28, deps)
    expect(first).toMatchObject({ days: 28, currency: 'SGD', kinds: ['money', 'percent'], more: true, rows: [{ label: 'pro', values: [-4.5, .61] }] })
    expect(second).toMatchObject({ days: 7, rows: [{ label: '2026-01-02', values: [-4.5] }] })
    expect(third).toMatchObject({ rows: [], error: fieldsRefused })
    const bodies = deps.fetch.mock.calls.filter(([url]) => url.endsWith(':runReport')).map(([, init]) => JSON.parse(String(init.body)))
    expect(bodies[0].dimensionFilter).toEqual({ notExpression: { filter: { fieldName: 'country', stringFilter: { matchType: 'EXACT', value: 'Japan', caseSensitive: false } } } })
    expect(bodies[0].orderBys[0]).toEqual({ metric: { metricName: 'totalRevenue' }, desc: true })
    expect(bodies[1].dateRanges).toEqual([{ startDate: '7daysAgo', endDate: 'yesterday' }])
    expect(bodies[1].orderBys).toEqual([{ dimension: { dimensionName: 'date' } }])
  })

  it('says when Google Analytics has not let the reading address in', async () => {
    const deps = google(), reader = { ...binding, serviceAccount: 'reader@fictional-ops.iam.gserviceaccount.com' }, answer = deps.fetch.getMockImplementation()!
    deps.fetch.mockImplementation(async (url, init) => url.includes('analyticsdata') ? Response.json({ error: { code: 403, status: 'PERMISSION_DENIED' } }, { status: 403 }) : answer(url, init))
    await expect(readGa4Board(env, reader, 28, cardIds, deps)).rejects.toThrow(readerOutside)
    await expect(readGa4Board(env, binding, 28, cardIds, deps)).rejects.toThrow('Check the Analytics Data API')
  })

  it('adds only what is missing with the edit scope, then reads it back', async () => {
    const deps = google({ keyEvents: [{ eventName: 'sign_up', countingMethod: 'ONCE_PER_SESSION' }] })
    const setup = await applyGa4Setup(env, binding, [keyEvent, dimension], deps)
    expect(deps.posts).toEqual([['customDimensions', { parameterName: 'plan_type', displayName: 'Plan type', scope: 'EVENT' }]])
    expect(setup.keyEvents).toEqual([{ event: 'sign_up', counting: 'ONCE_PER_SESSION' }])
    expect(setup.dimensions).toEqual([{ parameter: 'plan_type', name: 'Plan type', scope: 'EVENT' }])
    expect(deps.gcloud.mock.calls[1][0].join()).toContain(editScope)
    expect(deps.fetch.mock.calls.every(([, init]) => init.method === 'GET' || init.method === 'POST')).toBe(true)
  })

  it('asks a bound service account for the edit scope, and explains a missing consent', async () => {
    const deps = google()
    await applyGa4Setup(env, { ...binding, serviceAccount: 'editor@fictional-ops.iam.gserviceaccount.com' }, [keyEvent], deps)
    const mint = deps.fetch.mock.calls.find(([url]) => url.endsWith(':generateAccessToken'))!
    expect(JSON.parse(String(mint[1].body)).scope).toEqual([editScope])
    const refused = google()
    refused.gcloud.mockImplementation(async args => { if (args.includes('list')) return binding.account; throw new Error('no scope') })
    await expect(applyGa4Setup(env, binding, [keyEvent], refused)).rejects.toThrow('Allow changes to Google Analytics')
    expect(refused.posts).toEqual([])
  })

  it('does not claim a change that Google does not list', async () => {
    const deps = google(), real = deps.fetch.getMockImplementation()!
    deps.fetch.mockImplementation(async (url, init) => init.method === 'POST' && url.endsWith('/keyEvents') ? Response.json({}) : real(url, init))
    await expect(applyGa4Setup(env, binding, [keyEvent], deps)).rejects.toThrow('does not list them yet')
    expect((await readGa4Setup(env, binding, google())).keyEvents).toEqual([])
  })
})

function posthog(options: { failChart?: number; hide?: boolean } = {}) {
  const calls: { url: string; init: RequestInit; body?: Body }[] = []
  const boards = new Map<number, number[]>()
  let next = 100, made = 0
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body: Body | undefined = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, init, body })
    if (url.endsWith('/query/')) {
      const sql: string = body!.query.query
      if (!sql.includes('GROUP BY')) return Response.json({ results: [[30, 40, 50, 60, 15, 0, 25, 30, 'Europe/Berlin']] })
      if (sql.includes('GROUP BY label ORDER BY label')) return Response.json({ results: [['2026-01-02', 3, 9]] })
      return Response.json({ results: Array.from({ length: 11 }, (_, i) => [i ? 'row ' + i : null, 20 - i, 5]) })
    }
    if (url.endsWith('/dashboards/')) { boards.set(++next, []); return Response.json({ id: next }, { status: 201 }) }
    if (url.endsWith('/insights/')) {
      if (++made === options.failChart) return new Response('', { status: 503 })
      boards.get(body!.dashboards[0])!.push(++next); return Response.json({ id: next }, { status: 201 })
    }
    const tiles = boards.get(Number(url.match(/dashboards\/(\d+)\/$/)?.[1]))
    return tiles ? Response.json({ id: 1, tiles: options.hide ? [] : tiles.map(id => ({ insight: { id } })) }) : new Response('', { status: 404 })
  })
  return { fetch, calls, boards, access: { region: 'eu' as const, project: '4100', key: 'phx_fictional', fetch } }
}
const titles = Object.fromEntries(Object.entries(cards).map(([id, card]) => [id, card.title])) as Record<keyof typeof cards, string>

describe('PostHog', () => {
  it('reads full days with one query at a time and sends the key only as a header', async () => {
    const { access, calls } = posthog()
    const board = await readPosthog(access, 7, ['trend', 'pages'])
    expect(calls).toHaveLength(3)
    for (const { url, init, body } of calls) {
      expect(url).toBe('https://eu.posthog.com/api/projects/4100/query/')
      expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', headers: { Authorization: 'Bearer phx_fictional' } })
      expect(String(init.body)).not.toContain('phx_')
      expect(body!.query.kind).toBe('HogQLQuery')
      expect(body!.query.query).toContain('timestamp < toStartOfDay(now())')
      expect(body!.query.query).not.toContain('OFFSET')
    }
    expect(board.totals).toEqual([{ metric: 'visitors', value: 30, before: 15 }, { metric: 'sessions', value: 40, before: 0 },
      { metric: 'pageviews', value: 50, before: 25 }, { metric: 'events', value: 60, before: 30 }])
    expect(board.cards[1]).toMatchObject({ id: 'pages', more: true })
    expect(board.cards[1].rows).toHaveLength(10)
    expect(board.cards[1].rows[0].label).toBe('')
  })

  it.each([[401, 'did not accept'], [403, 'lacks a permission'], [404, 'not found'], [429, 'limiting requests'], [500, 'unavailable'], [400, 'rejected']])('explains status %i', async (status, text) => {
    await expect(readPosthog({ ...posthog().access, fetch: async () => new Response('secret detail', { status }) }, 7, [])).rejects.toThrow(text)
  })
  it('refuses numbers it cannot read', async () => {
    await expect(readPosthog({ ...posthog().access, fetch: async () => Response.json({ results: [['3', 1, 1, 1, 1, 1, 1, 1, 'UTC']] }) }, 7, [])).rejects.toThrow('Unexpected PostHog response')
  })

  it('builds the dashboard once and continues after a break without duplicates', async () => {
    const service = posthog({ failChart: 2 })
    let saved: OnlineBoard | undefined
    const plan = { name: 'Planaria · Kite list', days: 28 as const, cards: [...cardIds], titles, saved: (board: OnlineBoard) => { saved = board } }
    await expect(buildPosthog(service.access, plan)).rejects.toThrow('unavailable')
    expect(Object.keys(saved!.charts)).toEqual(['trend'])
    const done = await buildPosthog(service.access, { ...plan, known: saved })
    expect(Object.keys(done.charts)).toEqual(cardIds)
    expect(service.boards.size).toBe(1)
    expect([...service.boards.values()][0]).toHaveLength(6)
    const before = service.calls.length
    await buildPosthog(service.access, { ...plan, known: done })
    expect(service.calls.slice(before).every(({ init }) => init.method === 'GET')).toBe(true)
    service.boards.clear()
    await buildPosthog(service.access, { ...plan, known: done })
    expect(service.boards.size).toBe(1)
    expect(service.calls.some(({ init }) => init.method === 'DELETE' || init.method === 'PATCH')).toBe(false)
  })
  it('says so when PostHog does not show the charts', async () => {
    await expect(buildPosthog(posthog({ hide: true }).access, { name: 'x', days: 7, cards: ['trend'], titles, saved: () => {} })).rejects.toThrow('does not show every chart')
  })
})

describe('approval', () => {
  function desk(over: Partial<DashboardHost> = {}) {
    const root = mkdtempSync(join(tmpdir(), 'planaria-dashboard-'))
    const product = { id: 'kite', name: 'Kite list', repoPath: '/tmp/kite', addedAt: '2026-01-01' }
    const board: Board = { source: 'ga4', target: '12345', days: 28, at: 1, totals: [], cards: [], notes: [] }
    const api = { readGa4Board: vi.fn(async () => board), readGa4Setup: vi.fn(), applyGa4Setup: vi.fn(async () => ({ propertyId: '12345', keyEvents: [], dimensions: [] })),
      readPosthog: vi.fn(async () => ({ ...board, source: 'posthog' as const })),
      buildPosthog: vi.fn(async (_access: unknown, plan: { saved(board: OnlineBoard): void }) => { const made = { region: 'eu' as const, project: '4100', id: 9, charts: { trend: 1 } }; plan.saved(made); return made }) }
    const host = { language: () => 'en', product: (id: string) => id === 'kite' ? product : undefined, binding: () => binding, suggested: () => undefined, google: () => ({ identity: { account: binding.account }, project: 'sample-project' }), key: () => 'phx_fictional',
      fetch: vi.fn(), approve: vi.fn(async () => true), allowChanges: vi.fn(async () => {}), open: vi.fn(async () => {}), changed: vi.fn(), ...over } as unknown as DashboardHost & { approve: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn>; allowChanges: ReturnType<typeof vi.fn> }
    const center = new DashboardCenter({ root, env, profile: { name: 'Workshop' } } as unknown as ProfileRuntime, host, api as never)
    return { center, host, api, root }
  }
  it('asks with the size of a BigQuery query, watches for one yes, and lets findings out only after a reading in the window', async () => {
    const live = { source: 'ga4' as const, target: '12345', at: 1, visitors: 1, minutes: [], lists: [] }
    const { center, host, api } = desk({ found: vi.fn() })
    Object.assign(api, { bigqueryToken: vi.fn(async () => 'token'), prepareBoard: vi.fn(async () => ({ sql: 'x', bytes: 97e6, limit: 2e9, until: '2026-01-10' })), readBigquery: vi.fn(async () => ({ source: 'bigquery', target: 'x', days: 28, at: 1, totals: [], cards: [], notes: [] })), readGa4Live: vi.fn(async () => live),
      prepareQuestion: vi.fn(async () => ({ sql: 'x', bytes: 1e6, limit: 2e6 })), askQuestion: vi.fn(async () => ({ id: 'q' })) })
    const wide = api as unknown as Record<string, ReturnType<typeof vi.fn>>
    await expect(center.read('kite', 'bigquery')).rejects.toThrow('Save the BigQuery project')
    center.save('kite', { ...defaultBoard, warehouse: { project: 'sample-project', dataset: 'analytics_12345' } })
    host.approve.mockResolvedValueOnce(false)
    await expect(center.read('kite', 'bigquery')).rejects.toThrow('Cancelled')
    expect(wide.readBigquery).not.toHaveBeenCalled()
    expect(host.approve.mock.calls[0][1]).toContain('Reads about 97 MB, and never more than 2 GB')
    expect(() => center.report('kite', 'bigquery')).toThrow('Read the numbers first')
    await center.read('kite', 'bigquery')
    expect(center.report('kite', 'bigquery').findings[0].kind).toBe('empty')
    expect(host.found).toHaveBeenCalledTimes(1)
    await center.read('kite', 'bigquery', 'codex-cli')
    expect(host.found).toHaveBeenCalledTimes(1)
    const id = center.question('kite', { name: 'Revenue', sql: 'SELECT 1' }).settings.questions![0].id
    await center.ask('kite', id)
    expect(host.approve.mock.calls.at(-1)![1]).toContain('SELECT 1')
    expect(center.save('kite', { ...defaultBoard, days: 7 }).settings.questions).toHaveLength(1)

    vi.useFakeTimers()
    try {
      const asked = host.approve.mock.calls.length
      await center.watch('kite', 'ga4')
      await expect(center.refresh('kite', 'ga4')).rejects.toThrow('Wait')
      vi.advanceTimersByTime(60_000)
      expect(await center.refresh('kite', 'ga4')).toEqual(live)
      expect(host.approve.mock.calls.length).toBe(asked + 1)
      vi.advanceTimersByTime(60 * 60_000)
      expect(await center.refresh('kite', 'ga4')).toBeUndefined()
      await center.watch('kite', 'ga4')
      center.unwatch('kite', 'ga4')
      vi.advanceTimersByTime(60_000)
      expect(await center.refresh('kite', 'ga4')).toBeUndefined()
      expect(wide.readGa4Live).toHaveBeenCalledTimes(3)
      await expect(center.watch('kite', 'bigquery')).rejects.toThrow('Only Google Analytics')
    } finally { vi.useRealTimers() }
  })
  const placed: BoardSettings = { ...defaultBoard, place: { region: 'eu', project: '4100' } }

  it('sends nothing without a yes, and shows account, property and every change first', async () => {
    const no = desk({ approve: vi.fn(async () => false) })
    no.center.save('kite', placed)
    for (const work of [() => no.center.read('kite', 'ga4'), () => no.center.read('kite', 'posthog'), () => no.center.setup('kite'), () => no.center.apply('kite', [keyEvent]), () => no.center.build('kite'), () => no.center.allowChanges('kite')])
      await expect(work()).rejects.toThrow('Cancelled')
    for (const call of Object.values(no.api)) expect(call).not.toHaveBeenCalled()
    expect(no.host.allowChanges).not.toHaveBeenCalled()
    const yes = desk()
    await yes.center.apply('kite', [keyEvent, dimension])
    const [title, detail] = yes.host.approve.mock.calls[0]
    expect(title).toBe('Change GA4 settings · Workshop')
    for (const part of ['Product · Kite list', 'Property · 12345', binding.account, 'sign_up', 'plan_type', 'cannot'.slice(0, 3), 'everyone who uses it']) expect(detail).toContain(part)
  })

  it('remembers which connection gave numbers, until it changes or Google shuts it out', async () => {
    let account = binding.account
    const { center, api, host } = desk({ binding: () => ({ ...binding, account }) })
    expect(center.view('kite').proven).toBeUndefined()
    await center.read('kite', 'ga4')
    expect(center.view('kite').proven).toBe(true)
    expect(host.changed).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(center.view('kite').settings)).not.toContain('proof')
    expect(center.save('kite', { ...defaultBoard, days: 7 }).proven).toBe(true)
    account = 'other@example.invalid'
    expect(center.view('kite').proven).toBeUndefined()
    account = binding.account
    api.readGa4Board.mockRejectedValueOnce(new Error('Google is busy'))
    await expect(center.read('kite', 'ga4')).rejects.toThrow('busy')
    expect(center.view('kite').proven).toBe(true)
    api.readGa4Board.mockRejectedValueOnce(new Error(readerOutside))
    await expect(center.read('kite', 'ga4')).rejects.toThrow(readerOutside)
    expect(center.view('kite').proven).toBeUndefined()
    Object.assign(api, { readGa4Live: vi.fn(async () => ({ at: 1, visitors: 0, minutes: [], pages: [], events: [] })) })
    await center.watch('kite', 'ga4')
    expect(center.view('kite').proven).toBe(true)
  })

  it('saves own reports, asks before reading them, and keeps them from other tools', async () => {
    const { center, host, api } = desk()
    const result = { report: own, days: 28, at: 1, notes: [], kinds: [], rows: [], more: false }
    Object.assign(api, { readGa4Reports: vi.fn(async () => [result]), readGa4Catalog: vi.fn(async () => ({ propertyId: '12345', dimensions: [], metrics: [] })) })
    const wide = api as unknown as Record<string, ReturnType<typeof vi.fn>>
    const { id: _id, ...draft } = own
    const [saved] = center.reports('kite', [draft]).settings.reports!
    expect(saved).toMatchObject(draft)
    expect(host.approve).not.toHaveBeenCalled()
    expect(center.save('kite', { ...defaultBoard, days: 7 }).settings.reports).toEqual([saved])
    host.approve.mockResolvedValueOnce(false).mockResolvedValueOnce(false)
    await expect(center.runReport('kite', saved.id)).rejects.toThrow('Cancelled')
    await expect(center.fields('kite')).rejects.toThrow('Cancelled')
    expect(wide.readGa4Reports).not.toHaveBeenCalled()
    expect(wide.readGa4Catalog).not.toHaveBeenCalled()
    await center.runReport('kite', saved.id)
    expect(host.approve.mock.calls.at(-1)![1]).toContain('Plans\n' + describeReport(saved, 7, (key, params) => key.replace(/\{(\w+)\}/g, (_, slot) => String(params?.[slot]))))
    expect((await center.read('kite', 'ga4')).own).toEqual([result])
    expect(host.approve.mock.calls.at(-1)![1]).toContain('Your reports')
    const asked = wide.readGa4Reports.mock.calls.length
    expect((await center.read('kite', 'ga4', 'codex-cli')).own).toBeUndefined()
    expect(host.approve.mock.calls.at(-1)![1]).not.toContain('Your reports')
    expect(wide.readGa4Reports).toHaveBeenCalledTimes(asked)
    await expect(center.runReport('kite', 'other')).rejects.toThrow('Unknown report')
    expect(() => center.reports('kite', [{ ...draft, metrics: [] }])).toThrow('Give the report a name')
    expect(center.reports('kite', []).settings.reports).toBeUndefined()
  })

  it('stops when the account changes while the owner is reading', async () => {
    let account = binding.account
    const { center, api } = desk({ binding: () => ({ ...binding, account }), approve: vi.fn(async () => { account = 'other@example.invalid'; return true }) })
    await expect(center.read('kite', 'ga4')).rejects.toThrow('changed')
    expect(api.readGa4Board).not.toHaveBeenCalled()
  })

  it('keeps the key out of the file and the view, and forgets a dashboard of another project', async () => {
    const { center, root, host } = desk()
    center.save('kite', placed)
    const view = await center.build('kite')
    expect(view.settings.online?.id).toBe(9)
    const [file] = readdirSync(join(root, 'dashboards')), path = join(root, 'dashboards', file)
    expect(readFileSync(path, 'utf8') + JSON.stringify(view) + JSON.stringify(host.approve.mock.calls)).not.toContain('phx_')
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600)
    await center.open('kite', 'dashboard')
    expect(host.open).toHaveBeenCalledWith('https://eu.posthog.com/project/4100/dashboard/9')
    expect(center.save('kite', { ...placed, days: 7 }).settings.online?.id).toBe(9)
    expect(center.save('kite', { ...placed, place: { region: 'us', project: '5' } }).settings.online).toBeUndefined()
  })

  it('does not replace a sign-in when a service account does the work, and names what is missing', async () => {
    const service = desk({ binding: () => ({ ...binding, serviceAccount: 'editor@fictional-ops.iam.gserviceaccount.com' }) })
    await expect(service.center.allowChanges('kite')).rejects.toThrow('service account')
    await expect(desk({ binding: () => undefined }).center.read('kite', 'ga4')).rejects.toThrow('Bind a GA4 property')
    await expect(desk({ key: () => undefined }).center.read('kite', 'posthog')).rejects.toThrow('personal key')
    expect(() => desk().center.view('other')).toThrow('Unknown product')
  })
})

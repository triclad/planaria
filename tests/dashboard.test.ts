import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { cardIds, cards, change, defaultBoard, everyDay, metricNames, parseBoard, parseChange, parseSaved,
  type Board, type BoardSettings, type Ga4Change, type OnlineBoard } from '../src/main/domain/dashboard'
import { dashboardMessages } from '../src/main/domain/locales/dashboard'
import { DashboardCenter, type DashboardHost } from '../src/main/integrations/dashboard'
import { applyGa4Setup, readGa4Board, readGa4Setup } from '../src/main/integrations/ga4'
import { buildPosthog, readPosthog } from '../src/main/integrations/posthog'
import type { ProfileRuntime } from '../src/main/terminals/profile-env'

const binding = { propertyId: '12345', account: 'owner@example.invalid' }
const home = resolve('test-profile', 'home')
const env = { HOME: home, CLOUDSDK_CONFIG: join(home, '.config', 'gcloud'), PATH: resolve('test-bin') }
const editScope = 'https://www.googleapis.com/auth/analytics.edit'
const keyEvent: Ga4Change = { kind: 'keyEvent', event: 'sign_up', counting: 'ONCE_PER_EVENT' }
const dimension: Ga4Change = { kind: 'dimension', parameter: 'plan_type', name: 'Plan type', scope: 'EVENT' }

describe('dashboard settings', () => {
  it('accepts only known cards, periods and places', () => {
    const own = { days: 7, ga4: ['pages', 'trend'], posthog: [], place: { region: 'eu', project: '4100' } }
    expect(parseBoard(own)).toEqual(own)
    for (const bad of [null, {}, { ...own, days: 8 }, { ...own, ga4: ['trend', 'trend'] }, { ...own, ga4: ['constructor'] }, { ...own, key: 'x' },
      { ...own, place: { region: 'eu.evil.example', project: '1' } }, { ...own, place: { region: 'us', project: '1/../2' } }]) expect(() => parseBoard(bad)).toThrow()
    const online = { region: 'eu', project: '4100', id: 9, charts: { trend: 1 } }
    expect(parseSaved({ ...own, online })).toEqual({ ...own, online })
    expect(() => parseSaved({ ...own, online: { ...online, charts: { other: 1 } } })).toThrow()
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
    for (const text of [...Object.values(cards).flatMap(card => [card.title, card.by]), ...Object.values(metricNames)]) expect(dashboardMessages[text], text).toHaveLength(2)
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
      if (!sql.includes('GROUP BY')) return Response.json({ results: [[30, 40, 50, 60, 15, 0, 25, 30]] })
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
    await expect(readPosthog({ ...posthog().access, fetch: async () => Response.json({ results: [['3', 1, 1, 1, 1, 1, 1, 1]] }) }, 7, [])).rejects.toThrow('Unexpected PostHog response')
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
    const host = { language: () => 'en', product: (id: string) => id === 'kite' ? product : undefined, binding: () => binding, suggested: () => undefined, key: () => 'phx_fictional',
      fetch: vi.fn(), approve: vi.fn(async () => true), allowChanges: vi.fn(async () => {}), open: vi.fn(async () => {}), changed: vi.fn(), ...over } as unknown as DashboardHost & { approve: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn>; allowChanges: ReturnType<typeof vi.fn> }
    const center = new DashboardCenter({ root, env, profile: { name: 'Workshop' } } as unknown as ProfileRuntime, host, api as never)
    return { center, host, api, root }
  }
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
    for (const part of ['Property 12345', binding.account, 'sign_up', 'plan_type', 'cannot'.slice(0, 3), 'everyone who uses it']) expect(detail).toContain(part)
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

import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { defaultGa4Config, ga4Templates, type Ga4Config } from '../src/main/domain/ga4'
import { ga4Binding, ga4Config, makeWebStream, runGa4Report } from '../src/main/integrations/ga4'
import { ReleaseError } from '../src/main/release/manifest'

const home = resolve('test-profile', 'home')
const profile = {
  HOME: home, CLOUDSDK_CONFIG: join(home, '.config', 'gcloud'), PATH: resolve('test-bin'),
  GOOGLE_APPLICATION_CREDENTIALS: 'other-profile', CLOUDSDK_AUTH_ACCESS_TOKEN: 'do-not-use'
}
const binding = { propertyId: '12345', account: 'viewer@example.invalid' }
const service = { ...binding, serviceAccount: 'reader@fictional-ops.iam.gserviceaccount.com', quotaProject: 'fictional-ops' }
const identity = { email: binding.account, email_verified: true }
const scope = 'https://www.googleapis.com/auth/analytics.readonly'

function fixture(template: Ga4Config['template'] = 'overview') {
  const { dimension, metrics } = ga4Templates[template]
  const row = {
    dimensionValues: [{ value: dimension === 'date' ? '20260102' : 'Example' }],
    metricValues: metrics.map(metric => ({ value: metric === 'keyEvents' ? '1.5' : '12' }))
  }
  const report = {
    dimensionHeaders: [{ name: dimension }],
    metricHeaders: metrics.map(name => ({ name, type: name === 'keyEvents' ? 'TYPE_FLOAT' : 'TYPE_INTEGER' })),
    rows: [row], rowCount: 1, unrelated: 'never-return'
  }
  const gcloud = vi.fn(async (args: string[], _env: NodeJS.ProcessEnv) =>
    args.includes('list') ? binding.account + '\n' : 'sample-user-token\n')
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    if (url.endsWith('/userinfo')) return Response.json(identity)
    if (url.endsWith(':generateAccessToken')) return Response.json({ accessToken: 'sample-service-token' })
    return Response.json(report)
  })
  return { gcloud, fetch, report, row }
}

it('accepts only non-secret binding fields and curated GA4 configurations', () => {
  expect(ga4Binding({ ...binding, account: binding.account.toUpperCase(), serviceAccount: '', quotaProject: '' })).toEqual(binding)
  expect(ga4Config(defaultGa4Config)).toEqual(defaultGa4Config)
  for (const input of [null, {}, { ...binding, token: 'discard' }, { ...binding, account: '--account' },
    { ...binding, account: service.serviceAccount }, { ...service, serviceAccount: 'bad/email' },
    { ...service, quotaProject: 'elsewhere\n' }, ...['0', 'G-EXAMPLE', 'accounts/123', '1234/other', 1234].map(propertyId =>
      ({ ...binding, propertyId }))]) {
    expect(() => ga4Binding(input)).toThrow(ReleaseError)
  }
  for (const input of [null, { days: 7, template: 'constructor' }, { days: 91, template: 'events' },
    { ...defaultGa4Config, url: 'https://example.invalid/' }, { ...defaultGa4Config, dimension: 'pagePath' }]) {
    expect(() => ga4Config(input)).toThrow(ReleaseError)
  }
})

it('makes one web stream per website through Firebase, and only once', async () => {
  const project = 'garden-demo', apps: { appId: string; displayName: string }[] = [], calls: string[] = []
  let linked = true, streams = false
  const gcloud = vi.fn(async (args: string[]) => args.includes('print-access-token') ? 'sample-token' : binding.account)
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/userinfo')) return Response.json(identity)
    const path = url.split('/v1beta1/')[1]
    calls.push(init.method + ' ' + path)
    expect((init.headers as Record<string, string>)['x-goog-user-project']).toBe(project)
    if (path.endsWith('/analyticsDetails')) return linked ? Response.json({ analyticsProperty: { id: '12345', displayName: 'Garden' } }) : new Response('{}', { status: 404 })
    if (path.endsWith('/webApps') && init.method === 'POST') { apps.push({ appId: '1:2:web:3', displayName: JSON.parse(String(init.body)).displayName }); return Response.json({ name: 'operations/x' }) }
    if (path === 'operations/x') return Response.json({ done: true, response: {} })
    if (path.includes('/webApps?')) return Response.json({ apps })
    if (path.endsWith(':addGoogleAnalytics')) { streams = true; return Response.json({ done: true }) }
    if (path.endsWith('/config')) return Response.json(streams ? { measurementId: 'G-ABC123DEF4' } : {})
    return new Response('{}', { status: 500 })
  })
  const make = () => makeWebStream(profile, project, { account: binding.account }, { name: 'Planaria · kite', url: 'https://kite.pages.dev' }, { gcloud, fetch } as never, async () => {})
  expect(await make()).toEqual({ measurementId: 'G-ABC123DEF4', propertyId: '12345', label: 'Garden' })
  await make()
  expect(apps).toHaveLength(1)
  expect(calls.filter(call => call.startsWith('POST') && call.endsWith('/webApps'))).toHaveLength(1)
  linked = false
  await expect(make()).rejects.toThrow('no Google Analytics yet')
})

it.each(['operations/workflows/YWJj_-1=', 'workflows/YWJj', 'projects/garden-demo/operations/x'])('follows the work Google calls %s and waits for the new app to be listed', async name => {
  const asked: string[] = []
  let made = false, lists = 0
  const gcloud = vi.fn(async (args: string[]) => args.includes('print-access-token') ? 'sample-token' : binding.account)
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/userinfo')) return Response.json(identity)
    const path = url.split('/v1beta1/')[1]
    asked.push(path)
    if (path.endsWith('/analyticsDetails')) return Response.json({ analyticsProperty: { id: '12345' } })
    if (path.endsWith('/webApps') && init.method === 'POST') { made = true; return Response.json({ name }) }
    if (path === name) return Response.json({ name, done: true, response: {} })
    if (path.includes('/webApps?')) return Response.json(made && ++lists > 2 ? { apps: [{ appId: '1:2:web:3', displayName: 'Garden' }] } : {})
    return Response.json({ measurementId: 'G-ABC123DEF4' })
  })
  const make = () => makeWebStream(profile, 'garden-demo', { account: binding.account }, { name: 'Garden', url: 'https://kite.pages.dev' }, { gcloud, fetch } as never, async () => {})
  expect(await make()).toMatchObject({ measurementId: 'G-ABC123DEF4' })
  expect(asked).toContain(name)
})
it.each(['operations/../projects', 'https://example.invalid/x', 'operations/x?y=1', 'other/x', 'operations/'])('never follows %s', async name => {
  const gcloud = vi.fn(async (args: string[]) => args.includes('print-access-token') ? 'sample-token' : binding.account)
  const fetch = vi.fn(async (url: string, init: RequestInit) => url.includes('/userinfo') ? Response.json(identity) :
    url.endsWith('/analyticsDetails') ? Response.json({ analyticsProperty: { id: '12345' } }) : Response.json(init.method === 'POST' ? { name } : {}))
  await expect(makeWebStream(profile, 'garden-demo', { account: binding.account }, { name: 'Garden', url: 'https://kite.pages.dev' }, { gcloud, fetch } as never, async () => {}))
    .rejects.toThrow('Unexpected Google inventory response')
  expect(fetch.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1)
})

it('pins user ADC, verifies the token identity and reads full calendar days only', async () => {
  const deps = fixture()
  const result = await runGa4Report(profile, binding, defaultGa4Config, deps)
  const [[list, env], [token]] = deps.gcloud.mock.calls
  expect(list).toContain('--filter=status:ACTIVE')
  expect(env.HOME).toBe(home)
  expect(env.GOOGLE_APPLICATION_CREDENTIALS).toBe(join(profile.CLOUDSDK_CONFIG, 'application_default_credentials.json'))
  expect(env.CLOUDSDK_AUTH_ACCESS_TOKEN).toBeUndefined()
  expect(env.CLOUDSDK_CORE_DISABLE_FILE_LOGGING).toBe('true')
  expect(token).toEqual(['auth', 'application-default', 'print-access-token',
    '--scopes=openid,https://www.googleapis.com/auth/userinfo.email,' + scope, '--quiet'])
  const [[userUrl, user], [url, request]] = deps.fetch.mock.calls
  expect(userUrl).toBe('https://openidconnect.googleapis.com/v1/userinfo')
  expect(user.method).toBe('GET')
  expect(url).toBe('https://analyticsdata.googleapis.com/v1beta/properties/12345:runReport')
  for (const options of [user, request]) {
    expect(options).toMatchObject({ redirect: 'error', credentials: 'omit', headers: { Authorization: 'Bearer sample-user-token' } })
    expect(options.signal).toBeInstanceOf(AbortSignal)
  }
  expect(JSON.parse(String(request.body))).toEqual({
    dateRanges: [{ startDate: '28daysAgo', endDate: 'yesterday' }], dimensions: [{ name: 'date' }],
    metrics: ['activeUsers', 'sessions', 'eventCount', 'keyEvents'].map(name => ({ name })),
    orderBys: [{ dimension: { dimensionName: 'date' } }], limit: '100'
  })
  expect(result).toEqual({
    propertyId: '12345', config: defaultGa4Config, at: expect.any(Number),
    headers: ['date', 'activeUsers', 'sessions', 'eventCount', 'keyEvents'],
    rows: [['20260102', '12', '12', '12', '1.5']], rowCount: 1,
    thresholded: false, sampled: false, otherRow: false
  })
})

it('uses the verified source for IAM and only a short-lived service token for GA4', async () => {
  const deps = fixture('events')
  const result = await runGa4Report(profile, service, { template: 'events', days: 7 }, deps)
  expect(deps.gcloud.mock.calls[1][0]).toEqual(['auth', 'print-access-token', '--account=' + binding.account, '--quiet'])
  const [, [iamUrl, iam], [, ga]] = deps.fetch.mock.calls
  expect(iamUrl).toBe('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + service.serviceAccount + ':generateAccessToken')
  expect(iam.headers).toMatchObject({ Authorization: 'Bearer sample-user-token' })
  expect(JSON.parse(String(iam.body))).toEqual({ scope: [scope], lifetime: '600s' })
  expect(ga.headers).toMatchObject({ Authorization: 'Bearer sample-service-token', 'x-goog-user-project': service.quotaProject })
  expect(JSON.parse(String(ga.body))).toMatchObject({
    dimensions: [{ name: 'eventName' }], dateRanges: [{ startDate: '7daysAgo', endDate: 'yesterday' }],
    orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }, { dimension: { dimensionName: 'eventName' } }]
  })
  expect(result.headers).toEqual(['eventName', 'eventCount', 'totalUsers', 'keyEvents'])
  expect(JSON.stringify([result, deps.gcloud.mock.calls, iam.body, ga.body])).not.toMatch(/sample-(user|service)-token|never-return/)
})

it('returns empty, limited, sampled and thresholded reports without inventing totals', async () => {
  const empty = fixture('countries')
  empty.fetch.mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({
    ...empty.report, rows: undefined, rowCount: undefined
  }))
  await expect(runGa4Report(profile, binding, { template: 'countries', days: 90 }, empty))
    .resolves.toMatchObject({ rows: [], rowCount: 0 })
  const top = fixture('acquisition')
  top.fetch.mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({
    ...top.report, rows: Array(100).fill(top.row), rowCount: 124,
    metadata: { timeZone: 'Etc/UTC', subjectToThresholding: true, dataLossFromOtherRow: true,
      samplingMetadatas: [{ samplesReadCount: '7', samplingSpaceSize: '10' }] }
  }))
  const result = await runGa4Report(profile, binding, { template: 'acquisition', days: 90 }, top)
  expect(result.rows).toHaveLength(100)
  expect(result).toMatchObject({ rowCount: 124, timeZone: 'Etc/UTC', thresholded: true, sampled: true, otherRow: true })
})

it('stops before any data request if the profile, login or actual Google identity has drifted', async () => {
  const deps = fixture()
  await expect(runGa4Report({ ...profile, CLOUDSDK_CONFIG: resolve('outside') }, binding, defaultGa4Config, deps)).rejects.toThrow(ReleaseError)
  expect(deps.gcloud).not.toHaveBeenCalled()
  deps.gcloud.mockResolvedValueOnce('other@example.invalid')
  await expect(runGa4Report(profile, binding, defaultGa4Config, deps)).rejects.toThrow('gcloud')
  expect(deps.fetch).not.toHaveBeenCalled()
  for (const user of [{ ...identity, email_verified: false }, { ...identity, email: 'other@example.invalid' }]) {
    deps.fetch.mockResolvedValueOnce(Response.json(user))
    await expect(runGa4Report(profile, service, defaultGa4Config, deps)).rejects.toThrow('verify')
  }
  expect(deps.fetch.mock.calls.map(([url]) => url)).toEqual(Array(2).fill('https://openidconnect.googleapis.com/v1/userinfo'))
})

it('isolates concurrent reports with different profiles, named users and properties', async () => {
  const first = fixture()
  const second = fixture('countries')
  const otherHome = resolve('second-profile', 'home')
  const otherEnv = { ...profile, HOME: otherHome, CLOUDSDK_CONFIG: join(otherHome, '.config', 'gcloud') }
  const otherBinding = { account: 'second@example.invalid', propertyId: '65432' }
  second.gcloud.mockResolvedValueOnce(otherBinding.account).mockResolvedValueOnce('second-token')
  second.fetch.mockResolvedValueOnce(Response.json({ ...identity, email: otherBinding.account }))
  const reports = await Promise.all([
    runGa4Report(profile, binding, defaultGa4Config, first),
    runGa4Report(otherEnv, otherBinding, { template: 'countries', days: 7 }, second)
  ])
  expect(reports.map(report => report.propertyId)).toEqual([binding.propertyId, otherBinding.propertyId])
  expect(first.gcloud.mock.calls[1][1].HOME).toBe(home)
  expect(second.gcloud.mock.calls[1][1].HOME).toBe(otherHome)
  expect(first.fetch.mock.calls[1][1].headers).toMatchObject({ Authorization: 'Bearer sample-user-token' })
  expect(second.fetch.mock.calls[1][1].headers).toMatchObject({ Authorization: 'Bearer second-token' })
  expect(second.fetch.mock.calls[1][0]).toContain('/properties/65432:')
})

it('redacts errors, rejects malformed tokens, invalid responses and never retries under another identity', async () => {
  const deps = fixture()
  const run = () => runGa4Report(profile, binding, defaultGa4Config, deps)
  deps.gcloud.mockRejectedValueOnce(new Error('private-value'))
  await expect(run()).rejects.toThrow(/^Sign in to gcloud with the bound Google user in this profile\.$/)
  deps.gcloud.mockResolvedValueOnce(binding.account).mockResolvedValueOnce('token\nother')
  await expect(run()).rejects.toThrow('valid access token')
  expect(deps.fetch).not.toHaveBeenCalled()
  deps.fetch.mockRejectedValueOnce(new Error('private-value'))
  await expect(run()).rejects.toThrow(/^Google request failed or timed out\. Check connectivity and try again\.$/)
  for (const [response, error] of [
    [new Response('private-value', { status: 400 }), 'dimensions'],
    [new Response('private-value', { status: 401 }), 'Reauthorize'],
    [new Response('private-value', { status: 403 }), 'Viewer'],
    [new Response('private-value', { status: 404 }), 'property not found'],
    [new Response('private-value', { status: 429 }), 'quota'],
    [new Response('private-value', { status: 503 }), 'unavailable'],
    [new Response('private-value'), 'Unexpected'],
    [new Response('a'.repeat(1024 * 1024 + 1)), 'Unexpected']
  ] as const) {
    deps.fetch.mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(response)
    await expect(run()).rejects.toThrow(error)
  }
  for (const malformed of [
    { metricHeaders: [] }, { dimensionHeaders: [{ name: 'pagePath' }] }, { rowCount: 0 },
    { metadata: { subjectToThresholding: 'false' } },
    { rows: [{ ...deps.row, metricValues: Array(4).fill({ value: 'private-value' }) }] },
    { rows: [{ ...deps.row, dimensionValues: [{ value: 'wrong-date' }] }] }
  ]) {
    deps.fetch.mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({ ...deps.report, ...malformed }))
    await expect(run()).rejects.toThrow('Unexpected')
  }
})

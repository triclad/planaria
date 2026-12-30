import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { discoverGoogle } from '../src/main/integrations/google-discovery'
import { addFirebase, firebaseOff, firebaseRefused } from '../src/main/integrations/ga4'
import { ReleaseError } from '../src/main/release/manifest'

function profile(name: string) {
  const HOME = resolve(name, 'home')
  return { HOME, PATH: resolve(name, 'bin'), CLOUDSDK_CONFIG: join(HOME, '.config', 'gcloud'),
    GOOGLE_APPLICATION_CREDENTIALS: 'unrelated', CLOUDSDK_AUTH_ACCESS_TOKEN: 'unrelated' }
}
const env = profile('sample')
const user = { account: 'operator@example.invalid' }
const service = { ...user, quotaProject: 'fictional-ops', serviceAccount: 'viewer@fictional-ops.iam.gserviceaccount.com' }
const project = { projectId: 'paper-harbor', displayName: 'Paper Harbor', state: 'ACTIVE', projectNumber: '4321' }
const endpoints = {
  gcp: 'https://cloudresourcemanager.googleapis.com/v3/projects:search',
  firebase: 'https://firebase.googleapis.com/v1beta1/projects',
  ga4: 'https://analyticsadmin.googleapis.com/v1beta/accountSummaries'
}
function fixture(pages: unknown[], account = user.account, token = 'user-token') {
  let page = 0
  const gcloud = vi.fn(async (args: string[], _env: NodeJS.ProcessEnv) => args.includes('list') ? account : token)
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') return Response.json({ email: account, email_verified: true })
    if (url.endsWith(':generateAccessToken')) return Response.json({ accessToken: 'delegated-token' })
    return Response.json(pages[page++])
  })
  return { gcloud, fetch }
}

it('reads only active project IDs with a verified gcloud login, encoding opaque pagination tokens as data', async () => {
  const nextPageToken = 'token&redirect=https://other.invalid/?a=1'
  const deps = fixture([
    { projects: [project, { ...project, projectId: 'discard-me', state: 'DELETE_REQUESTED' }], nextPageToken },
    { projects: [project, { projectId: 'paper-studio', displayName: ' Paper\u202E   studio\n' }] }
  ])
  const result = await discoverGoogle(env, 'gcp', { ...user, quotaProject: service.quotaProject }, deps)
  expect(result).toEqual({
    resources: [{ target: 'paper-harbor', label: 'Paper Harbor' }, { target: 'paper-studio', label: 'Paper studio' }],
    truncated: false
  })
  expect(deps.gcloud.mock.calls[1][0]).toEqual(['auth', 'print-access-token', '--account=' + user.account, '--quiet'])
  expect(deps.gcloud.mock.calls[0][1]).not.toHaveProperty('CLOUDSDK_AUTH_ACCESS_TOKEN')
  expect(deps.fetch).toHaveBeenCalledTimes(3)
  for (const [index, [raw, request]] of deps.fetch.mock.calls.slice(1).entries()) {
    const url = new URL(raw)
    expect(url.origin + url.pathname).toBe(endpoints.gcp)
    expect(url.searchParams.get('query')).toBe('state:ACTIVE')
    expect(url.searchParams.get('fields')).toBe('nextPageToken,projects(projectId,displayName,state)')
    expect(url.searchParams.get('pageToken')).toBe(index ? nextPageToken : null)
    expect(url.searchParams.has('redirect')).toBe(false)
    expect(request).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
      headers: { Authorization: 'Bearer user-token', 'x-goog-user-project': service.quotaProject } })
    expect(request.signal).toBeInstanceOf(AbortSignal)
    expect(request.body).toBeUndefined()
  }
})

it.each(['gcp', 'firebase'] as const)('lists historical %s project IDs without offering them as writable targets', async id => {
  const data = [project, { projectId: 'nest' }, { projectId: '7cloud-nest' }, { projectId: 'old1' }]
  const key = id === 'gcp' ? 'projects' : 'results'
  const inventory = await discoverGoogle(env, id, user, fixture([{ [key]: data }]))
  expect(inventory.resources.map(r => [r.target, r.readOnly])).toEqual([
    ['paper-harbor', undefined], ['nest', true], ['7cloud-nest', true], ['old1', true]
  ])
  expect(inventory.truncated).toBe(false)
  for (const projectId of ['../../other', '111222', 'project-', 'a b c', '-invalid', 'a'.repeat(31)]) {
    await expect(discoverGoogle(env, id, user, fixture([{ [key]: [project, { projectId }] }]))).rejects.toThrow('Unexpected Google inventory')
  }
})

it('uses profile ADC for direct GA4 access and extracts nested property IDs, never account or stream IDs', async () => {
  const deps = fixture([{ accountSummaries: [
    { account: 'accounts/987', name: 'accountSummaries/987', displayName: 'Account', propertySummaries: [
      { property: 'properties/321', displayName: 'Example property', measurementId: 'G-OTHER' },
      { property: 'properties/654' },
      { property: 'properties/789', displayName: 'Bearer untrusted-example' }
    ] }, { account: 'accounts/123' }
  ] }])
  expect(await discoverGoogle(env, 'ga4', user, deps)).toEqual({
    resources: [{ target: '321', label: 'Example property' }, { target: '654', label: '654' },
      { target: '789', label: '789' }], truncated: false
  })
  const [args, scoped] = deps.gcloud.mock.calls[1]
  expect(args).toContain('application-default')
  expect(args.join(' ')).toContain('analytics.readonly')
  expect(scoped.GOOGLE_APPLICATION_CREDENTIALS).toBe(join(env.CLOUDSDK_CONFIG, 'application_default_credentials.json'))
  expect(deps.fetch.mock.calls[1][0].split('?')[0]).toBe(endpoints.ga4)
})

it.each([
  ['gcp', 'cloudplatformprojects.readonly'],
  ['firebase', 'firebase.readonly'],
  ['ga4', 'analytics.readonly']
] as const)('requests just the %s read scope for a short-lived delegated identity', async (id, scope) => {
  const deps = fixture([{}])
  const result = await discoverGoogle(env, id, service, deps)
  expect(result).toEqual({ resources: [], truncated: false })
  const [, [iamUrl, iam], [resourceUrl, read]] = deps.fetch.mock.calls
  expect(iamUrl).toBe('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + service.serviceAccount + ':generateAccessToken')
  expect(iam.method).toBe('POST')
  expect(JSON.parse(String(iam.body))).toEqual({ scope: ['https://www.googleapis.com/auth/' + scope], lifetime: '600s' })
  expect(iam.headers).toMatchObject({ Authorization: 'Bearer user-token' })
  expect(resourceUrl.split('?')[0]).toBe(endpoints[id])
  expect(read.method).toBe('GET')
  expect(read.headers).toMatchObject({ Authorization: 'Bearer delegated-token', 'x-goog-user-project': service.quotaProject })
  expect(JSON.stringify([result, deps.gcloud.mock.calls, resourceUrl])).not.toMatch(/user-token|delegated-token|unrelated/)
})

it('fails closed on unsupported sources, invalid identity, missing profile and active account drift', async () => {
  const deps = fixture([])
  await expect(discoverGoogle(env, 'other' as never, user, deps)).rejects.toThrow(ReleaseError)
  await expect(discoverGoogle(env, 'gcp', { ...user, serviceAccount: '../untrusted' }, deps)).rejects.toThrow(ReleaseError)
  await expect(discoverGoogle({}, 'firebase', user, deps)).rejects.toThrow(ReleaseError)
  expect(deps.gcloud).not.toHaveBeenCalled()
  deps.gcloud.mockResolvedValueOnce('other@example.invalid')
  await expect(discoverGoogle(env, 'gcp', user, deps)).rejects.toThrow('gcloud')
  expect(deps.fetch).not.toHaveBeenCalled()
  for (const mismatch of [{ email: 'other@example.invalid', email_verified: true }, { email: user.account, email_verified: false }]) {
    deps.fetch.mockResolvedValueOnce(Response.json(mismatch))
    await expect(discoverGoogle(env, 'ga4', service, deps)).rejects.toThrow('verify')
  }
  expect(deps.fetch.mock.calls.every(([url]) => url.endsWith('/userinfo'))).toBe(true)
})

it('bounds page and target counts separately and signals partial results', async () => {
  const pages = Array.from({ length: 4 }, (_, i) => ({ results: [project], nextPageToken: 'next-' + i }))
  const deps = fixture(pages)
  expect(await discoverGoogle(env, 'firebase', user, deps)).toEqual({
    resources: [{ target: project.projectId, label: project.displayName }], truncated: true
  })
  expect(deps.fetch).toHaveBeenCalledTimes(4)
  expect(new URL(deps.fetch.mock.calls[1][0]).searchParams.get('fields')).toBe('nextPageToken,results(projectId,displayName,state)')
  const propertySummaries = Array.from({ length: 101 }, (_, i) => ({ property: 'properties/' + (i + 1) }))
  const many = await discoverGoogle(env, 'ga4', user, fixture([{ accountSummaries: [{ propertySummaries }] }]))
  expect(many.resources).toHaveLength(100)
  expect(many.truncated).toBe(true)
})

it('rejects malformed or oversized payloads and pagination cycles without sharing raw errors or partial inventories', async () => {
  for (const pages of [
    [{ results: [null] }], [{ projects: [project] }], [{ results: [{ projectId: '../other' }] }],
    [{ nextPageToken: 123 }], [{ results: [project], nextPageToken: 'loop' }, { nextPageToken: 'loop' }],
    [{ results: [], extra: 'x'.repeat(1024 * 1024) }]
  ]) await expect(discoverGoogle(env, 'firebase', user, fixture(pages))).rejects.toThrow('Unexpected Google inventory')
  const bad = fixture([{ accountSummaries: [{ propertySummaries: [{ property: 'accounts/999' }] }] }])
  await expect(discoverGoogle(env, 'ga4', user, bad)).rejects.toThrow('Unexpected Google inventory')
  const deps = fixture([])
  deps.fetch.mockResolvedValueOnce(Response.json({ email: user.account, email_verified: true }))
    .mockResolvedValueOnce(new Response('private-data', { status: 403 }))
  await expect(discoverGoogle(env, 'gcp', user, deps)).rejects.toThrow(/^Check the Cloud Resource Manager API, project access and quota project\.$/)
})

it('tells a project without Firebase apart from a refused account', async () => {
  const answer = (body: unknown) => {
    const deps = fixture([])
    deps.fetch.mockResolvedValueOnce(Response.json({ email: user.account, email_verified: true })).mockResolvedValueOnce(Response.json(body, { status: 403 }))
    return discoverGoogle(env, 'firebase', { ...user, quotaProject: service.quotaProject }, deps)
  }
  await expect(answer({ error: { details: [{ reason: 'SERVICE_DISABLED' }] } })).rejects.toThrow(firebaseOff)
  await expect(answer({ error: { status: 'PERMISSION_DENIED' } })).rejects.toThrow(/^Check the Firebase Management API/)
})

it('adds Firebase to exactly one project and waits until Google has finished', async () => {
  const run = async (...answers: [unknown, number?][]) => {
    const deps = fixture([])
    deps.fetch.mockResolvedValueOnce(Response.json({ email: user.account, email_verified: true }))
    for (const [body, status = 200] of answers) deps.fetch.mockResolvedValueOnce(Response.json(body, { status }))
    const pause = vi.fn(async () => {})
    const error = await addFirebase(env, 'paper-harbor', user, deps, pause).then(() => undefined, e => (e as Error).message)
    return { error, pause, asked: deps.fetch.mock.calls.slice(1) }
  }
  const off = { error: { details: [{ reason: 'SERVICE_DISABLED' }] } }
  const done = await run([off, 403], [{ name: 'operations/abc.1' }], [{ name: 'operations/abc.1' }], [{ name: 'operations/abc.1', done: true, response: {} }])
  expect(done.error).toBeUndefined()
  expect(done.pause).toHaveBeenCalledTimes(3)
  expect(done.asked.map(([url, init]) => init.method + ' ' + url)).toEqual([
    'POST https://firebase.googleapis.com/v1beta1/projects/paper-harbor:addFirebase', 'POST https://firebase.googleapis.com/v1beta1/projects/paper-harbor:addFirebase',
    'GET https://firebase.googleapis.com/v1beta1/operations/abc.1', 'GET https://firebase.googleapis.com/v1beta1/operations/abc.1'])
  expect(done.asked[0][1]).toMatchObject({ body: '{}', headers: { 'x-goog-user-project': 'paper-harbor' } })
  expect((await run([{ error: { status: 'ALREADY_EXISTS' } }, 409])).error).toBeUndefined()
  expect((await run([{ error: { status: 'PERMISSION_DENIED' } }, 403])).error).toBe(firebaseRefused)
  expect((await run([{ name: 'operations/abc.1', done: true, error: { code: 7 } }])).error).toBe(firebaseRefused)
  expect((await run([{ name: 'https://other.invalid/' }])).error).toContain('Unexpected Google inventory')
})

it('keeps concurrent profile identities, endpoints and results independent', async () => {
  const alternate = { account: 'other@example.invalid' }
  const first = fixture([{ projects: [project] }])
  const second = fixture([{ results: [{ projectId: 'second-app' }] }], alternate.account, 'second-token')
  const [one, two] = await Promise.all([
    discoverGoogle(env, 'gcp', user, first),
    discoverGoogle(profile('other'), 'firebase', alternate, second)
  ])
  expect(one.resources[0].target).toBe('paper-harbor')
  expect(two.resources[0].target).toBe('second-app')
  expect(second.gcloud.mock.calls[1][1].HOME).toBe(profile('other').HOME)
  expect(first.fetch.mock.calls[1][1].headers).toMatchObject({ Authorization: 'Bearer user-token' })
  expect(second.fetch.mock.calls[1][1].headers).toMatchObject({ Authorization: 'Bearer second-token' })
})

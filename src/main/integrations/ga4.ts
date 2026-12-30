import { execFile } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import type { NativeIdentity } from '../domain/accounts'
import { ga4Days, ga4Templates, type Ga4Binding, type Ga4Config, type Ga4Report } from '../domain/ga4'
import { boardDays, cards, fieldId, hasChange, parseChange, parseReports, type Board, type BoardDays, type BoardNote, type Card, type CardId, type Ga4Catalog, type Ga4CatalogField, type Ga4Change, type Ga4Setup, type Live, type NumberKind, type OwnReport, type OwnResult } from '../domain/dashboard'
import type { LoopReader } from '../domain/loop'
import { boundedJson, object, type Fields } from './bounded-json'
import { ReleaseError, requireRelease } from '../release/manifest'
import { gcloudCommand, profileProgram } from './tool-folders'

export function ga4Binding(input: unknown): Ga4Binding {
  requireRelease(object(input) && Object.keys(input).every(key =>
    ['propertyId', 'account', 'serviceAccount', 'quotaProject'].includes(key)), 'Invalid GA4 binding.')
  const { propertyId } = input
  requireRelease(typeof propertyId === 'string' && /^[1-9]\d{0,19}$/.test(propertyId),
    'Enter the numeric GA4 property ID, separate from the account ID and measurement ID.')
  return { propertyId, ...googleIdentity(input) }
}

export function googleIdentity(input: unknown): NativeIdentity {
  requireRelease(object(input), 'Enter the Google user email for this profile.')
  const { account, serviceAccount, quotaProject } = input
  requireRelease(typeof account === 'string' && account.length <= 254 &&
    /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(account) && !account.toLowerCase().endsWith('.gserviceaccount.com'),
    'Enter the Google user email for this profile.')
  const binding: NativeIdentity = { account: account.toLowerCase() }
  if (serviceAccount !== undefined && serviceAccount !== '') {
    requireRelease(typeof serviceAccount === 'string' && /^[a-z0-9-]{1,63}@[a-z0-9-]{1,63}\.iam\.gserviceaccount\.com$/.test(serviceAccount),
      'Enter a Google service account email for GA4.')
    binding.serviceAccount = serviceAccount
  }
  if (quotaProject !== undefined && quotaProject !== '') {
    requireRelease(typeof quotaProject === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(quotaProject),
      'Enter a Google Cloud project ID for quota.')
    binding.quotaProject = quotaProject
  }
  return binding
}

export function ga4Config(input: unknown): Ga4Config {
  requireRelease(object(input) && Object.keys(input).every(key => key === 'template' || key === 'days') &&
    typeof input.template === 'string' && Object.hasOwn(ga4Templates, input.template) &&
    ga4Days.some(days => days === input.days), 'Select a supported GA4 report and period.')
  return { template: input.template as Ga4Config['template'], days: input.days as Ga4Config['days'] }
}

const readonlyScope = 'https://www.googleapis.com/auth/analytics.readonly'
const editScope = 'https://www.googleapis.com/auth/analytics.edit'
const userScopes = 'openid,https://www.googleapis.com/auth/userinfo.email,'
const timeout = 20_000
const limit = 100
type Gcloud = (args: string[], env: NodeJS.ProcessEnv) => Promise<string>
const runGcloud: Gcloud = (args, env) => new Promise((resolve, reject) => {
  // A missing default ADC path can make google-auth fall through to machine
  // credentials. Check only the file type, leaving the contents to gcloud.
  if (args.includes('application-default') && !lstatSync(env.GOOGLE_APPLICATION_CREDENTIALS!).isFile()) {
    reject()
    return
  }
  if (!profileProgram('gcloud', env)) { reject(); return }
  const { file, args: before } = gcloudCommand(env)
  const child = execFile(file, [...before, ...args], { cwd: env.HOME, env, timeout, maxBuffer: 16384 },
    (error, stdout) => error ? reject() : resolve(stdout))
  child.stdin?.on('error', () => {}).end()
})

function profileEnv({ HOME, CLOUDSDK_CONFIG, PATH, TMPDIR }: NodeJS.ProcessEnv, failure = 'Open a Planaria profile to read GA4.'): NodeJS.ProcessEnv {
  requireRelease(HOME && isAbsolute(HOME) && CLOUDSDK_CONFIG === join(HOME, '.config', 'gcloud') &&
    PATH && PATH.split(delimiter).every(isAbsolute), failure)
  return {
    HOME, CLOUDSDK_CONFIG, PATH, TMPDIR,
    // Keep ADC in this profile even if the parent has a credential override.
    GOOGLE_APPLICATION_CREDENTIALS: join(CLOUDSDK_CONFIG, 'application_default_credentials.json'),
    CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true', CLOUDSDK_CORE_LOG_HTTP: 'false', CLOUDSDK_CORE_DISABLE_USAGE_REPORTING: 'true',
    CLOUDSDK_CORE_DISABLE_PROMPTS: 'true', CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK: 'true'
  }
}

function bearer(value: unknown) {
  requireRelease(typeof value === 'string' && value.length <= 16384 && /^[a-zA-Z0-9._~+/-]+=*$/.test(value),
    'Google did not return a valid access token for this profile.')
  return value
}

export const mayNotEdit = 'Allow changes to Google Analytics for this profile first, or bind a service account that is an Editor of the property.'
export const analyticsOff = 'Turn on the Google Analytics APIs in the quota project, then check again.'
const badResponse = 'Unexpected Google response. Check the GA4 report and try again.'
export const firebaseOff = 'Add Firebase to the quota project, then check again.'
type Request = (url: string, init: RequestInit) => Promise<Response>
export type GoogleDeps = { gcloud: Gcloud; fetch: Request }
async function google(request: Request, url: string, token: string, denied: string, body?: Fields, quota?: string, invalid = badResponse) {
  const headers: Record<string, string> = { Authorization: 'Bearer ' + token }
  if (body) headers['Content-Type'] = 'application/json'
  if (quota) headers['x-goog-user-project'] = quota
  let response: Response
  try {
    response = await request(url, {
      method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
      credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeout)
    })
  } catch {
    throw new ReleaseError('Google request failed or timed out. Check connectivity and try again.')
  }
  if (!response.ok) {
    // Google names a switched-off interface in the answer. Nothing else of the answer is used or shown.
    const off = response.status === 403 && await boundedJson(response).then(body => /"SERVICE_DISABLED"/.test(JSON.stringify(body)), () => false)
    if (off && url.startsWith('https://analytics')) throw new ReleaseError(analyticsOff)
    if (off && url.startsWith('https://firebase.')) throw new ReleaseError(firebaseOff)
    if (!response.bodyUsed) await response.body?.cancel().catch(() => {})
    // Firebase is already in this project, which is what was asked for.
    if (response.status === 409 && url.endsWith(':addFirebase')) return { done: true }
    if (response.status === 404 && url.endsWith('/analyticsDetails')) throw new ReleaseError(analyticsUnlinked)
    if (response.status === 401) throw new ReleaseError('Google authorization expired. Reauthorize this profile.')
    if (response.status === 429) throw new ReleaseError('Google quota exceeded. Try again later.')
    if (response.status >= 500) throw new ReleaseError('Google service unavailable. Try again later.')
    if (url.endsWith(':runReport')) {
      if (response.status === 400) throw new ReleaseError('GA4 rejected the report. Check the property ID, dimensions and metrics.')
      if (response.status === 404) throw new ReleaseError('GA4 property not found. Verify the numeric property ID.')
    }
    throw new ReleaseError(denied)
  }
  try {
    return await boundedJson(response)
  } catch {
    throw new ReleaseError(invalid)
  }
}

// A gcloud login and application-default credentials can refer to different users.
// Check both the active login and the actual bearer identity before requesting any data.
async function googleToken(env: NodeJS.ProcessEnv, binding: NativeIdentity, { gcloud, fetch: request }: GoogleDeps,
  scope = readonlyScope, invalid = badResponse) {
  async function cli(args: string[], failure: string) {
    try {
      return (await gcloud(['auth', ...args, '--quiet'], env)).trim()
    } catch {
      throw new ReleaseError(failure)
    }
  }
  const { account, serviceAccount, quotaProject } = binding
  const login = 'Sign in to gcloud with the bound Google user in this profile.'
  const active = await cli(['list', '--filter=status:ACTIVE', '--format=value(account)'], login)
  requireRelease(active.toLowerCase() === account, login)
  // A direct user login covers Cloud and Firebase. Only GA4 needs user ADC.
  const analytics = scope === readonlyScope || scope === editScope
  const source = bearer(serviceAccount || !analytics
    ? await cli(['print-access-token', '--account=' + account], login)
    : await cli(['application-default', 'print-access-token', '--scopes=' + userScopes + scope], scope === editScope ? mayNotEdit
      : 'Check this profile’s Google ADC and analytics.readonly consent, or bind a service account.'))
  const mismatch = 'Could not verify the bound Google email. Check this profile’s gcloud login and ADC.'
  const user = await google(request, 'https://openidconnect.googleapis.com/v1/userinfo', source, mismatch, undefined, undefined, invalid)
  requireRelease(typeof user.email === 'string' && user.email.toLowerCase() === account && user.email_verified === true, mismatch)
  if (!serviceAccount) return source

  // Mint only the selected read scope, without a downloaded key.
  const url = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + serviceAccount + ':generateAccessToken'
  const result = await google(request, url, source, 'Check the IAM Credentials API and Service Account Token Creator permission.',
    { scope: [scope], lifetime: '600s' }, quotaProject, invalid)
  return bearer(result.accessToken)
}

/**
 * A short-lived token of a service account for one fixed scope, minted with the gcloud sign-in of a named profile. No key
 * file is involved, so it also works where an organization forbids service account keys.
 */
export async function serviceAccountToken(env: NodeJS.ProcessEnv, serviceAccount: string, scope: string,
  deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<string> {
  const scoped = profileEnv(env, 'Open a named profile to use its gcloud sign-in.')
  let account = ''
  try { account = (await deps.gcloud(['auth', 'list', '--filter=status:ACTIVE', '--format=value(account)', '--quiet'], scoped)).trim() } catch { /* explained below */ }
  requireRelease(account, 'Sign in to gcloud in this profile first.')
  return googleToken(scoped, googleIdentity({ account, serviceAccount }), deps, scope, 'Unexpected Google response. Try again.')
}

/** A token for BigQuery from the named profile's own gcloud sign-in, after checking whose it is. */
export function bigqueryToken(env: NodeJS.ProcessEnv, identity: NativeIdentity, deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<string> {
  return googleToken(profileEnv(env, 'Open a named profile to use its gcloud sign-in.'), googleIdentity(identity), deps, 'https://www.googleapis.com/auth/bigquery', 'Unexpected Google response. Try again.')
}

const inventoryApi = {
  gcp: {
    endpoint: 'https://cloudresourcemanager.googleapis.com/v3/projects:search',
    scope: 'https://www.googleapis.com/auth/cloudplatformprojects.readonly',
    denied: 'Check the Cloud Resource Manager API, project access and quota project.'
  },
  firebase: {
    endpoint: 'https://firebase.googleapis.com/v1beta1/projects',
    scope: 'https://www.googleapis.com/auth/firebase.readonly',
    denied: 'Check the Firebase Management API, project access and quota project.'
  },
  ga4: {
    endpoint: 'https://analyticsadmin.googleapis.com/v1beta/accountSummaries',
    scope: readonlyScope,
    denied: 'Check the Analytics Admin API, property access and quota project.'
  }
} as const

/** Firebase names its running work with one or more parts, such as operations/… or workflows/…. Only such a path is asked for again. */
const operationName = (name: unknown): name is string => typeof name === 'string' && name.length <= 400 &&
  /^(?:projects\/[a-z0-9-]+\/)?(?:operations|workflows)(?:\/(?!\.+(?:\/|$))[\w.=~-]+)+$/.test(name)

export const analyticsUnlinked = 'This Firebase project has no Google Analytics yet. Turn it on once on Firebase’s page, then try again.'
export const streamRefused = 'Google did not make the measurement ID. Your Google account must own the Firebase project and may edit its Analytics account.'
export const firebaseRefused = 'Google did not add Firebase. Accept the Firebase terms and check project access.'
/**
 * Add Firebase to one Google Cloud project whose Firebase interface was switched on. Google wants its terms accepted on
 * its own page first, once per Google account, and answers 403 until then. This cannot be fully undone.
 */
export async function addFirebase(env: NodeJS.ProcessEnv, project: string, input: NativeIdentity,
  deps: GoogleDeps = { gcloud: runGcloud, fetch }, pause = (ms: number) => new Promise<void>(done => { setTimeout(done, ms) })) {
  const identity = googleIdentity({ ...input, quotaProject: project })
  requireRelease(identity.quotaProject, 'Enter a Google Cloud project ID for quota.')
  const token = await googleToken(profileEnv(env, 'Open a named profile to use its gcloud sign-in.'), { account: identity.account }, deps,
    'https://www.googleapis.com/auth/cloud-platform', invalidInventory)
  const root = 'https://firebase.googleapis.com/v1beta1/'
  const ask = (path: string, body?: Fields) => google(deps.fetch, root + path, token, firebaseRefused, body, project, invalidInventory)
  let work: Fields | undefined
  // An interface that was switched on a moment ago still answers “off” for a while.
  for (let tries = 12; !work; tries--) {
    try { work = await ask('projects/' + project + ':addFirebase', {}) } catch (error) {
      if (tries <= 1 || !(error instanceof ReleaseError) || error.message !== firebaseOff) throw error
      await pause(10_000)
    }
  }
  const { name } = work
  for (let tries = 60; work.done !== true; tries--) {
    requireRelease(operationName(name), invalidInventory)
    requireRelease(tries > 0, 'Google service unavailable. Try again later.')
    await pause(3000)
    work = await ask(name)
  }
  requireRelease(!work.error, firebaseRefused)
}

/**
 * A website stream and its public G- number, made through the Firebase project. Google blocks gcloud's sign-in for
 * Analytics itself, but Firebase takes the ordinary Google Cloud sign-in and adds a stream for each website it knows.
 * Asking twice for the same name gives the same number.
 */
export async function makeWebStream(env: NodeJS.ProcessEnv, project: string, input: NativeIdentity, site: { name: string; url: string },
  deps: GoogleDeps = { gcloud: runGcloud, fetch }, pause = (ms: number) => new Promise<void>(done => { setTimeout(done, ms) })): Promise<{ measurementId: string; propertyId: string; label: string }> {
  const identity = googleIdentity({ ...input, quotaProject: project })
  requireRelease(identity.quotaProject, 'Enter a Google Cloud project ID for quota.')
  const token = await googleToken(profileEnv(env, 'Open a named profile to use its gcloud sign-in.'), { account: identity.account }, deps,
    'https://www.googleapis.com/auth/cloud-platform', invalidInventory)
  const root = 'https://firebase.googleapis.com/v1beta1/', home = 'projects/' + project
  const ask = (path: string, body?: Fields) => google(deps.fetch, root + path, token, streamRefused, body, project, invalidInventory)
  const finish = async (work: Fields) => {
    const { name } = work
    for (let tries = 40; work.done !== true; tries--) {
      requireRelease(operationName(name), invalidInventory)
      requireRelease(tries > 0, 'Google service unavailable. Try again later.')
      await pause(3000)
      work = await ask(name)
    }
    requireRelease(!work.error, streamRefused)
  }
  const { analyticsProperty: property } = await ask(home + '/analyticsDetails')
  requireRelease(object(property) && typeof property.id === 'string' && /^[1-9]\d{0,19}$/.test(property.id), analyticsUnlinked)
  const propertyId = property.id
  const find = async () => {
    let page = ''
    for (let n = 0; n < 20; n++) {
      const { apps, nextPageToken } = await ask(home + '/webApps?pageSize=100' + (page && '&pageToken=' + encodeURIComponent(page)))
      const app = (Array.isArray(apps) ? apps as Fields[] : []).find(row => row?.displayName === site.name && row.state !== 'DELETED')
      if (app) return typeof app.appId === 'string' && /^[\w:.-]{1,200}$/.test(app.appId) ? app.appId : undefined
      if (typeof nextPageToken !== 'string' || !nextPageToken) return
      page = nextPageToken
    }
  }
  let app = await find()
  if (!app) {
    await finish(await ask(home + '/webApps', { displayName: site.name, appUrls: [site.url] }))
    // A new app can take a moment to show in the list.
    for (let tries = 0; tries < 6 && !(app = await find()); tries++) await pause(3000)
  }
  requireRelease(app, 'Google has not made the measurement ID yet. Try again in a few minutes.')
  for (let tries = 0; tries < 12; tries++) {
    const { measurementId } = await ask(home + '/webApps/' + app + '/config')
    if (typeof measurementId === 'string' && /^G-[A-Z0-9]{4,12}$/.test(measurementId))
      return { measurementId, propertyId, label: typeof property.displayName === 'string' && property.displayName ? property.displayName : propertyId }
    // Linking the same property once more makes Google add the streams that are still missing.
    if (tries === 3) await finish(await ask(home + ':addGoogleAnalytics', { analyticsPropertyId: propertyId }))
    else await pause(5000)
  }
  throw new ReleaseError('Google has not made the measurement ID yet. Try again in a few minutes.')
}

export const invalidInventory = 'Unexpected Google inventory response. Try again.'

// Bind the bearer to a single fixed API and verified identity for all pages.
// Callers receive a GET function, never a token or an arbitrary URL callback.
export async function googleInventoryReader(env: NodeJS.ProcessEnv, id: keyof typeof inventoryApi, input: NativeIdentity,
  deps: GoogleDeps = { gcloud: runGcloud, fetch }) {
  requireRelease(typeof id === 'string' && Object.hasOwn(inventoryApi, id), invalidInventory)
  const api = inventoryApi[id]
  const identity = googleIdentity(input)
  const scoped = profileEnv(env, 'Open a Planaria profile to discover Google resources.')
  const token = await googleToken(scoped, identity, deps, api.scope, invalidInventory)
  return (query: URLSearchParams) => google(deps.fetch, api.endpoint + '?' + query, token,
    api.denied, undefined, identity.quotaProject, invalidInventory)
}

/**
 * The public G- number of a property's website stream, so the owner does not have to look for it. Undefined when the
 * property has no website stream or more than one, because then only the owner knows which one is meant.
 */
export async function ga4WebStream(env: NodeJS.ProcessEnv, propertyId: string, input: NativeIdentity,
  deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<string | undefined> {
  const { propertyId: id, ...identity } = ga4Binding({ ...input, propertyId })
  const token = await googleToken(profileEnv(env, 'Open a Planaria profile to discover Google resources.'), identity, deps, readonlyScope, invalidInventory)
  const data = await google(deps.fetch, 'https://analyticsadmin.googleapis.com/v1beta/properties/' + id + '/dataStreams?pageSize=50', token,
    inventoryApi.ga4.denied, undefined, identity.quotaProject, invalidInventory)
  const streams = Array.isArray(data.dataStreams) ? data.dataStreams as Fields[] : []
  const found = streams.flatMap(row => {
    const value = object(row?.webStreamData) ? row.webStreamData.measurementId : undefined
    return typeof value === 'string' && /^G-[A-Z0-9]{4,16}$/.test(value) ? [value] : []
  })
  return found.length === 1 ? found[0] : undefined
}

function parseReport(data: Fields, propertyId: string, config: Ga4Config): Ga4Report {
  const { dimension, metrics } = ga4Templates[config.template]
  const { dimensionHeaders, metricHeaders, rows = [], rowCount = 0, metadata = {} } = data
  requireRelease(Array.isArray(dimensionHeaders) && dimensionHeaders.length === 1 &&
    dimensionHeaders[0]?.name === dimension && Array.isArray(metricHeaders) && metricHeaders.length === metrics.length &&
    metrics.every((metric, index) => metricHeaders[index]?.name === metric &&
      ['TYPE_INTEGER', 'TYPE_FLOAT'].includes(metricHeaders[index].type)), badResponse)
  requireRelease(Array.isArray(rows) && typeof rowCount === 'number' && Number.isSafeInteger(rowCount) &&
    rowCount >= 0 && rows.length === Math.min(limit, rowCount), badResponse)
  const values = rows.map(row => {
    const labels = row?.dimensionValues
    const cells = row?.metricValues
    requireRelease(Array.isArray(labels) && labels.length === 1 && Array.isArray(cells) && cells.length === metrics.length, badResponse)
    const label = labels[0]?.value
    requireRelease(typeof label === 'string' && label.length <= 256 && !/[\x00-\x1f\x7f]/.test(label) &&
      (dimension !== 'date' || /^\d{8}$/.test(label)), badResponse)
    return [label, ...cells.map(cell => {
      const value = cell?.value
      requireRelease(typeof value === 'string' && value.length <= 64 && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) &&
        Number.isFinite(Number(value)), badResponse)
      return value
    })]
  })
  requireRelease(object(metadata), badResponse)
  const { timeZone, subjectToThresholding = false, dataLossFromOtherRow = false, samplingMetadatas = [] } = metadata
  requireRelease((timeZone === undefined || (typeof timeZone === 'string' && /^[\w/+:.-]{1,80}$/.test(timeZone))) &&
    typeof subjectToThresholding === 'boolean' && typeof dataLossFromOtherRow === 'boolean' &&
    Array.isArray(samplingMetadatas), badResponse)
  return {
    propertyId, config, at: Date.now(), timeZone, headers: [dimension, ...metrics], rows: values, rowCount,
    thresholded: subjectToThresholding, sampled: samplingMetadatas.length > 0, otherRow: dataLossFromOtherRow
  }
}

export async function runGa4Report(env: NodeJS.ProcessEnv, binding: Ga4Binding, config: Ga4Config,
  deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<Ga4Report> {
  const target = ga4Binding(binding)
  const selected = ga4Config(config)
  const { dimension, metrics } = ga4Templates[selected.template]
  const token = await googleToken(profileEnv(env), target, deps)
  const order = { dimension: { dimensionName: dimension } }
  const url = 'https://analyticsdata.googleapis.com/v1beta/properties/' + target.propertyId + ':runReport'
  const result = await google(deps.fetch, url, token,
    'Check the Analytics Data API, property ID, Viewer access, analytics.readonly scope and quota project.', {
      dateRanges: [{ startDate: selected.days + 'daysAgo', endDate: 'yesterday' }],
      dimensions: [{ name: dimension }], metrics: metrics.map(name => ({ name })),
      orderBys: dimension === 'date' ? [order] : [{ metric: { metricName: metrics[0] }, desc: true }, order],
      limit: String(limit)
    }, target.quotaProject)
  return parseReport(result, target.propertyId, selected)
}

/**
 * How often one event was seen in the last 30 minutes, from GA4's realtime report. Read only: it uses the same
 * analytics.readonly sign-in as the reports and creates nothing in the property.
 */
export async function ga4RealtimeCount(env: NodeJS.ProcessEnv, binding: Ga4Binding, eventName: string,
  deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<number> {
  const target = ga4Binding(binding)
  requireRelease(/^[a-z][a-z0-9_]{0,39}$/.test(eventName), badResponse)
  const token = await googleToken(profileEnv(env), target, deps)
  const url = 'https://analyticsdata.googleapis.com/v1beta/properties/' + target.propertyId + ':runRealtimeReport'
  const result = await google(deps.fetch, url, token,
    'Check the Analytics Data API, property ID, Viewer access, analytics.readonly scope and quota project.', {
      dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }],
      dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: eventName } } },
      minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }]
    }, target.quotaProject)
  const rows = Array.isArray(result.rows) ? result.rows as Fields[] : []
  return rows.reduce((sum, row) => {
    const label = (row?.dimensionValues as Fields[] | undefined)?.[0]?.value
    const value = Number((row?.metricValues as Fields[] | undefined)?.[0]?.value)
    return label === eventName && Number.isFinite(value) ? sum + value : sum
  }, 0)
}

// ── The dashboard ────────────────────────────────────────────────────────────────────────────────────────────
const totalMetrics = ['activeUsers', 'sessions', 'screenPageViews', 'keyEvents']
const topRows = 10
const dataDenied = 'Check the Analytics Data API, property ID, Viewer access, analytics.readonly scope and quota project.'
export const readerOutside = 'Google Analytics does not let Planaria’s reading address in yet. Open Google Analytics under Accounts and add the address shown there as a Viewer.'
const refusal = (target: Ga4Binding) => target.serviceAccount ? readerOutside : dataDenied

function table(data: Fields, dimension: string | undefined, metrics: readonly string[], signed = false) {
  const { dimensionHeaders = [], metricHeaders, rows = [], rowCount = 0 } = data
  // Without a dimension Google leaves the headers out as well when there is nothing to count yet.
  if (!dimension && metricHeaders === undefined && data.dimensionHeaders === undefined && data.rows === undefined && rowCount === 0 &&
    /^analyticsData#run(?:Realtime)?Report$/.test(String(data.kind))) return { total: 0, rows: [] }
  requireRelease(Array.isArray(dimensionHeaders) && Array.isArray(metricHeaders) && Array.isArray(rows) && typeof rowCount === 'number' &&
    dimensionHeaders.map(row => row?.name).join() === (dimension ?? '') && metricHeaders.map(row => row?.name).join() === metrics.join(), badResponse)
  return { total: rowCount, rows: (rows as Fields[]).map(row => {
    const label = dimension ? (row?.dimensionValues as Fields[] | undefined)?.[0]?.value : ''
    const cells = row?.metricValues
    requireRelease(typeof label === 'string' && Array.isArray(cells) && cells.length === metrics.length, badResponse)
    const values = (cells as Fields[]).map(cell => {
      const value = typeof cell?.value === 'string' && cell.value !== '' ? Number(cell.value) : NaN
      requireRelease(Number.isFinite(value) && (signed || value >= 0), badResponse)
      return value
    })
    return { label: label.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 200), values }
  }) }
}

/** What Google says about the numbers themselves: the time zone of their days, and what is missing from them. */
function remarks(reports: Fields[]): { timeZone?: string; notes: BoardNote[] } {
  const notes = new Set<BoardNote>()
  let timeZone: string | undefined
  for (const { metadata } of reports) {
    if (!object(metadata)) continue
    if (typeof metadata.timeZone === 'string' && /^[\w/+:.-]{1,80}$/.test(metadata.timeZone)) timeZone = metadata.timeZone
    if (metadata.subjectToThresholding === true) notes.add('thresholded')
    if (metadata.dataLossFromOtherRow === true) notes.add('otherRow')
    if (Array.isArray(metadata.samplingMetadatas) && metadata.samplingMetadatas.length) notes.add('sampled')
  }
  return { timeZone, notes: [...notes] }
}

/** Fill the chosen cards. Totals are asked for on their own: visitors of single days or rows must never be added up. */
export async function readGa4Board(env: NodeJS.ProcessEnv, binding: Ga4Binding, days: BoardDays, wanted: CardId[],
  deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<Board> {
  const target = ga4Binding(binding)
  requireRelease(boardDays.includes(days), 'Choose the cards and period of this dashboard.')
  const token = await googleToken(profileEnv(env), target, deps)
  const range = (first: number, last: number) => ({ dateRanges: [{ startDate: first + 'daysAgo', endDate: last === 1 ? 'yesterday' : last + 'daysAgo' }] })
  const sum = { metrics: totalMetrics.map(name => ({ name })) }
  const requests: Fields[] = [{ ...range(days, 1), ...sum }, { ...range(days * 2, days + 1), ...sum }, ...wanted.map(id => {
    const { dimension, metrics } = cards[id].ga4
    const byLabel = { dimension: { dimensionName: dimension } }
    return { ...range(days, 1), dimensions: [{ name: dimension }], metrics: metrics.map(name => ({ name })),
      orderBys: id === 'trend' ? [byLabel] : [{ metric: { metricName: metrics[0] }, desc: true }, byLabel], limit: String(id === 'trend' ? 100 : topRows) }
  })]
  const url = 'https://analyticsdata.googleapis.com/v1beta/properties/' + target.propertyId + ':batchRunReports'
  const reports: Fields[] = []
  // Google takes at most five reports in one call.
  for (let i = 0; i < requests.length; i += 5) {
    const part = requests.slice(i, i + 5)
    const answer = await google(deps.fetch, url, token, refusal(target), { requests: part }, target.quotaProject)
    requireRelease(Array.isArray(answer.reports) && answer.reports.length === part.length && answer.reports.every(object), badResponse)
    reports.push(...answer.reports as Fields[])
  }
  const [now, before] = reports.slice(0, 2).map(report => table(report, undefined, totalMetrics).rows[0]?.values ?? totalMetrics.map(() => 0))
  return {
    source: 'ga4', target: target.propertyId, days, at: Date.now(), ...remarks(reports),
    totals: totalMetrics.map((metric, i) => ({ metric, value: now[i], before: before[i] })),
    cards: wanted.map((id, i): Card => {
      const { dimension, metrics } = cards[id].ga4
      const { rows, total } = table(reports[i + 2], dimension, metrics)
      return { id, metrics: [...metrics], more: total > rows.length, rows: id !== 'trend' ? rows : rows.map(row => {
        requireRelease(/^\d{8}$/.test(row.label), badResponse)
        return { ...row, label: row.label.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') }
      }) }
    })
  }
}

/** Every field this property can report on, with the owner's custom dimensions and metrics. */
export async function readGa4Catalog(env: NodeJS.ProcessEnv, binding: Ga4Binding, deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<Ga4Catalog> {
  const target = ga4Binding(binding), token = await googleToken(profileEnv(env), target, deps)
  const data = await google(deps.fetch, 'https://analyticsdata.googleapis.com/v1beta/properties/' + target.propertyId + '/metadata', token, refusal(target), undefined, target.quotaProject)
  const text = (value: unknown) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f-\x9f]|\p{Bidi_Control}/gu, ' ').trim().slice(0, 100) : ''
  const list = (rows: unknown): Ga4CatalogField[] => {
    requireRelease(Array.isArray(rows) && rows.every(object), badResponse)
    // A metric with a blocked reason holds costs or revenue that this account may not see.
    return (rows as Fields[]).flatMap(row => !fieldId(row.apiName) || (Array.isArray(row.blockedReasons) && row.blockedReasons.length) ? []
      : [{ id: row.apiName, name: text(row.uiName) || row.apiName, group: text(row.category) || 'Other', ...(row.customDefinition === true ? { custom: true as const } : {}) }])
  }
  return { propertyId: target.propertyId, dimensions: list(data.dimensions), metrics: list(data.metrics) }
}

const inOrder = /^(?:date|year|month|week|yearMonth|yearWeek|day|dayOfWeek|hour)$/
const kindOf = (id: string, type: unknown): NumberKind => /Rate(?::|$)/.test(id) ? 'percent' : type === 'TYPE_CURRENCY' ? 'money' : type === 'TYPE_SECONDS' ? 'seconds' : 'number'
/** Each report is asked for on its own. Google refuses some pairs of fields, and one such report must not take the others with it. */
export async function readGa4Reports(env: NodeJS.ProcessEnv, binding: Ga4Binding, wanted: OwnReport[], board: BoardDays,
  deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<OwnResult[]> {
  const target = ga4Binding(binding), reports = parseReports(wanted)
  requireRelease(boardDays.includes(board), 'Choose the cards and period of this dashboard.')
  if (!reports.length) return []
  const token = await googleToken(profileEnv(env), target, deps)
  const url = 'https://analyticsdata.googleapis.com/v1beta/properties/' + target.propertyId + ':runReport'
  const read = async (report: OwnReport): Promise<OwnResult> => {
    const { dimension, metrics, filter, chart } = report, days = report.days ?? board, ids = metrics.map(row => row.id)
    const byLabel = { dimension: { dimensionName: dimension.id } }
    const match = filter && { filter: { fieldName: filter.field.id, stringFilter: { matchType: filter.match === 'contains' ? 'CONTAINS' : 'EXACT', value: filter.value, caseSensitive: false } } }
    const base = { report, days, at: Date.now() }
    try {
      const data = await google(deps.fetch, url, token, refusal(target), {
        dateRanges: [{ startDate: days + 'daysAgo', endDate: 'yesterday' }], dimensions: [{ name: dimension.id }], metrics: ids.map(name => ({ name })),
        ...(match ? { dimensionFilter: filter!.match === 'not' ? { notExpression: match } : match } : {}),
        orderBys: inOrder.test(dimension.id) ? [byLabel] : [{ metric: { metricName: ids[0] }, desc: true }, byLabel], limit: String(inOrder.test(dimension.id) ? 100 : chart === 'bars' ? topRows : 50)
      }, target.quotaProject)
      const { rows, total } = table(data, dimension.id, ids, true), currency = object(data.metadata) ? data.metadata.currencyCode : undefined
      return { ...base, ...remarks([data]), ...(typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? { currency } : {}), more: total > rows.length,
        kinds: (data.metricHeaders as Fields[]).map((row, i) => kindOf(ids[i], row.type)),
        rows: dimension.id === 'date' ? rows.map(row => ({ ...row, label: row.label.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') })) : rows }
    } catch (error) {
      if (!(error instanceof ReleaseError)) throw error
      return { ...base, notes: [], kinds: [], rows: [], more: false, error: error.message.startsWith('GA4 rejected the report') ? fieldsRefused : error.message }
    }
  }
  const results: OwnResult[] = []
  for (let i = 0; i < reports.length; i += 5) results.push(...await Promise.all(reports.slice(i, i + 5).map(read)))
  return results
}
export const fieldsRefused = 'Google cannot combine these fields, or one of them no longer exists. Change the fields and try again.'

/** The last 30 minutes, from the realtime reports. Visitors of single minutes or rows are never added up. */
export async function readGa4Live(env: NodeJS.ProcessEnv, binding: Ga4Binding, deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<Live> {
  const target = ga4Binding(binding), token = await googleToken(profileEnv(env), target, deps)
  const url = 'https://analyticsdata.googleapis.com/v1beta/properties/' + target.propertyId + ':runRealtimeReport'
  const ask = async (metric: string, dimension?: string, limit = 8) => {
    const answer = await google(deps.fetch, url, token, refusal(target), { metrics: [{ name: metric }], ...(dimension ? { dimensions: [{ name: dimension }], orderBys: [{ metric: { metricName: metric }, desc: true }], limit: String(limit) } : {}) }, target.quotaProject)
    return table(answer, dimension, [metric]).rows
  }
  const [all, minutes, pages, events, countries] = await Promise.all([ask('activeUsers'), ask('activeUsers', 'minutesAgo', 30), ask('screenPageViews', 'unifiedScreenName'), ask('eventCount', 'eventName'), ask('activeUsers', 'country')])
  const by = new Map(minutes.map(row => [Number(row.label), row.values[0]]))
  const list = (id: Live['lists'][number]['id'], rows: typeof pages) => ({ id, rows: rows.map(row => ({ label: row.label, value: row.values[0] })) })
  return { source: 'ga4', target: target.propertyId, at: Date.now(), visitors: all[0]?.values[0] ?? 0, minutes: Array.from({ length: 30 }, (_, i) => by.get(29 - i) ?? 0),
    lists: [list('pages', pages), list('events', events), list('countries', countries)] }
}

/** The days around a version, from the same property and sign-in as the dashboard. */
export function ga4Loop(env: NodeJS.ProcessEnv, binding: Ga4Binding, deps: GoogleDeps = { gcloud: runGcloud, fetch }): LoopReader {
  const target = ga4Binding(binding)
  const metrics = ['totalUsers']
  const ask = async (requests: Fields[]) => {
    const token = await googleToken(profileEnv(env), target, deps)
    const answer = await google(deps.fetch, 'https://analyticsdata.googleapis.com/v1beta/properties/' + target.propertyId + ':batchRunReports', token, refusal(target), { requests }, target.quotaProject)
    requireRelease(Array.isArray(answer.reports) && answer.reports.length === requests.length && answer.reports.every(object), badResponse)
    const reports = answer.reports as Fields[], { timeZone, notes } = remarks(reports)
    return { reports, timeZone, notes }
  }
  return {
    async daily(days) {
      const { reports, timeZone, notes } = await ask([{ dateRanges: [{ startDate: days + 'daysAgo', endDate: 'yesterday' }], dimensions: [{ name: 'date' }], metrics: [{ name: 'totalUsers' }],
        orderBys: [{ dimension: { dimensionName: 'date' } }], limit: '100' }])
      return { timeZone, notes, rows: table(reports[0], 'date', metrics).rows.map(({ label, values }) => {
        requireRelease(/^\d{8}$/.test(label), badResponse)
        return { day: label.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'), visitors: values[0] }
      }) }
    },
    async people(spans, event) {
      const only = event ? { dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: event, caseSensitive: true } } } } : undefined
      const { reports, notes } = await ask(spans.flatMap(({ from, to }) => {
        const all = { dateRanges: [{ startDate: from, endDate: to }], metrics: [{ name: 'totalUsers' }] }
        return only ? [all, { ...all, ...only }] : [all]
      }))
      const value = (at: number) => table(reports[at], undefined, metrics).rows[0]?.values[0] ?? 0
      return { notes, counts: only ? [{ visitors: value(0), matched: value(1) }, { visitors: value(2), matched: value(3) }] : [{ visitors: value(0) }, { visitors: value(1) }] }
    }
  }
}

// ── Settings of the property ─────────────────────────────────────────────────────────────────────────────────
// Google offers no interface that creates reports or dashboards on its own site. Key events and custom dimensions are
// what can be set, and they decide what its reports are able to show.
const adminDenied = 'Check the Analytics Admin API, property access and quota project.'
async function setupOf(request: Request, token: string, { propertyId, quotaProject }: Ga4Binding): Promise<Ga4Setup> {
  const list = async (kind: 'keyEvents' | 'customDimensions') => {
    const found: Fields[] = []
    let page = ''
    for (let i = 0; i < 5; i++) {
      const data = await google(request, 'https://analyticsadmin.googleapis.com/v1beta/properties/' + propertyId + '/' + kind + '?pageSize=200' +
        (page && '&pageToken=' + encodeURIComponent(page)), token, adminDenied, undefined, quotaProject)
      const rows = data[kind] ?? []
      requireRelease(Array.isArray(rows) && rows.every(object), badResponse)
      found.push(...rows as Fields[])
      if (typeof data.nextPageToken !== 'string' || !data.nextPageToken) return found
      page = data.nextPageToken
    }
    throw new ReleaseError(badResponse)
  }
  const text = (value: unknown) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 100) : ''
  return {
    propertyId,
    keyEvents: (await list('keyEvents')).map(row => ({ event: text(row.eventName), counting: text(row.countingMethod) })),
    dimensions: (await list('customDimensions')).map(row => ({ parameter: text(row.parameterName), name: text(row.displayName), scope: text(row.scope) }))
  }
}

export async function readGa4Setup(env: NodeJS.ProcessEnv, binding: Ga4Binding, deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<Ga4Setup> {
  const target = ga4Binding(binding)
  return setupOf(deps.fetch, await googleToken(profileEnv(env), target, deps), target)
}

/** Add what is missing, then read the settings back. Existing entries are left alone, and nothing is ever removed. */
export async function applyGa4Setup(env: NodeJS.ProcessEnv, binding: Ga4Binding, changes: Ga4Change[],
  deps: GoogleDeps = { gcloud: runGcloud, fetch }): Promise<Ga4Setup> {
  const target = ga4Binding(binding)
  const wanted = changes.map(parseChange)
  const token = await googleToken(profileEnv(env), target, deps, editScope)
  const before = await setupOf(deps.fetch, token, target)
  const base = 'https://analyticsadmin.googleapis.com/v1beta/properties/' + target.propertyId + '/'
  const denied = 'Google Analytics refused the change. This account needs the Editor role on the property.'
  for (const change of wanted.filter(change => !hasChange(before, change))) {
    if (change.kind === 'keyEvent') await google(deps.fetch, base + 'keyEvents', token, denied, { eventName: change.event, countingMethod: change.counting }, target.quotaProject)
    else await google(deps.fetch, base + 'customDimensions', token, denied, { parameterName: change.parameter, displayName: change.name, scope: change.scope }, target.quotaProject)
  }
  const after = await setupOf(deps.fetch, token, target)
  requireRelease(wanted.every(change => hasChange(after, change)), 'Google accepted the changes but does not list them yet. Read the settings again in a minute.')
  return after
}

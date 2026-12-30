// The services as their own command-line tools see them. Each adapter answers two questions, who is signed in and
// what can that account use, and starts the tool's own sign-in. The provider's tool manages the credentials.
// Resource readers consume short-lived tokens in memory and never return them to the renderer.
import { githubDevicePage } from '../domain/verification'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Inventory } from '../domain/accounts'
import type { ServiceId, Target, Trouble } from '../domain/infrastructure'
import { StepStop } from '../domain/publish'
import type { Cloudflare, DevicePrompt } from '../publish/cloudflare'
import { runCommand, type Result, type RunCommand, type RunOptions } from '../publish/commands'
import { boundedFile, ReleaseError } from '../release/manifest'
import { addFirebase, analyticsOff, firebaseOff, firebaseRefused, ga4WebStream, makeWebStream } from './ga4'
import { discoverGitHub } from './github-discovery'
import { discoverGoogle } from './google-discovery'
import { gcloudCommand, profileProgram } from './tool-folders'

/** A reading that could not be finished. What was already known travels with it. */
export class Unreadable extends Error {
  constructor(readonly trouble: Trouble, readonly known: { account?: string; accounts?: string[] } = {}) { super(trouble) }
}
export interface ToolReading {
  account: string
  accounts: string[]
  targets: Target[]
  partial?: boolean
  /** What the account can use, in the form the Resources panel lists. Without it the targets are used. */
  inventory?: Inventory
}
/** What a service needs to know about the others. GA4 uses the Google account and project of the Google Cloud row. */
export interface ToolContext { account?: string; project?: string; serviceAccount?: string }
export interface SignInOptions {
  elsewhere: boolean
  workflows?: boolean
  observeBrowser?: boolean
  signal: AbortSignal
  /** A page to open, with a code to type there or a code to bring back. */
  show(prompt: { page: string; code?: string; wantsCode?: boolean; alreadyOpen?: true }): void
  /** The code the owner brings back from the page. */
  answer: Promise<string>
}
export interface InfrastructureTool {
  /** Local file check only. Never start a CLI or contact a provider here. */
  installed?(): boolean
  /** Whether there is a profile-local sign-in to check before initiating a new one. */
  existingLogin?(): boolean
  read(context: ToolContext): Promise<ToolReading>
  signIn(options: SignInOptions, context: ToolContext): Promise<void>
  /** Make another account that already signed in here the active one. */
  use?(account: string): Promise<void>
  /** Called when the owner chooses a default, for what the tool itself should remember or can still tell. */
  chosen?(target: Target, context: ToolContext): Promise<Target>
  /** The one repair Planaria can do itself, after the owner approved it. */
  fix?(context: ToolContext): Promise<void>
  /** Make the service account that reads for this profile, after the owner approved it. Answers its email. */
  prepare?(context: ToolContext): Promise<string>
  /** Make the public number that counts visits to one website, after the owner approved it. */
  count?(context: ToolContext, site: { name: string; url: string }): Promise<{ measurementId: string; propertyId: string; label: string }>
}

export const offline = /fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|error connecting|could not (?:reach|resolve)|no such host|dial tcp|connection (?:refused|reset|error)|network is unreachable|timed? ?out|Max retries|ProxyError|SSLError/i
const login = /^[a-z0-9][a-z0-9_-]{0,38}$/i
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface ToolOptions { env: NodeJS.ProcessEnv; run?: RunCommand }
type Extra = Pick<RunOptions, 'signal' | 'timeout' | 'onOutput' | 'answer'>

/** A sign-in ends well, is given up, or fails for a reason the owner can do something about. */
export async function finish(work: Promise<Result>, signal: AbortSignal) {
  let result: Result
  try { result = await work } catch (error) {
    if (signal.aborted) throw new Unreadable('cancelled')
    throw new Unreadable(/Timed out/.test(String(error)) ? 'timeout' : 'tool')
  }
  if (!result.code) return
  throw new Unreadable(/access_denied|rejected|denied|not consented|cancell?ed/i.test(result.output) ? 'cancelled'
    : /expired|timed out before/i.test(result.output) ? 'timeout' : offline.test(result.output) ? 'offline' : 'unexpected')
}

// ── GitHub ───────────────────────────────────────────────────────────────────────────────────────────────────
export function githubCommand({ env, run = runCommand }: ToolOptions) {
  // Tokens and settings of the program that started Planaria must not win over this profile's sign-in.
  const own: NodeJS.ProcessEnv = { ...env, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false', NO_COLOR: '1' }
  // gh --web may try an additional system browser. Planaria handles the device page itself.
  own.GH_BROWSER = own.BROWSER = process.platform === 'win32' ? 'where.exe' : '/usr/bin/true'
  for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_DEBUG']) delete own[key]
  return (args: string[], extra: Extra = {}) => {
    const file = profileProgram('gh', env)
    if (!file) throw new Unreadable('tool')
    return run(file, args, { cwd: env.HOME!, env: own, timeout: 20_000, ...extra })
  }
}
export function githubTool(options: ToolOptions, discover = discoverGitHub): InfrastructureTool {
  const { env } = options
  const gh = githubCommand(options)
  return {
    installed: () => !!profileProgram('gh', env),
    async read({ account: expected }) {
      const status = await gh(['auth', 'status', '--hostname', 'github.com']).catch(asOffline)
      const accounts = [...new Set([...status.output.matchAll(/github\.com (?:account|as) ([A-Za-z0-9][\w-]{0,38}) /g)].map(row => row[1].toLowerCase()))]
      if (!accounts.length) throw new Unreadable(offline.test(status.output) ? 'offline' : 'signed-out')
      const who = await gh(['api', 'user', '--jq', '.login']).catch(asOffline)
      const account = who.output.trim().toLowerCase()
      if (who.code || !login.test(account)) throw new Unreadable(offline.test(who.output) ? 'offline' : /HTTP 40[13]|Bad credentials|gh auth login/i.test(who.output) ? 'expired' : 'unexpected', { accounts })
      const known = { account, accounts: accounts.includes(account) ? accounts : [account, ...accounts] }
      if (expected && account !== expected) return { ...known, targets: [] }
      const [orgs, inventory] = await Promise.all([
        gh(['api', 'user/orgs?per_page=100', '--jq', '.[].login']).then(r => r.code ? [] : r.output.split(/\s+/).filter(v => login.test(v)), () => []),
        discover(env, account).catch(() => { throw new Unreadable('denied', known) })
      ])
      return { ...known, targets: [account, ...orgs.filter(v => v.toLowerCase() !== account)].map(id => ({ id, label: id })), inventory }
    },
    async signIn({ elsewhere, signal, show, workflows }) {
      let shown = false
      await finish(gh(['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key',
        ...(workflows ? ['--scopes', 'workflow'] : []), '--web'], {
        signal, timeout: 900_000,
        onOutput: text => {
          // Two wordings: “First copy your one-time code: X”, and “One-time code (X) copied to clipboard” where gh can reach one.
          const code = /one-time code:? \(?([A-Z0-9]{4}-[A-Z0-9]{4})\b/i.exec(text)?.[1]
          if (code && !shown) { shown = true; show({ page: githubDevicePage, code: code.toUpperCase() }) }
        }
      }), signal)
      void elsewhere // GitHub's code works from any device, so there is only one way.
    },
    async use(account) {
      if (!login.test(account) || (await gh(['auth', 'switch', '--hostname', 'github.com', '--user', account])).code) throw new Unreadable('expired')
    }
  }
}
const asOffline = (error: unknown): never => { throw error instanceof Unreadable ? error : new Unreadable('offline') }

// ── Google ───────────────────────────────────────────────────────────────────────────────────────────────────
/** What the existing Google readers say, as one of the page's troubles. */
function googleTrouble(error: unknown, analytics: boolean): Trouble {
  const text = error instanceof ReleaseError ? error.message : ''
  if (text === analyticsOff) return 'api-off'
  if (text === firebaseOff) return 'firebase-off'
  if (text === firebaseRefused) return 'firebase-terms'
  if (/^Google (?:request failed|service unavailable|quota)/.test(text)) return 'offline'
  if (/^Could not verify the bound Google email/.test(text)) return analytics ? 'other-user' : 'expired'
  if (/^(?:Sign in to gcloud|Google authorization expired|Google did not return)/.test(text)) return 'expired'
  if (/^Check this profile’s Google ADC/.test(text)) return 'expired'
  if (/^Check the/.test(text)) return 'denied'
  return 'unexpected'
}
const analyticsScopes = ['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/cloud-platform', 'https://www.googleapis.com/auth/analytics.readonly']

/**
 * Let this profile change Analytics settings. Google decides on its own page whether it grants that to gcloud. gcloud
 * replaces the saved sign-in only after the page was accepted.
 */
export async function allowAnalyticsChanges(options: ToolOptions, open: (page: string) => Promise<void>) {
  const file = join(options.env.CLOUDSDK_CONFIG ?? '', 'application_default_credentials.json')
  if (existsSync(file) && /"impersonated_service_account"/.test(boundedFile(file)))
    throw new ReleaseError('This profile’s Google application sign-in belongs to a cloud setup. Bind a service account that is an Editor of the property instead.')
  const stop = new AbortController()
  let failed: unknown
  try {
    await gcloudTool(options).signIn(['auth', 'application-default', 'login', '--disable-quota-project',
      '--scopes=' + [...analyticsScopes, 'https://www.googleapis.com/auth/analytics.edit'].join(',')], {
      elsewhere: false, signal: stop.signal, answer: new Promise(() => {}),
      show: ({ page }) => { void open(page).catch(error => { failed = error; stop.abort() }) }
    })
  } catch (error) {
    if (failed) throw failed
    if (!(error instanceof Unreadable)) throw error
    throw new ReleaseError(error.trouble === 'tool' ? 'Install the Google Cloud CLI first.' : 'Google did not grant the change permission. The earlier sign-in may still work. Read the dashboard to check.')
  }
}

export function gcloudTool({ env, run = runCommand }: ToolOptions) {
  const windows = process.platform === 'win32'
  // gcloud opens a browser itself. Give it one that does nothing and open its page in this profile's own Chrome.
  const quiet = windows ? undefined : ['/usr/bin/true', '/bin/true'].find(existsSync)
  const own: NodeJS.ProcessEnv = {
    ...env, CLOUDSDK_CORE_DISABLE_PROMPTS: '1', CLOUDSDK_CORE_DISABLE_USAGE_REPORTING: 'true', CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true',
    CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK: 'true', ...(quiet ? { BROWSER: quiet, DISPLAY: env.DISPLAY ?? ':0' } : {})
  }
  for (const key of ['GOOGLE_APPLICATION_CREDENTIALS', 'CLOUDSDK_AUTH_ACCESS_TOKEN', 'CLOUDSDK_AUTH_ACCESS_TOKEN_FILE', 'CLOUDSDK_CORE_ACCOUNT', 'CLOUDSDK_CORE_PROJECT']) delete own[key]
  const gcloud = (args: string[], extra: Extra = {}) => {
    if (!profileProgram('gcloud', env)) throw new Unreadable('tool')
    const { file, args: before } = gcloudCommand(env)
    return run(file, [...before, ...args, '--quiet'], { cwd: env.HOME!, env: own, timeout: 30_000, ...extra })
  }
  /** gcloud's list has one line per account, and the active one is marked. */
  async function accounts() {
    const { output } = await gcloud(['auth', 'list', '--format=value(account,status)']).catch(asOffline)
    const rows = output.split('\n').map(line => line.trim().split(/\s+/)).filter(([account]) => email.test(account ?? '') && !account.endsWith('.gserviceaccount.com'))
    return { accounts: rows.map(([account]) => account.toLowerCase()), account: rows.find(([, status]) => status === 'ACTIVE' || status === '*')?.[0].toLowerCase() }
  }
  async function signIn(args: string[], { elsewhere, signal, show, answer, observeBrowser }: SignInOptions) {
    let shown = false
    await finish(gcloud([...args, ...(elsewhere ? ['--no-launch-browser'] : [])], {
      signal, timeout: 600_000, ...(elsewhere ? { answer } : {}),
      onOutput: text => {
        const page = /https:\/\/accounts\.google\.com\/o\/oauth2\/(?:v2\/)?auth\?\S+(?=\s)/.exec(text)?.[0]
        // On Windows gcloud has already opened the page in the system's browser.
        if (page && !shown) {
          shown = true
          if (elsewhere || !windows || observeBrowser)
            show({ page, ...(elsewhere ? { wantsCode: true } : windows ? { alreadyOpen: true } : {}) })
        }
      }
    }), signal)
  }
  return { gcloud, accounts, signIn }
}

export function googleCloudTool(options: ToolOptions, discover = discoverGoogle): InfrastructureTool {
  const { gcloud, accounts, signIn } = gcloudTool(options)
  return {
    installed: () => !!profileProgram('gcloud', options.env),
    async read({ account, project, serviceAccount }) {
      const known = await accounts()
      if (!known.account) throw new Unreadable('signed-out', known)
      if (account && known.account !== account) return { account: known.account, accounts: known.accounts, targets: [] }
      try {
        const inventory = await discover(options.env, 'gcp', { account: known.account,
          ...(project ? { quotaProject: project } : {}), ...(serviceAccount ? { serviceAccount } : {}) })
        return { account: known.account, accounts: known.accounts, inventory, partial: inventory.truncated,
          targets: inventory.resources.filter(row => !row.readOnly).map(row => ({ id: row.target, label: row.label || row.target })) }
      } catch (error) { throw new Unreadable(googleTrouble(error, false), known) }
    },
    signIn: request => signIn(['auth', 'login', '--brief'], request),
    async use(account) {
      if (!email.test(account) || (await gcloud(['config', 'set', 'account', account])).code) throw new Unreadable('expired')
    },
    // Terminals and coding agents of this profile then work in the same project without being told.
    async chosen(target) {
      await gcloud(['config', 'set', 'project', target.id]).catch(() => {})
      return target
    }
  }
}

/** Reuse only this profile's Google login. The user grants a separate resource listing in Planaria. */
export function firebaseTool(options: ToolOptions, discover = discoverGoogle, add = addFirebase, count = makeWebStream): InfrastructureTool {
  const { gcloud, accounts } = gcloudTool(options)
  return {
    async read({ account, project, serviceAccount }) {
      if (!account || (await accounts()).account !== account) throw new Unreadable('needs-google')
      const known = { account, accounts: [account] }
      // Without a project of the owner Google counts the request for gcloud’s own project, where Firebase is off for everybody.
      if (!project) throw new Unreadable('needs-project', known)
      try {
        const inventory = await discover(options.env, 'firebase', { account, quotaProject: project, serviceAccount })
        return { ...known, inventory, partial: inventory.truncated, targets: inventory.resources
          .filter(row => !row.readOnly).map(row => ({ id: row.target, label: row.label || row.target })) }
      } catch (error) { throw new Unreadable(googleTrouble(error, false), known) }
    },
    async signIn(_request, { account }) {
      if (!account || (await accounts()).account !== account) throw new Unreadable('needs-google')
    },
    count: ({ account, project }, site) => count(options.env, project!, { account: account! }, site),
    async fix({ account, project }) {
      const { code, output } = await gcloud(['services', 'enable', 'firebase.googleapis.com', '--project=' + project, '--account=' + account], { timeout: 180_000 }).catch(asOffline)
      if (code) throw new Unreadable(offline.test(output) ? 'offline' : 'firebase-terms')
      try { await add(options.env, project!, { account: account! }) } catch (error) { throw new Unreadable(googleTrouble(error, false)) }
    }
  }
}

/** The APIs behind a reading service account: to make it, to act through it, to list properties and to read reports. */
export const readerApis = ['iam', 'iamcredentials', 'analyticsadmin', 'analyticsdata'].map(name => name + '.googleapis.com')
export const readerOf = (project: string) => 'planaria-reader@' + project + '.iam.gserviceaccount.com'

export function analyticsTool(options: ToolOptions, discover = discoverGoogle, stream = ga4WebStream,
  pause = (ms: number) => new Promise<void>(done => { setTimeout(done, ms) })): InfrastructureTool {
  const { gcloud, accounts, signIn } = gcloudTool(options)
  const { env } = options
  const identity = ({ account, project, serviceAccount }: ToolContext) => ({ account: account!, quotaProject: project, ...(serviceAccount ? { serviceAccount } : {}) })
  /** Only what kind of sign-in the file holds. Its contents stay with gcloud. */
  const kind = () => {
    const file = join(env.CLOUDSDK_CONFIG ?? '', 'application_default_credentials.json')
    if (!existsSync(file)) return
    try { return String(JSON.parse(boundedFile(file)).type) } catch { return 'unknown' }
  }
  return {
    existingLogin: () => kind() === 'authorized_user',
    async read(context) {
      const known = await accounts()
      if (!context.account || known.account !== context.account) throw new Unreadable('needs-google')
      const seen = { account: context.account, accounts: [context.account] }
      if (!context.project) throw new Unreadable('needs-project', seen)
      if (!context.serviceAccount) {
        const file = kind()
        if (!file) throw new Unreadable('signed-out')
        if (file === 'impersonated_service_account') throw new Unreadable('launchkit', seen)
      }
      try {
        const inventory = await discover(env, 'ga4', identity(context))
        return { ...seen, inventory, partial: inventory.truncated, targets: inventory.resources.map(row => ({ id: row.target, label: row.label || row.target })) }
      } catch (error) {
        const trouble = googleTrouble(error, true)
        throw new Unreadable(context.serviceAccount && trouble === 'denied' ? 'reader-waits' : trouble, seen)
      }
    },
    async signIn(request) {
      if (kind() === 'impersonated_service_account') throw new Unreadable('launchkit')
      await signIn(['auth', 'application-default', 'login', '--disable-quota-project', '--scopes=' + analyticsScopes.join(',')], request)
    },
    async chosen(target, context) {
      const measurementId = await stream(env, target.id, identity(context)).catch(() => undefined)
      return { id: target.id, label: target.label, ...(measurementId ? { measurementId } : {}) }
    },
    async fix({ account, project }) {
      const { code, output } = await gcloud(['services', 'enable', 'analyticsadmin.googleapis.com', 'analyticsdata.googleapis.com', '--project=' + project, '--account=' + account], { timeout: 180_000 }).catch(asOffline)
      if (code) throw new Unreadable(offline.test(output) ? 'offline' : 'denied')
    },
    /**
     * Google refuses Analytics access to gcloud's own sign-in page. A service account needs no such page: the Google Cloud
     * sign-in may act through it, and Analytics admits it like a person. It gets no role in the project and no key file.
     */
    async prepare(context) {
      const { account, project } = context
      const reader = readerOf(project!)
      const run = (args: string[]) => gcloud([...args, '--project=' + project, '--account=' + account], { timeout: 180_000 }).catch(asOffline)
      const must = async (args: string[], tries = 1) => {
        for (;;) {
          const { code, output } = await run(args)
          if (!code) return
          if (offline.test(output)) throw new Unreadable('offline')
          if (--tries < 1) throw new Unreadable('not-allowed')
          await pause(10_000) // An interface or account made a moment ago is not known everywhere yet.
        }
      }
      await must(['services', 'enable', ...readerApis])
      if ((await run(['iam', 'service-accounts', 'describe', reader])).code)
        await must(['iam', 'service-accounts', 'create', reader.split('@')[0], '--display-name=Planaria reads Analytics'], 3)
      await must(['iam', 'service-accounts', 'add-iam-policy-binding', reader, '--member=user:' + account, '--role=roles/iam.serviceAccountTokenCreator', '--condition=None'], 6)
      // Google lets the new permission in after a while. What still fails then is shown by the check that follows.
      for (let tries = 12; tries > 0; tries--) {
        const trouble = await discover(env, 'ga4', identity({ ...context, serviceAccount: reader })).then(() => undefined, error => googleTrouble(error, true))
        if (trouble !== 'denied' && trouble !== 'api-off') break
        await pause(10_000)
      }
      return reader
    }
  }
}

// ── Cloudflare ───────────────────────────────────────────────────────────────────────────────────────────────
export interface CloudflareAccess {
  /** Whether Planaria has already fetched the publishing tool. */
  ready(): boolean
  install(signal: AbortSignal): Promise<void>
  client(signal?: AbortSignal): Pick<Cloudflare, 'whoami' | 'signIn' | 'signInElsewhere'>
}
export function cloudflareTool(access: CloudflareAccess): InfrastructureTool {
  const trouble = (error: unknown, signal?: AbortSignal) => error instanceof Unreadable ? error
    : new Unreadable(signal?.aborted ? 'cancelled' : error instanceof StepStop ? (error.code === 'offline' || error.code === 'tool' ? 'offline' : error.code === 'signin' ? 'expired' : 'unexpected') : /Timed out/.test(String(error)) ? 'timeout' : 'unexpected')
  return {
    async read() {
      if (!access.ready()) throw new Unreadable('signed-out')
      const who = await access.client().whoami().catch(error => { throw trouble(error) })
      if (!who) throw new Unreadable('signed-out')
      if (!who.email) throw new Unreadable('unexpected')
      const targets = who.accounts.map(row => ({ id: row.id, label: row.name || row.id }))
      return { account: who.email, accounts: [who.email], targets, inventory: { resources: targets.map(row => ({ target: row.id, label: row.label })), truncated: false } }
    },
    async signIn({ elsewhere, signal, show }) {
      try {
        if (!access.ready()) await access.install(signal)
        const client = access.client(signal)
        const done = elsewhere ? await client.signInElsewhere(({ url, code }: DevicePrompt) => show({ page: url, code }), 'accounts')
          : await client.signIn(async page => show({ page }), 'accounts')
        if (!done) throw new Unreadable(signal.aborted ? 'cancelled' : 'timeout')
      } catch (error) { throw trouble(error, signal) }
    }
  }
}

export type InfrastructureTools = Record<ServiceId, InfrastructureTool>

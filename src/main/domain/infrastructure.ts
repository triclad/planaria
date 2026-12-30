// The infrastructure profile: which account each service uses, whether that is true right now,
// and what a new product takes over from it.
//
//   Profile ──1:1── InfrastructureProfile ──1:n── ServiceBinding   the owner's decision: this account, this default target
//                                          └──── Reading          what the service's own tool answered, and when
//   Product ──1:n── Binding (resources.ts)                        copied from the profile when the product is made; may differ
//
// A product copies the profile's choice instead of pointing at it. Changing the profile later must never move a
// product that is already online to another account; the owner does that per product.
//
// Everything here is pure. Only public names and numbers are kept, never a password, key or token.
import type { Connection, Inventory } from './accounts'
import { inventoryLifetimeMs } from './accounts'
import type { ManifestView } from './release'
import { manifestTarget, type Binding } from './resources'

export const serviceIds = ['gcp', 'cloudflare', 'github', 'firebase', 'ga4'] as const
export type ServiceId = typeof serviceIds[number]
export const isService = (id: unknown): id is ServiceId => serviceIds.some(key => key === id)

/** Where a service puts new things: a Google Cloud project, a Cloudflare account, a GitHub owner, a GA4 property. */
export interface Target {
  id: string
  label: string
  /** GA4 only: the public G- number of the property's website stream. */
  measurementId?: string
}
export interface ServiceBinding { account: string; target?: Target; serviceAccount?: string; quotaProject?: string }
export interface ConnectOptions { elsewhere?: boolean; replace?: boolean; quotaProject?: string; workflows?: boolean }
export function googleService(id: ServiceId): id is 'firebase' | 'ga4' { return id === 'firebase' || id === 'ga4' }

/** Explicit choices are separate from prerequisites. Removing the last dependent removes an implied Google step. */
export function connectionOrder(selected: readonly ServiceId[]) {
  return serviceIds.filter(id => selected.includes(id) || (id === 'gcp' && selected.some(googleService)))
}

// A paused checklist is navigation only. Never persist an account, credential, result, approval or URL here.
export interface Checklist {
  selected: ServiceId[]
  skipped: ServiceId[]
  page: 'pick' | 'results' | ServiceId
  /** Navigation only. Opening registration grants nothing and can never mark a service connected. */
  registering?: true
}
export function parseChecklist(input: unknown): Checklist | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).some(key => !['selected', 'skipped', 'page', 'registering'].includes(key))) return
  const { selected, skipped, page, registering } = input as Checklist
  const valid = (list: unknown): list is ServiceId[] => Array.isArray(list) && list.length <= serviceIds.length &&
    new Set(list).size === list.length && list.every(isService)
  if (!valid(selected) || !selected.length || !valid(skipped)) return
  const order = connectionOrder(selected)
  if (skipped.some(id => !order.includes(id)) || (page !== 'pick' && page !== 'results' && !order.includes(page))) return
  if (registering !== undefined && (registering !== true || !isService(page) || !registrationPage(page))) return
  return { selected: [...selected], skipped: [...skipped], page, ...(registering ? { registering } : {}) }
}

export function connected(row?: ServiceView) {
  return !!row?.account && !row.signing && !row.checking && !!row.inventory &&
    (row.state === 'ready' || row.state === 'choose' || row.state === 'no-target')
}

/** Onboarding recommends the next step based solely on fresh, verified account identities.
 * A resource, deployment target, default project or manual bypass never determines the result. */
export function accountVerified(row: ServiceView | undefined, now: number) {
  return !!row?.account && !row.checking && !row.signing && !row.trouble && !row.seen &&
    row.checkedAt !== undefined && now >= row.checkedAt && now - row.checkedAt < inventoryLifetimeMs &&
    (row.state === 'ready' || row.state === 'choose' || row.state === 'no-target')
}

/** The account passed its last check and nothing since says otherwise. Its resource list may be too old to choose from,
 * so this decides what a row says, never what may be used. */
export function accountConnected(row: ServiceView | undefined, now: number) {
  return accountVerified(row, now) || !!row?.account && row.state === 'unchecked' && row.passedAt !== undefined && !row.checking && !row.signing
}

export function checkScope(input: unknown) {
  if (!Array.isArray(input) || !input.length || input.length > serviceIds.length || !input.every(isService) ||
      new Set(input).size !== input.length) throw new Error('Invalid service checklist.')
  return connectionOrder(input)
}

/** Skip a blocked dependency for now. Completing Google later puts those services back in the queue. */
export function nextConnection(rows: readonly ServiceView[], skipped: readonly ServiceId[]) {
  const google = rows.find(row => row.id === 'gcp')
  return rows.find(row => row.signing) ?? rows.find(row =>
    !connected(row) && !skipped.includes(row.id) && (!googleService(row.id) || connected(google)))
}

/** Why a service could not be read. Each has plain words and a next step in `troubles`. */
export type Trouble = 'tool' | 'signed-out' | 'expired' | 'offline' | 'denied' | 'api-off' | 'other-user' | 'launchkit' |
  'needs-google' | 'needs-project' | 'firebase-off' | 'firebase-terms' | 'reader-waits' | 'not-allowed' | 'timeout' | 'cancelled' | 'unexpected'
export interface Reading {
  at: number
  /** The account that is signed in now, and every account this profile's tool still knows. */
  account?: string
  accounts: string[]
  targets: Target[]
  /** Visible resources can differ from selectable defaults, especially on GitHub. */
  inventory?: Inventory
  /** The service listed only a part. */
  partial?: boolean
  trouble?: Trouble
}

export type ServiceState = 'unchecked' | 'signed-out' | 'expired' | 'wrong-account' | 'no-target' | 'choose' | 'ready' | 'trouble'

/** The one rule for what a row says. The page, new products and the launch guide all ask this. */
export function judge(binding: ServiceBinding | undefined, reading: Reading | undefined, now: number): ServiceState {
  if (!reading || now < reading.at || now - reading.at >= inventoryLifetimeMs) return 'unchecked'
  if (reading.trouble === 'signed-out') return binding ? 'expired' : 'signed-out'
  if (reading.trouble === 'expired') return 'expired'
  if (reading.trouble) return 'trouble'
  if (binding && reading.account !== binding.account) return 'wrong-account'
  if (!reading.targets.length) return 'no-target'
  const { target } = binding ?? {}
  return target && (reading.partial || reading.targets.some(row => row.id === target.id)) ? 'ready' : 'choose'
}

/**
 * Signing in links an account. Only an explicit choice may set a default for future products,
 * including when the account has just one eligible target.
 */
export function settle(binding: ServiceBinding | undefined, reading: Reading): ServiceBinding | undefined {
  if (reading.trouble || !reading.account || (binding && binding.account !== reading.account)) return binding
  const next: ServiceBinding = binding ?? { account: reading.account }
  const fresh = next.target && reading.targets.find(row => row.id === next.target!.id)
  if (fresh) return { ...next, target: { ...next.target, ...fresh } }
  return next
}

/** What a product's own binding points to. GitHub's default is an owner, and a product needs a repository of it. */
export function productTarget(id: ServiceId, target: Target, slug: string): string {
  return id === 'github' ? target.id + '/' + slug : target.id
}

export type Relation = 'profile' | 'own' | 'none'
export function relation(id: ServiceId, profile: ServiceBinding | undefined, own: Binding | undefined): Relation {
  if (!own) return 'none'
  const { target } = profile ?? {}
  if (!profile || !target) return 'own'
  const account = own.identity?.account ?? own.google?.account
  if (account !== undefined && account.toLowerCase() !== profile.account.toLowerCase()) return 'own'
  const place = id === 'github' ? own.target.split('/')[0].toLowerCase() === target.id.toLowerCase() : own.target === target.id
  return place ? 'profile' : 'own'
}

/**
 * What a product takes over: every bound service it has nothing for, unless its launch.yaml names another target.
 * `hosted` is the Cloudflare account its website is already online in; taking over accounts never moves a website.
 */
export function inheritance(profile: Partial<Record<ServiceId, ServiceBinding>>, slug: string, own: Binding[],
  manifest?: ManifestView, repository?: string, hosted?: string): { id: ServiceId; target: string }[] {
  return serviceIds.flatMap((id): { id: ServiceId; target: string }[] => {
    const { target } = profile[id] ?? {}
    if (!target || own.some(row => row.id === id)) return []
    const named = manifestTarget(id, manifest) ?? (id === 'github' ? repository : id === 'cloudflare' ? hosted : undefined)
    if (id === 'github') return !named || named.split('/')[0].toLowerCase() === target.id.toLowerCase()
      ? [{ id, target: named ?? productTarget(id, target, slug) }] : []
    return named && named !== target.id ? [] : [{ id, target: target.id }]
  })
}

/** API quota and the destination inherited by new products are separate choices. */
export function connectionOf(id: ServiceId, binding: ServiceBinding, project?: string): Connection {
  const google = id === 'gcp' || googleService(id)
  const quota = binding.quotaProject ?? (id === 'ga4' ? project : undefined)
  return {
    id, via: 'native', account: binding.account,
    ...(google && binding.serviceAccount ? { serviceAccount: binding.serviceAccount } : {}),
    ...(google && quota ? { quotaProject: quota } : {})
  }
}

// ── Words ────────────────────────────────────────────────────────────────────────────────────────────────────
/** Pages the owner may be sent to. The window names one of these; it never sends an address. */
export const pages = {
  googleSignup: 'https://accounts.google.com/signup',
  gcpTool: 'https://cloud.google.com/sdk/docs/install',
  gcpNew: 'https://console.cloud.google.com/projectcreate',
  githubTool: 'https://cli.github.com/',
  // Its front page offers Mac users only a bare program without an installer. The installer is on the releases page.
  githubToolMac: 'https://github.com/cli/cli/releases/latest',
  githubToolLinux: 'https://github.com/cli/cli/blob/trunk/docs/install_linux.md',
  githubNew: 'https://github.com/signup',
  cloudflareNew: 'https://dash.cloudflare.com/sign-up',
  firebaseHome: 'https://console.firebase.google.com/',
  firebaseTerms: 'https://console.firebase.google.com/?forceCheckTos=true',
  ga4New: 'https://analytics.google.com/analytics/web/',
  ga4Access: 'https://support.google.com/analytics/answer/9305788'
} as const
export type PageId = keyof typeof pages
export const signupPages: readonly PageId[] = ['googleSignup', 'githubNew', 'cloudflareNew']
/** Pages that are of use only to someone who is signed in there. */
export const consolePages: readonly PageId[] = ['gcpNew', 'firebaseHome', 'firebaseTerms', 'ga4New']

/** Account registration is separate from project creation, installation and OAuth consent. */
export function registrationPage(id: ServiceId): PageId | undefined {
  if (id === 'gcp') return 'googleSignup'
  if (id === 'github') return 'githubNew'
  if (id === 'cloudflare') return 'cloudflareNew'
}

export interface ServiceSpec {
  name: string
  /** What it is for, for someone who has never heard of it. */
  use: string
  targetName: string
  /** What the provider's page will ask the owner to allow. */
  asks: string
  /** No account yet, or nothing in it yet. */
  start: { page: PageId; label: string }
  empty: string
  tool: { name: string; page?: PageId; mac?: { page: PageId; note: string }; linux?: { page: PageId; note: string } }
}
const googleTool = { name: 'Google Cloud CLI', page: 'gcpTool', mac: { page: 'gcpTool', note: 'Download the macOS file for your chip and unpack it. Move the folder google-cloud-sdk into your home folder, then drag install.sh from it into Terminal and press Return.' }, linux: { page: 'gcpTool', note: 'On Ubuntu, type sudo snap install google-cloud-cli --classic in a terminal. On other systems, download the Linux file for your computer and unpack it in your home folder. Planaria finds the folder google-cloud-sdk there.' } } as const
export const services: Record<ServiceId, ServiceSpec> = {
  gcp: {
    name: 'Google Cloud', use: 'See Cloud projects available to your account.',
    targetName: 'Default project', asks: 'Google asks to allow its own command-line tool to manage your Google Cloud.',
    start: { page: 'gcpNew', label: 'Create a project' }, empty: 'This account has no project yet. Create one on Google’s page, then check again.',
    tool: googleTool
  },
  cloudflare: {
    name: 'Cloudflare', use: 'View Cloudflare accounts and their IDs.',
    targetName: 'Default account', asks: 'New Cloudflare sign-ins request account and user details. Publishing requests Pages access separately.',
    start: { page: 'cloudflareNew', label: 'Sign up for free' }, empty: 'Cloudflare shows no account for this sign-in. Open the email from Cloudflare and confirm it, then check again.',
    tool: { name: 'Wrangler' }
  },
  github: {
    name: 'GitHub', use: 'View repositories and choose a personal account or organization for new repositories.',
    targetName: 'New repositories go to', asks: 'GitHub CLI requests account and repository access. Workflow access is optional.',
    start: { page: 'githubNew', label: 'Sign up for free' }, empty: 'GitHub listed nowhere to put a repository. Check again.',
    tool: { name: 'GitHub CLI', page: 'githubTool', mac: { page: 'githubToolMac', note: 'With Homebrew, type brew install gh in Terminal. Without it, download the file that ends in macOS_universal.pkg under Assets and open it. GitHub does not sign it, so macOS blocks it once: allow it under System Settings, Privacy & Security, Open Anyway.' }, linux: { page: 'githubToolLinux', note: 'Find your Linux system on the page and copy its commands into a terminal. They ask for your computer password. The version in Ubuntu’s own store can be too old.' } }
  },
  firebase: {
    name: 'Firebase', use: 'Lists Firebase projects visible to your Google account.',
    targetName: 'Default Firebase project', asks: 'Use the connected Google account to list Firebase projects. No project or service is created.',
    start: { page: 'firebaseHome', label: 'Open Firebase' }, empty: 'No Firebase projects are visible to this account. Open Firebase to create one or to add it to a Google Cloud project.',
    tool: googleTool
  },
  ga4: {
    name: 'Google Analytics 4', use: 'View Analytics properties available to your account.',
    targetName: 'Default property', asks: 'Google asks to allow reading your Analytics. It also lists Google Cloud, because its tool needs both. Planaria only reads.',
    start: { page: 'ga4New', label: 'Open Google Analytics' }, empty: 'This account sees no Analytics property. Create one, or ask its owner to add this account as a Viewer, then check again.',
    tool: googleTool
  }
}

export type Action = 'signin' | 'check' | 'install' | 'fix' | 'start' | 'access'
export const troubles: Record<Trouble, { title: string; next: string; actions: Action[] }> = {
  tool: { title: 'One free program is missing: {tool}', next: 'Install it from its official page. Planaria notices by itself when it is there.', actions: ['install', 'check'] },
  'signed-out': { title: 'Not signed in yet', next: 'Press Sign in. A page of {service} opens, and you press Allow there.', actions: ['signin'] },
  expired: { title: 'The sign-in has ended', next: 'This is normal after a while or after a password change. Sign in again; your settings stay.', actions: ['signin'] },
  offline: { title: '{service} did not answer', next: 'Check the internet connection, VPN or proxy, then check again. Nothing was changed.', actions: ['check'] },
  denied: { title: '{service} refused to show the list', next: 'This account may not have access yet. Ask the owner to add it, or sign in with another account.', actions: ['check', 'signin'] },
  'api-off': { title: 'Two free Analytics switches are still off in {project}', next: 'Planaria can turn them on in your Google Cloud project after you approve. It costs nothing.', actions: ['fix', 'check'] },
  'firebase-off': { title: 'Firebase is not set up in {project} yet', next: 'Planaria can add it after you approve. The first time, accept the Firebase terms on Google’s page with {account}. Google asks for that once per account. A new project made in Firebase also works: it is a Google Cloud project at the same time.', actions: ['fix', 'start', 'check'] },
  'firebase-terms': { title: 'Google did not add Firebase to {project}', next: 'Usually the Firebase terms are not accepted yet. Open them, accept with {account}, then add Firebase again. {account} must also be an owner or editor of the project.', actions: ['fix', 'start', 'check'] },
  'reader-waits': { title: 'Google does not let the reading account in yet', next: 'New permissions can take a few minutes. Then check again. If it stays like this, set up reading access again.', actions: ['check'] },
  'not-allowed': { title: 'Google did not allow this change in {project}', next: 'Choose a project that {account} owns, then set up reading access again. The steps that already worked stay as they are.', actions: [] },
  'other-user': { title: 'Analytics was allowed with a different Google account', next: 'Sign in again and choose {account}, the account this profile uses for Google.', actions: ['signin'] },
  launchkit: { title: 'This profile’s Google key already belongs to Launchkit', next: 'Signing in here would replace it. Read Analytics through a service account instead: enter its email below.', actions: ['access'] },
  'needs-google': { title: 'Sign in to Google Cloud first', next: 'Connect your Google account above. Each service needs its own confirmation.', actions: [] },
  'needs-project': { title: 'Choose a quota project', next: '{service} requests use its API quota. New products do not inherit this choice.', actions: ['signin'] },
  timeout: { title: 'The sign-in page was open too long', next: 'Nothing was changed. Press Sign in to open a new one.', actions: ['signin'] },
  cancelled: { title: 'The sign-in was not finished', next: 'Nothing was changed. Press Sign in when you are ready.', actions: ['signin'] },
  unexpected: { title: '{service} gave an answer Planaria does not understand', next: 'Check again. If it stays like this, sign in again.', actions: ['check', 'signin'] }
}

// ── What the window sees ─────────────────────────────────────────────────────────────────────────────────────
export interface SigningView {
  elsewhere: boolean
  /** Getting the service's tool before its page can open. */
  preparing?: boolean
  /** Only the launch state crosses IPC for OAuth pages that return via a local callback. */
  browser?: 'available' | 'opening' | 'waiting' | 'failed'
  /** The page to open on another device. */
  page?: string
  /** A code the owner types on that page. */
  code?: string
  /** The page gives a code that the owner pastes here. */
  wantsCode?: boolean
}
export interface ServiceView {
  id: ServiceId
  state: ServiceState
  trouble?: Trouble
  account?: string
  /** The account that is signed in instead of the bound one. */
  seen?: string
  accounts: string[]
  target?: Target
  serviceAccount?: string
  quotaProject?: string
  targets: Target[]
  inventory?: Inventory
  partial?: boolean
  checkedAt?: number
  /** When the saved account last passed a check. Kept across restarts, unlike everything it listed. */
  passedAt?: number
  checking?: boolean
  signing?: SigningView
}
export interface ProductRow {
  id: string
  name: string
  services: Record<ServiceId, { relation: Relation; target?: string }>
  /** How many bound services this product could take over now. */
  open: number
}
export interface InfrastructureView { services: ServiceView[]; ready: number; products: ProductRow[] }
/** What a new product will use, shown before it is created. */
export type Offer = { id: ServiceId; account: string; target: string; label: string }[]

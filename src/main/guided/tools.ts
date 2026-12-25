// What the guided setup asks of the official command-line tools. Each step has a question (is its result there?), and
// the steps Planaria does itself also have a plan (what would be made, in the owner's words) and its execution. Every
// command can run twice: a setup that stopped halfway is simply run again.
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import type { Change, ChangeLine, Field, StepId } from '../domain/guided'
import { gcloudTool, githubCommand, offline, Unreadable, type SignInOptions, type ToolOptions } from '../integrations/infrastructure-tools'
import { boundedFile, readLaunch } from '../release/manifest'
import type { Product } from '../domain/model'
import type { Result } from '../publish/commands'
import { addToLaunch, withValue } from './launch-file'

/** Something the owner has to know or do. The text is a key of the guided catalog. */
export class GuideStop extends Error {
  constructor(readonly text: string, readonly params: Record<string, string> = {}, readonly step?: StepId) { super(text) }
}
export const change = (lines: ChangeLine[], cost: string, undo: string): Change =>
  ({ lines, cost, undo, key: createHash('sha256').update(JSON.stringify([lines, cost])).digest('hex').slice(0, 24) })

export interface GuideProduct { id: string; name: string; slug: string; checkouts: string[] }
/** A product with the folders whose launch.yaml counts: its own, and the worktree it was started in. */
export function guideProduct({ id, name, repoPath }: Pick<Product, 'id' | 'name' | 'repoPath'>, more: string[]): GuideProduct {
  const product = { id, name, slug: id, checkouts: [repoPath, ...more] }
  return { ...product, slug: manifest(product)?.slug ?? id }
}
export interface Pause { (ms: number): Promise<void> }
interface Options extends ToolOptions { pause?: Pause }
const sleep: Pause = ms => new Promise(done => setTimeout(done, ms))

function stop(output: string, denied: string): never {
  if (offline.test(output)) throw new GuideStop('The service did not answer. Check the internet connection, then try again. Nothing is lost.')
  if (/must accept|terms of service|TOS_NOT_ACCEPTED/i.test(output)) throw new GuideStop('Google wants its terms accepted first.', {}, 'terms')
  if (/reauth|invalid_grant|credentials.*(?:expired|invalid)|HTTP 401|Bad credentials/i.test(output)) throw new GuideStop('The sign-in has ended. Sign in again, then go on here.', {}, /HTTP|GitHub/.test(output) ? 'allow' : 'signin')
  if (/quota.*project|project.*quota|exceeded.*allotted/i.test(output)) throw new GuideStop('Google allows only a limited number of projects, and this account has reached it. Choose one of your projects instead of a new one.')
  if (/billing.*quota|quota.*billing/i.test(output)) throw new GuideStop('Google allows a card to pay for only a few projects at first. Choose a project that already has billing, or ask Google for more.')
  if (/constraints\/|orgpolicy|organization policy/i.test(output)) throw new GuideStop('A rule of your company’s Google organisation does not allow this. Its administrator can.')
  throw new GuideStop(denied)
}

// ── launch.yaml ──────────────────────────────────────────────────────────────────────────────────────────────
const launchFile = (checkout: string) => join(checkout, 'launch.yaml')
/** The product's checkouts whose launch.yaml does not name this value yet. */
function lacking(product: GuideProduct, path: string[], value: string) {
  return product.checkouts.filter(dir => {
    try { return withValue(boundedFile(launchFile(dir)), path, value) !== boundedFile(launchFile(dir)) } catch { return false }
  })
}
export const manifest = (product: GuideProduct) => {
  for (const dir of product.checkouts) { try { const spec = readLaunch(dir); if (spec) return spec.manifest } catch { /* the next checkout may be readable */ } }
}

// ── Google ───────────────────────────────────────────────────────────────────────────────────────────────────
const projectId = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/
const robotEmail = /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/
export const robotName = 'planaria-setup'
/** Interfaces that Launchkit calls through the records project, and those the product's own project answers. */
const recordApis = ['iam', 'iamcredentials', 'cloudresourcemanager', 'serviceusage', 'storage', 'firebase', 'analyticsadmin', 'analyticsdata', 'tagmanager', 'searchconsole', 'siteverification'].map(name => name + '.googleapis.com')
const productApis = ['cloudresourcemanager', 'serviceusage', 'analyticsadmin', 'analyticsdata'].map(name => name + '.googleapis.com')
const recordRoles = ['roles/storage.admin', 'roles/serviceusage.serviceUsageConsumer']

export interface GoogleState {
  account?: string
  projects: { id: string; label: string }[]
  /** Projects the owner chose or Planaria made. */
  ops?: string
  product?: string
  robot?: string
}
export interface GoogleChoices { ops?: string; product?: string; billing?: string }
export interface Billing { id: string; name: string }

export class GoogleSetup {
  private readonly tool: ReturnType<typeof gcloudTool>
  private readonly pause: Pause
  /** Proposed once and kept, so the name on the screen is the name that is made. */
  private readonly fresh = { ops: 'planaria-records-' + randomBytes(3).toString('hex'), product: 'planaria-apps-' + randomBytes(3).toString('hex') }
  constructor(private readonly options: Options) { this.tool = gcloudTool(options); this.pause = options.pause ?? sleep }

  private run = async (args: string[], account?: string, timeout = 120_000): Promise<Result> => {
    try { return await this.tool.gcloud([...args, ...(account ? ['--account=' + account] : [])], { timeout }) } catch (error) {
      if (error instanceof Unreadable && error.trouble === 'tool') throw error
      return { code: 1, output: 'timed out' }
    }
  }
  /** A new identity takes a moment to be known everywhere at Google. */
  private async patient(args: string[], account: string, denied: string, tries = 8) {
    for (let i = 1; ; i++) {
      const result = await this.run(args, account)
      if (!result.code) return result
      if (i >= tries || !/does not exist|not found|NOT_FOUND|has not been used|is disabled|SERVICE_DISABLED|PERMISSION_DENIED|getAccessToken|concurrent|ABORTED|timed out/i.test(result.output)) stop(result.output, denied)
      await this.pause(Math.min(3000 * i, 15_000))
    }
  }

  /** The open billing accounts. */
  async billings(account: string): Promise<Billing[]> {
    const { code, output } = await this.run(['billing', 'accounts', 'list', '--filter=open=true', '--format=value(name.basename(),displayName)'], account)
    if (code) return []
    return output.split('\n').flatMap(line => { const row = /^([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\s*(.*)$/.exec(line.trim()); return row ? [{ id: row[1], name: row[2].slice(0, 80) || row[1] }] : [] })
  }
  async exists(project: string, account: string) { return !(await this.run(['projects', 'describe', project, '--format=value(projectId)'], account)).code }
  private async billed(project: string, account: string) {
    const { code, output } = await this.run(['billing', 'projects', 'describe', project, '--format=value(billingEnabled)'], account)
    return !code && /true/i.test(output)
  }

  /** What is asked when there is more than one answer. */
  fields(state: GoogleState, choices: GoogleChoices, billings: Billing[] = []): Field[] {
    const chosen = this.chosen(state, choices)
    const options = (id: 'ops' | 'product') => [
      ...(state[id] && state.projects.some(row => row.id === state[id]) ? [] : [{ id: this.fresh[id], label: this.fresh[id], fresh: true }]),
      ...state.projects.filter(row => row.id !== chosen[id === 'ops' ? 'product' : 'ops']).map(row => ({ id: row.id, label: row.label === row.id ? row.id : row.label + ' · ' + row.id })),
      ...(state[id] && !state.projects.some(row => row.id === state[id]) ? [{ id: state[id]!, label: state[id]! }] : [])
    ]
    return [{ id: 'ops', label: 'Planaria’s records', value: chosen.ops, options: options('ops') },
      { id: 'product', label: 'Your products', value: chosen.product, options: options('product') },
      ...(billings.length > 1 ? [{ id: 'billing', label: 'Way to pay', value: this.payer(billings, choices)?.id ?? '', options: billings.map(row => ({ id: row.id, label: row.name + ' · ' + row.id })) }] : [])]
  }
  /** One way to pay needs no question. With several, only the owner knows which. */
  private payer(billings: Billing[], choices: GoogleChoices) { return billings.length === 1 ? billings[0] : billings.find(row => row.id === choices.billing) }
  /** A project nobody chose is never proposed: the service account becomes its owner, and it may hold something else. */
  private chosen(state: GoogleState, choices: GoogleChoices) {
    const known = (id?: string) => id && (state.projects.some(row => row.id === id) || id === this.fresh.ops || id === this.fresh.product) ? id : undefined
    const ops = known(choices.ops) ?? state.ops ?? this.fresh.ops
    return { ops, product: known(choices.product) ?? state.product ?? this.fresh.product }
  }
  async planProjects(state: GoogleState, choices: GoogleChoices): Promise<{ change: Change; ops: string; product: string }> {
    const { ops, product } = this.chosen(state, choices)
    if (ops === product) throw new GuideStop('Choose two different projects.')
    const account = state.account!
    const lines: ChangeLine[] = []
    const known = (id: string) => state.projects.some(row => row.id === id)
    if (!known(ops)) lines.push({ kind: 'create', text: 'A Google Cloud project for Planaria’s records: {project}', params: { project: ops } })
    if (!known(product)) lines.push({ kind: 'create', text: 'A Google Cloud project for your products: {project}', params: { project: product } })
    const billings = known(ops) && await this.billed(ops, account) ? [] : await this.billings(account)
    const billing = this.payer(billings, choices)
    if (billings.length && !billing) throw new GuideStop('You have more than one way to pay at Google. Choose which one pays for Planaria’s records.')
    if (billing) lines.push({ kind: 'grant', text: 'Google may charge storage in {project} to {billing}', params: { project: ops, billing: billing.name + ' · ' + billing.id } })
    const pays = !!billing || known(ops) && !billings.length && await this.billed(ops, account)
    return { ops, product, change: change(lines, pays ? 'Projects are free. The records are a few small files; Google charges storage by use, normally close to nothing.' : 'Free. Without a way to pay, Google stores nothing yet.',
      'You can shut both projects down at any time on Google Cloud’s page.') }
  }
  async applyProjects(state: GoogleState, plan: { change: Change; ops: string; product: string }) {
    const account = state.account!
    for (const line of plan.change.lines) {
      const project = line.params!.project
      if (line.kind === 'create') {
        const { code, output } = await this.run(['projects', 'create', project, '--name=' + (project === plan.ops ? 'Planaria records' : 'Planaria products'), '--no-enable-cloud-apis'], account, 180_000)
        // Made by an attempt whose answer got lost: it is ours if this account can read it.
        if (code && !(/already (?:exists|in use)|ALREADY_EXISTS/i.test(output) && await this.exists(project, account))) stop(output, 'Google did not create the project. Try again in a minute.')
      } else {
        const { code, output } = await this.run(['billing', 'projects', 'link', project, '--billing-account=' + line.params!.billing.split(' · ').at(-1)], account)
        if (code) stop(output, 'Google did not accept the way to pay for this project. Check it on Google’s billing page.')
      }
    }
  }

  robotOf(state: GoogleState) { return state.robot && robotEmail.test(state.robot) ? state.robot : robotName + '@' + state.ops + '.iam.gserviceaccount.com' }
  planRobot(state: GoogleState): Change {
    const robot = this.robotOf(state), ops = state.ops!, product = state.product!
    return change([
      { kind: 'enable', text: 'Switches on Google’s own interfaces in {ops} and {product}. They are free to switch on.', params: { ops, product } },
      { kind: 'create', text: 'The service account {robot}', params: { robot } },
      { kind: 'grant', text: 'Only {account} may act through it', params: { account: state.account! } },
      { kind: 'grant', text: 'It may store Planaria’s records in {ops}', params: { ops } },
      { kind: 'grant', text: 'It becomes an owner of {product}: it can create and change everything in that project. Planaria still shows you each plan before anything is made.', params: { product } }
    ], 'Free.', 'Delete the service account on Google Cloud’s page, and every one of these permissions ends.')
  }
  async hasRobot(state: GoogleState): Promise<boolean> {
    const { account, ops, product } = state
    if (!account || !ops || !product) return false
    const robot = this.robotOf(state)
    const roles = (project: string) => this.run(['projects', 'get-iam-policy', project, '--flatten=bindings[].members', '--filter=bindings.members=serviceAccount:' + robot, '--format=value(bindings.role)'], account)
    const answers = await Promise.all([this.run(['iam', 'service-accounts', 'get-iam-policy', robot, '--project=' + ops, '--flatten=bindings[].members', '--filter=bindings.members=user:' + account, '--format=value(bindings.role)'], account), roles(ops), roles(product)])
    const has = (i: number, role: string) => !answers[i].code && answers[i].output.split(/\s+/).includes(role)
    return has(0, 'roles/iam.serviceAccountTokenCreator') && has(2, 'roles/owner') && (recordRoles.every(role => has(1, role)) || has(1, 'roles/owner'))
  }
  async applyRobot(state: GoogleState, tell: (text: string) => void) {
    const { account, ops, product } = state as Required<GoogleState>
    const robot = this.robotOf(state)
    const denied = 'Google did not allow this step. This account may not manage the project. Sign in as its owner, or choose another project.'
    tell('Switching on Google’s interfaces. This takes about a minute.')
    await this.patient(['services', 'enable', ...recordApis, '--project=' + ops], account, denied, 3)
    await this.patient(['services', 'enable', ...productApis, '--project=' + product], account, denied, 3)
    tell('Creating the service account and its permissions.')
    const [name, home] = robot.split('@')
    if ((await this.run(['iam', 'service-accounts', 'describe', robot, '--project=' + ops], account)).code) {
      if (home !== ops + '.iam.gserviceaccount.com') throw new GuideStop('The service account {robot} is not there any more. Clear it under Release, Organization, then go on here.', { robot })
      const { code, output } = await this.run(['iam', 'service-accounts', 'create', name, '--project=' + ops, '--display-name=Planaria setup'], account)
      if (code && !/already exists|ALREADY_EXISTS/i.test(output)) stop(output, denied)
    }
    await this.patient(['iam', 'service-accounts', 'add-iam-policy-binding', robot, '--project=' + ops, '--member=user:' + account, '--role=roles/iam.serviceAccountTokenCreator', '--condition=None'], account, denied)
    for (const [project, role] of [...recordRoles.map(role => [ops, role]), [product, 'roles/owner']])
      await this.patient(['projects', 'add-iam-policy-binding', project, '--member=serviceAccount:' + robot, '--role=' + role, '--condition=None'], account, denied)
  }

  /** Whether this profile's Google key file is for exactly this service account. Its secrets are not looked at. */
  permitted(robot: string): boolean {
    try {
      const key = JSON.parse(boundedFile(join(this.options.env.CLOUDSDK_CONFIG ?? '', 'application_default_credentials.json')))
      return key.type === 'impersonated_service_account' && key.source_credentials?.type === 'authorized_user' &&
        key.service_account_impersonation_url === 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + robot + ':generateAccessToken'
    } catch { return false }
  }
  permit(robot: string, options: SignInOptions) {
    return this.tool.signIn(['auth', 'application-default', 'login', '--impersonate-service-account=' + robot], options)
  }
  /** A real read as the service account. The first minutes after its creation Google may still say no. */
  async works(state: GoogleState, tries = 8) {
    const robot = this.robotOf(state)
    for (const project of [state.ops!, state.product!]) await this.patient(['projects', 'describe', project, '--format=value(projectId)', '--impersonate-service-account=' + robot],
      state.account!, 'Google does not let the service account in yet. New permissions can take a few minutes. Try again shortly.', tries)
  }
  static valid(id: unknown): id is string { return typeof id === 'string' && projectId.test(id) }
}

export const googleInLaunch = ['google', 'gcp_project']
export const repositoryInLaunch = ['surfaces', 'web', 'repo']
/** The end of a path is what tells two checkouts apart. */
const near = (file: string) => { const parts = file.split(/[\\/]/); return parts.length > 4 ? '…/' + parts.slice(-3).join('/') : file }
export function planLaunch(product: GuideProduct, path: string[], value: string): ChangeLine[] {
  const named = path === googleInLaunch ? manifest(product)?.project : manifest(product)?.repo
  if (named && named.toLowerCase() !== value.toLowerCase()) throw new GuideStop('launch.yaml already names {other}. Change it there if that is no longer right.', { other: named })
  return lacking(product, path, value).map(dir => ({ kind: 'write', text: 'One line in {file}: {key}: {value}', params: { file: near(launchFile(dir)), key: path.join('.'), value } }))
}
export function writeLaunch(product: GuideProduct, path: string[], value: string) { for (const dir of lacking(product, path, value)) addToLaunch(launchFile(dir), path, value) }
export function namedInLaunch(product: GuideProduct, path: string[], value: string) {
  const spec = manifest(product)
  return (path === googleInLaunch ? spec?.project : spec?.repo)?.toLowerCase() === value.toLowerCase() && !lacking(product, path, value).length
}

// ── GitHub ───────────────────────────────────────────────────────────────────────────────────────────────────
const repositoryName = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9_][\w.-]{0,99}$/i
export interface Repository { name: string; private: boolean; push: boolean; empty: boolean }

export class GitHubSetup {
  private readonly gh: ReturnType<typeof githubCommand>
  constructor(options: Options, private readonly git: (args: string[], cwd: string) => Promise<string>) { this.gh = githubCommand(options) }
  private async ask(args: string[]): Promise<Result> {
    try { return await this.gh(['api', ...args]) } catch (error) {
      if (error instanceof Unreadable && error.trouble === 'tool') throw error
      return { code: 1, output: 'timed out' }
    }
  }
  /** What the sign-in may do. Without `workflow`, GitHub refuses a push that holds an automatic release. */
  async scopes(): Promise<string[]> {
    const { code, output } = await this.ask(['--include', 'user'])
    if (code) return []
    return /^x-oauth-scopes:(.*)$/im.exec(output)?.[1].split(',').map(v => v.trim()).filter(Boolean) ?? []
  }
  async allowed() { const scopes = await this.scopes(); return ['repo', 'workflow'].every(scope => scopes.includes(scope)) }
  async repository(name: string): Promise<Repository | undefined> {
    if (!repositoryName.test(name)) throw new GuideStop('Check the repository’s name.')
    const { code, output } = await this.ask(['repos/' + name, '--jq', '[.full_name, .private, .permissions.push, .size] | @tsv'])
    if (code) { if (/HTTP 404/.test(output)) return; stop(output, 'GitHub did not answer as expected. Try again.') }
    const [full, hidden, push, size] = output.trim().split('\t')
    if (!full) throw new GuideStop('GitHub did not answer as expected. Try again.')
    return { name: full, private: hidden === 'true', push: push === 'true', empty: size === '0' }
  }
  private origin(product: GuideProduct) { return this.git(['remote', 'get-url', 'origin'], product.checkouts[0]).then(v => v.trim(), () => '') }
  async plan(product: GuideProduct, name: string, account: string): Promise<Change> {
    const found = await this.repository(name)
    if (found && !found.push) throw new GuideStop('{repo} belongs to somebody else, and this account may not write to it. Choose another place.', { repo: name })
    const lines: ChangeLine[] = found ? [] : [{ kind: 'create', text: 'A private repository on GitHub: {repo}. Only {owner} and people you invite can see it.', params: { repo: name, owner: name.split('/')[0].toLowerCase() === account.toLowerCase() ? account : name.split('/')[0] } }]
    lines.push(...planLaunch(product, repositoryInLaunch, name))
    if (!await this.origin(product)) lines.push({ kind: 'write', text: 'The product’s folder on this computer remembers this address. No code is sent yet.' })
    return change(lines, 'Free. Automatic releases in private repositories use GitHub’s free monthly minutes.', 'You can delete the repository in its settings on GitHub.')
  }
  async apply(product: GuideProduct, name: string, account: string) {
    if (!await this.repository(name)) {
      const [owner, repo] = name.split('/')
      const { code, output } = await this.ask([owner.toLowerCase() === account.toLowerCase() ? 'user/repos' : 'orgs/' + owner + '/repos', '--method', 'POST', '-f', 'name=' + repo, '-F', 'private=true', '-F', 'auto_init=false'])
      if (code) stop(output, 'GitHub did not create the repository. This account may not be allowed to create one there.')
      const made = await this.repository(name)
      if (!made?.private) throw new GuideStop('GitHub did not answer as expected. Look at {repo} on GitHub before you go on.', { repo: name })
    }
    writeLaunch(product, repositoryInLaunch, name)
    if (!await this.origin(product)) await this.git(['remote', 'add', 'origin', 'https://github.com/' + name + '.git'], product.checkouts[0])
  }
  async connected(product: GuideProduct, name: string) { return !!(await this.repository(name))?.push && namedInLaunch(product, repositoryInLaunch, name) && !!await this.origin(product) }
  /** May this account push here and start releases? */
  async works(name?: string) {
    if (!await this.allowed()) throw new GuideStop('GitHub’s permission does not cover automatic releases yet. Connect this computer again.', {}, 'allow')
    if (!name) return
    if (!(await this.repository(name))?.push) throw new GuideStop('This account may not push to {repo}.', { repo: name })
    const { code, output } = await this.ask(['repos/' + name + '/actions/permissions', '--jq', '.enabled'])
    if (code || output.trim() !== 'true') throw new GuideStop('Automatic releases (Actions) are switched off for {repo}. Turn them on in its settings on GitHub.', { repo: name })
  }
}

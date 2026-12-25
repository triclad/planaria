// The guided setup at work. It walks through a guide's steps, asks the official tools what is already there, stops at
// the first thing that is missing and offers the one act that gets it. What it learns goes where the rest of Planaria
// already looks: the infrastructure profile, the release organisation and the product's launch.yaml.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  guides, isGuide, isSignIn, progress, stepOf, type Change, type Field, type GuideId, type GuideView, type HelperState, type HelperView,
  type NowView, type StepId, type StepPage, type StepSpec
} from '../domain/guided'
import type { ServiceView } from '../domain/infrastructure'
import type { Language } from '../domain/language'
import { isBrowserAgent, type BrowserAgent, type SessionInfo } from '../domain/model'
import type { Organization } from '../domain/release'
import type { InfrastructureCenter } from '../integrations/infrastructure'
import { Unreadable } from '../integrations/infrastructure-tools'
import { boundedFile } from '../release/manifest'
import type { StartOptions } from '../terminals/pty-manager'
import type { ChromeWindow } from '../browser/chrome-window'
import { helperPrompt, startHelper, type Helper, type HelperReply, type HelperTool } from './helper'
import { SetupPage, type Act } from './page'
import { change, googleInLaunch, GoogleSetup, GuideStop, manifest, namedInLaunch, planLaunch, writeLaunch, type GitHubSetup, type GoogleState, type GuideProduct } from './tools'

export interface GuideHost {
  language(): Language
  infrastructure: Pick<InfrastructureCenter, 'view' | 'check' | 'signIn' | 'cancel' | 'choose' | 'readThrough' | 'adopt'>
  google: GoogleSetup
  github: GitHubSetup
  chrome: { yours(url: string): Promise<void>; operated(): Promise<{ webSocketDebuggerUrl: string }> } & Pick<ChromeWindow, 'endOperated'>
  organization(): Organization
  configure(value: Organization): void
  products(): GuideProduct[]
  /** A release, a cloud setup or another sign-in is using the same accounts. */
  busy(): boolean
  start(agent: BrowserAgent, prompt: string, options: StartOptions): string
  session(id: string): SessionInfo | undefined
  stop(id: string): void
  changed(): void
  /** Something other pages show has changed: the organisation, a product's file. */
  wrote?(): void
  /** How long the agent may stay silent after its start. */
  patience?: number
  /** Replaced in tests. */
  page?(endpoint: string, spec: StepPage, allowed: string[]): SetupPage
  pause?(ms: number): Promise<void>
}
interface Assist { step: StepId; helper: Helper; page: SetupPage; agent: BrowserAgent; view: HelperView; act?: Act; bell?: () => void; news?: string }
interface Run {
  id: GuideId
  settled: Set<StepId>
  /** What the owner said is done where no tool can tell. The next step proves it. */
  told: Set<StepId>
  choices: Record<string, string>
  product?: string
  working?: string
  trouble?: NowView['trouble']
  waiting?: NowView['waiting']
  open?: boolean
  signInFirst?: BrowserAgent
  /** The address of the sign-in that waits, to bring it back. */
  address?: string
  /** Google refused something until its terms are accepted, whatever its list of projects says. */
  terms?: boolean
  change?: Change
  fields: Field[]
  names: Record<string, string>
  plan?: { ops: string; product: string }
  stop?: AbortController
  assist?: Assist
  looking?: boolean
  timer?: ReturnType<typeof setInterval>
}
const wait = 'Wait for the current step to end.'
const watchEvery = 8000

export class GuideCenter {
  private readonly file: string
  private readonly runs = new Map<GuideId, Run>()
  private readonly pause: (ms: number) => Promise<void>
  /** The end of the last agent's window. The next one waits for it. */
  private closing: Promise<void> = Promise.resolve()
  constructor(private readonly root: string, private readonly host: GuideHost) {
    this.file = join(root, 'guided.json')
    this.pause = host.pause ?? (ms => new Promise(done => setTimeout(done, ms)))
  }

  // ── Memory: only what the owner left out. Everything else is asked again. ────────────────────────────────
  private skipped(id: GuideId): Set<StepId> {
    if (!existsSync(this.file)) return new Set()
    try {
      const rows: unknown = JSON.parse(boundedFile(this.file, 8192)).skipped?.[id]
      return new Set(guides[id].steps.filter(step => step.optional && Array.isArray(rows) && rows.includes(step.id)).map(step => step.id))
    } catch { return new Set() }
  }
  private skip(id: GuideId, step: StepId, out: boolean) {
    const rows = Object.fromEntries((['google', 'github'] as const).map(key => {
      const set = this.skipped(key)
      if (key === id) { if (out) set.add(step); else set.delete(step) }
      return [key, [...set]]
    }))
    mkdirSync(this.root, { recursive: true, mode: 0o700 })
    const temp = this.file + '.' + randomUUID()
    writeFileSync(temp, JSON.stringify({ version: 1, skipped: rows }), { mode: 0o600, flag: 'wx' })
    renameSync(temp, this.file)
  }

  private guide(input: unknown): Run {
    if (!isGuide(input)) throw new Error('Choose a supported service.')
    let run = this.runs.get(input)
    if (!run) this.runs.set(input, run = { id: input, settled: new Set(), told: new Set(), choices: {}, fields: [], names: {} })
    return run
  }
  /** A product step only makes sense for a product. */
  private steps(run: Run): StepSpec[] { return guides[run.id].steps.filter(step => step.id !== 'product' || !!run.product) }
  private now(run: Run): StepSpec | undefined {
    const states = progress(this.steps(run), run.settled, this.skipped(run.id))
    return this.steps(run).find(step => states.get(step.id) === 'now')
  }
  private service(id: 'gcp' | 'github' | 'ga4'): ServiceView | undefined { return this.host.infrastructure.view().services.find(row => row.id === id) }
  private product(run: Run) { return this.host.products().find(row => row.id === run.product) }
  private google(run: Run): GoogleState {
    const row = this.service('gcp')
    const known = row && (row.state === 'ready' || row.state === 'choose' || row.state === 'no-target')
    const { ops, agent } = this.host.organization()
    const product = this.product(run)
    // A product that already names its project keeps it.
    const target = product && manifest(product)?.project || row?.target?.id
    return { account: known ? row.account : undefined, projects: row?.targets ?? [], ops, robot: agent, ...(target && target !== ops ? { product: target } : {}) }
  }
  private repository(run: Run): string | undefined {
    const owner = this.service('github')?.target?.id
    const product = this.product(run)
    const named = product && manifest(product)?.repo
    return named ? named : owner && product ? owner + '/' + product.slug : undefined
  }
  get busy() { return [...this.runs.values()].some(run => !!run.working || !!run.waiting || !!run.assist) }

  // ── Looking ──────────────────────────────────────────────────────────────────────────────────────────────
  /** Is this step's result there? Asked of the tools, not of memory. */
  private async there(run: Run, id: StepId): Promise<boolean> {
    const { google, github, infrastructure } = this.host
    const state = this.google(run)
    const product = this.product(run)
    switch (id) {
      case 'signin': return !!state.account
      // Google makes no project before its terms are accepted, so any project proves them.
      case 'terms': return run.told.has('terms') || (!run.terms && state.projects.length > 0)
      case 'billing': return (await google.billings(state.account!)).length > 0
      case 'projects': return !!state.ops && !!state.product && await google.exists(state.ops, state.account!)
      case 'robot': return !!state.robot && await google.hasRobot(state)
      case 'permit': return !!state.robot && google.permitted(state.robot)
      case 'analytics': {
        if (this.service('ga4')?.serviceAccount !== state.robot) await infrastructure.readThrough(state.robot!)
        else await infrastructure.check('ga4')
        return ['ready', 'choose'].includes(this.service('ga4')?.state ?? '')
      }
      case 'verify': return false // Always tried anew. It costs nothing and it is the only proof.
      case 'product': return !product || namedInLaunch(product, googleInLaunch, state.product!)
      case 'account': return run.told.has('account') || !!this.service('github')?.accounts.length
      case 'allow': return !!this.service('github')?.account && !this.service('github')?.trouble && await github.allowed()
      case 'place': return run.told.has('place') || (!!product && !!this.repository(run) && await github.connected(product, this.repository(run)!))
      case 'repository': return !!product && await github.connected(product, this.repository(run)!)
      case 'working': return false
    }
  }
  private looks = new Map<GuideId, Promise<void>>()
  /** Go from step to step until something is missing. */
  private survey(run: Run): Promise<void> {
    const running = this.looks.get(run.id)
    if (running) return running
    const work = (async () => {
      run.looking = true
      this.host.changed()
      try {
        for (;;) {
          const step = this.now(run)
          if (!step) break
          if (await this.there(run, step.id)) { this.settle(run, step.id); continue }
          if (step.id === 'verify' || step.id === 'working') {
            run.working = 'Planaria is trying it. New permissions can take a few minutes at Google.'
            this.host.changed()
            if (step.id === 'verify') await this.host.google.works(this.google(run))
            else await this.host.github.works(run.settled.has('repository') ? this.repository(run) : undefined)
            this.settle(run, step.id)
            continue
          }
          await this.offer(run, step)
          break
        }
      } catch (error) { this.fail(run, error) } finally { run.looking = false; run.working = undefined; this.looks.delete(run.id); this.host.changed() }
    })()
    this.looks.set(run.id, work)
    return work
  }
  private settle(run: Run, id: StepId) {
    run.settled.add(id)
    if (run.assist?.step === id) this.release(run, 'The step is complete. Stop here.')
    Object.assign(run, { trouble: undefined, change: undefined, fields: [], open: false, signInFirst: undefined, plan: undefined })
    if (id === 'terms') run.terms = false
    this.unwatch(run)
    this.host.changed()
  }
  private fail(run: Run, error: unknown) {
    if (error instanceof GuideStop) {
      run.trouble = { text: error.text, ...(Object.keys(error.params).length ? { params: error.params } : {}) }
      if (error.step === 'terms') run.terms = true
      if (error.step) this.back(run, error.step)
    } else if (error instanceof Unreadable) run.trouble = error.trouble === 'tool'
      ? { text: 'One free program is missing: {tool}', params: { tool: run.id === 'google' ? 'Google Cloud CLI' : 'GitHub CLI' }, missing: run.id === 'google' ? 'gcp' : 'github' }
      : { text: error.trouble === 'timeout' ? 'The page was open too long. Nothing was changed. Start this step again.' : error.trouble === 'offline' ? 'The service did not answer. Check the internet connection, then try again. Nothing is lost.' : 'The page was closed before the end. Nothing was changed. Start this step again.' }
    else run.trouble = { text: error instanceof Error ? error.message : 'Try again.' }
  }
  /** Go back to a step that turned out to be open. What came after it is looked at again. */
  private back(run: Run, id: StepId) {
    const steps = guides[run.id].steps
    for (const step of steps.slice(steps.findIndex(row => row.id === id))) { run.settled.delete(step.id); run.told.delete(step.id) }
  }
  /** What the owner can decide or confirm at this step. */
  private async offer(run: Run, step: StepSpec) {
    const state = this.google(run)
    const product = this.product(run)
    run.fields = []; run.change = undefined
    run.names = { account: (run.id === 'google' ? state.account : this.service('github')?.account) ?? '', ...(run.id === 'google' && state.ops ? { robot: this.host.google.robotOf(state) } : {}) }
    if (step.id === 'projects') {
      run.fields = this.host.google.fields(state, run.choices, await this.host.google.billings(state.account!))
      const plan = await this.host.google.planProjects(state, run.choices)
      run.plan = plan; run.change = plan.change
    } else if (step.id === 'robot') run.change = this.host.google.planRobot(state)
    else if (step.id === 'product' && product) run.change = change(planLaunch(product, googleInLaunch, state.product!), 'Free.', 'It is one line in a file of your product. You can change it at any time.')
    else if (step.id === 'place') {
      const row = this.service('github')
      run.fields = [{ id: 'owner', label: 'New repositories go to', value: run.choices.owner ?? row?.target?.id ?? row?.account ?? '', options: (row?.targets ?? []).map(({ id }) => ({ id, label: id })) }]
    } else if (step.id === 'repository') {
      const products = this.host.products()
      if (!product) {
        run.fields = [{ id: 'product', label: 'Product', value: '', options: products.map(row => ({ id: row.id, label: row.name })) }]
        if (!products.length) throw new GuideStop('There is no product yet. Create one, then come back: this guide goes on here.')
      } else run.change = await this.host.github.plan(product, this.repository(run)!, this.service('github')!.account!)
    }
  }

  // ── The owner's acts ─────────────────────────────────────────────────────────────────────────────────────
  /** Open a guide, or look again at everything. */
  async start(input: unknown, product?: unknown): Promise<GuideView> {
    const run = this.guide(input)
    if (run.working || run.waiting || run.assist) return this.view(input)
    if (product !== undefined && !this.host.products().some(row => row.id === product)) throw new Error('Unknown product in this profile.')
    if (typeof product === 'string') run.product = product
    run.settled.clear()
    run.trouble = undefined
    this.unwatch(run)
    run.looking = true
    this.host.changed()
    await this.host.infrastructure.check(run.id === 'google' ? 'gcp' : 'github').catch(() => {})
    await this.survey(run)
    return this.view(input)
  }
  private act(input: unknown, step: unknown): { run: Run; step: StepSpec } {
    const run = this.guide(input)
    const now = this.now(run)
    if (run.working || run.looking) throw new Error(wait)
    // Both guides share one setup window.
    if (this.host.busy() || [...this.runs.values()].some(other => other !== run && (other.working || other.waiting || other.assist))) throw new Error(wait)
    if (!now || now.id !== step) throw new Error('This step has changed. Look at it again.')
    run.trouble = undefined
    return { run, step: now }
  }
  /** Do Planaria's own step. Only the change the owner saw is made. */
  async confirm(input: unknown, id: unknown, key: unknown): Promise<GuideView> {
    const { run, step } = this.act(input, id)
    const agreed = run.change
    if (!agreed || agreed.key !== key) throw new Error('This list has changed. Read it again before you confirm.')
    run.working = 'Planaria is setting this up.'
    this.host.changed()
    try {
      const state = this.google(run)
      const tell = (text: string) => { run.working = text; this.host.changed() }
      if (step.id === 'projects') {
        const plan = await this.host.google.planProjects(state, run.choices)
        if (plan.change.key !== agreed.key) throw new GuideStop('Something changed meanwhile. Read the list again.')
        await this.host.google.applyProjects(state, plan)
        this.host.configure({ ...this.host.organization(), ops: plan.ops })
        tell('Waiting until Google lists the new projects.')
        await this.adopt(plan.product)
      } else if (step.id === 'robot') {
        if (this.host.google.planRobot(state).key !== agreed.key) throw new GuideStop('Something changed meanwhile. Read the list again.')
        await this.host.google.applyRobot(state, tell)
        this.host.configure({ ...this.host.organization(), agent: this.host.google.robotOf(state) })
      } else if (step.id === 'product') writeLaunch(this.product(run)!, googleInLaunch, state.product!)
      else if (step.id === 'repository') {
        const product = this.product(run)!, name = this.repository(run)!
        const plan = await this.host.github.plan(product, name, this.service('github')!.account!)
        if (plan.key !== agreed.key) throw new GuideStop('Something changed meanwhile. Read the list again.')
        await this.host.github.apply(product, name, this.service('github')!.account!)
        await this.host.infrastructure.adopt(product.id)
      }
    } catch (error) {
      this.fail(run, error)
      // An ended sign-in shows only when the account is read again.
      if (error instanceof GuideStop && error.step) await this.host.infrastructure.check(run.id === 'google' ? 'gcp' : 'github').catch(() => {})
    } finally { run.working = undefined; this.host.changed(); this.host.wrote?.() }
    const trouble = run.trouble
    await this.survey(run)
    if (trouble && !run.trouble) run.trouble = trouble
    return this.view(input)
  }
  /** Make this project the profile's default, once Google lists it. */
  private async adopt(project: string) {
    for (let i = 0; i < 12; i++) {
      await this.host.infrastructure.check('gcp')
      const row = this.service('gcp')
      if (row?.targets.some(target => target.id === project)) { if (row.target?.id !== project) await this.host.infrastructure.choose('gcp', project); return }
      await this.pause(5000)
    }
    throw new GuideStop('The project is there, but Google does not list it yet. Try again in a minute.')
  }
  /** Choose a value of the current step. The list of changes is made again for it. */
  async choose(input: unknown, id: unknown, field: unknown, value: unknown): Promise<GuideView> {
    const { run, step } = this.act(input, id)
    const row = run.fields.find(row => row.id === field)
    if (!row?.options.some(option => option.id === value)) throw new Error('Choose from the list.')
    if (field === 'product' && run.id === 'github') run.product = value as string
    else run.choices[row.id] = value as string
    try { await this.offer(run, step) } catch (error) { this.fail(run, error) }
    this.host.changed()
    return this.view(input)
  }
  /** Start the provider's own sign-in in a window that only the person controls. */
  async signIn(input: unknown, id: unknown): Promise<GuideView> {
    const { run, step } = this.act(input, id)
    if (!['signin', 'permit', 'allow'].includes(step.id)) throw new Error('This step has no sign-in.')
    const open = (url: string) => { run.address = url; return this.host.chrome.yours(url) }
    run.waiting = {}
    const mine = run.stop = new AbortController()
    this.host.changed()
    try {
      if (step.id === 'permit') {
        const robot = this.host.google.robotOf(this.google(run))
        await this.host.google.permit(robot, { elsewhere: false, signal: mine.signal, answer: new Promise(() => {}), show: ({ page }) => { void open(page).catch(error => { this.fail(run, error); mine.abort() }) } })
      } else {
        const service = step.id === 'signin' ? 'gcp' as const : 'github' as const
        const timer = setInterval(() => {
          const code = this.service(service)?.signing?.code
          if (code && run.waiting && run.waiting.code !== code) { run.waiting = { code }; this.host.changed() }
        }, 300)
        const abort = () => this.host.infrastructure.cancel(service)
        mine.signal.addEventListener('abort', abort, { once: true })
        try { await this.host.infrastructure.signIn(service, { open, workflows: service === 'github', replace: this.service(service)?.state !== 'signed-out' }) } finally { clearInterval(timer); mine.signal.removeEventListener('abort', abort) }
        const trouble = this.service(service)?.trouble
        if (trouble && trouble !== 'signed-out' && !mine.signal.aborted) throw new Unreadable(trouble)
      }
    } catch (error) { if (!mine.signal.aborted) this.fail(run, error) } finally { run.waiting = undefined; run.stop = undefined; this.host.changed() }
    const trouble = run.trouble
    if (!mine.signal.aborted) await this.survey(run)
    if (trouble) run.trouble = trouble
    return this.view(input)
  }
  /** Bring the page of a sign-in back. */
  async reopen(input: unknown): Promise<GuideView> {
    const run = this.guide(input)
    if (run.waiting && run.address) await this.host.chrome.yours(run.address)
    return this.view(input)
  }

  /** Open the step's page: with an agent that helps, or for the person alone. */
  async open(input: unknown, id: unknown, agent?: unknown): Promise<GuideView> {
    const { run, step } = this.act(input, id)
    if (!step.page) throw new Error('This step has no page.')
    if (agent !== undefined && (!isBrowserAgent(agent) || step.page.alone)) throw new Error('Choose Codex or Claude Code.')
    this.release(run)
    run.signInFirst = undefined
    run.working = 'Opening the Chrome window for setup.'
    this.host.changed()
    try {
      await this.closing
      if (!agent) await this.host.chrome.yours(step.page.url)
      else await this.assist(run, step, agent as BrowserAgent)
      run.open = true
      this.watch(run, step)
    } catch (error) { this.release(run); this.fail(run, error) } finally { run.working = undefined; this.host.changed() }
    return this.view(input)
  }
  /** Look every few seconds while the person is on the page, so that nobody has to come back and press anything. */
  private watch(run: Run, step: StepSpec) {
    this.unwatch(run)
    if (step.told || step.id === 'place') return
    let asking = false
    run.timer = setInterval(() => {
      if (asking || run.working || run.looking || this.now(run)?.id !== step.id) return
      asking = true
      void this.there(run, step.id).then(async done => { if (done) { this.settle(run, step.id); await this.survey(run) } }, () => {}).finally(() => { asking = false })
    }, watchEvery)
    run.timer.unref?.()
  }
  private unwatch(run: Run) { clearInterval(run.timer); run.timer = undefined }

  /** "I have done it." The tools decide where they can; where they cannot, the next step does. */
  async done(input: unknown, id: unknown): Promise<GuideView> {
    const { run, step } = this.act(input, id)
    if (step.id === 'place') {
      const owner = run.choices.owner ?? run.fields.find(row => row.id === 'owner')?.value
      if (!owner) throw new Error('Choose from the list.')
      if (this.service('github')?.target?.id !== owner) await this.host.infrastructure.choose('github', owner)
      run.told.add('place')
    } else if (step.told) run.told.add(step.id)
    if (run.id === 'google' && step.id === 'terms') await this.host.infrastructure.check('gcp')
    await this.survey(run)
    const still = this.now(run)
    if (still?.id === step.id && !run.trouble) run.trouble = { text: 'It is not there yet. Finish the page in Chrome, then check again.' }
    this.host.changed()
    return this.view(input)
  }
  /** Read GitHub's list of places again, after a new organisation. */
  async refresh(input: unknown): Promise<GuideView> {
    const run = this.guide(input)
    if (run.working || run.looking) throw new Error(wait)
    const before = new Set(this.service('github')?.targets.map(row => row.id))
    await this.host.infrastructure.check(run.id === 'google' ? 'gcp' : 'github')
    const fresh = this.service('github')?.targets.find(row => !before.has(row.id))
    if (run.id === 'github' && fresh) { run.choices.owner = fresh.id; this.release(run, 'The organisation is there. Stop here.') }
    run.trouble = undefined
    await this.survey(run)
    return this.view(input)
  }
  async leaveOut(input: unknown, id: unknown): Promise<GuideView> {
    const { run, step } = this.act(input, id)
    if (!step.optional) throw new Error('This step is needed.')
    this.release(run)
    this.unwatch(run)
    run.open = false
    run.signInFirst = undefined
    this.skip(run.id, step.id, true)
    await this.survey(run)
    return this.view(input)
  }
  /** Take a step up again that was left out. */
  async resume(input: unknown, id: unknown): Promise<GuideView> {
    const run = this.guide(input)
    if (run.working || run.looking || run.waiting) throw new Error(wait)
    const step = stepOf(run.id, id)
    if (!step?.optional || !this.skipped(run.id).has(step.id)) throw new Error('This step has changed. Look at it again.')
    this.skip(run.id, step.id, false)
    // A way to pay that comes later still has to be connected to the records project.
    if (step.id === 'billing') run.settled.delete('projects')
    await this.survey(run)
    return this.view(input)
  }
  /** Stop waiting. What exists already stays, and the guide finds it again. */
  cancel(input: unknown): GuideView {
    const run = this.guide(input)
    run.stop?.abort()
    this.release(run)
    this.unwatch(run)
    run.open = false
    run.signInFirst = undefined
    this.host.changed()
    return this.view(input)
  }

  // ── The agent ────────────────────────────────────────────────────────────────────────────────────────────
  private async assist(run: Run, step: StepSpec, agent: BrowserAgent) {
    const spec = step.page!
    const { webSocketDebuggerUrl } = await this.host.chrome.operated()
    const allowed = step.id === 'analytics' && run.names.robot ? [run.names.robot] : []
    const page = this.host.page?.(webSocketDebuggerUrl, spec, allowed) ?? new SetupPage(webSocketDebuggerUrl, spec, allowed)
    await page.open()
    // The window may not know this person yet. Then they sign in first, in a window without the agent.
    for (let i = 0; i < 8; i++) {
      if (isSignIn(await page.address())) { page.close(); return this.signInFirst(run, spec, agent) }
      await this.pause(500)
    }
    const helper = await startHelper(spec, (name, args, signal) => this.call(run, step, name, args, signal))
    const mine: Assist = { step: step.id, helper, page, agent, view: { state: 'starting' } }
    run.assist = mine
    const options = helper.options(agent)
    mine.view.session = this.host.start(agent, helperPrompt(step, spec, run.names, this.host.language()), { ...options, onEnd: () => {
      options.onEnd?.()
      if (run.assist !== mine) return
      mine.page.close()
      mine.view = { ...mine.view, state: 'ended', wants: undefined }
      this.host.changed()
    } })
    // An agent that nobody has signed in to in this profile shows its own first screen and never calls. Say where to look.
    setTimeout(() => { if (run.assist === mine && mine.view.state === 'starting') this.tell(mine, 'question') }, this.host.patience ?? 25_000).unref?.()
  }
  private async signInFirst(run: Run, page: StepPage, agent: BrowserAgent) {
    run.signInFirst = agent
    this.host.changed()
    await this.host.chrome.yours(page.url)
  }
  /** End the agent's access first, then its session. */
  private release(run: Run, news?: string) {
    const mine = run.assist
    if (!mine) return
    run.assist = undefined
    if (news) { mine.news = news; mine.bell?.() }
    void mine.page.show('').catch(() => {}).finally(() => mine.page.close())
    // Let the answer that says "complete" leave before the door closes.
    this.closing = new Promise<void>(done => setTimeout(done, news ? 1500 : 0)).then(async () => {
      mine.helper.close()
      const { session } = mine.view
      if (session && !this.host.session(session)?.endedAt) this.host.stop(session)
      await this.host.chrome.endOperated().catch(() => {})
    })
    this.host.changed()
  }
  private tell(mine: Assist, state: HelperState, says?: string) {
    mine.view = { ...mine.view, state, ...(says === undefined ? {} : { says: says.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 300) }) }
    this.host.changed()
  }
  private async call(run: Run, step: StepSpec, name: HelperTool, args: Record<string, string>, signal: AbortSignal): Promise<HelperReply> {
    const mine = run.assist
    if (!mine || mine.step !== step.id) return { text: 'This step is over. Stop here.', isError: true }
    const { page } = mine
    if (mine.view.wants && !['wait', 'look'].includes(name)) return { text: 'The person has not answered yet. Call wait.', isError: true }
    if (name === 'look') {
      if (mine.view.state === 'starting' || mine.view.state === 'stuck' || mine.view.state === 'question') this.tell(mine, 'working')
      const look = await page.look()
      if (look.signIn) {
        this.release(run, 'The person signs in alone now. Stop here; you are started again afterwards.')
        await this.signInFirst(run, step.page!, mine.agent)
        return { text: 'The person signs in alone now. Stop here; you are started again afterwards.' }
      }
      if (look.outside && !look.address) return { text: 'The page is still loading. Look again in a moment.' }
      if (look.outside) return { text: 'Another site is open: ' + look.address + '. Use go to return to ' + step.page!.url }
      return { text: JSON.stringify({ address: look.address, title: look.title, text: look.text, controls: look.controls }) }
    }
    if (name === 'go') { this.tell(mine, 'working'); await page.open(args.address); return { text: 'Opened. Look at the page.' } }
    if (name === 'click' || name === 'fill') {
      const act: Act = { ref: args.ref, act: name, ...(name === 'fill' ? { value: args.text } : {}) }
      const { verdict, control, host } = await page.judge(act)
      if (verdict === 'never') return { text: 'Not allowed in this setup.', isError: true }
      if (verdict === 'yours') return { text: 'This is the person’s to do. Use show_person with this ref.', isError: true }
      if (verdict === 'go') { this.tell(mine, 'working'); await page.perform(act); return { text: 'Done. Look at the page.' } }
      mine.act = act
      mine.view = { ...mine.view, state: 'asking', wants: { id: randomUUID(), act: name, name: control.name, host, ...(act.value ? { value: act.value } : {}) } }
      this.host.changed()
      return { text: 'asked' }
    }
    if (name === 'show_person') { await page.show(args.text, args.ref); this.tell(mine, 'yours', args.text); return { text: 'Shown. Call wait.' } }
    if (name === 'stuck') { this.tell(mine, 'stuck', args.reason); return { text: 'The person sees it. Call wait; they may go on.' } }
    if (name === 'finished') {
      this.tell(mine, 'working')
      if (step.told) { run.told.add(step.id); if (step.id === 'terms') await this.host.infrastructure.check('gcp').catch(() => {}) }
      if (step.id === 'place') await this.refresh(run.id)
      else if (await this.there(run, step.id).catch(() => false)) { this.settle(run, step.id); void this.survey(run) }
      return run.assist === mine ? { text: 'Not there yet. Look at the page: something is still missing.', isError: true } : { text: 'The step is complete. Stop here.' }
    }
    // wait: until the page, the person or Planaria has something new.
    const before = await page.address().catch(() => '')
    for (let i = 0; i < 40 && !signal.aborted; i++) {
      if (mine.news) { const text = mine.news; mine.news = undefined; return { text } }
      if (run.assist !== mine) return { text: 'This step is over. Stop here.' }
      if (!mine.view.wants && await page.address().catch(() => '') !== before) return { text: 'The page has changed. Look.' }
      await new Promise<void>(done => { const timer = setTimeout(done, 1000); mine.bell = () => { clearTimeout(timer); done() } })
    }
    return { text: mine.news ?? 'Nothing new yet. Look, or wait again.' }
  }
  /** The person's answer to what the agent wants to press. Planaria presses it, and only that. */
  async answer(input: unknown, id: unknown, yes: unknown): Promise<GuideView> {
    const run = this.guide(input)
    const mine = run.assist
    if (!mine?.view.wants || mine.view.wants.id !== id || !mine.act) throw new Error('This question is over.')
    const { act } = mine
    mine.act = undefined
    mine.view = { ...mine.view, state: 'working', wants: undefined }
    this.host.changed()
    if (yes === true) {
      // The page may have changed while the person was reading, so the rules are asked again.
      try {
        const { verdict } = await mine.page.judge(act)
        if (verdict !== 'ask' && verdict !== 'go') throw new Error()
        await mine.page.perform(act)
        mine.news = 'The person allowed it, and it is done. Look at the page.'
      } catch { mine.news = 'The page changed before the person answered. Look again.' }
    } else mine.news = 'The person said no. Ask with stuck what they would like, or point it out with show_person.'
    mine.bell?.()
    return this.view(input)
  }
  /** Called when a terminal session changes. An agent that waits for its owner in its own window says so here too. */
  sessionsChanged() {
    for (const run of this.runs.values()) {
      const mine = run.assist
      if (!mine?.view.session || !['starting', 'working', 'question'].includes(mine.view.state)) continue
      const state = this.host.session(mine.view.session)?.status === 'waiting' ? 'question' : mine.view.state === 'question' ? 'working' : mine.view.state
      if (state !== mine.view.state) this.tell(mine, state)
    }
  }

  view(input: unknown): GuideView {
    const run = this.guide(input)
    const states = progress(this.steps(run), run.settled, this.skipped(run.id))
    const step = this.steps(run).find(row => states.get(row.id) === 'now')
    const product = this.product(run)
    return {
      id: run.id, steps: [...states].map(([id, state]) => ({ id, state })), finished: !step,
      account: run.id === 'google' ? this.google(run).account : this.service('github')?.account,
      ...(product ? { product: product.name } : {}), ...(run.looking ? { looking: true } : {}),
      ...(step ? { now: {
        id: step.id, fields: run.fields, byHand: step.page?.byHand ?? [], names: run.names,
        ...(run.working ? { working: run.working } : {}), ...(run.trouble ? { trouble: run.trouble } : {}), ...(run.change ? { change: run.change } : {}),
        ...(run.waiting ? { waiting: run.waiting } : {}), ...(run.open ? { open: true } : {}), ...(run.signInFirst ? { signInFirst: run.signInFirst } : {}), ...(run.assist ? { helper: run.assist.view } : {})
      } } : {})
    }
  }
  close() { for (const run of this.runs.values()) { run.stop?.abort(); this.unwatch(run); run.assist?.page.close(); run.assist?.helper.close() } }
}

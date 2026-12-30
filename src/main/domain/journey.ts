import type { ConnectionView } from './accounts'
import type { IdeaDraft } from './ideas'
import { criteria, routeSlot, type Criterion, type Reading } from './release'
import type { ResourceId } from './resources'

// A journey is one product's way from a direction to a shipped, measured and iterated product. Planaria does not keep
// a second copy of the panels' state: every step is derived from facts read when the journey is opened. Only the
// owner's choices (platforms, hosting) and the owner's own "I did this" confirmations are stored.

export const stages = ['direction', 'report', 'start', 'build', 'connect', 'release', 'track', 'iterate'] as const
export type StageId = typeof stages[number]
export const stageTitles: Record<StageId, string> = {
  direction: 'Choose a direction', report: 'Data report', start: 'Start the project', build: 'Develop',
  connect: 'Accounts & resources', release: 'Release', track: 'Track data', iterate: 'Iterate'
}

export const platforms = ['web', 'android', 'ios'] as const
export type Platform = typeof platforms[number]
export const hostings = ['none', 'cloudflare', 'vercel'] as const
export type Hosting = typeof hostings[number]

/** Who does a step: Planaria itself (possibly through a local agent), the owner in a CLI sign-in, the owner in the
 * profile's Chrome, or only the owner (sign-ups, payments, store submission, merges). */
export type Actor = 'planaria' | 'cli' | 'browser' | 'owner'
export type StepState = 'done' | 'todo' | 'running' | 'blocked' | 'unknown' | 'unavailable' | 'skipped'
/** Where the renderer takes the owner for a step. Never a command: the panel still asks for every approval. */
export type JourneyPanel = 'ideas' | 'newProduct' | 'product' | 'accounts' | 'resources' | 'release' | 'ga4' | 'plan' | 'profiles' | 'directions' | 'publish'

export interface JourneyStep {
  id: string
  stage: StageId
  title: string
  actor: Actor
  state: StepState
  panel?: JourneyPanel
  resource?: ResourceId
  /** An English message key with optional parameters, shown under the title. */
  detail?: string
  params?: Record<string, string | number>
  /** Owner-only steps Planaria cannot observe. The owner marks them done; the mark can be undone. */
  confirmable?: boolean
  optional?: boolean
  /** The phase of the plan that adds this step, for steps that are not available yet. */
  phase?: number
}

export interface StageView {
  id: StageId
  state: 'done' | 'current' | 'todo' | 'skipped'
  blocked: boolean
  /** The launch guide has the website online, whatever else this stage still offers. */
  live?: boolean
  steps: JourneyStep[]
}

export interface JourneyPlan {
  platforms: Platform[]
  hosting: Hosting
  /** Step id → time the owner marked it done. */
  confirmed: Record<string, number>
  /** Set once the owner has saved platforms and hosting. */
  savedAt?: number
}
export const defaultPlan: JourneyPlan = { platforms: ['web'], hosting: 'none', confirmed: {} }

export type ConnectionStatus = ConnectionView['status']
export interface JourneyFacts {
  /** A named profile: accounts, resources and release are available. Local has none of them. */
  named: boolean
  /** The profile is linked to a local Chrome profile. */
  chrome: boolean
  idea?: {
    id: string
    title: string
    decision: IdeaDraft['decision']
    audience: boolean
    evidence: boolean
    gaps: number
    study?: { running: boolean; stale: boolean }
    /** The direction this idea was chosen from: real data sets (MCP research or imports), sample data sets, and whether a report exists. */
    market?: { real: number; sample: number; report: boolean }
  }
  product?: {
    id: string
    name: string
    manifest: boolean
    tasks: number
    running: number
    /** Commits on the checkout's current branch; undefined when git could not tell. */
    commits?: number
    android: boolean
    workflows: string[]
  }
  /** Public address of the version the launch guide put online and checked there. */
  published?: string
  /** Version number internal testers get, read back from Google Play by the launch guide. */
  tested?: number
  /** What the last test visit on the live site showed, from the launch guide. */
  measured?: { state: 'off' | 'rehearsed' | 'sent' | 'arrived' | 'confirmed'; at: number; provider?: string }
  bindings: ResourceId[]
  accounts: Partial<Record<ResourceId, ConnectionStatus>>
  readiness?: { online: boolean; readings: Reading[] }
  /** Last successful GA4 read in this app session. */
  ga4Read?: number
  /** Versions that can be compared, and changes asked for because of the numbers. */
  loop?: { versions: number; open: number; closed: number }
}

export interface JourneyView {
  key: string
  kind: 'idea' | 'product'
  title: string
  /** The idea behind this journey, when there is one. */
  idea?: string
  plan: JourneyPlan
  stages: StageView[]
  current?: StageId
  next?: JourneyStep
  /** Done steps over the steps that count (not optional, not skipped, available). */
  progress: { done: number; total: number }
}
export interface JourneySummary {
  key: string
  kind: 'idea' | 'product'
  title: string
  current?: StageId
  next?: Pick<JourneyStep, 'title' | 'actor' | 'state'>
  progress: JourneyView['progress']
}

const criterionTitles: Record<Criterion, string> = {
  accessible: 'Readiness: the public site or app is reachable',
  observable: 'Readiness: analytics and monitoring are in place',
  maintainable: 'Readiness: repository, CI and protections are in place',
  upgradable: 'Readiness: releases can be repeated safely',
  monetizable: 'Readiness: a way to earn is in place'
}

function state(done: boolean | undefined): StepState {
  return done === undefined ? 'unknown' : done ? 'done' : 'todo'
}

/** The full catalogue of steps for these facts and choices, in stage order. */
export function journeySteps(facts: JourneyFacts, plan: JourneyPlan): JourneyStep[] {
  const { idea, product } = facts
  const web = plan.platforms.includes('web')
  const android = plan.platforms.includes('android')
  const ios = plan.platforms.includes('ios')
  const has = (id: ResourceId) => facts.bindings.includes(id)
  const steps: JourneyStep[] = []
  const add = (stage: StageId, step: Omit<JourneyStep, 'stage'>) => steps.push({ stage, ...step })
  const owner = (stage: StageId, step: Omit<JourneyStep, 'stage' | 'state' | 'actor' | 'confirmable'>) =>
    add(stage, { ...step, actor: 'owner', confirmable: true, state: plan.confirmed[step.id] ? 'done' : 'todo' })
  const later = (stage: StageId, id: string, title: string, phase: number, actor: Actor = 'planaria') =>
    add(stage, { id, title, actor, state: 'unavailable', phase, detail: 'Planned for phase {phase}.', params: { phase } })
  // Steps after the product exists need a named profile; Local only develops.
  const profiled = (step: Omit<JourneyStep, 'stage'>): Omit<JourneyStep, 'stage'> => facts.named ? step :
    { ...step, state: 'blocked', detail: 'Open a named profile to use accounts, resources and release.', params: undefined }

  // 1 · Direction. An imported product has no idea behind it: the first two stages are skipped.
  const skip = !idea && !!product
  const first = (id: string, title: string, done: boolean | undefined, extra: Partial<JourneyStep> = {}) =>
    add('direction', { id, title, actor: 'owner', panel: 'ideas', state: skip ? 'skipped' : state(done), ...extra })
  first('idea', 'Capture the idea with a title and target users', idea && idea.audience)
  first('evidence', 'Record dated evidence and a counterexample', idea?.evidence ?? false)
  first('research', 'Compare directions with AI research', idea?.study ? !idea.study.stale && !idea.study.running : false, {
    actor: 'planaria', optional: true,
    ...(idea?.study?.running && !skip ? { state: 'running' as const } : {}),
    ...(idea?.study?.stale ? { detail: 'The idea changed after this research started.' } : {})
  })
  const market = idea?.market
  if (!skip) add('direction', {
    id: 'market', title: 'Compare candidates with market data', actor: 'owner', panel: 'directions',
    state: state(!!market?.real),
    detail: !market ? 'Start from a direction and research its candidates with an MCP server.'
      : market.real ? '{count} real data sets.' : market.sample ? 'Only fictional sample data so far. Research with an MCP server, or import an AppMagic export.'
      : 'Research this candidate with an MCP server, or import an AppMagic export.',
    ...(market?.real ? { params: { count: market.real } } : {})
  })

  // 2 · Report and the owner's decision to build.
  const built = !!product
  add('report', {
    id: 'questions', title: 'Answer the open questions in the research brief', actor: 'owner', panel: 'ideas',
    state: skip ? 'skipped' : state(idea ? idea.gaps === 0 : false),
    ...(idea && idea.gaps ? { detail: '{count} open questions remain.', params: { count: idea.gaps } } : {})
  })
  if (!skip) add('report', {
    id: 'structured', title: 'Structured data report with sources and a stop condition', actor: 'planaria', panel: 'directions',
    state: state(!!market?.report && !!market.real)
  })
  add('report', {
    id: 'decision', title: 'Decide to build', actor: 'owner', panel: 'ideas',
    state: skip ? 'skipped' : state(built || idea?.decision === 'build')
  })

  // 3 · Start.
  add('start', { id: 'create', title: 'Create the product from the idea', actor: 'planaria', panel: idea ? 'newProduct' : 'ideas', state: state(built) })
  add('start', { id: 'manifest', title: 'Add launch.yaml to the repository', actor: 'planaria', panel: 'release', state: built ? state(product.manifest) : 'todo' })
  add('start', { id: 'platforms', title: 'Choose platforms and hosting', actor: 'owner', panel: 'plan', state: built ? state(!!plan.savedAt) : 'todo' })

  // 4 · Develop.
  add('build', {
    id: 'task', title: 'Start a development task with a local agent', actor: 'planaria', panel: 'product',
    state: !built ? 'todo' : product.running ? 'running' : state(product.tasks > 0),
    ...(product?.running ? { detail: '{count} agent sessions running.', params: { count: product.running } } : {})
  })
  add('build', {
    id: 'merge', title: 'Review the work and merge it into main', actor: 'owner', panel: 'product',
    state: !built ? 'todo' : product.commits === undefined ? 'unknown' : state(product.commits > 1)
  })
  if (android) add('build', {
    id: 'android-project', title: 'Add a native Android project', actor: 'planaria', panel: 'product',
    state: built ? state(product.android) : 'todo', detail: 'The starters are web projects. Ask the agent to add the Android project.'
  })
  if (ios) later('build', 'ios-project', 'Add a native iOS project', 6)

  // 5 · Accounts & resources. Which bindings are needed follows the chosen platforms.
  const google = web || android
  const verified = (...ids: ResourceId[]) => ids.some(id => facts.accounts[id] === 'verified')
  const connect = (step: Omit<JourneyStep, 'stage'>) => add('connect', profiled(step))
  connect({ id: 'chrome', title: 'Link this profile to a Chrome profile', actor: 'owner', panel: 'profiles', state: state(facts.chrome),
    detail: 'Sign-ins, two-step checks and consoles happen in this Chrome.' })
  connect({ id: 'github-account', title: 'Sign in with GitHub CLI and verify the account', actor: 'cli', panel: 'accounts', resource: 'github', state: state(verified('github')) })
  connect({ id: 'github', title: 'Bind the GitHub repository', actor: 'owner', panel: 'resources', resource: 'github', state: state(has('github')) })
  if (google) {
    connect({ id: 'google-account', title: 'Sign in with gcloud and verify the Google account', actor: 'cli', panel: 'accounts', resource: 'gcp',
      state: state(verified('gcp', 'firebase', 'ga4')) })
    connect({ id: 'gcp', title: 'Bind the Google Cloud project', actor: 'owner', panel: 'resources', resource: 'gcp', state: state(has('gcp')) })
    if (android) connect({ id: 'firebase', title: 'Bind the Firebase project', actor: 'owner', panel: 'resources', resource: 'firebase', state: state(has('firebase')) })
    connect({ id: 'ga4', title: 'Bind the GA4 property', actor: 'owner', panel: 'resources', resource: 'ga4', state: state(has('ga4')) })
  }
  if (web && plan.hosting !== 'none') connect({
    id: plan.hosting, title: plan.hosting === 'cloudflare' ? 'Bind the Cloudflare account' : 'Bind the Vercel team and project',
    actor: 'browser', panel: 'resources', resource: plan.hosting, state: state(has(plan.hosting)),
    detail: 'Checked in the linked Chrome. CLI verification is planned for phase 3.'
  })
  if (android) connect({ id: 'play', title: 'Bind the Google Play package', actor: 'owner', panel: 'resources', resource: 'play', state: state(has('play')) })
  if (ios) later('connect', 'apple', 'Bind App Store Connect', 6, 'owner')

  // 6 · Release, read from the latest Launchkit check of the product's checkout.
  const ready = facts.readiness
  const release = (step: Omit<JourneyStep, 'stage'>) => add('release', profiled(step))
  if (web) add('release', { id: 'web-live', title: 'Put the website online with the launch guide', actor: 'planaria', panel: 'publish',
    state: built ? state(!!facts.published) : 'todo',
    ...(facts.published ? { detail: 'Online at {url}', params: { url: facts.published } } :
      { detail: 'Planaria checks, builds, publishes and verifies. It stops only for your sign-in and approval.' }) })
  // The launch guide needs none of Launchkit. Once the site is online its checks show what to improve, and hold nothing back.
  const launchkit = (step: Omit<JourneyStep, 'stage'>) => release(facts.published ? { ...step, optional: true } : step)
  launchkit({ id: 'readiness', title: 'Run the Launchkit readiness check', actor: 'planaria', panel: 'release', state: state(!!ready),
    ...(ready ? {} : { detail: 'Readiness results last until Planaria restarts.' }) })
  for (const criterion of criteria) {
    const reading = ready?.readings.find(r => r.criterion === criterion)
    launchkit({
      id: 'ready-' + criterion, title: criterionTitles[criterion], actor: 'planaria', panel: 'release',
      state: !reading ? 'todo' : reading.state === 'green' ? 'done' : reading.state === 'red' ? 'todo' : 'unknown',
      ...(reading?.missing.length ? { detail: '{count} gaps: {slots}', params: { count: reading.missing.length, slots: reading.missing.slice(0, 3).join(', ') } } : {})
    })
  }
  launchkit({ id: 'live', title: 'Confirm readiness with a live check', actor: 'planaria', panel: 'release', state: state(!!ready?.online) })
  if (android) {
    add('release', { id: 'play-internal', title: 'Give the Android app to testers with the launch guide', actor: 'planaria', panel: 'publish',
      state: built ? state(!!facts.tested) : 'todo',
      ...(facts.tested ? { detail: 'Testers get version {version}', params: { version: facts.tested } } :
        { detail: 'Planaria builds, signs, checks and sends it, and reads it back. The account, the app and the first upload are yours.' }) })
    // Neither the Play Developer API nor fastlane can create the first app; the owner does it in Play Console.
    owner('release', { id: 'play-app', title: 'Create the app in Play Console', panel: 'resources', resource: 'play',
      detail: 'Developer account sign-up, payment and the first app are yours to do.' })
    release({ id: 'play-workflow', title: 'Add the Play internal-track workflow', actor: 'planaria', panel: 'release', ...(facts.tested ? { optional: true } : {}),
      state: built ? state(product.workflows.includes('android-internal.yml')) : 'todo' })
    later('release', 'play-listing', 'Prepare the store listing up to the submit button', 3, 'browser')
    owner('release', { id: 'play-submit', title: 'Submit the release for review in Play Console', panel: 'resources', resource: 'play',
      detail: 'Planaria stops before submit. Mark this done after you submit.' })
  }
  if (ios) later('release', 'testflight', 'Upload to TestFlight and submit for review', 6, 'owner')

  // 7 · Track.
  const observable = ready?.readings.find(r => r.criterion === 'observable')
  // The launch guide's test visit counts first: it saw a real visit arrive, or the owner did. A site that is not
  // counted on purpose is a choice, not a gap. Launchkit's readiness check still counts for its own path.
  const measured = facts.measured
  const counted = measured && (measured.state === 'arrived' || measured.state === 'confirmed')
  const guideState = !measured ? undefined : counted ? 'done' : measured.state === 'sent' ? 'unknown' : 'todo'
  const events: Omit<JourneyStep, 'stage'> = {
    id: 'events', title: 'Visits to the live site are counted', actor: 'planaria', panel: facts.published ? 'publish' : 'release',
    state: guideState === 'done' || observable?.state === 'green' ? 'done' : guideState ?? (!observable ? 'todo' : observable.state === 'red' ? 'todo' : 'unknown'),
    ...(measured?.state === 'off' ? { detail: 'Visits are not counted. Choose a service in the launch guide to start.', optional: true }
      : measured?.state === 'sent' ? { detail: 'The test visit was sent. Check that it arrived, then press Publish again.' } : {})
  }
  // The launch guide also works in Local, so its own result counts there too.
  add('track', measured ? events : profiled(events))
  add('track', profiled({ id: 'ga4-read', title: 'Read a GA4 report for this product', actor: 'planaria', panel: 'ga4',
    state: state(!!facts.ga4Read), detail: 'Counted for this app session only.' }))
  const loop = facts.loop
  add('track', profiled({ id: 'versions', title: 'Mark when each version went online', actor: 'planaria', panel: 'ga4', state: built ? state(!!loop?.versions) : 'todo',
    detail: loop?.versions ? '{count} versions are marked in Analytics.' : 'The launch guide marks its own versions. Add the others in Analytics.', ...(loop?.versions ? { params: { count: loop.versions } } : {}) }))

  // 8 · Iterate: readiness gaps that the code owns become development tasks.
  const codeGaps = ready?.readings.flatMap(r => r.missing.filter(slot => routeSlot(slot) === 'code')) ?? []
  add('iterate', profiled({ id: 'gaps', title: 'Turn code gaps from readiness into development tasks', actor: 'planaria', panel: 'release',
    state: !ready ? 'todo' : state(codeGaps.length === 0),
    ...(codeGaps.length ? { detail: '{count} code gaps open.', params: { count: codeGaps.length } } : {}) }))
  add('iterate', profiled({ id: 'loop', title: 'Make one change because of the numbers, then check it', actor: 'planaria', panel: 'ga4',
    state: loop?.closed ? 'done' : loop?.open ? 'running' : 'todo',
    detail: loop?.open ? '{count} changes are not decided yet.' : 'An assistant proposes one change. You approve it, publish it, and compare the days before and after.', ...(loop?.open ? { params: { count: loop.open } } : {}) }))
  return steps
}

const counts = (step: JourneyStep) => !step.optional && step.state !== 'unavailable' && step.state !== 'skipped'
const pending = ['blocked', 'todo', 'running', 'unknown'] as const

export function journeyView(key: string, title: string, facts: JourneyFacts, plan: JourneyPlan): JourneyView {
  const steps = journeySteps(facts, plan)
  const rows = stages.map(id => {
    const own = steps.filter(step => step.stage === id)
    const relevant = own.filter(counts)
    return { id, steps: own, skipped: !relevant.length && own.some(s => s.state === 'skipped'), done: relevant.every(s => s.state === 'done') }
  })
  // The current stage is the first one with work left; later stages keep their own state.
  const current = rows.find(row => !row.skipped && !row.done)?.id
  const view: StageView[] = rows.map(row => ({
    id: row.id, steps: row.steps,
    state: row.skipped ? 'skipped' : row.done ? 'done' : row.id === current ? 'current' : 'todo',
    // A stage is blocked only when nothing that counts in it can go on.
    blocked: row.steps.some(s => counts(s) && s.state === 'blocked') && !row.steps.some(s => counts(s) && (s.state === 'todo' || s.state === 'running')),
    ...(row.id === 'release' && facts.published ? { live: true } : {})
  }))
  const open = steps.filter(s => s.stage === current && counts(s))
  const next = pending.map(state => open.find(s => s.state === state)).find(Boolean)
  const relevant = steps.filter(counts)
  return {
    key, kind: facts.product ? 'product' : 'idea', title, ...(facts.idea ? { idea: facts.idea.id } : {}), plan, stages: view, current, next,
    progress: { done: relevant.filter(s => s.state === 'done').length, total: relevant.length }
  }
}

export function journeySummary(view: JourneyView): JourneySummary {
  const { key, kind, title, current, next, progress } = view
  return { key, kind, title, current, progress, ...(next ? { next: { title: next.title, actor: next.actor, state: next.state } } : {}) }
}

/** Validate owner input. Confirmations are kept; only platforms and hosting change here. */
export function parsePlan(input: unknown, previous: JourneyPlan, now: number): JourneyPlan {
  const value = input as Partial<JourneyPlan> | null
  const chosen = value?.platforms
  if (!value || typeof value !== 'object' || !Array.isArray(chosen) || !chosen.length || chosen.length > platforms.length ||
    !chosen.every(p => platforms.some(known => known === p)) || new Set(chosen).size !== chosen.length ||
    !hostings.some(h => h === value.hosting))
    throw new Error('Choose at least one platform and a supported hosting option.')
  return { ...previous, platforms: platforms.filter(p => chosen.includes(p)), hosting: value.hosting as Hosting, savedAt: now }
}

/** Only owner steps that Planaria cannot observe can be marked done, and only while they are part of the journey. */
export function confirmStep(plan: JourneyPlan, steps: JourneyStep[], id: unknown, done: unknown, now: number): JourneyPlan {
  const step = steps.find(s => s.id === id)
  if (typeof id !== 'string' || typeof done !== 'boolean' || !step?.confirmable)
    throw new Error('Only steps that you do yourself can be marked done here.')
  const confirmed = { ...plan.confirmed }
  if (done) confirmed[id] = now
  else delete confirmed[id]
  return { ...plan, confirmed }
}

/** Read a stored plan, dropping anything that is not a known value. */
export function storedPlan(raw: unknown): JourneyPlan {
  const value = raw as Partial<JourneyPlan> | null
  if (!value || typeof value !== 'object') return { ...defaultPlan, confirmed: {} }
  const chosen = Array.isArray(value.platforms) ? platforms.filter(p => value.platforms!.includes(p)) : []
  const confirmed: Record<string, number> = {}
  if (value.confirmed && typeof value.confirmed === 'object')
    for (const [id, at] of Object.entries(value.confirmed))
      if (/^[a-z][a-z0-9-]{0,40}$/.test(id) && Number.isSafeInteger(at) && at > 0) confirmed[id] = at
  return {
    platforms: chosen.length ? chosen : [...defaultPlan.platforms],
    hosting: hostings.find(h => h === value.hosting) ?? 'none',
    confirmed,
    ...(Number.isSafeInteger(value.savedAt) && value.savedAt! > 0 ? { savedAt: value.savedAt } : {})
  }
}

import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { questions, type Idea } from '../domain/ideas'
import {
  confirmStep, journeySteps, journeySummary, journeyView, parsePlan, storedPlan,
  type ConnectionStatus, type JourneyFacts, type JourneyPlan, type JourneySummary, type JourneyView
} from '../domain/journey'
import type { Product, SessionInfo, Workspace } from '../domain/model'
import type { Reading } from '../domain/release'
import type { ResourceId } from '../domain/resources'
import { boundedFile, digest } from '../release/manifest'

/** What the journey reads from the rest of the desktop. Every source is optional so that Local still works. */
export interface JourneyHost {
  named: boolean
  chrome: boolean
  ideas(): Idea[]
  products(): Product[]
  workspaces(product: string): Workspace[]
  sessions(): SessionInfo[]
  bindings?(product: string): { ids: ResourceId[]; ga4Read?: number } | undefined
  accounts?(): Partial<Record<ResourceId, ConnectionStatus>>
  /** Market data and report state of the direction an idea came from. */
  market?(idea: string): { real: number; sample: number; report: boolean } | undefined
  readiness?(product: Product): { online: boolean; readings: Reading[] } | undefined
  /** Public address of the version the launch guide verified. */
  published?(product: Product): string | undefined
  measured?(product: Product): JourneyFacts['measured']
  /** Version number that Google Play confirmed for the internal test. */
  tested?(product: Product): number | undefined
  loop?(product: Product): JourneyFacts['loop']
  /** Commits on the checkout's current branch. Undefined when git cannot tell. */
  commits?(repoPath: string): number | undefined
}

const productKey = /^product:([a-z0-9][a-z0-9-]{0,63})$/
const ideaKey = /^idea:([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/
const known = ['deploy.yml', 'ios-testflight.yml', 'android-internal.yml']

export function gitCommits(repoPath: string): number | undefined {
  try {
    const out = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: repoPath, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })
    const count = Number(out.trim())
    return Number.isSafeInteger(count) ? count : undefined
  } catch { return undefined }
}

function quietly<T>(read: () => T): T | undefined {
  try { return read() } catch { return undefined }
}

export class JourneyCenter {
  private dir: string
  constructor(root: string, private host: JourneyHost, private now: () => number = Date.now) {
    this.dir = join(root, 'journeys')
  }

  // Removing and re-adding a checkout with the same slug starts a new journey, as Resources does.
  private path(product: Product) {
    return join(this.dir, digest(JSON.stringify([product.id, product.repoPath, product.addedAt])) + '.json')
  }

  private plan(product?: Product): JourneyPlan {
    if (!product) return storedPlan(undefined)
    const path = this.path(product)
    if (!existsSync(path)) return storedPlan(undefined)
    return storedPlan(quietly(() => JSON.parse(boundedFile(path, 16384))))
  }

  private write(product: Product, plan: JourneyPlan) {
    if (existsSync(this.dir) && !lstatSync(this.dir).isDirectory()) throw new Error('Check the journeys folder in this profile.')
    mkdirSync(this.dir, { recursive: true })
    const path = this.path(product)
    const temp = path + '.' + process.pid + '.tmp'
    writeFileSync(temp, JSON.stringify(plan, null, 2), { mode: 0o600 })
    renameSync(temp, path)
  }

  private facts(idea?: Idea, product?: Product): JourneyFacts {
    const { host } = this
    const facts: JourneyFacts = {
      named: host.named, chrome: host.chrome, bindings: [], accounts: quietly(() => host.accounts?.()) ?? {}
    }
    if (idea) {
      const { draft, study } = idea
      facts.idea = {
        id: idea.id, title: draft.title, decision: draft.decision, audience: !!draft.audience, evidence: !!draft.evidence,
        gaps: questions(draft).length, ...(study ? { study: { running: study.running, stale: study.stale } } : {})
      }
      const market = quietly(() => host.market?.(idea.id))
      if (market) facts.idea.market = market
    }
    if (product) {
      const workspaces = quietly(() => host.workspaces(product.id)) ?? []
      const ids = new Set(workspaces.map(w => w.id))
      const running = host.sessions().filter(s => ids.has(s.workspaceId) && !s.endedAt && s.agent !== 'shell').length
      const workflows = quietly(() => readdirSync(join(product.repoPath, '.github', 'workflows')).filter(f => known.includes(f))) ?? []
      facts.product = {
        id: product.id, name: product.name, tasks: workspaces.filter(w => !w.starter).length, running, workflows,
        manifest: existsSync(join(product.repoPath, 'launch.yaml')),
        commits: (host.commits ?? gitCommits)(product.repoPath),
        android: ['android', join('app', 'build.gradle'), join('app', 'build.gradle.kts')].some(p => existsSync(join(product.repoPath, p)))
      }
      const bound = quietly(() => host.bindings?.(product.id))
      if (bound) {
        facts.bindings = bound.ids
        if (bound.ga4Read) facts.ga4Read = bound.ga4Read
      }
      facts.published = quietly(() => host.published?.(product))
      const measured = quietly(() => host.measured?.(product))
      if (measured) facts.measured = measured
      const tested = quietly(() => host.tested?.(product))
      if (tested) facts.tested = tested
      const loop = quietly(() => host.loop?.(product))
      if (loop) facts.loop = loop
      const readiness = quietly(() => host.readiness?.(product))
      if (readiness) facts.readiness = readiness
    }
    return facts
  }

  private pairs() {
    const ideas = this.host.ideas()
    const products = this.host.products()
    const linked = (p: Product) => ideas.find(i => i.product?.id === p.id && i.product.addedAt === p.addedAt)
    return [
      ...products.map(product => ({ key: 'product:' + product.id, title: product.name, product, idea: linked(product) })),
      ...ideas.filter(idea => !idea.product || !products.some(p => p.id === idea.product!.id))
        .map(idea => ({ key: 'idea:' + idea.id, title: idea.draft.title, idea, product: undefined }))
    ]
  }

  private find(key: unknown) {
    if (typeof key !== 'string' || !(productKey.test(key) || ideaKey.test(key))) throw new Error('Choose a product or idea in this profile.')
    const pair = this.pairs().find(row => row.key === key)
    if (!pair) throw new Error('Choose a product or idea in this profile.')
    return pair
  }

  list(): JourneySummary[] {
    return this.pairs().map(row => journeySummary(journeyView(row.key, row.title, this.facts(row.idea, row.product), this.plan(row.product))))
  }

  view(key: unknown): JourneyView {
    const row = this.find(key)
    return journeyView(row.key, row.title, this.facts(row.idea, row.product), this.plan(row.product))
  }

  choose(key: unknown, input: unknown): JourneyView {
    const row = this.find(key)
    if (!row.product) throw new Error('Create the product before choosing platforms.')
    this.write(row.product, parsePlan(input, this.plan(row.product), this.now()))
    return this.view(row.key)
  }

  confirm(key: unknown, step: unknown, done: unknown): JourneyView {
    const row = this.find(key)
    if (!row.product) throw new Error('Create the product before marking release steps done.')
    const plan = this.plan(row.product)
    const steps = journeySteps(this.facts(row.idea, row.product), plan)
    this.write(row.product, confirmStep(plan, steps, step, done, this.now()))
    return this.view(row.key)
  }
}

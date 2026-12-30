import { describe, expect, it } from 'vitest'
import {
  confirmStep, defaultPlan, journeySteps, journeyView, parsePlan, stageTitles, storedPlan,
  type JourneyFacts, type JourneyPlan, type JourneyStep
} from '../src/main/domain/journey'
import { journeyMessages } from '../src/main/domain/locales/journey'
import { actorLabels, stateLabels } from '../src/renderer/src/Journey'
import type { Reading } from '../src/main/domain/release'

const plan = (over: Partial<JourneyPlan> = {}): JourneyPlan => ({ ...defaultPlan, confirmed: {}, ...over })
const idea = (over: Partial<NonNullable<JourneyFacts['idea']>> = {}): NonNullable<JourneyFacts['idea']> => ({
  id: '00000000-0000-4000-8000-000000000001', title: 'Paper kite list', decision: 'explore',
  audience: true, evidence: true, gaps: 0, market: { real: 1, sample: 0, report: true }, ...over
})
const product = (over: Partial<NonNullable<JourneyFacts['product']>> = {}): NonNullable<JourneyFacts['product']> => ({
  id: 'paper-kite', name: 'Paper kite', manifest: true, tasks: 1, running: 0, commits: 3, android: false, workflows: [], ...over
})
const facts = (over: Partial<JourneyFacts> = {}): JourneyFacts => ({ named: true, chrome: true, bindings: [], accounts: {}, ...over })
const step = (steps: JourneyStep[], id: string) => steps.find(s => s.id === id)!
const green = (): Reading[] => ['accessible', 'observable', 'maintainable', 'upgradable', 'monetizable']
  .map(criterion => ({ criterion: criterion as Reading['criterion'], state: 'green', missing: [] }))

describe('journey stages', () => {
  it('starts a fresh idea at the direction stage and points at the first missing step', () => {
    const view = journeyView('idea:x', 'Paper kite list', facts({ idea: idea({ audience: false, evidence: false }) }), plan())
    expect(view.kind).toBe('idea')
    expect(view.idea).toBe('00000000-0000-4000-8000-000000000001')
    expect(view.current).toBe('direction')
    expect(view.next).toMatchObject({ id: 'idea', actor: 'owner', panel: 'ideas', state: 'todo' })
    expect(view.stages.map(s => s.state)).toEqual(['current', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo'])
  })

  it('moves an idea with evidence and answers to the decision, then to product creation', () => {
    const exploring = journeyView('idea:x', 'k', facts({ idea: idea() }), plan())
    expect(exploring.current).toBe('report')
    expect(exploring.next?.id).toBe('decision')
    const decided = journeyView('idea:x', 'k', facts({ idea: idea({ decision: 'build' }) }), plan())
    expect(decided.current).toBe('start')
    expect(decided.next).toMatchObject({ id: 'create', panel: 'newProduct' })
  })

  it('does not count optional or unavailable steps toward progress', () => {
    const steps = journeySteps(facts({ idea: idea() }), plan())
    expect(step(steps, 'research')).toMatchObject({ optional: true, state: 'todo' })
    expect(step(steps, 'versions')).toMatchObject({ state: 'todo', panel: 'ga4' })
    const view = journeyView('idea:x', 'k', facts({ idea: idea() }), plan())
    expect(view.stages.find(s => s.id === 'direction')?.state).toBe('done')
    expect(view.progress.total).toBe(steps.filter(s => !s.optional && s.state !== 'unavailable' && s.state !== 'skipped').length)
  })

  it('asks for imported market data from a direction, not sample rows', () => {
    const none = journeySteps(facts({ idea: idea({ market: undefined }) }), plan())
    expect(step(none, 'market')).toMatchObject({ state: 'todo', panel: 'directions', detail: 'Start from a direction and research its candidates with an MCP server.' })
    expect(step(none, 'structured')).toMatchObject({ state: 'todo', panel: 'directions' })
    const sample = journeySteps(facts({ idea: idea({ market: { real: 0, sample: 2, report: true } }) }), plan())
    expect(step(sample, 'market')).toMatchObject({ state: 'todo', detail: 'Only fictional sample data so far. Research with an MCP server, or import an AppMagic export.' })
    expect(step(sample, 'structured').state).toBe('todo')
    const real = journeySteps(facts({ idea: idea({ market: { real: 2, sample: 1, report: false } }) }), plan())
    expect(step(real, 'market')).toMatchObject({ state: 'done', params: { count: 2 } })
    expect(step(real, 'structured').state).toBe('todo')
    expect(step(journeySteps(facts({ idea: idea({ market: { real: 0, sample: 0, report: false } }) }), plan()), 'market').detail)
      .toBe('Research this candidate with an MCP server, or import an AppMagic export.')
  })

  it('marks running research and stale research', () => {
    expect(step(journeySteps(facts({ idea: idea({ study: { running: true, stale: false } }) }), plan()), 'research').state).toBe('running')
    const stale = step(journeySteps(facts({ idea: idea({ study: { running: false, stale: true } }) }), plan()), 'research')
    expect(stale).toMatchObject({ state: 'todo', detail: 'The idea changed after this research started.' })
  })

  it('skips direction and report for an imported product without an idea', () => {
    const view = journeyView('product:paper-kite', 'Paper kite', facts({ product: product() }), plan())
    expect(view.kind).toBe('product')
    expect(view.stages.slice(0, 2).map(s => s.state)).toEqual(['skipped', 'skipped'])
    expect(view.current).toBe('start')
    expect(view.next).toMatchObject({ id: 'platforms', panel: 'plan' })
    expect(view.stages[0].steps.some(s => s.state === 'unavailable')).toBe(false)
  })

  it('blocks profile-only steps in Local and says why', () => {
    const view = journeyView('product:paper-kite', 'Paper kite', facts({ named: false, chrome: false, product: product() }),
      plan({ savedAt: 1 }))
    const connect = view.stages.find(s => s.id === 'connect')!
    expect(connect.blocked).toBe(true)
    expect(connect.steps.every(s => s.state === 'blocked')).toBe(true)
    expect(step(connect.steps, 'github').detail).toBe('Open a named profile to use accounts, resources and release.')
    expect(view.next).toMatchObject({ stage: 'connect', state: 'blocked' })
  })

  it('shows the release stage as live after the launch guide published, also in Local', () => {
    const local = facts({ named: false, chrome: false, product: product() })
    const stage = (view: ReturnType<typeof journeyView>) => view.stages.find(s => s.id === 'release')!
    const before = stage(journeyView('product:paper-kite', 'k', local, plan({ savedAt: 1 })))
    // The guide works in Local, so there is something to do and the stage is not blocked.
    expect(before).toMatchObject({ state: 'todo', blocked: false })
    expect(before.live).toBeUndefined()
    const url = 'https://kites.pages.dev'
    const after = stage(journeyView('product:paper-kite', 'k', { ...local, published: url }, plan({ savedAt: 1 })))
    expect(after).toMatchObject({ state: 'done', blocked: false, live: true })
    expect(step(after.steps, 'web-live')).toMatchObject({ state: 'done', params: { url } })
    // Launchkit's checks stay visible as what to improve next.
    expect(step(after.steps, 'ready-observable')).toMatchObject({ optional: true })
    // An Android app that is still to come keeps the stage open.
    const android = stage(journeyView('product:paper-kite', 'k', { ...local, published: url }, plan({ savedAt: 1, platforms: ['web', 'android'] })))
    expect(android).toMatchObject({ live: true, blocked: false })
    expect(android.state).not.toBe('done')
  })

  it('adds the steps that the chosen platforms and hosting need', () => {
    const web = journeySteps(facts({ product: product() }), plan()).map(s => s.id)
    expect(web).toEqual(expect.arrayContaining(['github', 'gcp', 'ga4', 'readiness']))
    expect(web).not.toEqual(expect.arrayContaining(['firebase', 'play', 'play-app', 'play-submit', 'android-project', 'cloudflare']))
    const both = journeySteps(facts({ product: product() }), plan({ platforms: ['web', 'android'], hosting: 'cloudflare' }))
    expect(both.map(s => s.id)).toEqual(expect.arrayContaining(['firebase', 'play', 'play-app', 'play-submit', 'play-workflow', 'android-project', 'cloudflare']))
    expect(step(both, 'cloudflare')).toMatchObject({ actor: 'browser', resource: 'cloudflare', panel: 'resources' })
    expect(step(both, 'play-listing')).toMatchObject({ state: 'unavailable', phase: 3 })
    expect(step(both, 'play-internal')).toMatchObject({ state: 'todo', panel: 'publish' })
    const tested = journeySteps(facts({ product: product(), tested: 3 }), plan({ platforms: ['web', 'android'] }))
    expect(step(tested, 'play-internal')).toMatchObject({ state: 'done', params: { version: 3 } })
    expect(step(tested, 'play-workflow').optional).toBe(true)
    const android = journeySteps(facts({ product: product() }), plan({ platforms: ['android'], hosting: 'cloudflare' })).map(s => s.id)
    expect(android).not.toContain('cloudflare')
    const ios = journeySteps(facts({ product: product() }), plan({ platforms: ['ios'] }))
    expect(ios.filter(s => ['ios-project', 'apple', 'testflight'].includes(s.id)).every(s => s.state === 'unavailable')).toBe(true)
    expect(ios.map(s => s.id)).not.toContain('google-account')
  })

  it('reads bindings, verified accounts, workflows and the Android project', () => {
    const steps = journeySteps(facts({
      product: product({ android: true, workflows: ['android-internal.yml'] }), bindings: ['github', 'gcp', 'play'],
      accounts: { github: 'verified', ga4: 'verified', gcp: 'expired' }
    }), plan({ platforms: ['android'] }))
    expect(['github-account', 'github', 'google-account', 'gcp', 'play', 'android-project', 'play-workflow']
      .map(id => step(steps, id).state)).toEqual(Array(7).fill('done'))
    expect(step(steps, 'firebase').state).toBe('todo')
    expect(step(journeySteps(facts({ product: product(), accounts: { github: 'stale' } }), plan()), 'github-account').state).toBe('todo')
  })

  it('maps readiness readings and routes code gaps to iteration', () => {
    const readings: Reading[] = [
      { criterion: 'accessible', state: 'green', missing: [] },
      { criterion: 'observable', state: 'red', missing: ['ga4.events', 'analytics.property'] },
      { criterion: 'maintainable', state: 'unknown', missing: [] },
      { criterion: 'upgradable', state: 'red', missing: ['tests.unit', 'ci.workflow', 'release.notes', 'deps.lock'] },
      { criterion: 'monetizable', state: 'red', missing: ['billing.plan'] }
    ]
    const steps = journeySteps(facts({ product: product(), readiness: { online: false, readings } }), plan())
    expect(step(steps, 'readiness').state).toBe('done')
    expect(step(steps, 'ready-accessible').state).toBe('done')
    expect(step(steps, 'ready-maintainable').state).toBe('unknown')
    expect(step(steps, 'ready-upgradable')).toMatchObject({ state: 'todo', params: { count: 4, slots: 'tests.unit, ci.workflow, release.notes' } })
    expect(step(steps, 'live').state).toBe('todo')
    expect(step(steps, 'events').state).toBe('todo')
    expect(step(steps, 'gaps')).toMatchObject({ state: 'todo', params: { count: 4 } })
    const done = journeySteps(facts({ product: product(), readiness: { online: true, readings: green() }, ga4Read: 5 }), plan())
    expect(['readiness', 'live', 'events', 'ga4-read', 'gaps'].map(id => step(done, id).state)).toEqual(Array(5).fill('done'))
  })

  it('reports an unknown commit history and running agents', () => {
    const steps = journeySteps(facts({ product: product({ commits: undefined, tasks: 0, running: 2 }) }), plan())
    expect(step(steps, 'merge').state).toBe('unknown')
    expect(step(steps, 'task')).toMatchObject({ state: 'running', params: { count: 2 } })
    expect(step(journeySteps(facts({ product: product({ commits: 1 }) }), plan()), 'merge').state).toBe('todo')
  })

  it('follows a change from the numbers to a decision', () => {
    const loop = (value: JourneyFacts['loop']) => step(journeySteps(facts({ product: product(), loop: value }), plan()), 'loop')
    expect(loop(undefined)).toMatchObject({ state: 'todo', panel: 'ga4' })
    expect(loop({ versions: 1, open: 2, closed: 0 })).toMatchObject({ state: 'running', params: { count: 2 } })
    expect(loop({ versions: 2, open: 1, closed: 1 }).state).toBe('done')
  })

  it('finishes a web product whose facts are all in place', () => {
    const view = journeyView('product:paper-kite', 'Paper kite', facts({
      idea: idea({ decision: 'build' }), product: product(), bindings: ['github', 'gcp', 'ga4'],
      accounts: { github: 'verified', gcp: 'verified' }, published: 'https://kites.pages.dev', readiness: { online: true, readings: green() }, ga4Read: 1,
      loop: { versions: 2, open: 0, closed: 1 }
    }), plan({ savedAt: 1 }))
    expect(view.current).toBeUndefined()
    expect(view.next).toBeUndefined()
    expect(view.progress.done).toBe(view.progress.total)
    expect(view.stages.every(s => s.state === 'done')).toBe(true)
  })
})

describe('owner choices', () => {
  it('validates platforms and hosting and keeps confirmations', () => {
    const before = plan({ confirmed: { 'play-app': 9 } })
    expect(parsePlan({ platforms: ['android', 'web'], hosting: 'vercel' }, before, 42))
      .toEqual({ platforms: ['web', 'android'], hosting: 'vercel', confirmed: { 'play-app': 9 }, savedAt: 42 })
    for (const bad of [null, {}, { platforms: [], hosting: 'none' }, { platforms: ['web', 'web'], hosting: 'none' },
      { platforms: ['desktop'], hosting: 'none' }, { platforms: ['web'], hosting: 'netlify' }, { platforms: 'web', hosting: 'none' }])
      expect(() => parsePlan(bad, before, 1)).toThrow('Choose at least one platform')
  })

  it('confirms only owner steps that Planaria cannot observe, and can undo them', () => {
    const android = plan({ platforms: ['android'] })
    const steps = journeySteps(facts({ product: product() }), android)
    const done = confirmStep(android, steps, 'play-submit', true, 7)
    expect(done.confirmed).toEqual({ 'play-submit': 7 })
    expect(step(journeySteps(facts({ product: product() }), done), 'play-submit').state).toBe('done')
    expect(confirmStep(done, steps, 'play-submit', false, 8).confirmed).toEqual({})
    for (const [id, value] of [['github', true], ['ready-accessible', true], ['nope', true], ['play-app', 'yes']] as const)
      expect(() => confirmStep(android, steps, id, value, 1)).toThrow('Only steps that you do yourself')
    // A step that left the journey (Android dropped) can no longer be confirmed.
    expect(() => confirmStep(plan(), journeySteps(facts({ product: product() }), plan()), 'play-submit', true, 1)).toThrow()
  })

  it('reads stored plans defensively', () => {
    expect(storedPlan(undefined)).toEqual({ platforms: ['web'], hosting: 'none', confirmed: {} })
    expect(storedPlan(JSON.parse(JSON.stringify({
      platforms: ['ios', 'tv', 'web'], hosting: 'gcs', savedAt: -1,
      confirmed: { 'play-app': 3, 'Bad Id': 4, 'play-submit': 'x', ['a'.repeat(60)]: 5 }
    }).replace('"play-app"', '"__proto__":{"polluted":1},"play-app"')))).toEqual({ platforms: ['web', 'ios'], hosting: 'none', confirmed: { 'play-app': 3 } })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(storedPlan({ platforms: [], hosting: 'vercel', confirmed: [], savedAt: 5 })).toEqual({ platforms: ['web'], hosting: 'vercel', confirmed: {}, savedAt: 5 })
  })
})

describe('journey text', () => {
  const variants: [JourneyFacts, JourneyPlan][] = [
    [facts({ idea: idea({ gaps: 2, study: { running: false, stale: true } }) }), plan()],
    [facts({ idea: idea({ market: undefined }) }), plan()],
    [facts({ idea: idea({ market: { real: 0, sample: 1, report: false } }) }), plan()],
    [facts({ idea: idea({ market: { real: 0, sample: 0, report: false } }) }), plan()],
    [facts({ named: false, product: product({ running: 1 }) }), plan({ platforms: ['web', 'android', 'ios'], hosting: 'cloudflare' })],
    [facts({ product: product(), tested: 3 }), plan({ platforms: ['android'] })],
    [facts({ product: product(), readiness: { online: false, readings: [{ criterion: 'observable', state: 'red', missing: ['ga4.events'] }] } }),
      plan({ platforms: ['web'], hosting: 'vercel' })]
  ]
  const keys = new Set<string>([...Object.values(stageTitles), ...Object.values(actorLabels), ...Object.values(stateLabels)])
  for (const [f, p] of variants) for (const s of journeySteps(f, p)) {
    keys.add(s.title)
    if (s.detail) keys.add(s.detail)
  }

  it('translates every stage, step, detail and label', () => {
    expect([...keys].filter(key => !Object.hasOwn(journeyMessages, key))).toEqual([])
  })

  it('keeps every placeholder in both translations', () => {
    const tokens = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
    for (const [key, pair] of Object.entries(journeyMessages))
      for (const value of pair) {
        expect(value.trim(), key).not.toBe('')
        expect(tokens(value), key).toEqual(tokens(key))
      }
  })
})

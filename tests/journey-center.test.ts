import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { blankIdea, type Idea } from '../src/main/domain/ideas'
import type { Product, SessionInfo, Workspace } from '../src/main/domain/model'
import { gitCommits, JourneyCenter, type JourneyHost } from '../src/main/journey/center'
import { stepTarget } from '../src/renderer/src/Journey'

const ideaId = '11111111-2222-4333-8444-555555555555'
function setup(over: Partial<JourneyHost> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'journey-'))
  const repo = join(root, 'repo')
  mkdirSync(join(repo, '.github', 'workflows'), { recursive: true })
  writeFileSync(join(repo, 'launch.yaml'), 'version: 1\n')
  writeFileSync(join(repo, '.github', 'workflows', 'android-internal.yml'), 'name: x\n')
  writeFileSync(join(repo, '.github', 'workflows', 'other.yml'), 'name: y\n')
  const products: Product[] = [{ id: 'paper-kite', name: 'Paper kite', repoPath: repo, addedAt: '2026-12-21T00:00:00.000Z' }]
  const ideas: Idea[] = [
    { id: ideaId, revision: 2, updatedAt: 1, draft: { ...blankIdea, title: 'Paper kite list', decision: 'build' },
      product: { id: 'paper-kite', name: 'Paper kite', addedAt: '2026-12-21T00:00:00.000Z' } },
    { id: '99999999-2222-4333-8444-555555555555', revision: 0, updatedAt: 2, draft: { ...blankIdea, title: 'Tide notes' } }
  ]
  const workspaces: Workspace[] = [
    { id: 'w0', productId: 'paper-kite', name: 'bootstrap', branch: 'b', path: repo, baseRef: 'main', createdAt: '', starter: 'webapp' },
    { id: 'w1', productId: 'paper-kite', name: 'task', branch: 't', path: repo, baseRef: 'main', createdAt: '' }
  ]
  const sessions = [
    { id: 's1', workspaceId: 'w1', agent: 'claude', status: 'running' },
    { id: 's2', workspaceId: 'w1', agent: 'shell', status: 'running' },
    { id: 's3', workspaceId: 'w1', agent: 'codex', status: 'ended', endedAt: 'x' }
  ] as SessionInfo[]
  let clock = 100
  const host: JourneyHost = {
    named: true, chrome: false, ideas: () => ideas, products: () => products,
    workspaces: id => workspaces.filter(w => w.productId === id), sessions: () => sessions,
    bindings: () => ({ ids: ['github'], ga4Read: 3 }), accounts: () => ({ github: 'verified' }),
    readiness: () => undefined, commits: () => 4, ...over
  }
  return { root, repo, products, ideas, center: new JourneyCenter(root, host, () => ++clock) }
}

describe('journey center', () => {
  it('lists products with their linked idea, then ideas without a product', () => {
    const { center } = setup()
    const list = center.list()
    expect(list.map(r => [r.key, r.kind, r.title])).toEqual([
      ['product:paper-kite', 'product', 'Paper kite'],
      ['idea:99999999-2222-4333-8444-555555555555', 'idea', 'Tide notes']
    ])
    expect(list[1].current).toBe('direction')
  })

  it('collects facts from the checkout, sessions, bindings and accounts', () => {
    const { center } = setup()
    const view = center.view('product:paper-kite')
    const steps = view.stages.flatMap(s => s.steps)
    const state = (id: string) => steps.find(s => s.id === id)?.state
    expect(view.idea).toBe(ideaId)
    expect(state('decision')).toBe('done')
    expect(state('manifest')).toBe('done')
    expect(steps.find(s => s.id === 'task')).toMatchObject({ state: 'running', params: { count: 1 } })
    expect(state('merge')).toBe('done')
    expect(state('github-account')).toBe('done')
    expect(state('github')).toBe('done')
    expect(state('gcp')).toBe('todo')
    expect(state('chrome')).toBe('todo')
    expect(state('ga4-read')).toBe('done')
    expect(state('platforms')).toBe('todo')
  })

  it('keeps working when optional sources fail', () => {
    const { center } = setup({
      bindings: () => { throw new Error('bad file') }, accounts: () => { throw new Error('bad') },
      readiness: () => { throw new Error('no launch') }, workspaces: () => { throw new Error('x') }
    })
    const steps = center.view('product:paper-kite').stages.flatMap(s => s.steps)
    expect(steps.find(s => s.id === 'github')?.state).toBe('todo')
    expect(steps.find(s => s.id === 'readiness')?.state).toBe('todo')
  })

  it('saves choices and confirmations per product checkout', () => {
    const { root, center, products } = setup()
    const view = center.choose('product:paper-kite', { platforms: ['android'], hosting: 'none' })
    expect(view.plan).toMatchObject({ platforms: ['android'], hosting: 'none', savedAt: 101 })
    expect(view.stages.flatMap(s => s.steps).find(s => s.id === 'play-workflow')?.state).toBe('done')
    const confirmed = center.confirm('product:paper-kite', 'play-app', true)
    expect(confirmed.plan.confirmed).toEqual({ 'play-app': 102 })
    const files = readdirSync(join(root, 'journeys'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^[a-f0-9]{64}\.json$/)
    expect(JSON.parse(readFileSync(join(root, 'journeys', files[0]), 'utf8')).confirmed).toEqual({ 'play-app': 102 })
    // The same slug added again is a new product and starts from the defaults.
    products[0] = { ...products[0], addedAt: '2026-12-22T00:00:00.000Z' }
    expect(center.view('product:paper-kite').plan).toEqual({ platforms: ['web'], hosting: 'none', confirmed: {} })
  })

  it('rejects unknown keys, idea-only changes and confirmations of observed steps', () => {
    const { center } = setup()
    for (const key of ['product:missing', 'product:../x', 'idea:nope', 42, 'paper-kite'])
      expect(() => center.view(key)).toThrow('Choose a product or idea')
    expect(() => center.choose('idea:99999999-2222-4333-8444-555555555555', { platforms: ['web'], hosting: 'none' }))
      .toThrow('Create the product')
    expect(() => center.confirm('product:paper-kite', 'github', true)).toThrow('Only steps that you do yourself')
  })

  it('recovers from a damaged plan file', () => {
    const { root, center } = setup()
    center.choose('product:paper-kite', { platforms: ['web'], hosting: 'vercel' })
    const [file] = readdirSync(join(root, 'journeys'))
    writeFileSync(join(root, 'journeys', file), '{')
    expect(center.view('product:paper-kite').plan).toEqual({ platforms: ['web'], hosting: 'none', confirmed: {} })
  })

  it('counts commits with git and returns undefined outside a repository', () => {
    const dir = mkdtempSync(join(tmpdir(), 'journey-git-'))
    expect(gitCommits(dir)).toBeUndefined()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
    git('init', '-q'); git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'a')
    expect(gitCommits(dir)).toBe(1)
    expect(existsSync(join(dir, '.git'))).toBe(true)
  })
})

describe('journey routing', () => {
  it('routes product steps to their panels and never routes unavailable steps', () => {
    const { center } = setup()
    const view = center.view('product:paper-kite')
    const steps = view.stages.flatMap(s => s.steps)
    const find = (id: string) => steps.find(s => s.id === id)!
    expect(stepTarget(view, find('gcp'))).toEqual({ panel: 'resources', product: 'paper-kite', idea: ideaId, resource: 'gcp' })
    expect(stepTarget(view, find('platforms'))).toBe('plan')
    expect(stepTarget(view, find('versions'))).toMatchObject({ panel: 'ga4', product: 'paper-kite' })
    expect(stepTarget(view, { ...find('versions'), state: 'unavailable' })).toBeUndefined()
    const idea = center.view('idea:99999999-2222-4333-8444-555555555555')
    const ideaSteps = idea.stages.flatMap(s => s.steps)
    expect(stepTarget(idea, ideaSteps.find(s => s.id === 'evidence')!)).toEqual({ panel: 'ideas', idea: '99999999-2222-4333-8444-555555555555' })
    expect(stepTarget(idea, ideaSteps.find(s => s.id === 'release' as string) ?? ideaSteps.find(s => s.id === 'readiness')!)).toBeUndefined()
    expect(stepTarget(idea, ideaSteps.find(s => s.id === 'platforms')!)).toBeUndefined()
  })
})

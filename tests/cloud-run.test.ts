import { appendFileSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { defaultChoices, type CloudChoices } from '../src/main/domain/cloud'
import type { CloudRequest } from '../src/main/domain/cloud-run'
import type { SessionInfo } from '../src/main/domain/model'
import type { Activity, ReleaseView } from '../src/main/domain/release'
import type { Target } from '../src/main/release/center'
import { CloudSetup, type CloudHost } from '../src/main/release/cloud-run'
import { readLaunch } from '../src/main/release/manifest'
import { createTabShare } from '../src/main/browser/tab-share'

const account = 'owner@example.invalid'
const identity = { account, agent: 'codex', login: 'operator' } as const

function fixture(directory = 'Default') {
  const root = mkdtempSync(join(tmpdir(), 'planaria-cloud-'))
  const target: Target = { product: 'sample', cwd: root, workspace: 'branch' }
  const manifest = join(root, 'launch.yaml')
  writeFileSync(manifest, [
    'version: 1', 'product: {slug: sample}', 'surfaces: {web: {repo: fictional/sample}}',
    'google: {gcp_project: sample-app, create_project: false, ops_project: sample-ops, agent: operator@sample-ops.iam.gserviceaccount.com}'
  ].join('\n'))
  const view: ReleaseView = {
    organization: {}, manifest: readLaunch(root)!.manifest, cli: '/tools/launch', terraform: 'ready' as const,
    servers: [], planned: false, previewed: false, activity: []
  }
  const event = (action: Activity['action'], phase: Activity['phase'], run?: number) => {
    view.activity.unshift({ at: Date.now(), action, phase, run })
  }
  let run = 0
  const perform = vi.fn<CloudHost['release']['perform']>(async (_target, { action }) => {
    if (action === 'plan' || action === 'apply') {
      if (action === 'apply') {
        expect(view.planned).toBe(true)
        view.planned = false
        event(action, 'approved')
      }
      event(action, 'started')
      return 'infra'
    }
    if (action === 'preview' || action === 'create') {
      view.run = ++run
      event(action, 'dispatched', run)
    } else if (action === 'status') event(action, 'pending', run)
    else event(action, action === 'offline' ? 'pending' : 'completed')
    return undefined
  })
  const profile = { id: 'profile-' + directory, name: 'Sample', directory: directory || undefined }
  const close = vi.fn()
  const ready = vi.fn(() => false)
  let pairing = 0
  const pair = vi.fn<CloudHost['pair']>(async (target, email, url) => {
    const origin = new URL(url).origin
    return {
      request: { productId: target.product, account: email, origin, code: 'test-pair-' + directory + ++pairing, live: true },
      ready, close,
      activate: () => ({ sharedOrigin: origin, liveTab: true, flags: [], env: { PLANARIA_TAB_KEY: 'test-only' }, onEnd: close, onStop: close })
    }
  })
  const start = vi.fn<CloudHost['start']>(() => 'agent-session')
  const approve = vi.fn<CloudHost['approve']>(async () => true)
  const verify = vi.fn<CloudHost['verify']>(async () => {})
  const stop = vi.fn<CloudHost['stop']>()
  const session = vi.fn<CloudHost['session']>()
  const host: CloudHost = {
    root, profile, release: { perform, view: () => view },
    approve, verify, pair, start, session, stop, changed: vi.fn()
  }
  const setup = new CloudSetup(host)
  function command(op: CloudRequest['op'], fields: Partial<CloudRequest> = {}, t = target) {
    return setup.command(t, { product: t.product, workspace: t.workspace, op, ...fields })
  }
  const plan = (options: Partial<CloudChoices> = {}) => command('plan', { choices: { ...defaultChoices, ...options } })
  function end(status: SessionInfo['status'] = 'ended') {
    session.mockImplementation(id => ({
      id, profileId: profile.id, workspaceId: target.workspace!, agent: id === 'infra' ? 'shell' : 'codex',
      startedAt: 'start', endedAt: 'end', mode: 'terminal', status, exitCode: status === 'ended' ? 0 : 1
    }))
    setup.sessionsChanged()
  }
  return { root, target, manifest, view, event, perform, close, ready, pair, start, approve, verify, stop, host,
    setup, command, plan, end, state: () => setup.view(target), actions: () => perform.mock.calls.map(c => c[1].action) }
}

describe('cloud setup coordinator', () => {
  it('requires a new plan if a product resource changes before execution', async () => {
    const f = fixture()
    f.view.targets = { vercel: 'team/app' }
    await f.plan({ source:'github', hosting:'vercel' })
    f.view.targets.vercel = 'another/app'
    await expect(f.command('start', identity)).rejects.toThrow('fresh plan')
    expect(f.perform).not.toHaveBeenCalled()
    expect(f.pair).not.toHaveBeenCalled()
  })
  it.each(['codex', 'claude'] as const)('relays a reviewed console step to %s through a single actual loopback bridge', async agent => {
    const f = fixture()
    const installation = '00000000-1010-2020-3030-404040404040'
    f.pair.mockImplementation((target, account, url) => createTabShare(target.product, account, url, true, {
      profile: f.host.profile, bind: id => id === installation
    }))
    await f.plan({ source: 'github', hosting: 'vercel' })
    const state = await f.command('start', { ...identity, agent })
    const { code, origin } = state.pairing!
    const [port, sender] = code.split('.')
    const post = (route: string, key: string, body: object) => fetch('http://127.0.0.1:' + port + '/' + route, {
      method: 'POST', body: JSON.stringify({ origin, ...body }),
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key,
        ...(route === 'mcp' ? {} : { origin: 'chrome-extension://' + 'a'.repeat(32) }) }
    })
    const connect = { profileId: f.host.profile.id, installation }
    let end: (() => void) | undefined
    try {
      expect((await post('connect', sender, { ...connect, installation: 'other' })).status).toBe(403)
      expect((await post('connect', sender, { ...connect, origin: new URL(state.steps[2].url!).origin })).status).toBe(403)
      const { controller } = await (await post('connect', sender, connect)).json()
      await f.command('continue')
      const [, selected, prompt, options] = f.start.mock.calls[0]
      expect(selected).toBe(agent)
      expect(prompt).toContain(origin)
      expect(prompt).not.toContain(code)
      end = options!.onEnd
      const answer = post('mcp', options!.env.PLANARIA_TAB_KEY, { id: 1, method: 'tools/call', params: { name: 'snapshot' } })
      let job
      for (let n = 0; n < 40 && !job?.action; n++) job = await (await post('poll', controller, {})).json()
      expect(job.action.name).toBe('snapshot')
      expect((await post('claim', controller, { id: job.id })).ok).toBe(true)
      expect((await post('result', controller, { id: job.id, text: 'Test console' })).ok).toBe(true)
      expect(await (await answer).json()).toHaveProperty('result.content.0.text', 'Test console')
      end!()
      f.end()
      expect(f.state().phase).toBe('review')
      const next = await f.command('confirm')
      expect(next.phase).toBe('pairing')
      expect(next.pairing?.origin).toBe(new URL(state.steps[2].url!).origin)
      expect(next.pairing?.code).not.toBe(code)
      expect(next.ready).toBe(false)
    } finally {
      end?.()
      f.setup.close()
    }
  })

  it('gets approval for local AI preparation, then refreshes the draft without running it', async () => {
    const f = fixture()
    const repo = f.view.manifest!.repo
    f.view.manifest!.repo = undefined
    await f.plan({ source: 'github' })
    f.approve.mockResolvedValueOnce(false)
    expect((await f.command('prepare', identity)).phase).toBe('draft')
    expect(f.start).not.toHaveBeenCalled()
    const result = await f.command('prepare', identity)
    expect(result).toMatchObject({ preparing: true, phase: 'terminal', authorized: false })
    expect(f.start).toHaveBeenCalledWith(f.target, 'codex', expect.stringContaining('Change only launch.yaml'))
    f.view.manifest!.repo = repo
    f.end()
    expect(f.state().phase).toBe('draft')
    expect(f.state().steps.some(step => step.blocker)).toBe(false)
    expect(f.pair).not.toHaveBeenCalled()
    expect(f.actions()).toEqual([])
  })
  it('requires a fresh plan and reports offline readiness gaps without claiming a launch', async () => {
    const f = fixture('')
    await expect(f.command('start')).rejects.toThrow(/plan/)
    await f.plan()
    expect(f.perform).not.toHaveBeenCalled()
    const state = await f.command('start')
    expect(state).toMatchObject({ phase: 'complete', cursor: 1 })
    expect(state.message).toMatch(/gaps/i)
    expect(f.actions()).toEqual(['offline'])
    expect(f.approve).not.toHaveBeenCalled()
    expect(f.pair).not.toHaveBeenCalled()
    await expect(f.command('continue')).rejects.toThrow()
  })

  it('blocks unbound sites, missing identity, stale settings and declined plans before execution', async () => {
    const unbound = fixture('')
    await unbound.plan({ source: 'github' })
    await expect(unbound.command('start', identity)).rejects.toThrow(/Chrome/)
    expect(unbound.actions()).toEqual([])
    const f = fixture()
    await f.plan({ source: 'github' })
    expect((await f.command('start', { agent: 'codex' })).phase).toBe('paused')
    expect(f.approve).not.toHaveBeenCalled()
    f.approve.mockResolvedValueOnce(false)
    expect((await f.command('continue', identity)).phase).toBe('paused')
    expect(f.pair).not.toHaveBeenCalled()
    f.approve.mockImplementationOnce(async () => {
      appendFileSync(f.manifest, '\n# edited during review')
      return true
    })
    expect((await f.command('continue', identity)).message).toMatch(/changed/)
    expect(f.actions()).toEqual([])
    await expect(f.command('continue', identity)).rejects.toThrow(/fresh plan/)
  })

  it('pins the approved identity, waits for extension pairing, and requires owner review after the CLI exits', async () => {
    const f = fixture()
    await f.plan({ source: 'github' })
    const pending = await f.command('start', identity)
    expect(pending).toMatchObject({ phase: 'pairing', ready: false, cursor: 1 })
    expect(f.start).not.toHaveBeenCalled()
    expect(f.pair).toHaveBeenCalledWith(f.target, account, pending.steps[1].url)
    f.ready.mockReturnValue(true)
    expect(f.state().ready).toBe(true)
    const active = await f.command('continue', { account: 'other@example.invalid', agent: 'claude' })
    expect(active).toMatchObject({ phase: 'terminal', session: 'agent-session' })
    expect(active.pairing).toBeUndefined()
    expect(f.start).toHaveBeenCalledWith(f.target, 'codex', expect.stringContaining('planaria_tab'),
      expect.objectContaining({ liveTab: true, sharedOrigin: pending.pairing!.origin }))
    f.setup.sessionsChanged()
    expect(f.state().phase).toBe('terminal')
    f.end()
    expect(f.state()).toMatchObject({ phase: 'review', cursor: 1 })
    f.approve.mockResolvedValueOnce(false)
    expect((await f.command('confirm')).phase).toBe('review')
    expect((await f.command('confirm')).phase).toBe('complete')
    expect(f.actions()).toEqual(['offline'])
  })

  it('rejects a changed pairing origin and obtains a new authorization after stopping', async () => {
    const f = fixture()
    await f.plan({ source: 'gitlab' })
    await f.command('start', identity)
    const share = await f.pair.mock.results[0].value
    share.request.origin = 'https://other.example.invalid'
    f.ready.mockReturnValue(true)
    expect((await f.command('continue')).phase).toBe('paused')
    expect(f.close).toHaveBeenCalledOnce()
    expect(f.start).not.toHaveBeenCalled()
    expect((await f.command('continue')).phase).toBe('pairing')
    await f.command('stop')
    expect(f.close).toHaveBeenCalledTimes(2)
    expect(f.state().pairing).toBeUndefined()
    await f.command('continue', identity)
    expect(f.approve).toHaveBeenCalledTimes(2)
    await f.command('continue')
    await f.command('stop')
    expect(f.stop).toHaveBeenCalledWith('agent-session')
    f.end('stopped')
    expect(f.state()).toMatchObject({ phase: 'paused', cursor: 1 })
  })

  it('invalidates an abandoned pairing before a different checkout requests the same profile', async () => {
    const f = fixture()
    await f.plan({ source: 'github' })
    await f.command('start', identity)
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301_000)
    try {
      const other = { ...f.target, workspace: 'other' }
      expect((await f.command('plan', { choices: defaultChoices }, other)).phase).toBe('draft')
      expect(f.close).toHaveBeenCalledOnce()
      expect(f.state()).toMatchObject({ phase: 'paused', cursor: 1 })
      expect(f.state().pairing).toBeUndefined()
      expect(f.start).not.toHaveBeenCalled()
    } finally { now.mockRestore() }
  })

  it('never activates a ready but expired pairing when Continue arrives without a prior refresh', async () => {
    const f = fixture()
    await f.plan({ source: 'github' })
    const first = await f.command('start', identity)
    f.ready.mockReturnValue(true)
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300_001)
    try {
      const next = await f.command('continue')
      expect(f.close).toHaveBeenCalledOnce()
      expect(f.start).not.toHaveBeenCalled()
      expect(next.phase).toBe('pairing')
      expect(f.pair).toHaveBeenCalledTimes(2)
      expect(next.pairing!.code).not.toBe(first.pairing!.code)
    } finally { now.mockRestore() }
  })

  it('revalidates the final result after the owner dialog returns', async () => {
    const f = fixture()
    await f.plan({ source: 'github' })
    await f.command('start', identity)
    f.ready.mockReturnValue(true)
    await f.command('continue')
    f.end()
    f.approve.mockImplementationOnce(async () => {
      appendFileSync(f.manifest, '\n# target changed during final confirmation')
      return true
    })
    expect(await f.command('confirm')).toMatchObject({ phase: 'paused', cursor: 1, message: expect.stringMatching(/changed/) })
  })

  it('isolates simultaneous profiles and checkouts, and persists choices without replaying authority', async () => {
    const a = fixture(), b = fixture('Profile 2')
    await Promise.all([a.plan({ source: 'github' }), b.plan({ source: 'gitlab' })])
    const [first, second] = await Promise.all([a.command('start', identity), b.command('start', identity)])
    expect(first.phase).toBe('pairing')
    expect(second.phase).toBe('pairing')
    expect(first.pairing!.code).not.toBe(second.pairing!.code)
    const other = { ...a.target, workspace: 'other' }
    expect(a.setup.view(other).steps).toEqual([])
    await expect(a.command('plan', { choices: defaultChoices }, other)).rejects.toThrow(/active/)
    a.setup.close()
    expect(a.close).toHaveBeenCalledOnce()
    expect(b.close).not.toHaveBeenCalled()
    const releases = join(a.root, 'releases')
    const dir = join(releases, readdirSync(releases)[0])
    for (const file of ['cloud.json', 'cloud-events.jsonl']) {
      const content = readFileSync(join(dir, file), 'utf8')
      expect(content).not.toContain(account)
      expect(content).not.toContain(first.pairing!.code)
    }
    const restored = new CloudSetup(a.host)
    expect(restored.view(a.target)).toMatchObject({ phase: 'draft', steps: [], choices: { source: 'github' } })
    await expect(restored.command(a.target, { product: a.target.product, workspace: a.target.workspace, op: 'continue' })).rejects.toThrow()
  })

  it('skips apply for an unchanged Google plan and re-plans after an expired pending ticket', async () => {
    const f = fixture()
    await f.plan({ google: 'provision' })
    expect((await f.command('start')).phase).toBe('terminal')
    f.event('plan', 'pending')
    f.end()
    expect(f.state()).toMatchObject({ phase: 'paused', cursor: 2 })
    expect((await f.command('continue')).message).toMatch(/expired/i)
    expect(f.actions()).toEqual(['offline', 'plan'])
    await f.command('continue')
    f.event('plan', 'unchanged')
    f.end()
    expect(f.state()).toMatchObject({ phase: 'complete', cursor: 3 })
    expect(f.actions()).toEqual(['offline', 'plan', 'plan'])
  })

  it('does not replay a failed Google apply before a fresh plan returns pending and approval is renewed', async () => {
    const f = fixture()
    await f.plan({ google: 'provision' })
    await f.command('start')
    function pendingPlan() {
      f.view.planned = true
      f.event('plan', 'pending')
      f.end()
      expect(f.state()).toMatchObject({ phase: 'paused', cursor: 2 })
    }
    pendingPlan()
    expect((await f.command('continue')).phase).toBe('terminal')
    f.event('apply', 'failed')
    f.end('failed')
    expect(f.state().phase).toBe('paused')
    expect((await f.command('continue')).cursor).toBe(1)
    expect(f.actions()).toEqual(['offline', 'plan', 'apply'])
    await f.command('continue')
    pendingPlan()
    await f.command('continue')
    f.event('apply', 'completed')
    f.end()
    expect(f.actions()).toEqual(['offline', 'plan', 'apply', 'plan', 'apply'])
    expect(f.view.activity.filter(e => e.action === 'apply' && e.phase === 'approved')).toHaveLength(2)
    expect(f.state().phase).toBe('complete')
  })

  it('rechecks only the pinned workflow and never treats a different run as a successful preview', async () => {
    const f = fixture()
    await f.plan({ source: 'github-create' })
    expect((await f.command('start')).phase).toBe('paused')
    expect(f.actions()).toEqual([])
    expect((await f.command('continue', identity)).phase).toBe('paused')
    expect(f.actions()).toEqual(['offline', 'preview', 'status'])
    await f.command('continue')
    expect(f.actions()).toEqual(['offline', 'preview', 'status', 'status'])
    f.view.run = 99
    const changed = await f.command('continue')
    expect(changed.phase).toBe('paused')
    expect(changed.message).toMatch(/run changed/i)
    expect(f.actions()).toEqual(['offline', 'preview', 'status', 'status'])
  })
})

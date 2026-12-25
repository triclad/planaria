import { describe, expect, it, vi } from 'vitest'
import { linkChromeFirst } from '../src/main/domain/account-browser'
import { inventoryLifetimeMs } from '../src/main/domain/accounts'
import { finding, parseEnrollment, registrars, verificationMail, type EnrollmentPlan,
  type EnrollmentView, type Finding, type Registrar } from '../src/main/domain/enrollment'
import { Enrollment, type EnrollmentHost } from '../src/main/integrations/enrollment'
import { setupPrompt, setupTools, type PlanAgent, type SetupInstruction } from '../src/main/integrations/enrollment-agent'
import { PracticeRegistrar } from '../src/main/integrations/enrollment-lab'
import { acceptsActions, installedNames, localPrompt } from '../src/main/integrations/enrollment-ollama'

const live: EnrollmentPlan = { agent: 'codex', mode: 'live', services: [...registrars], register: [...registrars] }
const single: EnrollmentPlan = { ...live, services: ['github'], register: ['github'] }
const verified = (): Finding => ({ kind: 'verified', count: 0, partial: false, checkedAt: Date.now() })

describe('account plans are finite, profile-specific and default-free', () => {
  it('keeps a detached copy and rejects unscoped registrations, cloud resources and account data', () => {
    const copy = parseEnrollment(live)!
    copy.services.pop()
    expect(live.services).toHaveLength(3)
    for (const bad of [undefined, null, 1, {}, [], { ...live, agent: 'local' }, { ...live, mode: 'other' },
      { ...live, mode: 'practice', register: [] }, { ...live, services: [] }, { ...live, register: null },
      { ...single, register: ['github','gcp'] }, { ...single, register: ['github','github'] },
      { ...live, services: ['ga4'] }, { ...single, services: ['github','github'] }, { ...live, services: new Array(2) },
      { ...live, email: 'a@example.invalid' }, { ...live, code: 'ignored' }, { ...live, project: 'sample' },
      { ...live, url: 'https://example.invalid' }, { ...live, model: 'fake:small' }, { ...live, agent: 'ollama', model: 'x:cloud' }])
      expect(parseEnrollment(bad)).toBeUndefined()
    expect(parseEnrollment({ ...live, agent: 'ollama', model: 'demo:v1' })?.agent).toBe('ollama')
  })
  it('looks for messages of one service without naming an account', () => {
    expect(verificationMail('github')).toBe('https://mail.google.com/mail/u/0/#search/from%3Agithub.com+newer_than%3A1d')
    expect(verificationMail('cloudflare')).toContain('from%3Acloudflare.com')
    expect(verificationMail('gcp')).toBeUndefined()
  })
  it('requires a fresh, matching identity and inventory, including an empty one', () => {
    const row = { id: 'github' as const, state: 'no-target' as const, account: 'paper', accounts: [], targets: [], checkedAt: 10 }
    const read = { ...row, inventory: { resources: [], truncated: false } }
    expect(finding(row, 11).kind).toBe('issue')
    expect(finding(read, 10)).toMatchObject({ kind: 'verified', count: 0 })
    for (const bad of [{ ...read, seen: 'other' }, { ...read, signing: { elsewhere: false } }, { ...read, checking: true },
      { ...read, checkedAt: 12 }, { ...read, trouble: 'denied' as const }]) expect(finding(bad, 11).kind).toBe('issue')
    expect(finding(read, inventoryLifetimeMs + 10).kind).toBe('issue')
    expect(finding({ ...row, state: 'signed-out' }, 10)).toEqual({ kind: 'login' })
    expect(finding({ ...row, account: undefined, accounts: ['paper'], state: 'signed-out' }, 10)).toEqual({ kind: 'login' })
  })
  it('keeps verification messages and grants one-use and specific to a test identity', () => {
    const lab = new PracticeRegistrar()
    lab.register('gcp')
    lab.register('cloudflare')
    expect(() => lab.register('gcp')).toThrow()
    expect(() => lab.authorize('gcp')).toThrow()
    const code = lab.receive('gcp')
    expect(() => lab.confirm('cloudflare', code)).toThrow()
    expect(() => lab.confirm('gcp', 'wrong')).toThrow()
    lab.confirm('gcp', code)
    expect(() => lab.confirm('gcp', code)).toThrow()
    lab.confirm('cloudflare', lab.receive('cloudflare'))
    const grant = lab.authorize('gcp')
    expect(() => lab.redeem('cloudflare', grant)).toThrow()
    expect(lab.inspect('gcp').kind).toBe('login')
    lab.redeem('gcp', grant)
    expect(() => lab.redeem('gcp', grant)).toThrow()
    expect(lab.inspect('gcp').kind).toBe('verified')
    lab.close()
    expect(lab.inspect('gcp').kind).toBe('missing')
  })
})

describe('model instruction boundaries', () => {
  const instructions: SetupInstruction[] = [
    { service: 'github', action: 'register' }, { service: 'gcp', action: 'login' }, { service: 'cloudflare', action: 'verified' }
  ]
  it('does not allow a remote model, custom host or path from a model list', () => {
    const m = { name: 'example:v1', size: 3_500_000, details: { format: 'gguf' } }
    expect(installedNames({ models: [null, {}, m, { ...m, size: 42 }, { ...m, name: '../model:small' },
      { ...m, name: 'model:cloud' }, { ...m, remote_model: 'test' }, { ...m, remote_host: 'https://example.invalid' },
      { ...m, name: 'test:fast', size: 2_000_000 }] })).toEqual(['test:fast', 'example:v1'])
    expect(installedNames({})).toEqual([])
    expect(installedNames(undefined)).toEqual([])
  })
  it('validates the entire response before applying a single local-model action', () => {
    const valid = { github: 'register_account', gcp: 'connect_account', cloudflare: 'keep_verified' }
    expect(acceptsActions(instructions, valid)).toBe(true)
    for (const invalid of [null, [], {}, 'ok', { ...valid, gcp: 'register_account' }, { ...valid, github: 'connect_account' },
      { ...valid, page: 'https://example.invalid' }, { ...valid, cloudflare: 'read_files' }])
      expect(acceptsActions(instructions, invalid)).toBe(false)
    const input = JSON.stringify(localPrompt({ ...live, model: 'demo:v1' }, instructions))
    expect(input).not.toMatch(/https?:|api_key|@|callback|token_env/i)
    expect(setupPrompt(live)).not.toMatch(/https?:|@|secret-key|callback/i)
  })
  it('permits one model plan and never trusts a free-form success string', async () => {
    const controller = new AbortController()
    const enqueue = vi.fn()
    const task = setupTools(live, async () => instructions, enqueue, controller.signal)
    const call = (action: string, service?: string) => task.execute(action, service ? { service } : {}, controller.signal)
    expect(task.committed()).toBe(false)
    expect(JSON.parse((await call('inspect_accounts')).text)).toEqual(instructions)
    await call('register_account','github')
    await call('connect_account','gcp')
    expect(task.committed()).toBe(false)
    await call('run_setup')
    expect(task.committed()).toBe(true)
    expect(enqueue.mock.calls).toEqual([['github','register'],['gcp','login']])
    controller.abort()
    expect((await call('run_setup')).isError).toBe(true)
    expect(task.committed()).toBe(false)
  })
  it('denies replay, premature commit and switching an identity to registration', async () => {
    for (const [name, service] of [['run_setup',''], ['register_account','gcp'], ['connect_account','github'],
      ['register_account','cloudflare'], ['register_account','ga4'], ['inspect_accounts',''], ['navigate','github']]) {
      const s = new AbortController().signal
      const enqueue = vi.fn()
      const task = setupTools(live, async () => instructions, enqueue, s)
      await task.execute('inspect_accounts', {}, s)
      expect((await task.execute(name, { service }, s)).isError).toBe(true)
      expect((await task.execute('run_setup', {}, s)).isError).toBe(true)
      expect(task.committed()).toBe(false)
      expect(enqueue).not.toHaveBeenCalled()
    }
  })
  it('suppresses private failure detail and denies simultaneous calls or disconnects', async () => {
    const s = new AbortController()
    const bad = setupTools(live, async () => { throw new Error('sample private details') }, vi.fn(), s.signal)
    expect((await bad.execute('inspect_accounts', {}, s.signal)).text).not.toContain('private')
    const task = setupTools(live, async () => instructions, vi.fn(), s.signal)
    const work = task.execute('inspect_accounts', {}, s.signal)
    expect((await task.execute('inspect_accounts', {}, s.signal)).isError).toBe(true)
    s.abort()
    expect((await work).isError).toBe(true)
    expect(task.committed()).toBe(false)
  })
})

function fixture(overrides: Partial<EnrollmentHost> = {}, custom: Partial<EnrollmentHost['center']> = {}) {
  const history: EnrollmentView[] = []
  const plan: PlanAgent = async (_plan, inspect, enqueue) => {
    const actions = await inspect()
    for (const { service, action } of actions) if (action === 'register' || action === 'login') enqueue(service, action)
    return 'approved'
  }
  const approve = vi.fn(async () => true)
  const center = {
    enrollmentStamp: vi.fn(() => 'initial'),
    enrollmentBusy: false,
    enrollmentResult: vi.fn(verified),
    enrollmentCheck: vi.fn(async (): Promise<Finding> => ({ kind: 'missing' })),
    enrollmentLogin: vi.fn(async (): Promise<Finding> => verified()),
    reopenEnrollment: vi.fn(),
    openPage: vi.fn(), locate: vi.fn(), ...custom
  }
  const signup = vi.fn(async (_id: Registrar) => {})
  const service = new Enrollment({
    approve, center, plan, signup, linked: () => true, changed: view => history.push(view), ...overrides
  })
  const state = () => history.at(-1)!
  const until = async (phase: EnrollmentView['phase'], current?: Registrar) =>
    vi.waitFor(() => expect(state()).toMatchObject({ phase, ...(current ? { current } : {}) }), { interval: 1 })
  const act = (command: Parameters<Enrollment['act']>[2]) => service.act(state().key, state().turn, command)
  return { state, history, service, until, act, center, approve, signup }
}

describe('autonomous enrollment lifecycle', () => {
  it('completes an offline rehearsal without profile access, browser calls or credentials in history', async () => {
    const planner = vi.fn<PlanAgent>()
    const f = fixture({ plan: planner })
    await f.service.start({ ...live, mode: 'practice', agent: 'local' })
    await f.until('finished')
    expect(f.state().rows.map(row => [row.step, row.created, row.result?.count]))
      .toEqual([['verified',true,0],['verified',true,0],['verified',true,1]])
    expect(f.state().history.filter(e => e.event === 'email-confirmed')).toHaveLength(3)
    expect(f.state().history.filter(e => e.event === 'redeemed')).toHaveLength(3)
    expect(JSON.stringify(f.history)).not.toMatch(/@|password|sample-|https?:|grant|deviceCode/i)
    expect(f.service.busy).toBe(false)
    for (const mock of [f.center.enrollmentStamp, f.center.enrollmentLogin, f.center.enrollmentCheck, planner, f.approve, f.signup])
      expect(mock).not.toHaveBeenCalled()
  })
  it('asks for a linked Chrome before a real setup, and rehearses without one', async () => {
    const f = fixture({ linked: () => false })
    await expect(f.service.start(single)).rejects.toThrow(linkChromeFirst)
    for (const mock of [f.approve, f.signup, f.center.enrollmentCheck, f.center.enrollmentLogin]) expect(mock).not.toHaveBeenCalled()
    expect(f.service.busy).toBe(false)
    expect(await f.service.start({ ...live, mode: 'practice', agent: 'local' })).toBe(true)
    await f.until('finished')
  })
  it('does nothing on refusal, stale approval or profile detach', async () => {
    const f = fixture({ approve: async () => false })
    expect(await f.service.start(live)).toBe(false)
    expect(f.center.enrollmentCheck).not.toHaveBeenCalled()
    expect(f.history).toEqual([])
    const stamp = vi.fn(() => 'A')
    const g = fixture({ approve: async () => { stamp.mockReturnValue('B'); return true } }, { enrollmentStamp: stamp })
    await g.service.start(live)
    expect(g.state().error).toBe('busy')
    expect(g.center.enrollmentCheck).not.toHaveBeenCalled()
    const h = fixture()
    const pending = h.service.start(single)
    h.service.close()
    expect(await pending).toBe(false)
    expect(h.center.enrollmentCheck).not.toHaveBeenCalled()
  })
  it('never launches a provider on assistant failure, incomplete queue or timeout', async () => {
    for (const result of ['assistant','assistant-login','approved'] as const) {
      const f = fixture({ plan: async () => result })
      await f.service.start(single)
      await f.until('failed')
      expect(f.state().error).toBe(result === 'approved' ? 'assistant' : result)
      expect(f.signup).not.toHaveBeenCalled()
      expect(f.center.enrollmentLogin).not.toHaveBeenCalled()
    }
    vi.useFakeTimers()
    try {
      const h = fixture({ plan: async (_p, _i, _e, signal) => new Promise(resolve =>
        signal.addEventListener('abort', () => resolve('approved'))) })
      await h.service.start(single)
      await vi.advanceTimersByTimeAsync(151_000)
      expect(h.state().phase).toBe('failed')
      expect(h.signup).not.toHaveBeenCalled()
    } finally { vi.useRealTimers() }
  })
  it('opens the mailbox only while a registration waits, and does not take it for a confirmation', async () => {
    const open = vi.fn(async (_id: Registrar) => {})
    const f = fixture({ mail: { available: id => id !== 'gcp', open } })
    await f.service.start(live)
    await f.until('owner', 'github')
    expect(f.state().mail).toBe(true)
    expect(await f.act('mail')).toBe(true)
    expect(open.mock.calls).toEqual([['github']])
    expect(f.state()).toMatchObject({ phase: 'owner', current: 'github' })
    expect(f.center.enrollmentLogin).not.toHaveBeenCalled()
    await f.act('skip')
    await f.until('owner', 'gcp')
    expect(f.state().mail).toBe(false)
    expect(await f.act('mail')).toBe(false)
    expect(open).toHaveBeenCalledTimes(1)
    f.service.close()
    const unlinked = fixture()
    await unlinked.service.start(single)
    await unlinked.until('owner', 'github')
    expect(unlinked.state().mail).toBe(false)
    expect(await unlinked.act('mail')).toBe(false)
    unlinked.service.close()
  })
  it('serializes challenges, ignores stale buttons, refreshes results, and accepts empty inventories', async () => {
    const f = fixture({}, { enrollmentCheck: async id => id === 'gcp' ? verified() : { kind: 'missing' } })
    await f.service.start(live)
    await f.until('owner','github')
    await expect(f.service.start(single)).rejects.toThrow()
    const before = f.state()
    expect(f.signup).toHaveBeenCalledTimes(1)
    expect(f.center.enrollmentLogin).not.toHaveBeenCalled()
    expect(await f.act('authorize')).toBe(true)
    await f.until('owner','cloudflare')
    expect(await f.service.act(before.key, before.turn, 'authorize')).toBe(false)
    expect(await f.act('reopen')).toBe(true)
    expect(f.signup.mock.calls).toEqual([['github'], ['cloudflare'], ['cloudflare']])
    expect(f.center.enrollmentLogin).toHaveBeenCalledTimes(1)
    expect(await f.act('authorize')).toBe(true)
    await f.until('finished')
    expect(f.state().rows.every(row => row.step === 'verified' && !row.created)).toBe(true)
    expect(f.center.enrollmentLogin).toHaveBeenCalledTimes(2)
    expect(f.center.enrollmentResult).toHaveBeenCalledTimes(3)
    expect(await f.act('reopen')).toBe(false)
  })
  it('does not register on sign-in-only, expired, blocked or reused identities', async () => {
    const f = fixture({}, { enrollmentCheck: async id => id === 'gcp' ? { kind: 'login' } :
      id === 'cloudflare' ? { kind: 'issue', reason: 'alternative' } : { kind: 'missing' } })
    await f.service.start({ ...live, register: ['gcp','cloudflare'] })
    await f.until('owner','cloudflare')
    expect(f.signup).not.toHaveBeenCalled()
    expect(f.center.enrollmentLogin).toHaveBeenCalledTimes(2)
    expect(await f.act('authorize')).toBe(false)
    expect(await f.act('skip')).toBe(true)
    await f.until('finished')
    expect(f.state().rows.map(row => row.step)).toEqual(['verified','verified','skipped'])
  })
  it('cannot use a prior account approval after the owner changes identity', async () => {
    let stamp = '1'
    const f = fixture({}, { enrollmentStamp: () => stamp })
    await f.service.start(single)
    await f.until('owner')
    stamp = '2'
    await f.act('authorize')
    await vi.waitFor(() => expect(f.state().rows[0].issue).toBe('changed'))
    expect(f.center.enrollmentLogin).not.toHaveBeenCalled()
    expect(await f.act('authorize')).toBe(false)
    await f.act('stop')
    expect(f.state().phase).toBe('stopped')
  })
  it('will not repeat registration when verification fails or the user checks again', async () => {
    let index = 0
    const f = fixture({}, { enrollmentLogin: async () => index++ ? verified() : { kind: 'issue', reason: 'timeout' } })
    await f.service.start(single)
    await f.until('owner')
    await f.act('authorize')
    await vi.waitFor(() => expect(f.state().rows[0].issue).toBe('timeout'))
    await f.act('retry')
    await f.until('finished')
    expect(f.signup).toHaveBeenCalledTimes(1)
    expect(f.state().rows[0].step).toBe('verified')
  })
  it('aborts a pending challenge on stop, ignoring a late provider answer', async () => {
    let aborted = false
    const f = fixture({}, { enrollmentLogin: (_id, _elsewhere, signal) => new Promise(resolve => {
      signal.addEventListener('abort', () => { aborted = true; resolve(verified()) })
    }) })
    await f.service.start({ ...live, register: [] })
    await f.until('owner','github')
    expect(await f.act('reopen')).toBe(true)
    expect(f.center.reopenEnrollment).toHaveBeenCalledOnce()
    await f.act('stop')
    expect(aborted).toBe(true)
    expect(f.state().phase).toBe('stopped')
    expect(f.state().rows.some(r => r.step === 'verified')).toBe(false)
    expect(f.signup).not.toHaveBeenCalled()
  })
  it('can move the Cloudflare handoff to a device without affecting other services', async () => {
    const calls: boolean[] = []
    const f = fixture({}, { enrollmentLogin: async (_id, elsewhere, signal) => {
      calls.push(elsewhere)
      if (!elsewhere) await new Promise(resolve => signal.addEventListener('abort', resolve))
      return verified()
    } })
    await f.service.start({ ...live, services: ['cloudflare'], register: [] })
    await f.until('owner','cloudflare')
    await f.act('device')
    await f.until('finished')
    expect(calls).toEqual([false,true])
    expect(f.state().rows[0].step).toBe('verified')
  })
})

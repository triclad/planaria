import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserAgent, SessionInfo } from '../src/main/domain/model'
import { providers, resourceIds } from '../src/main/domain/resources'
import { inventoryLifetimeMs } from '../src/main/domain/accounts'
import { workbenchMessages } from '../src/main/domain/locales/workbench'
import { connectionSkills, defaultTask, filterServices, serviceRows, tasks, taskSkills, validTask,
  type Filters, type TaskScope, type WorkbenchData, needsAccountReview } from '../src/main/domain/workbench'
import { taskPrompt, Workbench } from '../src/main/integrations/workbench'
import type { StartOptions } from '../src/main/terminals/pty-manager'

function fixture(): WorkbenchData {
  return {
    connections: [
      { id: 'github', via: 'native', account: 'paper-editor', status: 'unverified', revision: 'r1' },
      { id: 'appsflyer', via: 'mcp', account: 'paper-data', status: 'stale', revision: 'r2', server: 'metrics' },
      { id: 'gitlab', via: 'browser', account: 'paper-code', status: 'unverified', revision: 'r3' }
    ],
    servers: [{ name: 'metrics', host: 'reports.example.invalid' }],
    services: [{ id: 'gcp', state: 'expired', account: 'reader@example.invalid', target: { id: 'paper-cloud', label: 'Paper Studio' } }],
    keys: { posthog: true, play: false, cloudflare: false }
  }
}

describe('account workspace', () => {
  const now = 1_900_000_000_000
  it('filters for saved connections that need review without flagging unused services or stored keys', () => {
    const data = fixture()
    const review = (source: WorkbenchData) => filterServices(source, {
      query: '', group: '', method: 'all', configured: false, review: true
    }, group => group, now).map(r => r.id).sort()
    expect(review(data)).toEqual(['appsflyer', 'gcp', 'github', 'gitlab'])
    const fresh = checked()
    expect(review(fresh)).not.toContain('github')
    const row = fresh.services.find(s => s.id === 'github')!
    row.seen = 'changed'
    expect(review(fresh)).toContain('github')
    row.pending = true
    expect(review(fresh)).not.toContain('github')
  })
  function checked() {
    const data = fixture()
    data.connections[0] = { ...data.connections[0], status: 'verified', checkedAt: now,
      inventory: { truncated: true, resources: [
        { target: 'kite/handbook', label: 'Product docs' },
        { target: 'atlas/winter', label: 'Winter release', readOnly: true }
      ] } }
    data.services.push({ id: 'github', state: 'ready', account: 'paper-editor', target: { id: 'kite', label: 'Kite' } })
    return data
  }
  const find = (data: WorkbenchData, query: string, method: Filters['method'] = 'resources', at = now) =>
    filterServices(data, { method, query, group: '', configured: false }, group => group, at)
  it('matches terms on one resource plus service metadata without merging rows or changing the list', () => {
    const data = checked()
    const before = structuredClone(data)
    const rows = find(data, 'ＧｉｔＨｕｂ paper-editor release ATLAS', 'all')
    expect(rows.map(row => row.id)).toEqual(['github'])
    expect(rows[0]).toMatchObject({ matching: true, inventory: { truncated: true,
      resources: [{ target: 'atlas/winter', label: 'Winter release', readOnly: true }] } })
    expect(find(data, 'paper-editor product handbook')[0].inventory?.resources).toHaveLength(1)
    expect(find(data, 'paper-editor')[0].inventory?.resources).toHaveLength(2)
    expect(find(data, 'Kite winter', 'all')).toEqual([])
    expect(find(data, 'handbook winter')).toEqual([])
    expect(find(data, 'paper-cloud')).toEqual([])
    expect(find(data, 'handbook', 'mcp')).toEqual([])
    expect(find(data, 'handbook', 'api')).toEqual([])
    expect(find(data, 'handbook', 'auth')).toHaveLength(1)
    expect(data).toEqual(before)
  })
  it('never surfaces a stale, non-native, failed or mismatched resource list', () => {
    const data = checked()
    expect(find(data, '', 'resources', now + inventoryLifetimeMs - 1)).toHaveLength(1)
    expect(find(data, 'handbook', 'all', now + inventoryLifetimeMs)).toEqual([])
    expect(find(data, '', 'resources', now - 1)).toEqual([])
    for (const status of ['unverified', 'failed', 'expired', 'stale'] as const) {
      const data = checked()
      data.connections[0].status = status
      expect(find(data, 'winter', 'all')).toEqual([])
    }
    for (const change of [{ account: 'different' }, { state: 'wrong-account' }, { pending: true },
      { state: 'expired', checkedAt: now }, { state: 'trouble', checkedAt: now + 1 }, { state: 'signed-out' }]) {
      const data = checked()
      Object.assign(data.services[1], change)
      expect(find(data, '')).toEqual([])
    }
    data.connections[0].via = 'mcp'
    expect(find(data, '')).toEqual([])
  })
  it('does not ask to review an account only because its list is old', () => {
    const row = { id: 'github', saved: { id: 'github', via: 'native', account: 'paper-editor', status: 'expired', revision: 'r' }, hasKey: false, configured: true, method: 'auth' } as const
    const review = (state?: string) => needsAccountReview({ ...row, infrastructure: state ? { id: 'github', state, account: 'paper-editor' } : undefined } as never)
    expect([review(), review('unchecked'), review('ready')]).toEqual([false, false, false])
    expect([review('expired'), review('signed-out'), review('trouble'), review('wrong-account')]).toEqual([true, true, true, true])
  })
  it('hides Google-backed lists during a change of identity and preserves genuinely empty lists', () => {
    const data = checked()
    data.connections[0].id = 'firebase'
    expect(find(data, '')).toEqual([])
    data.services[0] = { id: 'gcp', state: 'choose', account: 'paper-editor', pending: true }
    expect(find(data, '')).toEqual([])
    data.services[0].pending = false
    data.services[0].state = 'trouble'
    data.services[0].checkedAt = now
    expect(find(data, '')).toEqual([])
    data.services[0].checkedAt = now - 1
    data.connections[0].inventory!.resources = []
    expect(find(data, '')[0].inventory?.resources).toEqual([])
    expect(find(data, 'winter')).toEqual([])
  })
  it('searches all categories, public identities, targets and MCP hosts, preserving unverified status', () => {
    const data = fixture()
    const ids = (patch: Partial<Filters>) => filterServices(data,
      { query: '', group: '', method: 'all', configured: false, ...patch },
      name => name === providers.github.group ? '源代码' : name).map(row => row.id)
    expect(ids({})).toEqual(resourceIds)
    expect(new Set(resourceIds.map(id => providers[id].group)).size).toBe(6)
    expect(ids({ query: 'rEadEr studio' })).toEqual(['gcp'])
    expect(ids({ query: '源代码 paper-editor' })).toEqual(['github'])
    expect(ids({ query: 'reports.example' })).toEqual(['appsflyer'])
    expect(ids({ group: providers.github.group })).toEqual(['github', 'gitlab'])
    expect(ids({ method: 'auth', configured: true })).toEqual(['gcp', 'github', 'gitlab'])
    expect(ids({ method: 'api', configured: true })).toEqual(['posthog'])
    expect(ids({ method: 'mcp', configured: true })).toEqual(['appsflyer'])
    expect(ids({ method: 'mcp', configured: false })).toHaveLength(resourceIds.length)
    expect(ids({ configured: true })).toHaveLength(5)
    const rows = serviceRows(data)
    expect(rows.find(r => r.id === 'appsflyer')?.saved?.status).toEqual('stale')
    expect(rows.find(r => r.id === 'posthog')).toMatchObject({ method: 'api', hasKey: true, saved: undefined })
    expect(defaultTask(rows.find(r => r.id === 'play')!, 'all')).toBe('key')
    expect(defaultTask(rows.find(r => r.id === 'cloudflare')!, 'api')).toBe('key')
    data.connections[2].reviewOnly = true
    const review = serviceRows(data).find(row => row.id === 'gitlab')!
    expect(defaultTask(review, 'all')).toBe('web')
    expect(defaultTask(review, 'mcp')).toBe('mcp')
    expect(taskSkills({ id: 'cloudflare', task: 'key' })).toEqual(['inspect-connection', 'choose-domain-site', 'owner-handoff'])
  })

  it('offers only supported tasks, using the same built-in Skills in the review and in the prompt', () => {
    for (const id of resourceIds) {
      for (const task of Object.keys(tasks) as TaskScope['task'][]) {
        const scope = { id, task }
        expect(validTask(scope)).toBe(task !== 'key' || id === 'play' || id === 'posthog' || id === 'cloudflare')
        if (!validTask(scope)) continue
        const prompt = taskPrompt(scope, 'zh-TW')
        expect(prompt).toContain('繁體中文')
        expect(prompt).toContain(providers[id].name)
        expect(workbenchMessages[tasks[task].title]).toHaveLength(2)
        for (const key of taskSkills(scope)) {
          expect(prompt).toContain(connectionSkills[key].instruction)
          expect(workbenchMessages[connectionSkills[key].title]).toHaveLength(2)
        }
      }
    }
    expect(taskSkills({ id: 'apple', task: 'account' })).not.toContain('verify-access')
    for (const item of [undefined, {}, null, [], { id: 'constructor', task: 'key' }, { id: 'github', task: '__proto__' }])
      expect(validTask(item)).toBe(false)
  })
})

const cleanup: Workbench[] = []
afterEach(() => { for (const bench of cleanup.splice(0)) bench.close() })
function world() {
  const data = fixture()
  let last!: { options: StartOptions; prompt: string }
  const send = vi.fn()
  const onboard = vi.fn(async () => 'requested' as const)
  const reportConnection = vi.fn()
  const discover = vi.fn(async (_id: string, _revision: string, _signal?: AbortSignal) => data)
  const desk = new Workbench({
    view: () => data, language: () => 'zh-CN', directory: '/work', send, discover, onboard,
    binding: () => ({ profile: { id: 'profile-a', name: 'Studio A' }, bind: token => token === 'paired' }),
    terminals: {
      reportConnection,
      start: (workspace, dir, agent, prompt, _cols, _rows, options, id) => {
        expect(workspace).toBe('profile')
        expect(dir).toBe('/work')
        last = { options: options!, prompt: prompt! }
        return { id, agent, workspaceId: workspace, ...options?.connectionTask && { connectionTask: options.connectionTask } } as SessionInfo
      }
    }
  })
  cleanup.push(desk)
  send.mockImplementation(req => desk.acknowledge(req.request, true))
  const current = () => {
    const { options, prompt } = last
    const flags = options.flags!.join(' ')
    const url = flags.match(/http:\/\/127\.0\.0\.1:\d+\/mcp/)![0]
    const key = options.env!.PLANARIA_SETUP_KEY || options.env!.PLANARIA_TAB_KEY
    const post = (method: string, params: object = {}, auth = key, origin = '') => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth, ...(origin && { Origin: origin }) },
      body: JSON.stringify({ id: 2, method, params, jsonrpc: '2.0' })
    })
    const call = async (name: string, args: object = {}) => (await post('tools/call', { name, arguments: args })).json()
    const list = async () => (await (await post('tools/list')).json()).result.tools.map((x: { name: string }) => x.name)
    return { list, post, call, options, flags, prompt, key }
  }
  const start = async (scope: TaskScope, agent: BrowserAgent = 'claude') => {
    const session = await desk.start(scope, agent)
    desk.focus(session.id)
    return { session, ...current() }
  }
  return { start, current, desk, send, discover, data, reportConnection, onboard }
}
const check = { id: 'github', task: 'account' } as const
describe('AI operating Planaria', () => {
  it('hands off one chosen setup step only after the foreground profile rendered the requested card', async () => {
    const w = world()
    const scope = { id: 'cloudflare', task: 'account' } as const
    const run = await w.desk.start(scope, 'codex', 'signup')
    const { list, call, prompt } = w.current()
    expect(await list()).toEqual(['connection_status', 'open_panel'])
    expect(prompt).toContain('signup')
    expect((await call('open_panel')).result.isError).toBe(true)
    w.desk.focus(run.id)
    expect((await call('open_panel', { url: 'https://example.invalid' }))).toHaveProperty('error')
    expect(w.onboard).not.toHaveBeenCalled()
    expect((await call('open_panel')).result.isError).toBeFalsy()
    expect(w.send).toHaveBeenCalledWith(expect.objectContaining({ action: 'signup', id: 'cloudflare', session: run.id }))
    expect(w.onboard).toHaveBeenCalledWith('cloudflare', 'signup')
    expect((await call('open_panel')).result.isError).toBe(true)
    expect(w.onboard).toHaveBeenCalledTimes(1)
    expect(w.discover).not.toHaveBeenCalled()
  })
  it('refuses AI handoff for other tasks, unknown actions, inaccessible surfaces or lost focus', async () => {
    const w = world()
    await expect(w.desk.start({ id: 'ga4', task: 'account' }, 'codex', 'signup')).rejects.toThrow()
    await expect(w.desk.start({ id: 'github', task: 'web' }, 'codex', 'login')).rejects.toThrow()
    await expect(w.desk.start(check, 'codex', 'click' as never)).rejects.toThrow()
    const run = await w.desk.start(check, 'claude', 'verify')
    w.desk.focus(run.id)
    w.send.mockImplementationOnce(req => { w.desk.focus(undefined); w.desk.acknowledge(req.request, true) })
    expect((await w.current().call('open_panel')).result.isError).toBe(true)
    expect(w.onboard).not.toHaveBeenCalled()
  })
  it.each(['claude', 'codex'] as const)('exposes only approved controls to the foreground %s session', async agent => {
    const { start, send, desk, discover, reportConnection } = world()
    const { list, call, post, session, flags, prompt, key, options } = await start(check, agent)
    expect(session.connectionTask).toEqual(check)
    expect(flags).toContain('planaria_gui')
    expect(options.flags).toEqual(expect.arrayContaining(agent === 'claude'
      ? ['--strict-mcp-config', '--tools', '', '--restricted', '--no-session-persistence', '--disable-slash-commands']
      : ['exec', '--ephemeral', '--ignore-user-config', 'features.shell_tool=false', 'features.apps=false', 'web_search="disabled"']))
    expect(flags + prompt).not.toContain(key)
    expect(flags + prompt).not.toContain('paper-editor')
    if (agent === 'codex') {
      expect(flags).toContain('mcp_servers.planaria_gui.enabled_tools=["connection_status","open_panel","request_verification"]')
      expect(flags).not.toContain('default_tools_approval_mode')
      expect(flags).not.toContain('open_servers')
    }
    expect(prompt).toContain('简体中文')
    expect((await post('tools/list', {}, 'incorrect')).status).toBe(403)
    expect((await post('tools/list', {}, key, 'https://site.example.invalid')).status).toBe(403)
    expect(await list()).toEqual(['connection_status', 'open_panel', 'request_verification'])
    expect(await call('click')).toHaveProperty('error')
    expect(await call('open_panel', { id: 'ga4' })).toHaveProperty('error')
    expect(await call('open_servers')).toHaveProperty('error')
    desk.focus('elsewhere')
    expect((await call('request_verification')).result.isError).toBe(true)
    expect(discover).not.toHaveBeenCalled()
    desk.focus(session.id)
    const visible = JSON.stringify(await call('connection_status'))
    expect(visible).toContain('unverified')
    expect(visible).not.toMatch(/paper-editor|metrics|reader@|paper-cloud|r1/)
    expect((await call('open_panel')).result.isError).toBeFalsy()
    expect((await call('open_panel')).result.isError).toBe(true)
    expect(send).toHaveBeenCalledOnce()
    expect(reportConnection.mock.calls).toEqual([[session.id, 'inspected'], [session.id, 'opened']])
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ ...check, session: session.id, servers: false }))
    expect((await call('request_verification')).result.isError).toBe(true)
    options.onStop!()
    expect(reportConnection).toHaveBeenLastCalledWith(session.id, 'revoked')
    await expect(list()).rejects.toThrow()
  })
  it('opens the correct self-service card for a new account without any provider or confirmation tool', async () => {
    const f = world()
    const { call, list } = await f.start({ id: 'firebase', task: 'account' })
    expect(await list()).toEqual(['connection_status', 'open_panel'])
    expect((await call('open_panel')).result.isError).toBeFalsy()
    expect(f.send).toHaveBeenCalledWith(expect.objectContaining({ id: 'firebase', connect: true, task: 'account', servers: false }))
    expect(f.discover).not.toHaveBeenCalled()
  })
  it('revokes a task if its MCP endpoint changes without an account edit', async () => {
    const { data, start, desk, reportConnection } = world()
    data.connections[1].status = 'unverified'
    const { session, list } = await start({ id: 'appsflyer', task: 'web' })
    data.connections[1].status = 'stale'
    desk.accountsChanged()
    expect(reportConnection).toHaveBeenLastCalledWith(session.id, 'revoked')
    await expect(list()).rejects.toThrow()
  })
  it('returns a verified state without sharing inventory, and can request approval only once', async () => {
    const { data, start, discover } = world()
    discover.mockImplementationOnce(async () => {
      data.connections[0] = { ...data.connections[0], status: 'verified', checkedAt: Date.now(),
        inventory: { truncated: false, resources: [{ label: 'Private project', target: 'paper/secret' }] } }
      return data
    })
    const { call, list, options } = await start(check)
    expect(JSON.stringify(await call('request_verification'))).toContain('Account verified')
    expect(JSON.stringify(await call('connection_status'))).not.toMatch(/Private project|paper\/secret|paper-editor/)
    expect((await call('request_verification')).result.isError).toBe(true)
    expect(discover).toHaveBeenCalledOnce()
    options.onEnd!()
    await expect(list()).rejects.toThrow()
  })
  it('stops on cancellation, changed accounts, failed checks and occupied panels', async () => {
    const { data, desk, send, start, discover } = world()
    const first = await start(check)
    expect((await first.call('request_verification')).result.isError).toBe(true)
    expect((await first.call('open_panel')).result.isError).toBe(true)
    expect(send).not.toHaveBeenCalled()
    const second = await start(check)
    data.connections[0].revision = 'r4'
    expect((await second.call('request_verification')).result.isError).toBe(true)
    expect(discover).toHaveBeenCalledOnce()
    const third = await start(check)
    discover.mockRejectedValueOnce(new Error('reader@example.invalid'))
    expect(JSON.stringify(await third.call('request_verification'))).not.toContain('reader@')
    send.mockImplementationOnce(req => desk.acknowledge(req.request, false))
    const fourth = await start(check)
    expect((await fourth.call('open_panel')).result.isError).toBe(true)
    desk.close()
    await expect(fourth.list()).rejects.toThrow()
  })
  it('keeps keys, servers and website pairing separate, even on the same profile', async () => {
    const { desk, start, send } = world()
    await expect(desk.start(check, 'shell')).rejects.toThrow()
    await expect(desk.start({ id: 'github', task: 'key' }, 'codex')).rejects.toThrow()
    const keys = await start({ id: 'posthog', task: 'key' })
    expect(await keys.list()).toEqual(['connection_status', 'open_panel'])
    expect(JSON.stringify(await keys.call('connection_status'))).toContain('keySaved')
    const mcp = await start({ id: 'appsflyer', task: 'mcp' })
    expect(await mcp.list()).toContain('open_servers')
    expect(JSON.stringify(await mcp.call('connection_status'))).not.toContain('metrics')
    expect((await mcp.call('open_servers')).result.isError).toBeFalsy()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ servers: true, id: 'appsflyer', task: 'mcp' }))
    const web = await start({ id: 'github', task: 'web' })
    expect(await web.list()).toEqual(['connection_status', 'open_panel'])
    expect(await web.call('request_tab')).toHaveProperty('error')
    expect(await web.call('fill')).toHaveProperty('error')
  })
})

describe('separate website handoff', () => {
  it('binds the account revision, site, profile and extension and never permits typing or replay', async () => {
    const { desk, data, current } = world()
    await expect(desk.request('github', 'missing')).rejects.toThrow()
    await expect(desk.request('appsflyer', 'r2')).rejects.toThrow()
    const pair = async () => {
      const { code, origin } = await desk.request('github', data.connections[0].revision)
      expect(origin).toBe(new URL(providers.github.console).origin)
      const [port, token] = code.split('.')
      const connect = (changes: object) => fetch('http://127.0.0.1:' + port + '/connect', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://' + 'a'.repeat(32), Authorization: 'Bearer ' + token },
        body: JSON.stringify({ origin, profileId: 'profile-a', installation: 'paired', ...changes })
      })
      expect(desk.ready(code)).toBe(false)
      expect((await connect({ origin: 'https://other.example.invalid' })).status).toBe(403)
      expect((await connect({ profileId: 'profile-b' })).status).toBe(403)
      expect((await connect({ installation: 'other' })).status).toBe(403)
      expect((await connect({})).status).toBe(200)
      expect(desk.ready(code)).toBe(true)
      return code
    }
    const first = await pair()
    data.connections[0].revision = 'new'
    expect(() => desk.startTab('github', first, 'claude')).toThrow()
    const second = await pair()
    expect(() => desk.startTab('gcp', second, 'codex')).toThrow()
    desk.startTab('github', second, 'codex')
    const { flags, prompt, list, call, options, key } = current()
    expect(flags + prompt).not.toContain(second)
    expect(flags + prompt).not.toContain(key)
    expect(flags + prompt).not.toContain('paper-editor')
    expect(flags).not.toContain('planaria_gui')
    expect(flags).toContain('mcp_servers.planaria_tab.enabled_tools=["snapshot","scroll","click"]')
    expect(flags).not.toContain('fill')
    expect(options.flags).toEqual(expect.arrayContaining(['--ignore-user-config', 'features.shell_tool=false', 'features.plugins=false']))
    expect(await list()).toEqual(['snapshot', 'scroll', 'click'])
    expect(await call('fill', { ref: 'field', text: 'test' })).toHaveProperty('error')
    expect(() => desk.startTab('github', second, 'codex')).toThrow()
    data.connections[0].revision = 'rotated'
    desk.accountsChanged()
    await expect(list()).rejects.toThrow()
    options.onStop!()
    await expect(list()).rejects.toThrow()
  })
})

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { linkChromeFirst } from '../src/main/domain/account-browser'
import { inventoryLifetimeMs, type Connection } from '../src/main/domain/accounts'
import {
  accountConnected, connected, connectionOrder, inheritance, judge, nextConnection, parseChecklist, relation, serviceIds, services, settle,
  troubles, type Reading, type ServiceId, type Target
} from '../src/main/domain/infrastructure'
import { translate } from '../src/main/domain/language'
import { infrastructureMessages } from '../src/main/domain/locales/infrastructure'
import type { Product } from '../src/main/domain/model'
import type { ManifestView } from '../src/main/domain/release'
import type { Binding } from '../src/main/domain/resources'
import { AccountCenter, inspect } from '../src/main/integrations/accounts'
import { InfrastructureCenter, type InfrastructureHost } from '../src/main/integrations/infrastructure'
import { githubRepository } from '../src/main/integrations/infrastructure-host'
import {
  analyticsTool, cloudflareTool, firebaseTool, githubTool, googleCloudTool, Unreadable, type InfrastructureTool, type InfrastructureTools, type ToolContext, type ToolReading
} from '../src/main/integrations/infrastructure-tools'
import { ResourceCenter } from '../src/main/integrations/resources'
import { gcloudCommand, profileProgram, rememberProgram, toolFolders } from '../src/main/integrations/tool-folders'
import { runCommand, type RunCommand } from '../src/main/publish/commands'
import { Cloudflare } from '../src/main/publish/cloudflare'
import { analyticsOff, firebaseOff, firebaseRefused } from '../src/main/integrations/ga4'
import { ReleaseError } from '../src/main/release/manifest'
import type { ProfileRuntime } from '../src/main/terminals/profile-env'

const mail = 'mina@example.invalid'
const other = 'theo@example.invalid'
const cloud = 'a'.repeat(32), second = 'b'.repeat(32)
const good = (over: Partial<Reading> = {}): Reading => ({ at: 1000, account: mail, accounts: [mail], targets: [{ id: 'kite-prod', label: 'Kite' }], ...over })

describe('infrastructure profile · rules', () => {
  it('says ready only when the bound account is signed in now and still has the default', () => {
    const bound = { account: mail, target: { id: 'kite-prod', label: 'Kite' } }
    expect(judge(bound, undefined, 1000)).toBe('unchecked')
    expect(judge(bound, good(), 1001)).toBe('ready')
    expect(judge(bound, good(), 1000 + inventoryLifetimeMs)).toBe('unchecked')
    expect(judge(bound, good({ account: other }), 1001)).toBe('wrong-account')
    expect(judge(bound, good({ targets: [] }), 1001)).toBe('no-target')
    expect(judge(bound, good({ targets: [{ id: 'else', label: 'Else' }] }), 1001)).toBe('choose')
    // A list that is cut short does not prove that the default is gone.
    expect(judge(bound, good({ targets: [{ id: 'else', label: 'Else' }], partial: true }), 1001)).toBe('ready')
    expect(judge(bound, good({ trouble: 'signed-out' }), 1001)).toBe('expired')
    expect(judge(undefined, good({ trouble: 'signed-out' }), 1001)).toBe('signed-out')
    expect(judge(bound, good({ trouble: 'offline' }), 1001)).toBe('trouble')
  })
  it('connects the first account without choosing a default, and never replaces a bound account', () => {
    expect(settle(undefined, good())).toEqual({ account: mail })
    expect(settle(undefined, good({ targets: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }))).toEqual({ account: mail })
    expect(settle({ account: other }, good())).toEqual({ account: other })
    expect(settle({ account: mail, target: { id: 'gone', label: 'Gone' } }, good())!.target!.id).toBe('gone')
  })
  it('lets a product inherit what it has nothing for, unless its files say otherwise', () => {
    const profile = { gcp: { account: mail, target: { id: 'kite-prod', label: 'Kite' } }, github: { account: 'mina', target: { id: 'kite-club', label: 'kite-club' } }, cloudflare: { account: mail, target: { id: cloud, label: 'Kites' } } }
    const manifest = (over: Partial<ManifestView>) => ({ name: 'Kite', slug: 'kite', events: [], ...over })
    expect(inheritance(profile, 'kite', [])).toEqual([{ id: 'gcp', target: 'kite-prod' }, { id: 'cloudflare', target: cloud }, { id: 'github', target: 'kite-club/kite' }])
    expect(inheritance(profile, 'kite', [{ id: 'gcp', target: 'own-project', via: 'native' }]).map(r => r.id)).toEqual(['cloudflare', 'github'])
    expect(inheritance(profile, 'kite', [], manifest({ project: 'other-project', repo: 'else/kite' })).map(r => r.id)).toEqual(['cloudflare'])
    expect(inheritance(profile, 'kite', [], manifest({ repo: 'Kite-Club/old-kite' })).at(-1)).toEqual({ id: 'github', target: 'Kite-Club/old-kite' })
    // A website that is online in another account stays there.
    expect(inheritance(profile, 'kite', [], undefined, undefined, second).map(r => r.id)).toEqual(['gcp', 'github'])
  })
  it('tells a product that follows the profile from one with its own choice', () => {
    const bound = { account: 'mina', target: { id: 'kite-club', label: 'kite-club' } }
    const own = (target: string, account = 'mina'): Binding => ({ id: 'github', target, via: 'native', identity: { account } })
    expect(relation('github', bound, undefined)).toBe('none')
    expect(relation('github', bound, own('kite-club/kite'))).toBe('profile')
    expect(relation('github', bound, own('else/kite'))).toBe('own')
    expect(relation('github', bound, own('kite-club/kite', 'theo'))).toBe('own')
  })
  it('has Chinese words for every service, trouble, button and message', () => {
    const keys = [...Object.values(services).flatMap(s => [s.use, s.targetName, s.asks, s.start.label, s.empty, ...(s.tool.mac ? [s.tool.mac.note] : []), ...(s.tool.linux ? [s.tool.linux.note] : [])]), ...Object.values(troubles).flatMap(t => [t.title, t.next])]
    const read = (file: string) => readFileSync(file, 'utf8')
    for (const [, text] of read('src/renderer/src/Infrastructure.tsx').matchAll(/(?:\bt\(|text: |[?:] )'([A-Z{][^']*[ a-z.!?}…][^']*)'/g)) keys.push(text)
    for (const [, text] of read('src/renderer/src/ConnectionPlan.tsx').matchAll(/(?:\bt\(|text: |[?:] )'([A-Z{][^']*[ a-z.!?}…][^']*)'/g)) keys.push(text)
    for (const file of ['src/renderer/src/AccountTrial.tsx', 'src/main/account-trial.ts'])
      for (const [, text] of read(file).matchAll(/(?:\bt\(| [?:]\s+)'([A-Z{][^']*[ a-z.!?}…][^']*)'/g)) keys.push(text)
    for (const [, text] of read('src/main/integrations/infrastructure.ts').matchAll(/(?:host\.text\(|new Error\(|const wait = )'([^']+)'/g)) keys.push(text)
    for (const [, text] of read('src/renderer/src/NewProduct.tsx').matchAll(/infra\('([^']+)'/g)) keys.push(text)
    expect(keys.length).toBeGreaterThan(110)
    expect([...new Set(keys)].filter(key => !Object.hasOwn(infrastructureMessages, key))).toEqual([])
    for (const [key, texts] of Object.entries(infrastructureMessages)) for (const text of texts)
      expect([...text.matchAll(/\{\w+\}/g)].map(String).sort(), key).toEqual([...key.matchAll(/\{\w+\}/g)].map(String).sort())
  })
  it('knows a GitHub address in every form Git accepts, and nothing else', () => {
    for (const address of ['https://github.com/kite-club/kite.git', 'git@github.com:kite-club/kite.git', 'ssh://git@github.com/kite-club/kite', 'https://github.com/kite-club/kite/\n']) expect(githubRepository(address)).toBe('kite-club/kite')
    for (const address of ['', 'https://github.com.example.invalid/kite-club/kite', 'https://gitlab.com/kite-club/kite', '/tmp/kite']) expect(githubRepository(address)).toBeUndefined()
  })
})

// ── The centre with stand-in tools ───────────────────────────────────────────────────────────────────────────
class FakeTool implements InfrastructureTool {
  account?: string
  accounts: string[] = []
  targets: ToolReading['targets'] = []
  trouble?: Unreadable
  next?: string
  asked: ToolContext[] = []
  signIns: { elsewhere: boolean }[] = []
  finish = () => {}
  hold = false
  browser = true
  page = 'https://sign-in.example.invalid/'
  deviceCode?: string
  async read(context: ToolContext) {
    this.asked.push(context)
    if (this.trouble) throw this.trouble
    if (!this.account) throw new Unreadable('signed-out')
    return { account: this.account, accounts: this.accounts, targets: this.targets }
  }
  async signIn({ elsewhere, signal, show, answer }: Parameters<InfrastructureTool['signIn']>[0]) {
    this.signIns.push({ elsewhere })
    if (this.browser) show({ page: this.page, code: this.deviceCode, ...(elsewhere ? { wantsCode: true } : {}) })
    if (elsewhere) expect(await answer).toBe('code-from-page')
    if (this.hold) await new Promise<void>((done, fail) => { this.finish = done; signal.addEventListener('abort', () => fail(new Unreadable('cancelled'))) })
    this.account = this.next ?? mail
    this.accounts = [...new Set([...this.accounts, this.account])]
    this.trouble = undefined
  }
  async use(account: string) { this.account = account }
}
const products: Product[] = [{ id: 'kite', name: 'Paper kite', repoPath: '/nowhere/kite', addedAt: '2026-01-02T00:00:00.000Z' }]

describe('profile start · local account check and handoff', () => {
  it('considers current local sessions without signing in or choosing a project, even with no visible resources', async () => {
    const f = fixture()
    f.tools.gcp.account = mail
    f.tools.github.account = 'mina'
    f.tools.github.targets = []
    expect(f.center.connectionPlan().some(row => row.account)).toBe(false)
    expect(f.tools.github.asked).toHaveLength(0)
    expect(await f.center.inspectLocal(['github','firebase'])).toBe(true)
    expect(f.approve).toHaveBeenCalledTimes(1)
    expect(f.row('github')).toMatchObject({ account: 'mina', state: 'no-target' })
    expect(f.row('gcp')).toMatchObject({ account: mail, state: 'choose' })
    expect(f.tools.firebase.asked).toHaveLength(0)
    expect(f.tools.ga4.asked).toHaveLength(0)
    expect(f.tools.cloudflare.asked).toHaveLength(0)
    expect(f.opened).toEqual([])
    expect(f.center.view().ready).toBe(0)
    for (const id of serviceIds) expect(f.tools[id].signIns).toHaveLength(0)
  })
  it('does nothing on cancellation, overlapping checks, an edited account or a malformed scope', async () => {
    const f = fixture()
    f.approve.mockResolvedValueOnce(false)
    expect(await f.center.inspectLocal()).toBe(false)
    await expect(f.center.inspectLocal([])).rejects.toThrow('Invalid')
    f.approve.mockImplementationOnce(async () => {
      await expect(f.center.inspectLocal()).rejects.toThrow('Wait')
      f.center.invalidate('gcp')
      return true
    })
    await expect(f.center.inspectLocal()).rejects.toThrow('Wait')
    for (const id of serviceIds) expect(f.tools[id].asked).toEqual([])
  })
  it('does not replace another connection method or quietly accept a switched login', async () => {
    const alt = { id: 'github', via: 'mcp', account: 'paper', server: 'sample' } as Connection
    const f = fixture({ connections: () => [alt] })
    f.tools.github.account = 'mina'
    expect(await f.center.inspectLocal(['github'])).toBeNull()
    expect(f.approve).not.toHaveBeenCalled()
    expect(f.tools.github.asked).toEqual([])
    expect(await f.center.onboard('github', 'login')).toBe('manual')
    const g = fixture()
    g.tools.gcp.account = mail
    await g.center.inspectLocal(['gcp'])
    g.tools.gcp.account = other
    await g.center.inspectLocal(['gcp'])
    expect(g.row('gcp')).toMatchObject({ account: mail, state: 'wrong-account', seen: other })
    expect(g.row('gcp').inventory).toBeUndefined()
    expect(await g.center.onboard('gcp', 'login')).toBe('manual')
  })
  it('keeps the Google OAuth page off the embedded surface and sends the typed code only to the waiting tool', async () => {
    const f = fixture({ inline: true })
    const first = f.center.connect('gcp')
    await vi.waitFor(() => expect(f.row('gcp').signing?.wantsCode).toBe(true))
    expect(f.tools.gcp.signIns).toEqual([{ elsewhere: true }])
    expect(f.opened).toEqual([])
    await f.center.connect('gcp')
    expect(f.approve).toHaveBeenCalledTimes(1)
    f.center.bring('gcp','code-from-page')
    await first
    expect(f.row('gcp').account).toBe(mail)
    expect(JSON.stringify(f.center.view())).not.toContain('code-from-page')
    expect(() => f.center.bring('gcp','code-from-page')).toThrow('ended')
    expect(f.opened).toEqual([])
  })
  it('closes the login panel after successful verification and never auto-approves a subsequent registration', async () => {
    const dismissLogin = vi.fn()
    const f = fixture({ inline: true, dismissLogin })
    expect(await f.center.onboard('github','signup')).toBe('requested')
    expect(f.opened).toEqual(['https://github.com/signup'])
    expect(f.approve).not.toHaveBeenCalled()
    expect(await f.center.onboard('github','login')).toBe('requested')
    await vi.waitFor(() => expect(f.row('github').account).toBe('mina'))
    expect(dismissLogin).toHaveBeenCalledTimes(1)
    expect(f.approve).toHaveBeenCalledTimes(1)
    expect(await f.center.onboard('github','signup')).toBe('manual')
    expect(await f.center.onboard('ga4','login')).toBe('manual')
    expect(f.tools.ga4.signIns).toEqual([])
  })
})

function fixture(over: Partial<InfrastructureHost> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'infrastructure-'))
  const home = join(root, 'home')
  mkdirSync(home, { recursive: true })
  const runtime = { root, directory: join(home, 'work'), profile: { name: 'Workshop', id: 'workshop' }, prefs: { terminal: 'Built-in', shell: 'zsh', plugins: false, servers: [] }, env: { HOME: home } } as unknown as ProfileRuntime
  const accounts = new AccountCenter(runtime, { language: () => 'en', changed() {}, busy: () => false,
    invalidate: (id, edited) => center.invalidate(id, edited),
    approve: async () => true, verifyBrowser: async () => {}, login: () => 's' }, inspect)
  const resources = new ResourceCenter(runtime, { language: () => 'en', product: (id: string) => products.find(p => p.id === id), approve: async () => true, changed() {}, busy: () => false, open: async () => {}, review: () => 's' } as never)
  const tools = { gcp: new FakeTool(), cloudflare: new FakeTool(), github: new FakeTool(), firebase: new FakeTool(), ga4: new FakeTool() }
  tools.gcp.targets = [{ id: 'kite-prod', label: 'Kite' }]
  tools.cloudflare.targets = [{ id: cloud, label: 'Kites' }]
  tools.github.targets = [{ id: 'mina', label: 'mina' }, { id: 'kite-club', label: 'kite-club' }]
  tools.github.next = 'mina'
  tools.firebase.browser = false
  tools.firebase.targets = [{ id: 'kite-mobile', label: 'Kite mobile' }]
  tools.ga4.targets = [{ id: '4100200', label: 'Kite site', measurementId: 'G-KITE1234' }]
  const approve = vi.fn(async (_title: string, _detail: string) => true)
  const opened: string[] = []
  let now = Date.now()
  const host: InfrastructureHost = {
    connections: () => accounts.view().connections, keep: (c: Connection, i) => accounts.keep(c, i), products: () => products,
    bindings: id => resources.view(id).bindings, bind: (p, c, t) => { resources.bind(p, c, t) }, manifest: () => undefined, repository: async () => undefined, hosted: () => undefined,
    busy: () => false, approve, open: async url => { opened.push(url) }, text: (k, p) => translate('en', infrastructureMessages, k, p), changed() {}, now: () => now, ...over
  }
  const make = () => new InfrastructureCenter(root, host, tools as unknown as InfrastructureTools)
  const center = make()
  const row = (id: ServiceId) => center.view().services.find(s => s.id === id)!
  const all = async () => {
    for (const id of serviceIds) {
      await center.signIn(id)
      await center.choose(id, id === 'github' ? 'kite-club' : tools[id].targets[0].id)
    }
  }
  return { root, accounts, resources, tools, approve, opened, center, make, row, all, later: (ms: number) => { now += ms } }
}

describe('accounts stay connected when only their lists are old', () => {
  it('after fifteen minutes and after a restart, until a check fails', async () => {
    const f = fixture()
    await f.all()
    const states = (center: InfrastructureCenter) => center.connectionPlan().map(row => [row.id, accountConnected(row, Date.now() + 2 * inventoryLifetimeMs)])
    const everything = serviceIds.map(id => [id, true])
    f.later(inventoryLifetimeMs + 1)
    expect(states(f.center)).toEqual(everything)
    const again = f.make()
    expect(states(again)).toEqual(everything)
    // Old lists are not offered as choices.
    for (const row of again.connectionPlan()) { expect(row.targets).toEqual([]); expect(row.inventory).toBeUndefined(); expect(connected(row)).toBe(false) }
    // Checking Analytics reads Google Cloud first, with one question.
    f.approve.mockClear()
    await again.verifyService('ga4')
    expect(f.approve).toHaveBeenCalledTimes(1)
    expect(again.connectionPlan().filter(connected).map(row => row.id).sort()).toEqual(['ga4', 'gcp'])
    expect(states(again)).toContainEqual(['firebase', true])
    f.tools.github.trouble = new Unreadable('signed-out')
    await again.verifyService('github')
    expect(accountConnected(again.connectionPlan().find(row => row.id === 'github'), Date.now())).toBe(false)
  })
})

describe('scoped enrollment checks', () => {
  it('links only a profile login, leaving unrelated services and project defaults untouched', async () => {
    const f = fixture()
    const { signal } = new AbortController()
    f.tools.gcp.account = mail
    expect(await f.center.enrollmentCheck('gcp', signal)).toMatchObject({ kind: 'verified', count: 1 })
    expect(f.row('gcp').target).toBeUndefined()
    expect(f.row('gcp').account).toBe(mail)
    expect(f.tools.firebase.asked).toEqual([])
    expect(f.tools.ga4.asked).toEqual([])
    expect(f.approve).not.toHaveBeenCalled()
    f.tools.gcp.account = other
    expect(await f.center.enrollmentCheck('gcp', signal)).toEqual({ kind: 'issue', reason: 'changed' })
    expect(f.row('gcp').account).toBe(mail)
    expect(f.row('gcp').inventory).toBeUndefined()
  })
  it('never replaces a non-native connection or initiates login during another operation', async () => {
    const f = fixture({ connections: () => [{ id: 'github', via: 'mcp', account: 'paper', server: 'sample' }] })
    const { signal } = new AbortController()
    expect(await f.center.enrollmentCheck('github', signal)).toEqual({ kind: 'issue', reason: 'alternative' })
    expect(await f.center.enrollmentLogin('github', false, signal)).toEqual({ kind: 'issue', reason: 'alternative' })
    expect(f.tools.github.asked).toHaveLength(0)
    expect(f.tools.github.signIns).toHaveLength(0)
    const g = fixture({ busy: () => true })
    expect(await g.center.enrollmentLogin('github', false, signal)).toEqual({ kind: 'issue', reason: 'busy' })
    expect(g.opened).toHaveLength(0)
  })
  it('drops a late local reader result on cancellation, including after a successful CLI exit', async () => {
    for (const login of [true, false]) {
      const f = fixture()
      const stop = new AbortController()
      const tool = f.tools.github
      let release: () => void
      tool.read = async () => {
        await new Promise<void>(resolve => { release = resolve })
        return { account: 'sample', accounts: ['sample'], targets: [] }
      }
      const work = login ? f.center.enrollmentLogin('github', false, stop.signal) : f.center.enrollmentCheck('github', stop.signal)
      await vi.waitFor(() => expect(release).toBeDefined())
      stop.abort()
      release!()
      expect((await work).kind).toBe('issue')
      expect(f.row('github').account).toBeUndefined()
      expect(f.accounts.view().connections).toEqual([])
      expect(f.center.enrollmentBusy).toBe(false)
    }
  })
  it('preserves a single challenge on reopen, and cancellation does not consume a new authorization', async () => {
    const authorize = vi.fn(async (_url: string) => {})
    const f = fixture({ inline: true, authorize })
    const stop = new AbortController()
    const gh = f.tools.github
    gh.hold = true
    gh.page = 'https://github.com/login/device'
    gh.deviceCode = 'KITE-1111'
    const work = f.center.enrollmentLogin('github', false, stop.signal)
    await vi.waitFor(() => expect(f.row('github').signing?.browser).toBe('waiting'))
    await f.center.reopenEnrollment('github')
    expect(authorize).toHaveBeenCalledTimes(2)
    expect(gh.signIns).toHaveLength(1)
    stop.abort()
    await work
    expect(f.row('github').signing).toBeUndefined()
    expect(gh.asked).toHaveLength(0)
    await f.center.reopenEnrollment('github')
    expect(authorize).toHaveBeenCalledTimes(2)
  })
  it('returns a recoverable failure after a declined consent, never a green result or a silent retry', async () => {
    const f = fixture()
    const before = f.center.enrollmentStamp('github')
    const login = vi.fn(async () => { throw new Unreadable('cancelled') })
    f.tools.github.signIn = login
    expect(await f.center.enrollmentLogin('github', false, new AbortController().signal))
      .toEqual({ kind: 'issue', reason: 'unverified' })
    expect(login).toHaveBeenCalledOnce()
    expect(f.center.enrollmentStamp('github')).toBe(before)
    expect(f.row('github').account).toBeUndefined()
  })
})

describe('external verification in the account panel', () => {
  it('starts no tool for a sign-in when the profile has no linked Chrome', async () => {
    const authorize = vi.fn(async (_url: string) => {})
    const f = fixture({ inline: true, authorize, linked: () => false })
    for (const id of ['github', 'gcp', 'cloudflare'] as const) {
      await expect(f.center.connect(id)).rejects.toThrow(linkChromeFirst)
      expect(f.tools[id].signIns).toEqual([])
    }
    expect(authorize).not.toHaveBeenCalled()
    expect(f.opened).toEqual([])
  })
  it('separates pages that need an account from public help', async () => {
    const open = vi.fn(async (_url: string, _purpose?: string) => {})
    const f = fixture({ open })
    for (const page of ['githubNew', 'gcpNew', 'gcpTool']) await f.center.openPage(page)
    expect(open.mock.calls.map(call => call[1])).toEqual(['signup', 'login', 'help'])
  })
  it('waits for the CLI instead of browser launch, reuses a challenge, and lists resources without defaults', async () => {
    const authorize = vi.fn(async (_url: string) => {}).mockRejectedValueOnce(new Error('no browser'))
    const f = fixture({ inline: true, authorize })
    const tool = f.tools.github
    tool.hold = true
    tool.page = 'https://github.com/login/device'
    tool.deviceCode = 'KITE-1111'
    const first = f.center.connect('github')
    await vi.waitFor(() => expect(f.row('github').signing?.browser).toBe('failed'))
    expect(f.row('github').account).toBeUndefined()
    await f.center.connect('github')
    expect(f.row('github').signing).toMatchObject({ browser: 'waiting', code: 'KITE-1111' })
    expect(authorize.mock.calls).toEqual([[tool.page], [tool.page]])
    expect(f.approve).toHaveBeenCalledTimes(1)
    expect(tool.signIns).toHaveLength(1)
    expect(f.opened).toHaveLength(0)
    tool.finish()
    await first
    expect(f.row('github')).toMatchObject({ account: 'mina', state: 'choose' })
    expect(f.row('github').target).toBeUndefined()
    expect(JSON.stringify(f.center.view())).not.toContain(tool.deviceCode)
  })
  it('cancellation wins over a late browser completion and reveals no Google URL in the renderer', async () => {
    let opened = () => {}
    const authorize = vi.fn(() => new Promise<void>(done => { opened = done }))
    const f = fixture({ inline: true, authorize })
    const tool = f.tools.gcp
    tool.hold = true
    tool.page = 'https://accounts.google.com/o/oauth2/auth?response_type=code&client_id=demo&state=private&redirect_uri=http%3A%2F%2Flocalhost%3A8844%2F'
    const first = f.center.connect('gcp')
    await vi.waitFor(() => expect(f.row('gcp').signing?.browser).toBe('opening'))
    expect(f.row('gcp').signing?.page).toBeUndefined()
    expect(JSON.stringify(f.center.view())).not.toContain('private')
    await f.center.connect('gcp')
    expect(authorize).toHaveBeenCalledTimes(1)
    f.center.cancel('gcp')
    await first
    opened()
    await Promise.resolve()
    expect(f.row('gcp').account).toBeUndefined()
    expect(f.row('gcp').signing).toBeUndefined()
    expect(f.opened).toEqual([])
    expect(tool.asked).toHaveLength(1) // initial approved profile lookup only
  })
  it('never forwards unexpected provider URLs, including after a second click', async () => {
    const authorize = vi.fn(async () => {})
    const f = fixture({ inline: true, authorize })
    f.tools.github.hold = true
    const first = f.center.connect('github')
    await vi.waitFor(() => expect(f.row('github').signing?.browser).toBe('failed'))
    await f.center.connect('github')
    expect(authorize).not.toHaveBeenCalled()
    expect(f.opened).toEqual([])
    f.center.cancel('github')
    await first
  })
})

describe('self-service connection checklist', () => {
  it('adds the Google prerequisite once and keeps independent steps available when it is skipped', async () => {
    const f = fixture()
    expect(connectionOrder(['firebase', 'ga4', 'github', 'firebase'])).toEqual(['gcp', 'github', 'firebase', 'ga4'])
    expect(connectionOrder(['github'])).toEqual(['github'])
    const rows = f.center.connectionPlan()
    expect(nextConnection(rows, [])?.id).toBe('gcp')
    expect(nextConnection(rows, ['gcp'])?.id).toBe('cloudflare')
    expect(nextConnection(rows, ['gcp','cloudflare','github'])).toBeUndefined()
    f.tools.gcp.targets = []
    await f.center.connect('gcp')
    const updated = f.center.connectionPlan()
    expect(connected(updated[0])).toBe(true)
    expect(updated[0].state).toBe('no-target')
    expect(nextConnection(updated, ['cloudflare','github'])?.id).toBe('firebase')
    expect(connected({ ...updated[0], checking: true })).toBe(false)
    expect(connected({ ...updated[0], inventory: undefined })).toBe(false)
  })
  it('persists only valid navigation in the current profile, tolerates a broken draft and clears on finish', () => {
    const f = fixture()
    const draft = { selected: ['firebase','github'], skipped: ['github'], page: 'gcp' }
    const path = join(f.root, 'connection-plan.json')
    f.center.savePlan(draft)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(draft)
    expect(f.make().pausedPlan()).toEqual(draft)
    expect(fixture().center.pausedPlan()).toBeUndefined()
    for (const input of [false, [], {}, { ...draft, selected: [] }, { ...draft, page: 'ga4' },
      { ...draft, selected: ['__proto__'] }, { ...draft, skipped: ['cloudflare'] },
      { ...draft, skipped: ['github','github'] }, { ...draft, selected: ['github','github'] },
      { ...draft, account: mail }, { ...draft, approved: true }, { ...draft, code: 'do-not-save' }]) {
      expect(parseChecklist(input)).toBeUndefined()
      expect(() => f.center.savePlan(input)).toThrow('Invalid service checklist')
      expect(f.make().pausedPlan()).toEqual(draft)
    }
    f.center.savePlan(null)
    expect(f.make().pausedPlan()).toBeUndefined()
    writeFileSync(path, '{')
    expect(f.make().pausedPlan()).toBeUndefined()
    expect(f.approve).not.toHaveBeenCalled()
  })
  it('opens locally even with saved accounts and reads exactly one account after confirmation', async () => {
    const f = fixture()
    await f.all()
    const counts = () => serviceIds.map(id => f.tools[id].asked.length)
    const before = counts()
    const fresh = f.make()
    expect(fresh.connectionPlan()[0].state).toBe('unchecked')
    // Its Google account passed before, so only the lists are missing.
    expect(fresh.view(true).services[3]).toMatchObject({ state: 'unchecked', passedAt: expect.any(Number) })
    expect(counts()).toEqual(before)
    expect(f.approve).not.toHaveBeenCalled()
    // Analytics would read Google Cloud first. A no reads neither.
    f.approve.mockResolvedValueOnce(false)
    await fresh.verifyService('ga4')
    expect(f.approve.mock.lastCall![1]).toContain('Google Cloud')
    expect(counts()).toEqual(before)
    f.approve.mockResolvedValueOnce(false)
    await fresh.verifyService('gcp')
    expect(counts()).toEqual(before)
    await fresh.verifyService('gcp')
    expect(f.approve).toHaveBeenLastCalledWith('Check Google Cloud access?', expect.stringContaining(mail))
    expect(counts()).toEqual([before[0] + 1, ...before.slice(1)])
    expect(fresh.connectionPlan().filter(connected).map(row => row.id)).toEqual(['gcp'])
    expect(fresh.connectionPlan()[0].target?.id).toBe('kite-prod')
    f.later(inventoryLifetimeMs)
    expect(fresh.connectionPlan().some(connected)).toBe(false)
    expect(f.opened).toHaveLength(4)
  })
  it('limits a batch check to the listed saved identities and never imports a sign-in', async () => {
    const f = fixture()
    f.tools.github.account = 'mina'
    await f.center.verifySaved()
    await f.center.verifyService('github')
    expect(f.approve).not.toHaveBeenCalled()
    await f.center.signIn('gcp')
    await f.center.signIn('firebase')
    const scoped = f.make()
    await scoped.verifySaved(['gcp'])
    expect(scoped.connectionPlan().filter(connected).map(row => row.id)).toEqual(['gcp'])
    expect(f.approve.mock.lastCall![1]).not.toContain('Firebase')
    const fresh = f.make()
    f.approve.mockResolvedValueOnce(false)
    await fresh.verifySaved()
    expect(f.approve).toHaveBeenLastCalledWith('Check saved accounts?', expect.stringContaining('Firebase'))
    expect(f.approve.mock.lastCall![1]).not.toContain('GitHub')
    expect(fresh.connectionPlan().some(connected)).toBe(false)
    await fresh.verifySaved()
    expect(fresh.connectionPlan().filter(connected).map(row => row.id)).toEqual(['gcp', 'firebase'])
    expect(f.tools.github.asked).toEqual([])
    expect(f.tools.ga4.asked).toEqual([])
    expect(fresh.offer('kite')).toEqual([])
  })
  it('does not use a product default as a new Analytics quota grant or read anything after a cancelled replacement', async () => {
    const f = fixture()
    await f.center.signIn('gcp')
    await f.center.choose('gcp', 'kite-prod')
    expect(f.center.connectionPlan().find(row => row.id === 'ga4')?.quotaProject).toBeUndefined()
    await expect(f.center.connect('ga4')).rejects.toThrow('API quota')
    expect(f.approve).not.toHaveBeenCalled()
    expect(f.tools.ga4.asked).toHaveLength(0)
    f.tools.gcp.hold = true
    const pending = f.center.connect('gcp', { replace: true })
    await vi.waitFor(() => expect(f.tools.gcp.signIns).toHaveLength(2))
    f.center.cancel('gcp')
    await pending
    expect(f.tools.gcp.asked).toHaveLength(1)
    expect(f.row('gcp')).toMatchObject({ state: 'unchecked', account: mail, target: { id: 'kite-prod' } })
    expect(f.row('gcp').inventory).toBeUndefined()
  })
  it('drops old results and a forgotten default even if the same account is later added again', async () => {
    const f = fixture()
    await f.all()
    const github = f.accounts.view().connections.find(row => row.id === 'github')!
    await f.accounts.forget('github', github.revision)
    f.accounts.save({ id: 'github', via: 'native', account: 'mina' })
    expect(f.row('github').state).toBe('unchecked')
    expect(f.row('github').inventory).toBeUndefined()
    expect(f.make().binding('github')?.target).toBeUndefined()
    expect(connected(f.row('cloudflare'))).toBe(true)
    const google = f.accounts.view().connections.find(row => row.id === 'gcp')!
    f.accounts.save({ id: 'gcp', via: 'native', account: mail }, google.revision)
    for (const id of ['gcp','firebase','ga4'] as const) {
      expect(f.row(id).inventory).toBeUndefined()
      expect(f.accounts.view().connections.find(row => row.id === id)?.inventory).toBeUndefined()
    }
  })
  it('discards a late verification and rejects stale approvals across a same-name edit', async () => {
    const f = fixture()
    await f.center.signIn('github')
    const replace = () => f.accounts.save({ id: 'github', via: 'native', account: 'mina' }, f.accounts.view().connections[0].revision)
    f.approve.mockImplementationOnce(async () => { replace(); return true })
    await expect(f.center.verifyService('github')).rejects.toThrow('Wait for')
    expect(f.tools.github.asked).toHaveLength(1)
    let resolve = () => {}
    f.tools.github.read = () => new Promise(done => { resolve = () => done({ account: 'mina', accounts: ['mina'], targets: [] }) })
    const check = f.center.check('github')
    replace()
    resolve()
    await check
    expect(f.row('github').inventory).toBeUndefined()
    expect(f.accounts.view().connections[0].status).toBe('unverified')
  })
})

describe('infrastructure profile · native tool selection', () => {
  const homeOf = (root: string) => {
    const home = join(root, 'home')
    mkdirSync(home, { recursive: true })
    return { HOME: home, PATH: '', CLOUDSDK_CONFIG: join(home, '.config', 'gcloud'), GH_CONFIG_DIR: join(home, '.config', 'gh') }
  }
  const executable = (file: string) => { writeFileSync(file, '#!/bin/sh\\n'); chmodSync(file, 0o755) }
  it('remembers only the confirmed program for the chosen profile, and checks again after replacement', async () => {
    const root = mkdtempSync(join(tmpdir(), 'infra-select-'))
    const a = homeOf(join(root, 'alpha')), b = homeOf(join(root, 'beta'))
    const file = join(root, process.platform === 'win32' ? 'gh.exe' : 'gh')
    executable(file)
    expect(await rememberProgram('gh', a, file, async () => false)).toBe(false)
    expect(profileProgram('gh', a)).toBeUndefined()
    expect(await rememberProgram('gh', a, file, async () => true)).toBe(true)
    expect(profileProgram('gh', a)).toMatch(/gh(?:\.exe)?$/)
    expect(profileProgram('gh', b)).toBeUndefined()
    expect(a.PATH).toBe('')
    writeFileSync(file, 'updated program')
    expect(profileProgram('gh', a)).toBeUndefined()
    await expect(rememberProgram('gh', b, file, async () => { writeFileSync(file, 'changed again'); return true })).rejects.toThrow('changed')
    expect(profileProgram('gh', b)).toBeUndefined()
  })
  it('requires a complete Google Cloud SDK and a dedicated profile directory before asking for trust', async () => {
    const root = mkdtempSync(join(tmpdir(), 'infra-sdk-'))
    const env = homeOf(root)
    mkdirSync(join(root, 'bin'))
    const file = join(root, 'bin', process.platform === 'win32' ? 'gcloud.cmd' : 'gcloud')
    executable(file)
    const confirm = vi.fn(async () => true)
    await expect(rememberProgram('gcloud', env, file, confirm)).rejects.toThrow()
    if (process.platform !== 'win32') executable(join(root, 'bin', 'gcloud.cmd'))
    mkdirSync(join(root, 'lib'))
    writeFileSync(join(root, 'lib', 'gcloud.py'), '# stand-in')
    mkdirSync(join(root, 'platform', 'bundledpython'), { recursive: true })
    executable(join(root, 'platform', 'bundledpython', 'python.exe'))
    await expect(rememberProgram('gcloud', { HOME: root }, file, confirm)).rejects.toThrow()
    await expect(rememberProgram('gh', env, file, confirm)).rejects.toThrow()
    expect(confirm).not.toHaveBeenCalled()
    expect(await rememberProgram('gcloud', env, file, confirm)).toBe(true)
    expect(gcloudCommand(env, false).file).toMatch(/gcloud(?:\.cmd)?$/)
    expect(gcloudCommand(env, true).args[0]).toMatch(/gcloud\.py$/)
  })
})

describe('infrastructure profile · explicit service consent', () => {
  it('does not contact, import, or replace a service on open, refresh, or a declined confirmation', async () => {
    const f = fixture()
    f.tools.gcp.account = mail
    f.tools.github.account = 'mina'
    await f.center.refresh(true)
    await f.center.check('gcp')
    f.approve.mockResolvedValueOnce(false)
    await f.center.connect('gcp')
    for (const tool of Object.values(f.tools)) {
      expect(tool.asked).toHaveLength(0)
      expect(tool.signIns).toHaveLength(0)
    }
    expect(f.accounts.view().connections).toHaveLength(0)
    await f.center.connect('gcp')
    expect(f.tools.gcp.signIns).toHaveLength(0)
    expect(f.row('gcp')).toMatchObject({ state: 'choose', account: mail })
    expect(f.row('firebase').state).toBe('signed-out')
    expect(f.row('ga4').state).toBe('signed-out')
    expect(f.tools.github.asked).toHaveLength(0)
    expect(f.opened).toHaveLength(0)
    expect(f.approve).toHaveBeenCalledWith('Connect Google Cloud?', expect.stringContaining('No default will be selected.'))
  })
  it('connects five services separately and remembers explicit API quota without any defaults', async () => {
    const f = fixture()
    for (const id of serviceIds) {
      await f.center.connect(id, id === 'ga4' || id === 'firebase' ? { quotaProject: 'kite-prod' } : {})
      expect(f.approve).toHaveBeenLastCalledWith('Connect ' + services[id].name + '?', expect.stringContaining(services[id].asks))
    }
    expect(f.approve).toHaveBeenCalledTimes(5)
    expect(f.opened).toHaveLength(4)
    expect(f.center.view().services.every(row => row.state === 'choose' && !row.target && row.inventory)).toBe(true)
    expect(f.center.offer('kite')).toEqual([])
    expect(f.center.view().products[0].open).toBe(0)
    expect(f.center.binding('firebase')?.quotaProject).toBe('kite-prod')
    expect(f.make().binding('ga4')).toEqual({ account: mail, quotaProject: 'kite-prod' })
    expect(f.tools.ga4.asked.at(-1)).toMatchObject({ account: mail, project: 'kite-prod' })
    expect((await f.make().refresh()).services.every(row => row.state === 'choose' && !row.target)).toBe(true)
  })
  it('checks an existing Analytics login first and can change quota without replacing ADC or setting any defaults', async () => {
    const f = fixture()
    f.tools.gcp.targets.push({ id: 'kite-test', label: 'Kite test' })
    f.tools.ga4.account = mail
    Object.assign(f.tools.ga4, { existingLogin: () => true })
    await f.center.connect('gcp')
    await f.center.connect('ga4', { quotaProject: 'kite-prod' })
    expect(f.tools.ga4.signIns).toHaveLength(0)
    expect(f.center.binding('ga4')?.quotaProject).toBe('kite-prod')
    f.approve.mockResolvedValueOnce(false)
    await f.center.connect('ga4', { quotaProject: 'kite-test' })
    expect(f.center.binding('ga4')?.quotaProject).toBe('kite-prod')
    await f.center.connect('ga4', { quotaProject: 'kite-test' })
    expect(f.tools.ga4.signIns).toHaveLength(0)
    expect(f.make().binding('ga4')).toEqual({ account: mail, quotaProject: 'kite-test' })
    expect(f.center.offer('kite')).toHaveLength(0)
  })
  it('lets the owner clear a local default without changing quota projects, prior product bindings or CLI settings', async () => {
    const f = fixture()
    const chosen = vi.fn(async (target: Target) => target)
    Object.assign(f.tools.gcp, { chosen })
    await f.all()
    await f.center.adopt('kite')
    f.approve.mockResolvedValueOnce(false)
    await f.center.choose('gcp', null)
    expect(f.row('gcp').target?.id).toBe('kite-prod')
    await f.center.choose('gcp', null)
    expect(f.make().binding('gcp')).toEqual({ account: mail })
    expect(f.center.binding('ga4')?.quotaProject).toBe('kite-prod')
    expect(f.row('gcp')).toMatchObject({ state: 'choose', inventory: { resources: [{ target: 'kite-prod' }] } })
    expect(f.center.offer('next').some(r => r.id === 'gcp')).toBe(false)
    expect(f.resources.targets('kite').gcp).toBe('kite-prod')
    expect(chosen).toHaveBeenCalledOnce()
  })
  it('requires a fresh Google list and the right Google account for a separate Firebase or GA4 grant', async () => {
    const f = fixture()
    await expect(f.center.connect('firebase')).rejects.toThrow('Google Cloud first')
    await f.center.connect('gcp')
    await expect(f.center.connect('ga4')).rejects.toThrow('API quota')
    await expect(f.center.connect('firebase')).rejects.toThrow('API quota')
    await expect(f.center.connect('firebase', { quotaProject: 'not-listed' })).rejects.toThrow('API quota')
    f.approve.mockResolvedValueOnce(false)
    await f.center.connect('firebase', { quotaProject: 'kite-prod' })
    expect(f.approve).toHaveBeenLastCalledWith('Connect Firebase?', expect.stringContaining('API quota · kite-prod'))
    await f.center.refresh(true)
    expect(f.tools.firebase.asked).toHaveLength(0)
    expect(f.tools.firebase.signIns).toHaveLength(0)
    f.later(inventoryLifetimeMs)
    await expect(f.center.connect('ga4', { quotaProject: 'kite-prod' })).rejects.toThrow('Google Cloud first')
    await f.center.check('gcp')
    f.approve.mockImplementationOnce(async () => {
      f.tools.gcp.account = other
      await f.center.check('gcp')
      return true
    })
    await expect(f.center.connect('ga4', { quotaProject: 'kite-prod' })).rejects.toThrow('Google Cloud first')
    expect(f.tools.ga4.asked).toHaveLength(0)
    expect(f.tools.ga4.signIns).toHaveLength(0)
  })
  it('cannot open a second consent prompt or transfer a Google approval to another account', async () => {
    const f = fixture()
    let finish = (_: boolean) => {}
    f.approve.mockImplementationOnce(() => new Promise(done => { finish = done }))
    const first = f.center.connect('gcp')
    await expect(f.center.connect('github')).rejects.toThrow('Wait for')
    expect(f.approve).toHaveBeenCalledOnce()
    finish(true)
    await first
    await f.center.connect('firebase', { quotaProject: 'kite-prod' })
    await f.center.connect('ga4', { quotaProject: 'kite-prod' })
    f.tools.gcp.next = other
    await f.center.connect('gcp', { replace: true })
    for (const id of ['firebase', 'ga4'] as const) {
      expect(f.row(id).inventory).toBeUndefined()
      expect(f.accounts.view().connections.find(c => c.id === id)).toMatchObject({ status: 'unverified' })
      expect(f.row(id).account).toBeUndefined()
      expect(f.row(id).quotaProject).toBeUndefined()
      expect(f.tools[id].asked).toHaveLength(1)
      expect(f.row(id).state).toBe('signed-out')
    }
  })
  it('can cancel a pending sign-in before the provider is launched', async () => {
    const f = fixture()
    await f.center.signIn('gcp')
    let finish = (_: ToolReading) => {}
    f.tools.gcp.read = () => new Promise(done => { finish = done })
    const check = f.center.check('gcp')
    const pending = f.center.signIn('gcp')
    f.center.cancel('gcp')
    f.tools.gcp.read = async () => ({ account: mail, accounts: [mail], targets: [] })
    finish({ account: mail, accounts: [mail], targets: [] })
    await Promise.all([check, pending])
    expect(f.tools.gcp.signIns).toHaveLength(1)
    expect(f.center.busy).toBe(false)
  })
  it('looks again by itself after the Firebase page was opened, and stops once Firebase is there', async () => {
    const f = fixture()
    await f.center.connect('gcp')
    vi.useFakeTimers()
    try {
      f.tools.firebase.signIn = async () => { f.tools.firebase.account = mail; f.tools.firebase.trouble = new Unreadable('firebase-off') }
      await f.center.connect('firebase', { quotaProject: 'kite-prod' })
      expect(f.row('firebase')).toMatchObject({ state: 'trouble', trouble: 'firebase-off', quotaProject: 'kite-prod' })
      const before = f.tools.firebase.asked.length
      await vi.advanceTimersByTimeAsync(60_000)
      expect(f.tools.firebase.asked).toHaveLength(before)
      await f.center.openPage('firebaseHome')
      expect(f.opened.at(-1)).toBe('https://console.firebase.google.com/')
      await vi.advanceTimersByTimeAsync(20_000)
      expect(f.tools.firebase.asked).toHaveLength(before + 1)
      f.tools.firebase.trouble = undefined
      await vi.advanceTimersByTimeAsync(20_000)
      expect(f.row('firebase').state).toBe('choose')
      await vi.advanceTimersByTimeAsync(120_000)
      expect(f.tools.firebase.asked).toHaveLength(before + 2)
      f.center.close()
    } finally { vi.useRealTimers() }
  })
  it('adds Firebase only after a yes that says it cannot be undone, and keeps the way open when Google refuses', async () => {
    const f = fixture()
    await f.center.connect('gcp')
    f.tools.firebase.signIn = async () => { f.tools.firebase.account = mail; f.tools.firebase.trouble = new Unreadable('firebase-off') }
    const fix = vi.fn(async (_: ToolContext) => { f.tools.firebase.trouble = undefined })
    Object.assign(f.tools.firebase, { fix })
    await f.center.connect('firebase', { quotaProject: 'kite-prod' })
    f.approve.mockResolvedValueOnce(false)
    await f.center.fix('firebase')
    expect(fix).not.toHaveBeenCalled()
    expect(f.approve).toHaveBeenLastCalledWith('Add Firebase to kite-prod?', expect.stringContaining('cannot be fully undone'))
    fix.mockRejectedValueOnce(new Unreadable('firebase-terms'))
    await f.center.fix('firebase')
    expect(f.row('firebase')).toMatchObject({ trouble: 'firebase-terms', quotaProject: 'kite-prod' })
    await f.center.fix('firebase')
    expect(fix).toHaveBeenLastCalledWith(expect.objectContaining({ account: mail, project: 'kite-prod' }))
    expect(f.row('firebase')).toMatchObject({ state: 'choose', account: mail })
    await expect(f.center.fix('firebase')).rejects.toThrow('nothing to repair')
  })
  it('makes a reading account only after a yes that names every change, and reads through it', async () => {
    const f = fixture()
    const reader = 'planaria-reader@kite-prod.iam.gserviceaccount.com'
    const prepare = vi.fn(async (_: ToolContext) => reader)
    Object.assign(f.tools.ga4, { prepare })
    await expect(f.center.setUpReader('kite-prod')).rejects.toThrow('Google Cloud first')
    await f.center.connect('gcp')
    await expect(f.center.setUpReader('not-listed')).rejects.toThrow('API quota')
    f.approve.mockResolvedValueOnce(false)
    await f.center.setUpReader('kite-prod')
    expect(prepare).not.toHaveBeenCalled()
    for (const text of ['iam.googleapis.com, iamcredentials.googleapis.com, analyticsadmin.googleapis.com, analyticsdata.googleapis.com', reader, mail])
      expect(f.approve.mock.lastCall![1]).toContain(text)
    prepare.mockRejectedValueOnce(new Unreadable('not-allowed'))
    await f.center.setUpReader('kite-prod')
    expect(f.row('ga4')).toMatchObject({ state: 'trouble', trouble: 'not-allowed', quotaProject: 'kite-prod' })
    f.tools.ga4.account = mail
    f.tools.ga4.targets = []
    await f.center.setUpReader('kite-prod')
    expect(prepare).toHaveBeenLastCalledWith({ account: mail, project: 'kite-prod' })
    expect(f.tools.ga4.asked.at(-1)).toEqual({ account: mail, project: 'kite-prod', serviceAccount: reader })
    expect(f.row('ga4')).toMatchObject({ state: 'no-target', serviceAccount: reader })
    expect(f.tools.ga4.signIns).toEqual([])
  })
  it('keeps a service-account read local to its confirmation and makes no default', async () => {
    const f = fixture()
    await f.center.connect('gcp')
    f.tools.ga4.account = mail
    const service = 'reader@kite-prod.iam.gserviceaccount.com'
    f.approve.mockResolvedValueOnce(false)
    await f.center.readThrough(service, 'kite-prod')
    expect(f.tools.ga4.asked).toHaveLength(0)
    expect(f.center.binding('ga4')).toBeUndefined()
    await f.center.readThrough(service, 'kite-prod')
    expect(f.center.binding('ga4')).toEqual({ account: mail, quotaProject: 'kite-prod', serviceAccount: service })
    expect(f.center.binding('gcp')?.target).toBeUndefined()
  })
})

describe('infrastructure profile · centre', () => {
  it('lists even a single project without writing a default or changing the CLI project on refresh', async () => {
    const f = fixture()
    const choose = vi.fn(async (target: Target) => target)
    Object.assign(f.tools.gcp, { chosen: choose })
    await f.center.signIn('gcp')
    await f.center.refresh(true)
    expect(f.row('gcp')).toMatchObject({ state: 'choose', inventory: { resources: [{ target: 'kite-prod' }] } })
    expect(f.make().binding('gcp')?.target).toBeUndefined()
    expect(choose).not.toHaveBeenCalled()
    f.later(inventoryLifetimeMs)
    expect(f.row('gcp').inventory).toBeUndefined()
    await expect(f.center.assign('kite', 'gcp', 'kite-prod')).rejects.toThrow('Check this service again')
    await f.center.check('gcp')
    await f.center.choose('gcp', 'kite-prod')
    expect(choose).toHaveBeenCalledOnce()
  })
  it('goes from nothing to five ready services and remembers them after a restart', async () => {
    const f = fixture()
    await f.center.refresh()
    expect(f.center.view().services.map(s => s.state)).toEqual(['signed-out', 'signed-out', 'signed-out', 'trouble', 'trouble'])
    await f.all()
    expect(f.center.view().services.map(s => s.state)).toEqual(Array(5).fill('ready'))
    expect(f.center.view().ready).toBe(5)
    expect(f.opened).toHaveLength(4)
    // The accounts page sees the same sign-ins, already verified, and GA4 is counted against the default project.
    expect(f.accounts.view().connections.map(c => [c.id, c.status])).toEqual(expect.arrayContaining([['gcp', 'verified'], ['cloudflare', 'verified'], ['github', 'verified'], ['firebase', 'verified'], ['ga4', 'verified']]))
    expect(f.accounts.view().connections.find(c => c.id === 'ga4')).toMatchObject({ account: mail, quotaProject: 'kite-prod' })
    const again = f.make()
    expect(again.view().services.map(s => [s.state, s.target?.id])).toEqual([['unchecked', 'kite-prod'], ['unchecked', cloud], ['unchecked', 'kite-club'], ['unchecked', 'kite-mobile'], ['unchecked', '4100200']])
    expect((await again.refresh()).ready).toBe(5)
  })
  it('asks for a sign-in again when one ended, and keeps the default', async () => {
    const f = fixture()
    await f.all()
    f.tools.gcp.trouble = new Unreadable('expired', { account: mail, accounts: [mail] })
    f.later(inventoryLifetimeMs)
    await f.center.refresh()
    expect(f.row('gcp')).toMatchObject({ state: 'expired', account: mail, target: { id: 'kite-prod' } })
    await f.center.signIn('gcp')
    expect(f.row('gcp').state).toBe('ready')
  })
  it('notices another account, changes nothing by itself, and lets the owner go back or move over', async () => {
    const f = fixture()
    await f.all()
    f.tools.gcp.account = other
    f.tools.gcp.accounts = [mail, other]
    f.tools.gcp.targets = [{ id: 'theo-lab', label: 'Lab' }]
    await f.center.check('gcp')
    expect(f.row('gcp')).toMatchObject({ state: 'wrong-account', account: mail, seen: other, target: { id: 'kite-prod' } })
    f.tools.gcp.targets = [{ id: 'kite-prod', label: 'Kite' }]
    await f.center.useAccount('gcp', mail)
    expect(f.approve).not.toHaveBeenCalled()
    expect(f.row('gcp').state).toBe('ready')

    await f.center.adopt('kite')
    f.approve.mockResolvedValueOnce(false)
    await f.center.useAccount('gcp', other)
    expect(f.row('gcp').account).toBe(mail)
    f.tools.gcp.targets = [{ id: 'theo-lab', label: 'Lab' }]
    await f.center.useAccount('gcp', other)
    expect(f.row('gcp')).toMatchObject({ state: 'choose', account: other })
    expect(f.row('gcp').target).toBeUndefined()
    expect(f.row('ga4').account).toBeUndefined()
    expect(f.row('firebase').account).toBeUndefined()
    // The product that was already set up stays where it is.
    expect(f.center.view().products[0].services.gcp).toEqual({ relation: 'own', target: 'kite-prod' })
    await expect(f.center.useAccount('gcp', 'stranger@example.invalid')).rejects.toThrow('from the list')
  })
  it('changes the account through a new sign-in only when the owner asked for another one', async () => {
    const f = fixture()
    await f.center.signIn('cloudflare')
    f.tools.cloudflare.next = other
    await f.center.signIn('cloudflare')
    expect(f.row('cloudflare')).toMatchObject({ state: 'wrong-account', account: mail, seen: other })
    await f.center.signIn('cloudflare', { replace: true })
    expect(f.row('cloudflare')).toMatchObject({ state: 'choose', account: other })
  })
  it('offers a choice only among what the account showed', async () => {
    const f = fixture()
    await f.center.signIn('github')
    expect(f.row('github')).toMatchObject({ state: 'choose', account: 'mina' })
    await expect(f.center.choose('github', 'someone-else')).rejects.toThrow('choose from the list')
    await f.center.choose('github', 'kite-club')
    expect(f.row('github').state).toBe('ready')
  })
  it('brings a code from another device to the tool, ends a sign-in, and never says it worked', async () => {
    const f = fixture()
    await f.center.signIn('gcp')
    const elsewhere = f.center.signIn('ga4', { elsewhere: true })
    await vi.waitFor(() => expect(f.row('ga4').signing).toMatchObject({ wantsCode: true, page: 'https://sign-in.example.invalid/' }))
    await expect(f.center.signIn('gcp')).rejects.toThrow('Wait for')
    expect(() => f.center.bring('ga4', 'two words')).toThrow('without spaces')
    f.center.bring('ga4', ' code-from-page ')
    await elsewhere
    expect(f.row('ga4').state).toBe('choose')
    expect(() => f.center.bring('ga4', 'code-from-page')).toThrow('has ended')

    f.tools.cloudflare.hold = true
    const waiting = f.center.signIn('cloudflare')
    await vi.waitFor(() => expect(f.row('cloudflare').signing).toBeTruthy())
    expect(f.center.busy).toBe(true)
    f.center.cancel('cloudflare')
    await waiting
    expect(f.center.busy).toBe(false)
    expect(f.row('cloudflare')).toMatchObject({ state: 'signed-out' })
  })
  it('gives a product the accounts once, lets it differ, and asks before a change', async () => {
    const f = fixture()
    await f.all()
    expect(f.center.offer('paper-kite').map(o => [o.id, o.target])).toEqual([['gcp', 'kite-prod'], ['cloudflare', cloud], ['github', 'kite-club/paper-kite'], ['firebase', 'kite-mobile'], ['ga4', '4100200']])
    expect(f.center.fill({ slug: 'paper-kite' } as never)).toMatchObject({ repo: 'kite-club/paper-kite', property: '4100200' })
    expect(f.center.fill({ slug: 'paper-kite', repo: 'own/repo', infrastructure: false } as never)).not.toHaveProperty('property')
    expect(f.center.view().products[0].open).toBe(5)
    await f.center.adopt('kite')
    expect(Object.values(f.center.view().products[0].services).map(s => s.relation)).toEqual(Array(5).fill('profile'))
    expect(f.resources.identities('kite')).toMatchObject({ gcp: { account: mail }, github: { account: 'mina' }, ga4: { account: mail, quotaProject: 'kite-prod' } })
    expect(f.center.hosting('kite')).toEqual({ id: cloud, name: 'Kites' })
    expect(f.center.counting('kite')).toEqual({ measurementId: 'G-KITE1234', propertyId: '4100200', label: 'Kite site' })
    expect([f.center.sees('ga4', '4100200'), f.center.sees('ga4', '999')]).toEqual([true, false])

    f.approve.mockResolvedValueOnce(false)
    await f.center.assign('kite', 'github', 'mina')
    expect(f.resources.targets('kite').github).toBe('kite-club/kite')
    await f.center.assign('kite', 'github', 'mina')
    expect(f.approve).toHaveBeenLastCalledWith('Change GitHub for Paper kite?', expect.stringContaining('kite-club/kite → mina/kite'))
    expect(f.center.view().products[0].services.github).toEqual({ relation: 'own', target: 'mina/kite' })
    await f.center.assign('kite', 'github', null)
    expect(f.center.view().products[0].services.github.relation).toBe('profile')
  })
  it('never moves a website that is already online without a question', async () => {
    const f = fixture({ hosted: () => second })
    await f.all()
    await f.center.adopt('kite')
    expect(f.center.view().products[0]).toMatchObject({ open: 0, services: { cloudflare: { relation: 'none' } } })
    f.approve.mockResolvedValueOnce(false)
    await f.center.assign('kite', 'cloudflare', null)
    expect(f.resources.targets('kite').cloudflare).toBeUndefined()
  })
  it('repairs the Analytics switches only after a yes, and only when that is the trouble', async () => {
    const f = fixture()
    const fix = vi.fn(async () => { f.tools.ga4.trouble = undefined; f.tools.ga4.account = mail; f.tools.ga4.accounts = [mail] })
    Object.assign(f.tools.ga4, { fix })
    await f.center.signIn('gcp')
    await f.center.choose('gcp', 'kite-prod')
    await expect(f.center.fix('ga4')).rejects.toThrow('nothing to repair')
    await f.center.signIn('ga4')
    f.tools.ga4.trouble = new Unreadable('api-off', { account: mail })
    await f.center.check('ga4')
    expect(f.row('ga4')).toMatchObject({ state: 'trouble', trouble: 'api-off' })
    f.approve.mockResolvedValueOnce(false)
    await f.center.fix('ga4')
    expect(fix).not.toHaveBeenCalled()
    await f.center.fix('ga4')
    expect(fix).toHaveBeenCalledWith(expect.objectContaining({ project: 'kite-prod', account: mail }))
    expect(f.row('ga4').state).toBe('choose')
  })
  it('throws an answer away when the owner changed the account meanwhile', async () => {
    const f = fixture()
    await f.center.signIn('gcp')
    let answer = (_: ToolReading) => {}
    f.tools.gcp.read = () => new Promise(done => { answer = done })
    const checking = f.center.check('gcp')
    f.accounts.keep({ id: 'gcp', via: 'native', account: other })
    answer({ account: mail, accounts: [mail], targets: [{ id: 'kite-prod', label: 'Kite' }] })
    await checking
    expect(f.row('gcp').account).toBe(other)
  })
  it('keeps only public names on disk, and survives a damaged file', async () => {
    const f = fixture()
    await f.all()
    const file = join(f.root, 'infrastructure.json')
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')).services.ga4)).toEqual(['account', 'target'])
    writeFileSync(file, '{ damaged')
    expect(f.row('gcp')).toMatchObject({ account: mail, state: 'choose' })
    await f.center.check('gcp')
    expect(f.row('gcp').state).toBe('choose')
    expect(f.row('gcp').target).toBeUndefined()
  })
  it('reads Analytics through a service account when the owner enters one', async () => {
    const f = fixture()
    await f.all()
    await expect(f.center.readThrough('not an email')).rejects.toThrow()
    await f.center.readThrough('reader@kite-prod.iam.gserviceaccount.com')
    expect(f.tools.ga4.asked.at(-1)).toEqual({ account: mail, project: 'kite-prod', serviceAccount: 'reader@kite-prod.iam.gserviceaccount.com' })
    await f.center.readThrough(null)
    expect(f.tools.ga4.asked.at(-1)!.serviceAccount).toBeUndefined()
  })
})

// ── The adapters with the answers of the real tools ──────────────────────────────────────────────────────────
function programs(names: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'infra-tools-'))
  for (const name of names) { const file = join(dir, name + (process.platform === 'win32' ? '.exe' : '')); writeFileSync(file, ''); chmodSync(file, 0o755) }
  return { HOME: dir, PATH: dir, CLOUDSDK_CONFIG: dir }
}
const script = (answers: (args: string) => { code?: number; output?: string } | Error) => {
  const calls: { args: string; env: NodeJS.ProcessEnv }[] = []
  const run: RunCommand = async (_, args, options) => {
    calls.push({ args: args.join(' '), env: options.env })
    const found = answers(args.join(' '))
    if (found instanceof Error) throw found
    options.onOutput?.(found.output ?? '')
    return { code: found.code ?? 0, output: found.output ?? '' }
  }
  return { run, calls }
}
const trouble = (work: Promise<unknown>) => work.then(() => 'none', error => (error as Unreadable).trouble)
const signIn = (over = {}) => ({ elsewhere: false, signal: new AbortController().signal, show: vi.fn(), answer: new Promise<string>(() => {}), ...over })

describe('infrastructure profile · tools', () => {
  it('reads GitHub accounts and owners, and names each failure', async () => {
    const env = { ...programs(['gh']), GH_TOKEN: 'inherited' }
    const status = 'github.com\n  ✓ Logged in to github.com account Mina (keyring)\n  - Active account: true\n  ✓ Logged in to github.com account theo-k (keyring)\n'
    const { run, calls } = script(args => args.startsWith('auth status') ? { output: status } : args.startsWith('api user --jq') ? { output: 'Mina\n' } : args.startsWith('api user/orgs') ? { output: 'kite-club\n' } : {})
    const list = async () => ({ resources: [{ target: 'kite-club/kite', label: 'kite' }], truncated: false })
    const answer = await githubTool({ env, run }, list).read({})
    expect(answer).toMatchObject({ account: 'mina', accounts: ['mina', 'theo-k'], targets: [{ id: 'mina' }, { id: 'kite-club' }] })
    expect(calls.every(call => call.env.GH_TOKEN === undefined)).toBe(true)
    expect(await trouble(githubTool({ env: programs([]), run }).read({}))).toBe('tool')
    expect(await trouble(githubTool({ env, run: script(() => ({ code: 1, output: 'You are not logged into any GitHub hosts. To log in, run: gh auth login' })).run }).read({}))).toBe('signed-out')
    const gone = script(args => args.startsWith('auth status') ? { code: 1, output: 'X Failed to log in to github.com account Mina (keyring)\n' } : { code: 1, output: 'gh: Bad credentials (HTTP 401)' })
    expect(await trouble(githubTool({ env, run: gone.run }).read({}))).toBe('expired')
    const cut = script(args => args.startsWith('auth status') ? { output: status } : { code: 1, output: 'error connecting to api.github.com' })
    expect(await trouble(githubTool({ env, run: cut.run }).read({}))).toBe('offline')
  })
  it.each(['First copy your one-time code: AB12-CD34', 'One-time code (AB12-CD34) copied to clipboard'])('shows GitHub’s one-time code with GitHub’s own page: %s', async line => {
    const { run, calls } = script(() => ({ output: '! ' + line + '\nOpen this URL to continue in your web browser: https://github.com/login/device\n' }))
    const options = signIn()
    await githubTool({ env: programs(['gh']), run }).signIn(options, {})
    expect(options.show).toHaveBeenCalledWith({ page: 'https://github.com/login/device', code: 'AB12-CD34' })
    expect(calls[0].args).not.toContain('workflow')
    await githubTool({ env: programs(['gh']), run }).signIn({ ...options, workflows: true }, {})
    expect(calls[1].args).toContain('--scopes workflow --web')
  })
  it('preserves an advanced Google identity and skips project discovery on an unintended account', async () => {
    const env = programs(['gcloud'])
    const { run } = script(() => ({ output: mail + '\tACTIVE\n' }))
    const list = vi.fn(async () => ({ resources: [], truncated: false }))
    const serviceAccount = 'reader@kite-prod.iam.gserviceaccount.com'
    const tool = googleCloudTool({ env, run }, list)
    expect(await tool.read({ account: other, serviceAccount })).toMatchObject({ account: mail, targets: [] })
    expect(list).not.toHaveBeenCalled()
    await tool.read({ account: mail, serviceAccount, project: 'kite-prod' })
    expect(list).toHaveBeenCalledWith(env, 'gcp', { account: mail, serviceAccount, quotaProject: 'kite-prod' })
  })
  it('checks the Google identity before listing Firebase and filters out view-only projects from defaults', async () => {
    const env = programs(['gcloud'])
    const { run } = script(() => ({ output: mail + '\tACTIVE\n' }))
    const inventory = { resources: [{ target: '7old', label: 'Legacy', readOnly: true as const }, { target: 'kite-prod', label: 'Kite' }], truncated: false }
    const list = vi.fn(async () => inventory)
    const tool = firebaseTool({ env, run }, list)
    expect(await trouble(tool.read({ account: other }))).toBe('needs-google')
    expect(list).not.toHaveBeenCalled()
    await tool.signIn(signIn(), { account: mail })
    expect(await tool.read({ account: mail, project: 'kite-prod' })).toMatchObject({ inventory, targets: [{ id: 'kite-prod' }] })
    expect(list).toHaveBeenCalledWith(env, 'firebase', expect.objectContaining({ account: mail, quotaProject: 'kite-prod' }))
  })
  it('asks for a project before listing Firebase, and says when Firebase is not in it', async () => {
    const env = programs(['gcloud'])
    const { run } = script(() => ({ output: mail + '\tACTIVE\n' }))
    const list = vi.fn(async () => { throw new ReleaseError(firebaseOff) })
    expect(await trouble(firebaseTool({ env, run }, list).read({ account: mail }))).toBe('needs-project')
    expect(list).not.toHaveBeenCalled()
    expect(await trouble(firebaseTool({ env, run }, list).read({ account: mail, project: 'kite-prod' }))).toBe('firebase-off')
  })
  it('switches the Firebase interface on before adding Firebase, and names a refusal', async () => {
    const env = programs(['gcloud'])
    const { run, calls } = script(() => ({}))
    const add = vi.fn(async () => {})
    await firebaseTool({ env, run }, undefined, add).fix!({ account: mail, project: 'kite-prod' })
    expect(calls.map(call => call.args)).toEqual([expect.stringMatching(/services enable firebase.googleapis.com --project=kite-prod --account=mina@/)])
    expect(add).toHaveBeenCalledWith(env, 'kite-prod', { account: mail })
    add.mockRejectedValueOnce(new ReleaseError(firebaseRefused))
    expect(await trouble(firebaseTool({ env, run }, undefined, add).fix!({ account: mail, project: 'kite-prod' }))).toBe('firebase-terms')
  })
  it('makes the reading account without a role or key, waits for Google, and repeats without a second one', async () => {
    const env = programs(['gcloud'])
    let there = false, tries = 0
    const { run, calls } = script(args => {
      if (args.includes('describe')) return { code: there ? 0 : 1, output: there ? 'email' : 'NOT_FOUND' }
      if (args.includes('service-accounts create')) there = true
      return args.includes('add-iam-policy-binding') && !tries++ ? { code: 1, output: 'does not exist' } : {}
    })
    const pause = vi.fn(async () => {})
    let refused = 2
    const list = vi.fn(async () => { if (refused-- > 0) throw new ReleaseError('Check the IAM Credentials API and Service Account Token Creator permission.'); return { resources: [], truncated: false } })
    const reader = 'planaria-reader@kite-prod.iam.gserviceaccount.com'
    const tool = analyticsTool({ env, run }, list, async () => undefined, pause)
    expect(await tool.prepare!({ account: mail, project: 'kite-prod' })).toBe(reader)
    expect(pause).toHaveBeenCalledTimes(3)
    expect(list).toHaveBeenLastCalledWith(env, 'ga4', { account: mail, quotaProject: 'kite-prod', serviceAccount: reader })
    const lines = calls.map(call => call.args)
    expect(lines[0]).toContain('services enable iam.googleapis.com iamcredentials.googleapis.com analyticsadmin.googleapis.com analyticsdata.googleapis.com')
    expect(lines.some(line => /projects add-iam-policy-binding|keys create/.test(line))).toBe(false)
    expect(lines.every(line => line.includes('--project=kite-prod --account=' + mail))).toBe(true)
    await tool.prepare!({ account: mail, project: 'kite-prod' })
    expect(calls.filter(call => call.args.includes('service-accounts create'))).toHaveLength(1)
    const refusedBy = script(args => args.includes('services enable') ? { code: 1, output: 'PERMISSION_DENIED' } : {})
    expect(await trouble(analyticsTool({ env, run: refusedBy.run }, list, async () => undefined, pause).prepare!({ account: mail, project: 'kite-prod' }))).toBe('not-allowed')
    expect(refusedBy.calls).toHaveLength(1)
  })
  it('reads the active Google account, and opens only Google’s own page', async () => {
    const env = programs(['gcloud'])
    const list = mail + ' ACTIVE\n' + other + '\nrobot@kite-prod.iam.gserviceaccount.com\n'
    const discover = vi.fn(async () => ({ resources: [{ target: 'kite-prod', label: '' }], truncated: false }))
    const { run, calls } = script(args => args.includes('auth list') ? { output: list } : { output: 'Your browser has been opened to visit:\n\n    https://accounts.google.com/o/oauth2/auth?response_type=code&state=s\n\n' })
    const tool = googleCloudTool({ env, run }, discover)
    expect(await tool.read({})).toMatchObject({ account: mail, accounts: [mail, other], targets: [{ id: 'kite-prod', label: 'kite-prod' }] })
    const options = signIn()
    await tool.signIn(options, {})
    if (process.platform !== 'win32') expect(options.show).toHaveBeenCalledWith({ page: 'https://accounts.google.com/o/oauth2/auth?response_type=code&state=s' })
    const there = signIn({ elsewhere: true, answer: Promise.resolve('x') })
    await tool.signIn(there, {})
    expect(there.show).toHaveBeenCalledWith(expect.objectContaining({ wantsCode: true }))
    expect(calls.at(-1)!.args).toContain('--no-launch-browser')
    expect(await trouble(googleCloudTool({ env, run: script(() => ({ output: '' })).run }).read({}))).toBe('signed-out')
    expect(await trouble(googleCloudTool({ env, run }, async () => { throw new ReleaseError('Google authorization expired. Reauthorize this profile.') }).read({}))).toBe('expired')
    expect(await trouble(googleCloudTool({ env, run: script(() => ({ code: 1, output: 'access_denied' })).run }).signIn(signIn(), {}))).toBe('cancelled')
    expect(await trouble(googleCloudTool({ env, run: script(() => new Error('Timed out: gcloud')).run }).signIn(signIn(), {}))).toBe('timeout')
  })
  it('needs the Google row before Analytics, and never replaces a key that belongs to Launchkit', async () => {
    const env = programs(['gcloud'])
    const { run, calls } = script(args => args.includes('auth list') ? { output: mail + ' ACTIVE\n' } : {})
    const context = { account: mail, project: 'kite-prod' }
    const tool = analyticsTool({ env, run }, async () => ({ resources: [{ target: '4100200', label: 'Kite site' }], truncated: false }), async () => 'G-KITE1234')
    expect(await trouble(tool.read({}))).toBe('needs-google')
    expect(await trouble(tool.read({ account: mail }))).toBe('needs-project')
    expect(await trouble(tool.read(context))).toBe('signed-out')
    const file = join(env.CLOUDSDK_CONFIG, 'application_default_credentials.json')
    writeFileSync(file, '{"type":"authorized_user"}')
    expect((await tool.read(context)).targets).toEqual([{ id: '4100200', label: 'Kite site' }])
    expect(await tool.chosen!({ id: '4100200', label: 'Kite site' }, context)).toHaveProperty('measurementId', 'G-KITE1234')
    const failing = (text: string) => trouble(analyticsTool({ env, run }, async () => { throw new ReleaseError(text) }).read(context))
    expect(await failing(analyticsOff)).toBe('api-off')
    expect(await failing('Could not verify the bound Google email. Reauthorize this profile.')).toBe('other-user')
    writeFileSync(file, '{"type":"impersonated_service_account"}')
    expect(await trouble(tool.read(context))).toBe('launchkit')
    calls.length = 0
    expect(await trouble(tool.signIn(signIn(), context))).toBe('launchkit')
    expect(calls).toEqual([])
    expect((await tool.read({ ...context, serviceAccount: 'reader@kite-prod.iam.gserviceaccount.com' })).account).toBe(mail)
    await tool.fix!(context)
    expect(calls.at(-1)!.args).toMatch(/services enable analyticsadmin.googleapis.com analyticsdata.googleapis.com --project=kite-prod --account=mina@/)
  })
  it.skipIf(process.platform === 'win32')('ends a given-up sign-in for good, also when the program does not listen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stubborn-'))
    const file = join(dir, 'stubborn')
    writeFileSync(file, '#!/bin/sh\ntrap "" TERM\necho $$\nwhile :; do sleep 0.1; done\n')
    chmodSync(file, 0o755)
    const stop = new AbortController()
    let pid = 0
    const work = runCommand(file, [], { cwd: dir, env: process.env, signal: stop.signal, onOutput: text => { pid = Number(text); stop.abort() } })
    await expect(work).rejects.toThrow()
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 4000 })
  })
  it('types the owner’s code into the program that asked for it', async () => {
    const result = await runCommand(process.execPath, ['-e', 'process.stdin.once("data", d => { console.log("got " + String(d).trim()); process.exit() })'], { cwd: tmpdir(), env: process.env, answer: Promise.resolve('4/code') })
    expect(result).toEqual({ code: 0, output: 'got 4/code\n' })
  })
  it('asks Cloudflare only for inventory on both devices, keeping Pages authorization in the publish guide', async () => {
    const accounts = [{ id: cloud, name: 'Kites' }]
    const permissions = ['account:read', 'user:read']
    const { run, calls } = script(args => args.includes('whoami') ? { output: JSON.stringify({
      loggedIn: true, email: mail, accounts, tokenPermissions: permissions
    }) } : {})
    const cf = new Cloudflare({ tool: '/test', cwd: '/test', node: 'node', env: {}, log() {}, run })
    const tool = cloudflareTool({ ready: () => true, install: async () => {}, client: () => cf })
    await tool.signIn(signIn(), {})
    await tool.signIn(signIn({ elsewhere: true }), {})
    for (const command of calls.slice(0, 2)) expect(command.args).toMatch(/--scopes account:read user:read$/)
    expect((await tool.read({})).inventory?.resources).toEqual([{ target: cloud, label: 'Kites' }])
    expect(await cf.accounts()).toBeUndefined()
    await cf.signIn(async () => {})
    expect(calls.at(-1)?.args).toMatch(/--scopes account:read user:read pages:write$/)
    permissions.push('pages:write')
    expect(await cf.accounts()).toEqual(accounts)
  })
  it('gets Cloudflare’s tool only when the owner signs in', async () => {
    let ready = false
    let signed = false
    const install = vi.fn(async () => { ready = true })
    const tool = cloudflareTool({ ready: () => ready, install, client: () => ({
      whoami: async () => signed ? { email: mail, accounts: [{ id: cloud, name: 'Kites' }] } : undefined,
      signIn: async open => { await open('https://dash.cloudflare.com/oauth2/auth?x=1'); signed = true; return true }, signInElsewhere: async () => false
    }) })
    expect(await trouble(tool.read({}))).toBe('signed-out')
    expect(install).not.toHaveBeenCalled()
    await tool.signIn(signIn(), {})
    expect(install).toHaveBeenCalledOnce()
    expect(await tool.read({})).toMatchObject({ account: mail, targets: [{ id: cloud, label: 'Kites' }] })
    expect(await trouble(tool.signIn(signIn({ elsewhere: true }), {}))).toBe('timeout')
  })
  it('looks where the official installers put their programs', () => {
    expect(toolFolders('C:\\Users\\mina', { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\mina\\AppData\\Local' }, 'win32')).toEqual(expect.arrayContaining([
      'C:\\Program Files\\GitHub CLI', 'C:\\Users\\mina\\AppData\\Local\\Google\\Cloud SDK\\google-cloud-sdk\\bin']))
    expect(toolFolders('/home/mina', {}, 'linux')).toContain(join('/home/mina', 'google-cloud-sdk', 'bin'))
    const sdk = mkdtempSync(join(tmpdir(), 'sdk-'))
    for (const dir of ['bin', 'lib', 'platform/bundledpython']) mkdirSync(join(sdk, dir), { recursive: true })
    for (const file of ['bin/gcloud.cmd', 'lib/gcloud.py', 'platform/bundledpython/python.exe']) writeFileSync(join(sdk, file), '')
    // Windows starts Google's own Python directly, because a .cmd file would need a shell.
    expect(gcloudCommand({ PATH: join(sdk, 'bin') }, true)).toEqual({ file: join(sdk, 'platform', 'bundledpython', 'python.exe'), args: [join(sdk, 'lib', 'gcloud.py')] })
    expect(existsSync(join(sdk, 'bin', 'gcloud.cmd'))).toBe(true)
  })
})

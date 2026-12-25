import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { guides, isSignIn, onPage, progress, stepOf, verdict, type Control, type GuideId, type StepId } from '../src/main/domain/guided'
import { translate } from '../src/main/domain/language'
import { guidedMessages } from '../src/main/domain/locales/guided'
import type { ServiceId, ServiceView } from '../src/main/domain/infrastructure'
import type { SessionInfo } from '../src/main/domain/model'
import type { Organization } from '../src/main/domain/release'
import { GuideCenter, type GuideHost } from '../src/main/guided/center'
import { ChromeWindow, setupLane, type ChromeDeps } from '../src/main/browser/chrome-window'
import { helperPrompt, helperTools, startHelper } from '../src/main/guided/helper'
import { withValue } from '../src/main/guided/launch-file'
import type { Act, SetupPage } from '../src/main/guided/page'
import { GitHubSetup, GoogleSetup, guideProduct, GuideStop } from '../src/main/guided/tools'
import { Unreadable } from '../src/main/integrations/infrastructure-tools'
import { StepCard, HelperPanel } from '../src/renderer/src/Guided'
import { LanguageContext } from '../src/renderer/src/i18n'
import { Cloud } from './helpers/cloud'

const folder = () => mkdtempSync(join(tmpdir(), 'planaria-guided-'))
const analytics = stepOf('google', 'analytics')!.page!
const billing = stepOf('google', 'billing')!.page!
const button = (name: string, more: Partial<Control> = {}): Control => ({ role: 'button', name, ...more })
const robot = 'planaria-setup@fictional-records.iam.gserviceaccount.com'

describe('guided setup · what the agent may do', () => {
  it('moves around freely, asks before the page would keep something, and never binds or pays', () => {
    expect(verdict(analytics, 'click', { role: 'link', name: 'Reports', href: 'https://analytics.google.com/analytics/web/#/reports' })).toBe('go')
    expect(verdict(analytics, 'click', { role: 'link', name: 'Help', href: 'https://elsewhere.example/help' })).toBe('yours')
    for (const name of ['Admin', '管理', 'Account access management']) expect(verdict(analytics, 'click', button(name)), name).toBe('go')
    expect(verdict(analytics, 'click', button('Menu', { opens: true }))).toBe('go')
    for (const name of ['Add', 'Save', '保存', 'Irgendwas']) expect(verdict(analytics, 'click', button(name)), name).toBe('ask')
    for (const name of ['Agree and continue', 'Accept', '同意并继续', 'Start my free trial', 'Upgrade', '付款', 'Create account']) expect(verdict(analytics, 'click', button(name)), name).toBe('yours')
    for (const name of ['Delete property', 'Remove user', '删除', 'Close account']) expect(verdict(analytics, 'click', button(name)), name).toBe('never')
    // On a page with terms or a card, every button is the person's, whatever its name says in whatever language.
    for (const name of ['Continue', 'Weiter', '次へ', '']) expect(verdict(billing, 'click', button(name)), name).toBe('yours')
  })
  it('fills in only what Planaria gave it, and never a secret', () => {
    const box = (name: string, type?: string): Control => ({ role: 'textbox', name, type })
    expect(verdict(analytics, 'fill', box('Email addresses'), robot, [robot])).toBe('go')
    expect(verdict(analytics, 'fill', box('Email addresses'), 'thief@example.invalid', [robot])).toBe('never')
    expect(verdict(analytics, 'fill', box('Email'), robot)).toBe('never')
    expect(verdict(analytics, 'fill', box('Password'), robot, [robot])).toBe('never')
    expect(verdict(analytics, 'fill', box('Anything', 'password'), robot, [robot])).toBe('never')
    expect(verdict(billing, 'fill', box('Name'), robot, [robot])).toBe('yours')
  })
  it('knows sign-in pages and the pages of a step', () => {
    for (const url of ['https://accounts.google.com/v3/signin/identifier?x=1', 'https://github.com/login', 'https://github.com/login/device', 'https://github.com/sessions/two-factor']) expect(isSignIn(url), url).toBe(true)
    for (const url of ['https://github.com/loginova/kite', 'https://console.cloud.google.com/billing', 'nonsense']) expect(isSignIn(url), url).toBe(false)
    expect(onPage('https://console.cloud.google.com/billing/create?x=1', billing)).toBe(true)
    for (const url of ['http://console.cloud.google.com/', 'https://console.cloud.google.com.example/', 'https://user@console.cloud.google.com/', 'https://console.cloud.google.com:444/', 'javascript:1']) expect(onPage(url, billing), url).toBe(false)
  })
  it('leaves sign-up to a person and names nobody’s real accounts', () => {
    expect(stepOf('github', 'account')!.page!.alone).toBe(true)
    for (const { steps } of Object.values(guides)) for (const { page } of steps) if (page) { expect(onPage(page.url, page), page.url).toBe(true) }
  })
})

describe('guided setup · steps', () => {
  it('opens the first step that is neither there nor left out', () => {
    const steps = guides.google.steps
    const at = (settled: StepId[], skipped: StepId[] = []) => [...progress(steps, new Set(settled), new Set(skipped))].find(([, s]) => s === 'now')?.[0]
    expect(at([])).toBe('signin')
    expect(at(['signin', 'terms'], ['billing'])).toBe('projects')
    expect(at(steps.map(s => s.id))).toBeUndefined()
  })
  it('has both kinds of Chinese for everything it says', () => {
    const keys = new Set<string>()
    for (const { title, text, steps } of Object.values(guides)) { keys.add(title); keys.add(text); for (const s of steps) for (const key of [s.title, s.text, s.optional?.label, s.optional?.without, s.told?.label, ...s.page?.byHand ?? []]) if (key) keys.add(key) }
    const read = (file: string) => readFileSync(file, 'utf8')
    for (const [, key] of read('src/renderer/src/Guided.tsx').matchAll(/(?:\bt\(|[?:] )'([A-Z{][^'\n]*[ a-z.!?}…:])'/g)) if (!/^(?:Claude Code|Codex|Install it)/.test(key)) keys.add(key)
    for (const [, key] of read('src/main/guided/tools.ts').matchAll(/(?:GuideStop\(|stop\(\w+, |text: |change\([^'\n]*|denied = |tell\(|label: |patient\([^\n]*, )'([A-Z{][^'\n]*[a-z.!?}])'/g)) keys.add(key)
    for (const [, key] of read('src/main/guided/center.ts').matchAll(/(?:GuideStop\(|new Error\(|working = |tell\(|\btext: |[?:] )'([A-Z{][^'\n]*\.)'/g)) if (!/Stop here|[Cc]all |Look|show_person|Opened|Shown|Not allowed in/.test(key)) keys.add(key)
    expect(keys.size).toBeGreaterThan(130)
    expect([...keys].filter(key => !Object.hasOwn(guidedMessages, key))).toEqual([])
    for (const [key, texts] of Object.entries(guidedMessages)) for (const text of texts)
      expect([...text.matchAll(/\{\w+\}/g)].map(String).sort(), key).toEqual([...key.matchAll(/\{\w+\}/g)].map(String).sort())
  })
})

describe('guided setup · launch.yaml', () => {
  const path = ['google', 'gcp_project']
  it('adds one line and keeps everything else', () => {
    const text = '# ours\nversion: "1"\ngoogle:\n  # never create\n  create_project: false\n\nanalytics:\n  events: {}\n'
    expect(withValue(text, path, 'fictional-app')).toBe('# ours\nversion: "1"\ngoogle:\n  # never create\n  create_project: false\n  gcp_project: "fictional-app"\n\nanalytics:\n  events: {}\n')
    expect(withValue('version: 1\n', path, 'fictional-app')).toBe('version: 1\ngoogle:\n  gcp_project: "fictional-app"\n')
    expect(withValue('surfaces:\n  web: {}\nx: 1\n', ['surfaces', 'web', 'repo'], 'kite/app')).toBe('surfaces:\n  web:\n    repo: "kite/app"\nx: 1\n')
    expect(withValue('google:\n    gcp_project: TODO(name)\n    a: 1\n', path, 'fictional-app')).toBe('google:\n    gcp_project: "fictional-app"\n    a: 1\n')
    expect(withValue('a: 1\r\ngoogle:\r\n  b: 2\r\n', path, 'fictional-app')).toBe('a: 1\r\ngoogle:\r\n  b: 2\r\n  gcp_project: "fictional-app"\r\n')
  })
  it('changes nothing it is not sure about', () => {
    const same = 'google:\n  gcp_project: fictional-app\n'
    expect(withValue(same, path, 'fictional-app')).toBe(same)
    expect(withValue('google:\n  gcp_project: other-app\n', path, 'fictional-app')).toBeUndefined()
    expect(withValue('google: { create_project: false }\n', path, 'fictional-app')).toBeUndefined()
    expect(withValue('- a list\n', path, 'fictional-app')).toBeUndefined()
  })
})

// ── The centre with a stand-in Google, GitHub, Chrome and agent ──────────────────────────────────────────────
class FakePage {
  at = 'https://console.cloud.google.com/billing/create'
  shown: string[] = []; done: Act[] = []; verdict = 'go'
  async open(url?: string) { if (url) this.at = url }
  async address() { return this.at }
  async look() { return isSignIn(this.at) ? { address: this.at, title: '', text: [], controls: [], signIn: true } : { address: this.at, title: 'Billing', text: ['# Billing'], controls: [{ ref: 'c1', role: 'button', name: 'Add' }] } }
  async judge() { return { verdict: this.verdict, control: { role: 'button', name: 'Add' }, host: 'analytics.google.com' } }
  async perform(act: Act) { this.done.push(act) }
  async show(text: string) { this.shown.push(text) }
  close() {}
}
function world({ product = true, billing = true }: { product?: boolean; billing?: boolean } = {}) {
  const root = folder()
  const bin = join(root, 'bin'), config = join(root, 'gcloud'), home = join(root, 'home'), code = join(root, 'code')
  for (const dir of [bin, config, home, code]) mkdirSync(dir)
  for (const name of ['gh', 'gcloud']) for (const end of process.platform === 'win32' ? ['.exe'] : ['']) { writeFileSync(join(bin, name + end), ''); chmodSync(join(bin, name + end), 0o755) }
  writeFileSync(join(code, 'launch.yaml'), 'version: 1\nproduct:\n  slug: kite\n  name: Kite\nsurfaces:\n  web: {}\ngoogle:\n  create_project: false\n')
  const env = { PATH: bin, HOME: home, CLOUDSDK_CONFIG: config, GH_CONFIG_DIR: join(root, 'gh') }
  const cloud = new Cloud()
  if (!billing) cloud.billing = undefined
  const signed: Partial<Record<ServiceId, boolean>> = {}
  const target: Partial<Record<ServiceId, string>> = {}
  let reader: string | undefined, orgs = ['mina-kite'], joined: string[] = [], inAnalytics = false
  const row = (id: ServiceId): ServiceView => {
    const targets = id === 'gcp' ? [...cloud.projects.keys()] : id === 'github' ? orgs : inAnalytics ? ['4100200'] : []
    const on = !!signed[id] || (id === 'ga4' && !!reader)
    const chosen = target[id] ? { id: target[id]!, label: target[id]! } : undefined
    return { id, state: !on ? 'signed-out' : !targets.length ? 'no-target' : chosen ? 'ready' : 'choose', account: on ? id === 'github' ? cloud.login : cloud.account : undefined,
      accounts: on ? ['x'] : [], targets: on ? targets.map(v => ({ id: v, label: v })) : [], target: chosen, serviceAccount: id === 'ga4' ? reader : undefined }
  }
  let org: Organization = {}
  const opened: string[] = []
  const gitCalls: string[] = []
  let origin = ''
  const sessions = new Map<string, SessionInfo>()
  const page = new FakePage()
  let started: { prompt: string; options: Parameters<GuideHost['start']>[2] } | undefined
  const view = () => ({ services: (['gcp', 'cloudflare', 'github', 'ga4'] as const).map(row), ready: 0, products: [] })
  const products = [guideProduct({ id: 'kite', name: 'Kite', repoPath: code }, [])]
  const infrastructure = {
    view, check: vi.fn(async () => { orgs = [...orgs, ...joined]; joined = []; return view() }), cancel: vi.fn(() => view()),
    signIn: vi.fn(async (id: unknown, o: { open?(url: string): Promise<void> } = {}) => { await o.open?.('https://accounts.google.com/o/oauth2/auth?x=1'); signed[id as ServiceId] = true; return view() }),
    choose: vi.fn(async (id: unknown, value: unknown) => { target[id as ServiceId] = value as string; return view() }),
    readThrough: vi.fn(async (value: unknown) => { reader = value as string; return view() }), adopt: vi.fn(async () => view())
  }
  const google = new GoogleSetup({ env, run: cloud.run, pause: async () => {} })
  google.permit = vi.fn(async (who: string, o) => {
    o.show({ page: 'https://accounts.google.com/o/oauth2/auth?robot' })
    writeFileSync(join(config, 'application_default_credentials.json'), JSON.stringify({ type: 'impersonated_service_account', source_credentials: { type: 'authorized_user' }, service_account_impersonation_url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + who + ':generateAccessToken' }))
  })
  const host: GuideHost = {
    language: () => 'zh-CN', infrastructure, google, changed: vi.fn(), busy: () => false, pause: async () => {},
    github: new GitHubSetup({ env, run: cloud.run }, async args => { gitCalls.push(args.join(' ')); if (args[1] === 'add') origin = args[3]; if (args[1] === 'get-url' && !origin) throw new Error('none'); return origin }),
    chrome: { yours: vi.fn(async url => { opened.push(url) }), operated: vi.fn(async () => ({ webSocketDebuggerUrl: 'ws://stand-in' })), endOperated: vi.fn(async () => {}) },
    organization: () => org, configure: value => { org = value }, products: () => product ? products : [],
    start: (agent, prompt, options) => { started = { prompt, options }; sessions.set('s1', { id: 's1', workspaceId: 'profile', agent, mode: 'terminal', status: 'running', startedAt: '' }); return 's1' },
    session: id => sessions.get(id), stop: vi.fn(id => { sessions.get(id)!.endedAt = 'now'; started?.options.onEnd?.() }), page: () => page as unknown as SetupPage
  }
  const center = new GuideCenter(root, host)
  const now = (id: GuideId) => center.view(id).now!
  /** The agent's own calls, over the real local server. */
  const call = async (name: string, args: Record<string, string> = {}) => {
    const { url } = JSON.parse(started!.options.flags![1]).mcpServers.planaria_setup
    const answer = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + started!.options.env!.PLANARIA_SETUP_KEY }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })
    const { result, error } = await answer.json() as { result?: { content: { text: string }[]; isError?: boolean }; error?: { message: string } }
    return error ? { text: error.message, isError: true } : { text: result!.content[0].text, isError: !!result!.isError }
  }
  return { root, code, cloud, center, host, now, call, opened, page, signed, target, infrastructure, gitCalls, sessions, join: (name: string) => { joined.push(name) }, letIn: () => { inAnalytics = true }, org: () => org, started: () => started }
}
const confirm = async (w: ReturnType<typeof world>, id: GuideId) => { const now = w.now(id); await w.center.confirm(id, now.id, now.change!.key) }

describe('guided setup · Google Cloud from nothing', () => {
  it('goes from an empty account to a service account that really reads both projects', async () => {
    const w = world()
    await w.center.start('google', 'kite')
    expect(w.now('google').id).toBe('signin')
    await w.center.signIn('google', 'signin')
    expect(w.opened[0]).toMatch(/^https:\/\/accounts\.google\.com\//)
    expect(w.host.chrome.operated).not.toHaveBeenCalled()
    // No project yet, so nobody can tell whether the terms are accepted. The person says so, and Google proves it next.
    expect(w.now('google').id).toBe('terms')
    await w.center.done('google', 'terms')
    // A card is already there, so that step is done without a question.
    const projects = w.now('google')
    expect(projects.id).toBe('projects')
    expect(projects.change!.lines.map(l => l.kind)).toEqual(['create', 'create', 'grant'])
    expect(w.cloud.changes).toEqual([])
    await confirm(w, 'google')
    expect(w.cloud.changes).toHaveLength(3)
    const [ops, product] = [...w.cloud.projects.keys()]
    expect(w.org().ops).toBe(ops)
    expect(w.target.gcp).toBe(product)
    expect(w.cloud.projects.get(ops)!.billed).toBe(true)
    expect(w.cloud.projects.get(product)!.billed).toBe(false)

    expect(w.now('google').id).toBe('robot')
    expect(w.now('google').change!.lines.some(l => l.text.includes('becomes an owner') && l.params!.product === product)).toBe(true)
    await confirm(w, 'google')
    const made = 'planaria-setup@' + ops + '.iam.gserviceaccount.com'
    expect(w.org().agent).toBe(made)
    expect([...w.cloud.robots.get(made)!]).toEqual(['user:' + w.cloud.account + ' roles/iam.serviceAccountTokenCreator'])
    expect([...w.cloud.projects.get(ops)!.roles]).toEqual([made + ' roles/storage.admin', made + ' roles/serviceusage.serviceUsageConsumer'])

    expect(w.now('google').id).toBe('permit')
    await w.center.signIn('google', 'permit')
    expect(w.now('google').id).toBe('analytics')
    expect(w.now('google').names.robot).toBe(made)
    await w.center.leaveOut('google', 'analytics')
    // verify ran by itself, then the product's file is the last thing.
    expect(w.now('google')).toMatchObject({ id: 'product', change: { lines: [{ kind: 'write', params: { value: product } }] } })
    await confirm(w, 'google')
    expect(w.center.view('google')).toMatchObject({ finished: true, product: 'Kite' })
    expect(readFileSync(join(w.code, 'launch.yaml'), 'utf8')).toContain('  gcp_project: "' + product + '"')

    // Another look finds everything where it is and changes nothing.
    const before = w.cloud.changes.length
    await w.center.start('google', 'kite')
    expect(w.center.view('google').finished).toBe(true)
    expect(w.cloud.changes).toHaveLength(before)
    // The one that was left out can be taken up again.
    await w.center.resume('google', 'analytics')
    expect(w.now('google').id).toBe('analytics')
  })
  it('makes only the change that was on the screen', async () => {
    const w = world({ product: false })
    w.signed.gcp = true
    await w.center.start('google')
    await w.center.done('google', 'terms')
    const { change } = w.now('google')
    await expect(w.center.confirm('google', 'projects', 'something else')).rejects.toThrow('This list has changed')
    w.cloud.billing = { id: '01FFFF-234567-89EF01', name: 'Another card' }
    await w.center.confirm('google', 'projects', change!.key)
    expect(w.cloud.changes).toEqual([])
    expect(w.now('google').trouble!.text).toBe('Something changed meanwhile. Read the list again.')
    expect(w.now('google').change!.lines.at(-1)!.params!.billing).toBe('Another card · 01FFFF-234567-89EF01')
  })
  it('goes back to the terms when Google says that they are missing', async () => {
    const w = world({ product: false })
    w.signed.gcp = true; w.cloud.terms = false
    await w.center.start('google')
    await w.center.done('google', 'terms')
    await confirm(w, 'google')
    expect(w.now('google')).toMatchObject({ id: 'terms', trouble: { text: 'Google wants its terms accepted first.' } })
    w.cloud.terms = true
    await w.center.done('google', 'terms')
    await confirm(w, 'google')
    expect(w.now('google').id).toBe('robot')
  })
  it('uses projects that exist, asks for two different ones, and lets the card wait', async () => {
    const w = world({ product: false, billing: false })
    w.signed.gcp = true
    w.cloud.project('kite-prod').project('kite-tools')
    await w.center.start('google')
    expect(w.now('google').id).toBe('billing')
    await w.center.leaveOut('google', 'billing')
    const { fields } = w.now('google')
    expect(fields.map(f => f.id)).toEqual(['ops', 'product'])
    expect(fields[1].options.map(o => o.id)).toContain('kite-tools')
    await w.center.choose('google', 'projects', 'product', 'kite-prod')
    await w.center.choose('google', 'projects', 'ops', 'kite-tools')
    expect(w.now('google').change!.lines).toEqual([])
    await expect(w.center.choose('google', 'projects', 'ops', 'someone-elses')).rejects.toThrow('Choose from the list.')
    await confirm(w, 'google')
    expect(w.cloud.changes).toEqual([])
    expect(w.org().ops).toBe('kite-tools')
    // The card comes later, and then the records project is connected to it.
    w.cloud.billing = { id: '01ABCD-234567-89EF01', name: 'Kite card' }
    await w.center.resume('google', 'billing')
    expect(w.now('google').id).toBe('robot')
  })
  it('never proposes a project or a way to pay that only its owner can choose', async () => {
    const w = world({ product: false })
    w.signed.gcp = true
    w.cloud.project('live-shop', true).project('live-game', true)
    w.cloud.more = [{ id: '01CCCC-234567-89EF01', name: 'Company card' }]
    await w.center.start('google')
    const { fields, change, trouble } = w.now('google')
    expect(fields.map(f => [f.id, f.options.find(o => o.id === f.value)?.fresh])).toEqual([['ops', true], ['product', true], ['billing', undefined]])
    expect(change).toBeUndefined()
    expect(trouble!.text).toContain('more than one way to pay')
    await w.center.choose('google', 'projects', 'billing', '01CCCC-234567-89EF01')
    expect(w.now('google').change!.lines.map(l => l.kind)).toEqual(['create', 'create', 'grant'])
    await confirm(w, 'google')
    expect(w.cloud.paidBy).toBe('01CCCC-234567-89EF01')
    expect(w.cloud.changes.join()).not.toMatch(/live-/)
  })
  it('waits for new permissions, and says plainly when they do not come', async () => {
    const w = world({ product: false })
    w.cloud.project('kite-prod').project('kite-tools')
    const setup = w.host.google
    const state = { account: w.cloud.account, projects: [], ops: 'kite-tools', product: 'kite-prod' }
    await setup.applyRobot(state, () => {})
    expect(await setup.hasRobot(state)).toBe(true)
    w.cloud.slow = 3
    await setup.works(state)
    w.cloud.slow = 100
    await expect(setup.works(state)).rejects.toThrow('Google does not let the service account in yet')
    // Running it again changes nothing for the worse.
    await setup.applyRobot(state, () => {})
    expect(w.cloud.robots.size).toBe(1)
  })
  it('says which free program is missing', async () => {
    const w = world({ product: false })
    w.infrastructure.signIn.mockRejectedValueOnce(new Unreadable('tool'))
    await w.center.start('google')
    await w.center.signIn('google', 'signin')
    expect(w.now('google').trouble).toMatchObject({ missing: 'gcp', params: { tool: 'Google Cloud CLI' } })
  })
})

describe('guided setup · GitHub', () => {
  it('creates one private repository after a yes, connects the product and checks that it can push', async () => {
    const w = world()
    await w.center.start('github', 'kite')
    expect(w.now('github').id).toBe('account')
    await expect(w.center.open('github', 'account', 'claude')).rejects.toThrow()
    await w.center.done('github', 'account')
    await w.center.signIn('github', 'allow')
    expect(w.now('github').id).toBe('place')
    w.join('kite-club')
    await w.center.refresh('github')
    // A new organisation is chosen by itself. The person still says so.
    expect(w.now('github').fields[0]).toMatchObject({ id: 'owner', value: 'kite-club' })
    await w.center.done('github', 'place')
    const { change } = w.now('github')
    expect(change!.lines.map(l => l.kind)).toEqual(['create', 'write', 'write'])
    expect(change!.lines[0].params).toEqual({ repo: 'kite-club/kite', owner: 'kite-club' })
    expect(w.cloud.changes).toEqual([])
    await confirm(w, 'github')
    expect(w.cloud.changes).toEqual(['api orgs/kite-club/repos --method POST -f name=kite -F private=true -F auto_init=false'])
    expect(w.gitCalls).toContain('remote add origin https://github.com/kite-club/kite.git')
    expect(readFileSync(join(w.code, 'launch.yaml'), 'utf8')).toContain('    repo: "kite-club/kite"')
    expect(w.infrastructure.adopt).toHaveBeenCalledWith('kite')
    expect(w.center.view('github').finished).toBe(true)
  })
  it('sends the owner back when the permission does not cover releases', async () => {
    const w = world()
    w.signed.github = true; w.cloud.scopes = 'gist, read:org, repo'
    await w.center.start('github', 'kite')
    expect(w.now('github').id).toBe('allow')
  })
  it('never writes into somebody else’s repository and never turns a public one private', async () => {
    const w = world()
    const setup = w.host.github
    const product = w.host.products()[0]
    w.cloud.repos.set('kite-club/kite', { private: false, push: false, actions: true })
    await expect(setup.plan(product, 'kite-club/kite', 'mina-kite')).rejects.toThrow(GuideStop)
    w.cloud.repos.set('kite-club/kite', { private: false, push: true, actions: false })
    expect((await setup.plan(product, 'kite-club/kite', 'mina-kite')).lines.every(l => l.kind === 'write')).toBe(true)
    await setup.apply(product, 'kite-club/kite', 'mina-kite')
    expect(w.cloud.changes).toEqual([])
    await expect(setup.works('kite-club/kite')).rejects.toThrow('Actions')
  })
  it('works without a product, and says that the repository waits', async () => {
    const w = world({ product: false })
    w.signed.github = true; w.target.github = 'mina-kite'
    await w.center.start('github')
    await w.center.done('github', 'place')
    expect(w.now('github')).toMatchObject({ id: 'repository', trouble: { text: expect.stringContaining('There is no product yet') } })
    await w.center.leaveOut('github', 'repository')
    expect(w.center.view('github').finished).toBe(true)
  })
})

describe('guided setup · with the agent', () => {
  const atBilling = async () => {
    const w = world({ product: false, billing: false })
    w.signed.gcp = true; w.cloud.project('kite-prod')
    await w.center.start('google')
    expect(w.now('google').id).toBe('billing')
    return w
  }
  it('points at the place, waits for the person and goes on when Google has the card', async () => {
    const w = await atBilling()
    await w.center.open('google', 'billing', 'claude')
    expect(w.host.chrome.operated).toHaveBeenCalledTimes(1)
    expect(w.started()!.prompt).toContain('简体中文')
    expect(w.started()!.options.flags).toEqual(expect.arrayContaining(['--strict-mcp-config', '--tools', '']))
    expect(w.started()!.options.flags!.join(' ')).not.toContain(w.started()!.options.env!.PLANARIA_SETUP_KEY)
    expect(JSON.parse((await w.call('look')).text).controls).toHaveLength(1)
    await w.call('show_person', { text: '请填写你的卡，然后点“提交”。', ref: 'c1' })
    expect(w.page.shown.at(-1)).toContain('请填写你的卡')
    expect(w.now('google').helper).toMatchObject({ state: 'yours', says: '请填写你的卡，然后点“提交”。', session: 's1' })
    expect((await w.call('finished')).text).toContain('Not there yet')
    w.cloud.billing = { id: '01ABCD-234567-89EF01', name: 'Kite card' }
    expect((await w.call('finished')).text).toBe('The step is complete. Stop here.')
    await vi.waitFor(() => expect(w.now('google').id).toBe('projects'))
    await vi.waitFor(() => expect(w.host.stop).toHaveBeenCalledWith('s1'), 4000)
    await vi.waitFor(() => expect(w.host.chrome.endOperated).toHaveBeenCalled())
  })
  it('presses nothing that needs a yes until the person gives it, and then presses it itself', async () => {
    const w = await atBilling()
    await w.center.open('google', 'billing', 'codex')
    w.page.verdict = 'ask'
    const claudeOnly = w.started()!.options
    claudeOnly.flags = ['--mcp-config', JSON.stringify({ mcpServers: { planaria_setup: { url: JSON.parse(claudeOnly.flags!.find(f => f.includes('.url='))!.split('.url=')[1]) } } })]
    expect((await w.call('click', { ref: 'c1' })).text).toBe('asked')
    expect(w.page.done).toEqual([])
    expect((await w.call('click', { ref: 'c1' })).isError).toBe(true)
    const { wants } = w.now('google').helper!
    expect(wants).toMatchObject({ act: 'click', name: 'Add', host: 'analytics.google.com' })
    await w.center.answer('google', wants!.id, true)
    expect(w.page.done).toEqual([{ ref: 'c1', act: 'click' }])
    expect((await w.call('wait')).text).toContain('allowed it')
    await expect(w.center.answer('google', wants!.id, true)).rejects.toThrow('This question is over.')
    await w.call('click', { ref: 'c1' })
    await w.center.answer('google', w.now('google').helper!.wants!.id, false)
    expect(w.page.done).toHaveLength(1)
    expect((await w.call('wait')).text).toContain('said no')
    for (const verdict of ['yours', 'never']) { w.page.verdict = verdict; expect((await w.call('click', { ref: 'c1' })).isError).toBe(true) }
    expect(w.page.done).toHaveLength(1)
    w.center.close()
  })
  it('leaves a sign-in page and lets the person sign in alone', async () => {
    const w = await atBilling()
    w.page.open = async () => { w.page.at = 'https://accounts.google.com/v3/signin/identifier' }
    await w.center.open('google', 'billing', 'claude')
    expect(w.started()).toBeUndefined()
    expect(w.now('google').signInFirst).toBe('claude')
    expect(w.opened.at(-1)).toBe('https://console.cloud.google.com/billing/create')
    // Later in the step too.
    w.page.open = async () => { w.page.at = billing.url }
    await w.center.open('google', 'billing', 'claude')
    expect(w.now('google')).not.toHaveProperty('signInFirst')
    w.page.at = 'https://accounts.google.com/v3/signin/challenge/pwd'
    expect((await w.call('look')).text).toContain('signs in alone')
    expect(w.now('google').signInFirst).toBe('claude')
  })
  it('tells the owner when the agent waits in its own window', async () => {
    const w = await atBilling()
    await w.center.open('google', 'billing', 'claude')
    w.sessions.get('s1')!.status = 'waiting'
    w.center.sessionsChanged()
    expect(w.now('google').helper!.state).toBe('question')
    w.center.cancel('google')
    expect(w.now('google').helper).toBeUndefined()
  })
  it('says where to look when the agent never starts, for example because nobody has signed in to it here', async () => {
    const w = await atBilling()
    w.host.patience = 20
    await w.center.open('google', 'billing', 'claude')
    expect(w.now('google').helper!.state).toBe('starting')
    await vi.waitFor(() => expect(w.now('google').helper!.state).toBe('question'))
    await w.call('look')
    expect(w.now('google').helper!.state).toBe('working')
    w.center.cancel('google')
  })
  it('opens its door only to the agent it started', async () => {
    const calls: string[] = []
    const helper = await startHelper(billing, async name => { calls.push(name); return { text: 'ok' } })
    const { flags, env } = helper.options('claude')
    const { url } = JSON.parse(flags![1]).mcpServers.planaria_setup
    const post = (headers: Record<string, string>, body: unknown) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
    const key = { authorization: 'Bearer ' + env!.PLANARIA_SETUP_KEY }
    const look = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'look', arguments: {} } }
    expect((await post({}, look)).status).toBe(403)
    expect((await post({ ...key, origin: 'https://elsewhere.example' }, look)).status).toBe(403)
    expect((await (await post(key, look)).json()).result.content[0].text).toBe('ok')
    for (const params of [{ name: 'run' }, { name: 'click', arguments: {} }, { name: 'look', arguments: { script: 'x' } }]) expect((await (await post(key, { ...look, params })).json()).error.code).toBe(-32602)
    expect(calls).toEqual(['look'])
    expect((await (await post(key, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()).result.tools).toHaveLength(helperTools.length)
    helper.close()
    await expect(post(key, look)).rejects.toThrow()
  })
  it('gives the agent the names it needs and no secret', () => {
    const step = stepOf('google', 'analytics')!
    const text = helperPrompt(step, step.page!, { robot }, 'zh-TW')
    expect(text).toContain(robot)
    expect(text).toContain('繁體中文')
    expect(text).not.toMatch(/\{\w+\}/)
  })
})

describe('guided setup · the Chrome window', () => {
  function chrome() {
    const root = folder()
    let running: 'none' | 'yours' | 'operated' = 'none'
    let lost = false
    const log: string[] = []
    const deps: ChromeDeps = {
      executable: () => '/fictional/chrome', pause: async () => {}, locked: () => lost && running === 'yours', alive: pid => !lost && pid === 7 && running === 'yours',
      spawn: async (_, args) => { log.push('spawn ' + args.at(-1)); expect(args.some(a => a.includes('remote-debugging'))).toBe(false); if (running === 'yours') return { pid: 8, ended: Promise.resolve() }; running = 'yours'; return { pid: 7, ended: new Promise(() => {}) } },
      quit: pid => { log.push('quit ' + pid); running = 'none' },
      ensure: async lane => { expect(running).not.toBe('yours'); running = 'operated'; log.push('operated'); return { ...lane, port: 1, webSocketDebuggerUrl: 'ws://x', browser: '', started: true } },
      close: async () => { if (running !== 'operated') return false; running = 'none'; log.push('close'); return true },
      probe: async () => running === 'operated' ? { state: 'ours', port: 1, webSocketDebuggerUrl: 'ws://x', browser: '' } : { state: 'down' }
    }
    return { log, forget: () => { lost = true }, setup: new ChromeWindow(setupLane(root), deps) }
  }
  it('is never open for a person and for the agent at the same time', async () => {
    const { log, setup } = chrome()
    await setup.yours('https://accounts.google.com/a')
    await setup.yours('https://github.com/login/device')
    await setup.operated()
    await setup.yours('https://console.cloud.google.com/')
    await setup.endOperated()
    expect(log).toEqual(['spawn https://accounts.google.com/a', 'spawn https://github.com/login/device', 'quit 7', 'operated', 'close', 'spawn https://console.cloud.google.com/'])
  })
  it('does not wait in vain for a window whose process it no longer knows', async () => {
    const { log, setup, forget } = chrome()
    await setup.yours()
    forget()
    await expect(setup.operated()).rejects.toThrow('Close this Chrome window yourself')
    expect(log).toHaveLength(1)
  })
  it('opens web pages only', async () => {
    const { setup } = chrome()
    for (const url of ['file:///etc/passwd', '--load-extension=/x', 'https://a:b@example.invalid/']) await expect(setup.yours(url)).rejects.toThrow()
  })
})

describe('guided setup · page', () => {
  const render = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(createElement(LanguageContext.Provider, { value: 'zh-CN' }, node))
  const agents = { claude: true, codex: false, gemini: false, opencode: false }
  const act = vi.fn()
  const card = (guide: GuideId, id: StepId, now: object = {}, have = agents) => render(createElement(StepCard, { guide, step: stepOf(guide, id)!, now: { id, fields: [], byHand: stepOf(guide, id)!.page?.byHand ?? [], names: { robot }, ...now }, agents: have, act }))
  it('shows every change, its price and the way back before the yes', () => {
    const html = card('google', 'robot', { change: { key: 'k', cost: 'Free.', undo: 'You can delete the repository in its settings on GitHub.', lines: [{ kind: 'create', text: 'The service account {robot}', params: { robot } }] } })
    for (const text of ['你同意后，只会做这些', robot, '费用', '想撤销', 'data-action="confirm"']) expect(html).toContain(text)
  })
  it('offers the agent where it may help, and the same page without it', () => {
    expect(card('google', 'billing')).toContain('data-action="lead"')
    expect(card('google', 'billing')).toContain('Claude Code')
    const none = card('google', 'billing', {}, { ...agents, claude: false })
    expect(none).not.toContain('data-action="lead"')
    expect(none).toContain('data-action="alone"')
    expect(card('github', 'account')).not.toContain('data-action="lead"')
  })
  it('puts the agent’s question and the name on the page in front of the person', () => {
    const html = render(createElement(HelperPanel, { helper: { state: 'asking', session: 's', wants: { id: 'w', act: 'click', name: '<b>Add</b>', host: 'analytics.google.com' } }, answer: act, stop: act, watch: act }))
    expect(html).toContain('要在 analytics.google.com 上点“&lt;b&gt;Add&lt;/b&gt;”吗？')
    expect(html).toContain('data-action="allow"')
  })
  it('shows the code of GitHub', () => expect(card('github', 'allow', { waiting: { code: 'KITE-2468' } })).toContain('KITE-2468'))
  it('speaks Traditional Chinese too', () => expect(translate('zh-TW', guidedMessages, 'Create the service account')).toBe('建服務帳戶'))
})

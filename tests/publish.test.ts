import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { linkChromeFirst } from '../src/main/domain/account-browser'
import { helps, nextStep, newRun, parseChoices, progress, recipes, restart, suggestions, validAppId, channels, type Channel, type Help } from '../src/main/domain/publish'
import { publishMessages } from '../src/main/domain/locales/publish'
import { translate } from '../src/main/domain/language'
import { PublishGuide, type PublishHost, type PublishTarget } from '../src/main/publish/guide'
import { answerIn, devicePrompt, publishProblem } from '../src/main/publish/cloudflare'
import { pointsHome, references } from '../src/main/publish/site-build'
import { publicFile } from '../src/main/publish/static-server'
import { leaks, redact } from '../src/main/publish/leaks'
import { passed, projectTests } from '../src/main/publish/project-tests'
import { createStarter } from '../src/main/products/bootstrap'
import { gitWithEnv } from '../src/main/workspaces/worktrees'
import { accountId, FakePages } from './helpers/pages'

const git = gitWithEnv(process.env)
// These tests run Git, a server and a product's tests as real programs, which takes seconds on a slow Windows machine.
vi.setConfig({ testTimeout: 30_000 })
const open: PublishGuide[] = []
afterEach(() => { while (open.length) open.pop()!.close() })

async function setup(template: 'landing' | 'webapp' | 'api' | 'mobile' = 'webapp', over: Partial<PublishHost> = {}, counting = true) {
  const root = mkdtempSync(join(tmpdir(), 'publish guide-'))
  const { product, workspace } = await createStarter({ name: 'Paper kite', slug: 'paper-kite', template, prompt: 'A list of kites.' }, join(root, 'products'), join(root, 'workspaces'), git)
  const pages = new FakePages()
  const approve = vi.fn(async () => true)
  const opened: string[] = []
  const host: PublishHost = {
    env: process.env, node: process.execPath, root: join(root, 'publish'), git, fetch: pages.fetch, run: pages.run, approve,
    open: async url => { opened.push(url) }, text: (key, params) => translate('en', publishMessages, key, params), changed() {}, pace: { watch: 5, verify: [0, 1, 1] }, ...over
  }
  pages.install(host.root)
  const target: PublishTarget = { product: product.id, name: product.name, addedAt: product.addedAt, cwd: workspace.path, workspace: workspace.id, starter: true }
  const make = () => { const guide = new PublishGuide(host); open.push(guide); return guide }
  const guide = make()
  // Most tests are about publishing, not counting: the owner chose not to count visits. The counting tests choose again.
  if (counting) guide.choose(target, 'rehearsal', { analytics: { provider: 'none' } })
  return { root, host, pages, approve, opened, target, guide, make }
}
const states = (view: { steps: { id: string; state: string }[] }) => Object.fromEntries(view.steps.map(s => [s.id, s.state]))

describe('launch guide · first launch', () => {
  it('makes the measurement ID after a yes and uses it for every place', async () => {
    const make = vi.fn(async () => ({ measurementId: 'G-ABC123DEF4', propertyId: '12345', label: 'Garden' }))
    const { guide, target, approve } = await setup('landing', { counter: () => ({ project: 'garden-demo', make }) }, false)
    expect(guide.view(target, 'rehearsal').counter).toBe('garden-demo')
    approve.mockResolvedValueOnce(false)
    await guide.count(target, 'rehearsal', 'paper-kite')
    expect(make).not.toHaveBeenCalled()
    const view = await guide.count(target, 'rehearsal', 'paper-kite')
    expect(make).toHaveBeenCalledWith({ name: 'Planaria · paper-kite', url: 'https://paper-kite.pages.dev' })
    expect(view.choices.analytics).toEqual({ provider: 'ga4', measurementId: 'G-ABC123DEF4', propertyId: '12345' })
    expect(guide.view(target, 'cloudflare').choices.analytics).toEqual(view.choices.analytics)
    await expect(guide.count(target, 'rehearsal', '../x')).rejects.toThrow('address')
  })
  it('says what is missing when there is no Firebase project', async () => {
    const { guide, target } = await setup('landing')
    await expect(guide.count(target, 'rehearsal', 'paper-kite')).rejects.toThrow('Connect Firebase')
  })
  it('saves and merges the tried worktree into main, only after a yes', async () => {
    const { guide, target, approve, root } = await setup('landing'), repo = join(root, 'products', 'paper-kite')
    writeFileSync(join(target.cwd, 'note.txt'), 'new')
    const branch = (await git(['branch', '--show-current'], target.cwd)).trim(), source = { repo, branch, baseRef: 'HEAD' }
    approve.mockResolvedValueOnce(false)
    expect(await guide.merge(target, source)).toBe(false)
    expect(existsSync(join(repo, 'note.txt'))).toBe(false)
    expect(await guide.merge(target, source)).toBe(true)
    expect(readFileSync(join(repo, 'note.txt'), 'utf8')).toBe('new')
    const asked = approve.mock.calls.length
    expect(await guide.merge(target, source)).toBe(true)
    expect(approve.mock.calls).toHaveLength(asked)
    writeFileSync(join(target.cwd, 'key.txt'), 'AKIA' + 'ABCDEFGHIJKLMNOP')
    await expect(guide.merge(target, source)).rejects.toThrow('key.txt')
  })
})

describe('launch guide · rules', () => {
  it('has Chinese text for every step, stop, note and button', () => {
    const keys = [...Object.values(recipes).flat().map(s => s.title), ...Object.values(helps as Record<string, Help>).flatMap(h => [h.title, ...h.steps, ...(h.openLabel ? [h.openLabel] : [])])]
    const source = ['src/main/publish/guide.ts', 'src/renderer/src/Publish.tsx'].map(f => readFileSync(f, 'utf8')).join('\n')
    for (const [, text] of source.matchAll(/(?:\btext: |\bt\(|host\.text\(|new Error\()'((?:[^'\\]|\\.)+)'/g)) keys.push(text)
    for (const [, text] of source.matchAll(/(?:title|detail): '([A-Z][^']+)'/g)) keys.push(text)
    expect(keys.length).toBeGreaterThan(120)
    expect(keys.filter(key => !Object.hasOwn(publishMessages, key) && key !== 'Unknown page.')).toEqual([])
    for (const [key, texts] of Object.entries(publishMessages)) for (const text of texts)
      expect([...text.matchAll(/\{\w+\}/g)].map(String).sort(), key).toEqual([...key.matchAll(/\{\w+\}/g)].map(String).sort())
  })

  it('stops for people only at sign-up, sign-in, payment, install and submission', () => {
    const yours = (c: Channel) => recipes[c].filter(s => s.actor === 'you').map(s => s.id)
    expect(channels.map(yours)).toEqual([['analytics'], ['analytics', 'account'], ['appid', 'sdk', 'play-account', 'play-app', 'play-key', 'play-try', 'play-submit']])
  })

  it('goes on from the first open step and restarts only what depends on the work', () => {
    const run = newRun('1', 'android')
    for (const { id } of recipes.android) run.steps[id] = { state: 'done' }
    expect(nextStep(run)).toBeUndefined()
    const again = restart(run, '2')
    expect(progress(again).filter(s => s.state === 'done').map(s => s.id)).toEqual(['appid', 'sdk', 'play-account', 'play-app', 'play-key'])
  })

  it('checks IDs, address names and accounts', () => {
    for (const id of ['app.kite.mobile', 'io.x_1.y2']) expect(validAppId(id)).toBe(true)
    for (const id of ['kite', 'com.example.kite', 'app.new.x', 'App.kite', 'app..x', 'app.1x', 'com.google.x', 'a.b;c', 5]) expect(validAppId(id)).toBe(false)
    expect(suggestions('product-ll3ldgi6nkdoi1c')).toEqual({ site: 'my-product-ll3ld', appId: 'app.myproductll3ld.mobile' })
    expect(validAppId(suggestions('3d-kites').appId)).toBe(true)
    for (const bad of [{ site: '-x' }, { site: 'a b' }, { site: 'x'.repeat(59) }, { cloudflare: '../' }, { hidden: 'yes' }, { appId: 'x' }, { play: 'x' }, null])
      expect(() => parseChoices(bad, {})).toThrow('Check the address')
    expect(parseChoices({ site: 'kites', other: 1 }, { hidden: true })).toEqual({ site: 'kites', hidden: true })
  })

  it('tells wrangler’s errors apart', () => {
    expect(publishProblem('Authentication error [code: 10000]')).toBe('signin')
    expect(publishProblem('TypeError: fetch failed')).toBe('offline')
    expect(publishProblem('You need to verify your email address')).toBe('email')
    expect(publishProblem('something else')).toBe('publish')
  })

  it('recognises credentials but not public browser keys, and keeps them out of the log', () => {
    expect(leaks('const key = "ghp_' + 'a'.repeat(36) + '"')).toBe(true)
    expect(leaks('apiKey: "AIza' + 'b'.repeat(35) + '", token: getToken()')).toBe(false)
    expect(redact('x ghp_' + 'a'.repeat(36) + ' https://a.test/?state=private&b=1')).toBe('x [removed] https://a.test/?state=…&b=1')
  })
})

describe('launch guide · collecting a site', () => {
  it('follows real links and treats look-alike strings as optional', () => {
    expect(references('<a href="/about"></a><img src="/a.png" srcset="/a.png 1x, /b.png 2x"><script src="/app.js"></script>', 'text/html').hard)
      .toEqual(expect.arrayContaining(['/about', '/a.png', '/b.png', '/app.js']))
    expect(references('import x from "./x.js"; fetch("/data.json")', 'text/javascript')).toEqual({ hard: ['./x.js'], soft: ['./x.js', '/data.json'] })
    expect(references('body{background:url(/bg.webp)}', 'text/css').hard).toEqual(['/bg.webp'])
    expect(references('<script>x=`<img src="${id}.webp">`</script><style>b{background:url("data:image/svg+xml,%3Crect filter=\'url(%23n)\'/%3E")}</style>', 'text/html').hard).not.toEqual(expect.arrayContaining([expect.stringMatching(/^%23|\$\{/)]))
  })

  it('stops for an address on this computer that a page uses, not for one it writes about', () => {
    expect(pointsHome('<p>Open <code>http://localhost:3000</code></p>', 'text/html')).toBe(false)
    for (const used of ['<a href="http://localhost:3000">x</a>', '<script>fetch("http://127.0.0.1:8080/a")</script>']) expect(pointsHome(used, 'text/html')).toBe(true)
    expect(pointsHome('fetch("http://localhost:3000")', 'text/javascript')).toBe(true)
  })

  it('never serves hidden files or paths outside the site', () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-'))
    mkdirSync(join(dir, 'pub'))
    writeFileSync(join(dir, 'secret.txt'), 'x'); writeFileSync(join(dir, 'pub', '.env'), 'x'); writeFileSync(join(dir, 'pub', '_headers'), 'x'); writeFileSync(join(dir, 'pub', 'a.txt'), 'ok')
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/.env', '/_headers', '/..%5csecret.txt', '//a.txt', '/missing']) expect(publicFile(join(dir, 'pub'), path), path).toBeUndefined()
    expect(publicFile(join(dir, 'pub'), '/a.txt')?.body.toString()).toBe('ok')
  })
})

describe('launch guide · rehearsal', () => {
  it('takes uncommitted work to a checked local address in one click', async () => {
    const { guide, target } = await setup('mobile')
    writeFileSync(join(target.cwd, 'NOTES.md'), 'new')
    const view = await guide.start(target, 'rehearsal')
    expect(view.stop).toBeUndefined()
    expect(new Set(Object.values(states(view)))).toEqual(new Set(['done']))
    expect(await git(['status', '--porcelain'], target.cwd)).toBe('')
    expect(await (await fetch(view.url! + '/manifest.webmanifest')).json()).toMatchObject({ name: 'Paper kite' })
    for (const path of ['/.planaria/brief.md', '/launch.yaml', '/server.mjs', '/NOTES.md', '/_headers']) expect((await fetch(view.url! + path)).status, path).toBe(404)
    expect((await fetch(view.url! + '/release.json').then(r => r.json())).commit).toBe(view.releases[0].commit)
  })

  it('goes back to an earlier version and records it', async () => {
    const { guide, target } = await setup()
    const first = await guide.start(target, 'rehearsal')
    writeFileSync(join(target.cwd, 'style.css'), 'body{color:red}')
    const second = await guide.start(target, 'rehearsal')
    expect(await (await fetch(second.url! + '/style.css')).text()).toBe('body{color:red}')
    const back = await guide.rollback(target, 'rehearsal', first.releases[0].id)
    expect(await (await fetch(back.url! + '/style.css')).text()).toContain('--teal')
    expect(back.releases.map(r => [r.state, !!r.restores])).toEqual([['live', true], ['replaced', false], ['replaced', false]])
    await expect(guide.rollback(target, 'rehearsal', 'nope')).rejects.toThrow('no longer be restored')
  })

  const problems: [string, 'webapp' | 'api', (cwd: string) => void, string][] = [
    ['a failing test', 'webapp', cwd => writeFileSync(join(cwd, 'test.mjs'), "import {test} from 'node:test'\ntest('x',()=>{throw new Error('no')})\n"), 'tests'],
    ['a server that stops', 'webapp', cwd => { for (const file of ['test.mjs', 'package.json']) rmSync(join(cwd, file)); writeFileSync(join(cwd, 'server.mjs'), 'process.exit(1)\n') }, 'start'],
    ['a missing file', 'webapp', cwd => { for (const file of ['test.mjs', 'package.json']) rmSync(join(cwd, file)); writeFileSync(join(cwd, 'index.html'), readFileSync(join(cwd, 'index.html'), 'utf8').replace('</main>', '<img src="/gone.png"></main>')) }, 'broken'],
    ['an address on this computer', 'webapp', cwd => writeFileSync(join(cwd, 'app.js'), readFileSync(join(cwd, 'app.js'), 'utf8') + "\nfetch('http://localhost:3000/x')\n"), 'local'],
    ['a pasted key', 'webapp', cwd => writeFileSync(join(cwd, 'app.js'), '// ghp_' + 'a'.repeat(36) + '\n'), 'secret'],
    ['a background service', 'api', () => {}, 'service']
  ]
  it.each(problems)('explains %s, offers a way out and goes on after the repair', async (_name, template, damage, code) => {
    const { guide, target } = await setup(template)
    const clean = (await git(['rev-parse', 'HEAD'], target.cwd)).trim()
    damage(target.cwd)
    const view = await guide.start(target, 'rehearsal')
    expect(view.stop?.code).toBe(code)
    expect(view.releases).toEqual([])
    const help = helps[view.stop!.code] as Help
    if (help.actions?.includes('agent')) expect(guide.repair(target, 'rehearsal')).toContain('Do not publish')
    else expect(() => guide.repair(target, 'rehearsal')).toThrow('nothing for the agent')
    if (template === 'api') return
    if (code === 'secret') expect((await git(['rev-parse', 'HEAD'], target.cwd)).trim()).toBe(clean)
    await git(['checkout', '--quiet', clean, '--', '.'], target.cwd)
    expect((await guide.start(target, 'rehearsal')).stop).toBeUndefined()
  })

  it('publishes a plain folder and asks before saving in an imported repository', async () => {
    const { guide, target, approve } = await setup()
    for (const file of ['server.mjs', 'routes.mjs', 'test.mjs', 'package.json']) rmSync(join(target.cwd, file))
    approve.mockResolvedValueOnce(false)
    const imported = { ...target, starter: false }
    expect((await guide.start(imported, 'rehearsal')).stop).toEqual({ step: 'save', code: 'approval' })
    const view = await guide.start(imported, 'rehearsal')
    expect(view.stop).toBeUndefined()
    expect(view.steps.find(s => s.id === 'test')?.note?.text).toContain('no tests')
  })

  it('runs the test command of an imported project, and never calls failing or stuck tests "no tests"', async () => {
    const { guide, target } = await setup()
    for (const file of ['server.mjs', 'routes.mjs', 'test.mjs']) rmSync(join(target.cwd, file))
    const manifest = (scripts: object, more = {}) => writeFileSync(join(target.cwd, 'package.json'), JSON.stringify({ type: 'module', scripts, ...more }))
    manifest({ test: 'node --test' })
    writeFileSync(join(target.cwd, 'sum.test.js'), "import {test} from 'node:test'\ntest('a',()=>{})\ntest('b',()=>{})\n")
    const good = await guide.start(target, 'rehearsal')
    expect(good.steps.find(s => s.id === 'test')?.note).toEqual({ text: '{count} tests passed.', params: { count: 2 } })
    writeFileSync(join(target.cwd, 'sum.test.js'), "import {test} from 'node:test'\ntest('a',()=>{throw new Error('no')})\n")
    const bad = await guide.start(target, 'rehearsal')
    expect(bad.stop).toMatchObject({ code: 'tests', params: { command: 'node --test' } })
    expect(guide.repair(target, 'rehearsal')).toContain('Run node --test. Find why')
    expect(bad.releases).toHaveLength(1)
    manifest({ test: 'vitest run' }, { devDependencies: { vitest: '1' } })
    expect((await guide.start(target, 'rehearsal')).stop).toMatchObject({ code: 'tests-setup' })
  })

  it('finds the tests of a project', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'project tests-')), bin = mkdtempSync(join(tmpdir(), 'tools-'))
    const ending = process.platform === 'win32' ? '.exe' : ''
    writeFileSync(join(bin, 'pnpm' + ending), '', { mode: 0o755 })
    const read = () => projectTests(cwd, '/node', { PATH: bin })
    const manifest = (test?: string, more = {}) => writeFileSync(join(cwd, 'package.json'), JSON.stringify({ scripts: { test }, ...more }))
    expect(read()).toBeUndefined()
    manifest(); expect(read()).toBeUndefined()
    manifest('echo "Error: no test specified" && exit 1'); expect(read()).toBeUndefined()
    manifest('node --test tests/*.js'); expect(read()).toMatchObject({ file: '/node', args: ['--test', 'tests/*.js'] })
    manifest('node --test; rm -rf x'); expect(read()).toEqual({ command: 'npm run test', needs: 'npm' })
    writeFileSync(join(cwd, 'pnpm-lock.yaml'), '')
    manifest('vitest', { devDependencies: { vitest: '1' } }); expect(read()).toEqual({ command: 'pnpm run test', needs: 'pnpm install' })
    mkdirSync(join(cwd, 'node_modules')); expect(read()).toMatchObject({ command: 'pnpm run test', args: ['run', 'test'] })
    writeFileSync(join(cwd, 'package.json'), '{'); expect(read()).toMatchObject({ needs: 'package.json' })
    expect([passed('# pass 7\n'), passed('      Tests  3 passed (3)\n'), passed('Tests:       1 skipped, 12 passed, 13 total\n'), passed('ok')]).toEqual([7, 3, 12, 0])
  })

  it('goes on after Planaria was closed in the middle of a step', async () => {
    const { guide, target, make, root } = await setup()
    await guide.start(target, 'rehearsal')
    const dir = join(root, 'publish', 'launches', readdirSync(join(root, 'publish', 'launches'))[0])
    const file = join(dir, 'rehearsal.json')
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    saved.run.steps.verify = { state: 'running' }
    writeFileSync(file, JSON.stringify(saved))
    const later = make()
    expect(later.view(target, 'rehearsal').stop).toEqual({ step: 'verify', code: 'interrupted' })
    const view = await later.start(target, 'rehearsal')
    expect(view.stop).toBeUndefined()
    expect((await fetch(await later.address(target, 'rehearsal'))).status).toBe(200)
  })
})

describe('launch guide · website (stand-in for Cloudflare)', () => {
  it('stops for the sign-in, notices it, asks once, publishes and verifies', async () => {
    const { guide, target, pages, approve, opened, host } = await setup()
    guide.choose(target, 'cloudflare', { site: 'kites-test', hidden: true })
    const waiting = await guide.start(target, 'cloudflare')
    expect(waiting.stop).toEqual({ step: 'account', code: 'signin' })
    expect(approve).not.toHaveBeenCalled()
    pages.stale = 1
    const signing = guide.signIn(target)
    // The card changes at once, and only on the website tab.
    expect(guide.view(target, 'cloudflare')).toMatchObject({ signing: true, stop: { code: 'signin' } })
    expect(guide.view(target, 'android').signing).toBeUndefined()
    const view = await signing
    expect(view.signing).toBeUndefined()
    expect(opened).toEqual(['https://dash.cloudflare.com/oauth2/auth?response_type=code&state=private-state'])
    expect(view.stop).toBeUndefined()
    expect(view.url).toBe('https://kites-test-k1t.pages.dev')
    expect(guide.live(target)).toBe(view.url)
    // The product list knows it is online, and counts what visitors do not see yet.
    expect(await guide.online(target)).toMatchObject({ product: target.product, url: view.url, ahead: 0, version: view.releases[0].commit.slice(0, 7) })
    await git(['-c', 'user.name=Mina', '-c', 'user.email=mina@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'Next'], target.cwd)
    expect(await guide.online(target)).toMatchObject({ ahead: 1 })
    expect(await guide.online({ ...target, product: 'other' })).toBeUndefined()
    expect(approve).toHaveBeenCalledTimes(1)
    expect(approve.mock.calls[0].join('\n')).toMatch(/Put this site on the internet\?[\s\S]*Paper Kite Studio[\s\S]*Anyone with the address/)
    expect(pages.sites.get('kites-test')!.files.get('/_headers')!.toString()).toContain('noindex')
    expect(pages.sites.get('kites-test')!.files.get('/robots.txt')!.toString()).toContain('Disallow: /')
    expect([...pages.sites.get('kites-test')!.files.keys()].some(p => /launch|planaria|server|test/.test(p))).toBe(false)
    expect(readFileSync(guide.logFile(target), 'utf8')).not.toContain('private-state')
    expect(host.env).toBe(process.env)
  })

  it('starts no sign-in on this computer without a linked Chrome, but still offers another device', async () => {
    const { guide, target, pages, opened } = await setup('webapp', { linked: () => false })
    await guide.start(target, 'cloudflare')
    await expect(guide.signIn(target)).rejects.toThrow(linkChromeFirst)
    expect(guide.view(target, 'cloudflare')).toMatchObject({ stop: { code: 'signin' } })
    expect(guide.view(target, 'cloudflare').signing).toBeUndefined()
    expect(pages.calls.some(c => c[0] === 'login')).toBe(false)
    const signing = guide.signIn(target, true)
    await vi.waitFor(() => expect(guide.view(target, 'cloudflare').device).toBeDefined())
    pages.enterCode!()
    await signing
    expect(opened).toEqual([])
  })

  it('signs in with a code when the browser is on another device', async () => {
    const { guide, target, pages, opened } = await setup()
    await guide.start(target, 'cloudflare')
    const signing = guide.signIn(target, true)
    await vi.waitFor(() => expect(guide.view(target, 'cloudflare')).toMatchObject({ signing: true, device: { url: 'https://dash.cloudflare.com/device', code: 'KITE-2468' } }))
    expect(opened).toEqual([])
    // The sign-in asks for this account's sites only, not for everything wrangler can do.
    expect(pages.calls.find(c => c[0] === 'login')).toEqual(['login', '--device', '--browser=false', '--scopes', 'account:read', 'user:read', 'pages:write'])
    pages.enterCode!()
    const view = await signing
    expect(view).toMatchObject({ url: expect.stringMatching(/pages\.dev$/) })
    expect(view.signing ?? view.device).toBeUndefined()
    expect(readFileSync(guide.logFile(target), 'utf8')).not.toContain('KITE-2468')
  })

  it('changes from the code to this computer’s browser without an error', async () => {
    const { guide, target, opened } = await setup()
    await guide.start(target, 'cloudflare')
    const first = guide.signIn(target, true)
    await vi.waitFor(() => expect(guide.view(target, 'cloudflare').device).toBeDefined())
    const second = guide.signIn(target)
    expect(guide.view(target, 'cloudflare').device).toBeUndefined()
    await first
    expect(opened).toHaveLength(1)
    expect((await second).stop).toBeUndefined()
  })

  it('names the account in the question after Planaria was closed and opened', async () => {
    const { target, pages, approve, make } = await setup()
    pages.signedIn = true
    approve.mockResolvedValueOnce(false)
    expect((await make().start(target, 'cloudflare')).stop?.code).toBe('approval')
    expect((await make().start(target, 'cloudflare')).stop).toBeUndefined()
    expect(approve.mock.calls[1].join('\n')).toContain('Paper Kite Studio')
  })

  it('reads wrangler’s answer behind a warning', () => {
    const warning = '\u001b[33m▲ \u001b[43;33m[\u001b[43;30mWARNING\u001b[43;33m]\u001b[0m Proxy environment variables detected.\n\n'
    expect(answerIn(warning + '[\n  { "Project Name": "kites" }\n]\n', '[', ']')).toEqual([{ 'Project Name': 'kites' }])
    expect(answerIn(warning + '[]\n', '[', ']')).toEqual([])
    expect(answerIn(warning + '{"loggedIn":true}', '{', '}')).toEqual({ loggedIn: true })
    expect(answerIn(warning, '[', ']')).toBeUndefined()
  })

  it('shows only Cloudflare’s own page with a code', () => {
    const says = (page: string) => devicePrompt('To authorize Wrangler, please visit:\n\n  ' + page + '\n\nand enter the code:\n\n  ABCD-1234\n\nYou have')
    expect(says('https://dash.cloudflare.com/oauth2/device')).toEqual({ url: 'https://dash.cloudflare.com/oauth2/device', code: 'ABCD-1234' })
    for (const page of ['https://dash.cloudflare.com.example.invalid/x', 'https://cloudflare.com@example.invalid/', 'http://dash.cloudflare.com/x', 'https://notcloudflare.com/x']) expect(says(page)).toBeUndefined()
    expect(devicePrompt('please visit:\n\n  https://dash.cloudflare.com/device\n\nand enter the code:\n\n  ABCD')).toBeUndefined()
  })

  it('continues by itself when the owner signed in elsewhere', async () => {
    const { guide, target, pages } = await setup()
    await guide.start(target, 'cloudflare')
    pages.signedIn = true
    await vi.waitFor(() => expect(guide.view(target, 'cloudflare').releases).toHaveLength(1), { timeout: 8000 })
  })

  it('publishes nothing without approval and never touches a site it did not create', async () => {
    const { guide, target, pages, approve } = await setup()
    pages.signedIn = true
    approve.mockResolvedValueOnce(false)
    expect((await guide.start(target, 'cloudflare')).stop?.code).toBe('approval')
    expect(pages.sites.size).toBe(0)
    pages.sites.set('paper-kite', { domain: 'paper-kite.pages.dev', files: new Map([['/index.html', Buffer.from('theirs')]]) })
    expect((await guide.start(target, 'cloudflare')).stop).toEqual({ step: 'publish', code: 'name-taken', params: { name: 'paper-kite' } })
    expect(pages.sites.get('paper-kite')!.files.get('/index.html')!.toString()).toBe('theirs')
    guide.choose(target, 'cloudflare', { site: 'other-kite' })
    expect((await guide.start(target, 'cloudflare')).stop).toBeUndefined()
  })

  it('goes on publishing a site it published from another computer, but not one with a stranger’s marker', async () => {
    const { guide, target, pages, approve } = await setup()
    pages.signedIn = true
    const head = (await git(['rev-parse', 'HEAD'], target.cwd)).trim()
    const marker = (commit: string) => new Map([['/index.html', Buffer.from('older')], ['/release.json', Buffer.from(JSON.stringify({ release: 'r', commit }))]])
    pages.sites.set('paper-kite', { domain: 'paper-kite.pages.dev', files: marker('f'.repeat(40)) })
    expect((await guide.start(target, 'cloudflare')).stop?.code).toBe('name-taken')
    pages.sites.set('paper-kite', { domain: 'paper-kite.pages.dev', files: marker(head) })
    const view = await guide.start(target, 'cloudflare')
    expect(view.stop).toBeUndefined()
    expect(approve.mock.calls.at(-1)!.join('\n')).toContain('published this product to this address before, from another computer')
    expect(pages.sites.get('paper-kite')!.files.get('/index.html')!.toString()).not.toBe('older')
  })

  it('keeps finished steps after a failed upload, then updates and restores the public version', async () => {
    const { guide, target, pages } = await setup()
    pages.signedIn = true
    pages.failDeploy = 'TypeError: fetch failed'
    const failed = await guide.start(target, 'cloudflare')
    expect(failed.stop).toEqual({ step: 'publish', code: 'offline', params: { service: 'Cloudflare' } })
    expect(states(failed)).toMatchObject({ save: 'done', test: 'done', build: 'done', check: 'done', account: 'done', publish: 'failed' })
    const first = await guide.start(target, 'cloudflare')
    writeFileSync(join(target.cwd, 'style.css'), 'body{color:blue}')
    const second = await guide.start(target, 'cloudflare')
    expect(second.releases).toHaveLength(2)
    const css = () => pages.sites.get('paper-kite')!.files.get('/style.css')!.toString()
    expect(css()).toBe('body{color:blue}')
    const back = await guide.rollback(target, 'cloudflare', first.releases[0].id)
    expect(css()).toContain('--teal')
    expect(back.releases[0]).toMatchObject({ state: 'live', restores: first.releases[0].id })
  })

  it('says so when the public address does not show the new version', async () => {
    const { guide, target, pages } = await setup()
    pages.signedIn = true
    pages.stale = 50
    const view = await guide.start(target, 'cloudflare')
    expect(view.stop).toEqual({ step: 'verify', code: 'unseen' })
    pages.stale = 0
    const deploys = pages.calls.filter(c => c[1] === 'deploy').length
    expect((await guide.start(target, 'cloudflare')).stop).toBeUndefined()
    expect(pages.calls.filter(c => c[1] === 'deploy')).toHaveLength(deploys)
  })

  it('lets the owner choose between several accounts', async () => {
    const { guide, target, pages } = await setup()
    pages.signedIn = true
    pages.accounts = [pages.accounts[0], { id: 'b'.repeat(32), name: 'Second' }]
    const view = await guide.start(target, 'cloudflare')
    expect(view.stop?.code).toBe('choose-account')
    expect(view.accounts).toHaveLength(2)
    guide.choose(target, 'cloudflare', { cloudflare: accountId })
    expect((await guide.start(target, 'cloudflare')).stop).toBeUndefined()
  })

  it('uses the account from the infrastructure profile without a question, and stops when somebody else is signed in', async () => {
    const bound = { id: accountId, name: 'Kite club' }
    const { guide, target, pages } = await setup('webapp', { bound: () => bound, counting: () => ({ measurementId: 'G-KITE1234', propertyId: '4100200', label: 'Kite site' }) })
    pages.signedIn = true
    const own = pages.accounts
    pages.accounts = [{ id: 'b'.repeat(32), name: 'Second' }]
    const stopped = await guide.start(target, 'cloudflare')
    expect(stopped.stop).toEqual({ step: 'account', code: 'other-account', params: { name: 'Kite club' } })
    expect(pages.sites.size).toBe(0)
    pages.accounts = [{ id: 'b'.repeat(32), name: 'Second' }, ...own]
    const view = await guide.start(target, 'cloudflare')
    expect(view.stop).toBeUndefined()
    expect(view).toMatchObject({ bound, counting: { propertyId: '4100200' }, choices: { cloudflare: accountId } })
  })

  it('refuses unknown channels, pages and a second launch at the same time', async () => {
    const { guide, target } = await setup()
    expect(() => guide.view(target, 'constructor')).toThrow('Choose where')
    await expect(guide.openLink('toString')).rejects.toThrow('Unknown page')
    const first = guide.start(target, 'rehearsal')
    await expect(guide.start(target, 'cloudflare')).rejects.toThrow('Wait for the current launch')
    guide.stop(target)
    expect((await first).stop?.code).toBe('stopped')
    expect(existsSync(join(target.cwd, 'server.mjs'))).toBe(true)
  })
})

describe('launch guide · visit counting', () => {
  // The visit itself is a stand-in: it reads the real page the guide serves and reports what a browser would ask for.
  // The website stand-in answers through the guide's own fetch; the rehearsal is a real local server.
  let read: typeof fetch = fetch
  const pretend = (sent: (url: string) => { url: string; body?: string }[] = () => []) => vi.fn(async (url: string, { offline }: { nonce: string; offline: boolean }) => {
    const html = await (await read(url + '/')).text()
    const loader = await read(url + '/planaria-analytics.js').then(r => r.ok ? r.text() : '')
    const script = /script: ?"([^"]+)"|"script":"([^"]+)"/.exec(loader)
    return { banner: html.includes('/planaria-analytics.js') && loader.includes('planaria-consent'), before: [], tested: true,
      after: script ? [{ url: script[1] ?? script[2] }, ...(offline ? [] : sent(url))] : [] }
  })

  afterEach(() => { read = fetch })

  it('stops to ask how visits are counted, then rehearses the bar and the tag without sending anything', async () => {
    const visit = pretend()
    const { guide, target } = await setup('webapp', { visit }, false)
    const asked = await guide.start(target, 'rehearsal')
    expect(asked.stop).toEqual({ step: 'analytics', code: 'analytics' })
    expect(states(asked)).toMatchObject({ save: 'done', test: 'done', analytics: 'you', build: 'waiting' })
    expect(() => guide.choose(target, 'rehearsal', { analytics: { provider: 'ga4', measurementId: 'nope' } })).toThrow('Check the analytics IDs.')
    guide.choose(target, 'rehearsal', { analytics: { provider: 'ga4', measurementId: 'G-KITE1234' } })
    // One decision for both: the website gets the same choice.
    expect(guide.view(target, 'cloudflare').choices.analytics).toEqual({ provider: 'ga4', measurementId: 'G-KITE1234' })
    const view = await guide.start(target, 'rehearsal')
    expect(view.stop).toBeUndefined()
    expect(view.steps.find(s => s.id === 'build')!.note!.text).toContain('consent bar and counting tag are on {pages} pages')
    expect(view.measured).toMatchObject({ state: 'rehearsed', provider: 'ga4' })
    expect(visit).toHaveBeenCalledTimes(1)
    expect(visit.mock.calls[0][1]).toMatchObject({ offline: true })
    const home = await (await fetch(view.url! + '/')).text()
    expect(home).toContain('<script src="/planaria-analytics.js" defer></script>')
    expect(await (await fetch(view.url! + '/planaria-analytics.js')).text()).toContain('https://www.googletagmanager.com/gtag/js?id=G-KITE1234')
  })

  it('changes the tag when the owner changes the service, and counts nothing when told not to', async () => {
    const visit = pretend()
    const { guide, target } = await setup('webapp', { visit }, false)
    guide.choose(target, 'rehearsal', { analytics: { provider: 'gtm', containerId: 'GTM-KITE12' } })
    let view = await guide.start(target, 'rehearsal')
    expect(view.measured?.state).toBe('rehearsed')
    guide.choose(target, 'rehearsal', { analytics: { provider: 'posthog', projectKey: 'phc_' + 'k'.repeat(30), region: 'eu' } })
    expect(guide.view(target, 'rehearsal').measured).toBeUndefined()
    view = await guide.start(target, 'rehearsal')
    expect(view.steps.find(s => s.id === 'analytics')!.note).toEqual({ text: 'Counting with {service}.', params: { service: 'PostHog' } })
    expect(await (await fetch(view.url! + '/planaria-analytics.js')).text()).toContain('https://eu-assets.i.posthog.com/static/array.js')
    guide.choose(target, 'rehearsal', { analytics: { provider: 'none' } })
    view = await guide.start(target, 'rehearsal')
    expect(view.measured?.state).toBe('off')
    expect((await fetch(view.url! + '/planaria-analytics.js')).status).toBe(404)
    expect(await (await fetch(view.url! + '/')).text()).not.toContain('planaria-analytics')
    expect(visit).toHaveBeenCalledTimes(2)
  })

  it('on the website sees the test visit arrive, or asks the owner to look, or says it has not arrived', async () => {
    const hits = (url: string) => [{ url: 'https://region1.google-analytics.com/g/collect?v=2&tid=G-KITE1234&en=page_view&dl=' + encodeURIComponent(url) },
      { url: 'https://region1.google-analytics.com/g/collect?v=2&tid=G-KITE1234&en=planaria_test' }]
    let seen = 0
    let waiting: unknown
    const check = vi.fn(async (_nonce: string) => {
      if (++seen === 1) return false
      // While it looks again, the step says it is still waiting rather than that nothing came.
      waiting = (await guide.view(target, 'cloudflare')).steps.find(s => s.id === 'data')
      return true
    })
    const arrival = vi.fn(async () => ({ check }))
    const { guide, target, pages } = await setup('webapp', { visit: pretend(hits), arrival, pace: { watch: 5, verify: [0, 1, 1], arrive: [0, 0, 0] } }, false)
    read = pages.fetch
    expect(guide.counts(target)).toBeUndefined()
    guide.choose(target, 'cloudflare', { site: 'kites-test', hidden: true, analytics: { provider: 'ga4', measurementId: 'G-KITE1234', propertyId: '123456' } })
    expect(guide.counts(target)).toBe('123456')
    await guide.start(target, 'cloudflare')
    let view = await guide.signIn(target)
    expect(view.stop).toBeUndefined()
    expect(view.measured).toMatchObject({ state: 'arrived', provider: 'ga4' })
    expect(view.steps.find(s => s.id === 'data')!.note).toEqual({ text: 'The test visit arrived in {service}.', params: { service: 'Google Analytics' } })
    expect(waiting).toMatchObject({ state: 'running', note: { text: 'Still waiting for the test visit to show in {service}. New projects can take a few minutes.' } })
    expect(guide.measured(target)?.state).toBe('arrived')
    // The baseline comes before the visit, so an older test visit cannot count.
    expect(arrival.mock.invocationCallOrder[0]).toBeLessThan(check.mock.invocationCallOrder[0])
    expect(check.mock.calls[0][0]).toMatch(/^[a-f0-9]{12}$/)

    // Without a way to read the service, the owner looks and says so.
    arrival.mockResolvedValue(undefined as never)
    writeFileSync(join(target.cwd, 'NOTES.md'), 'v2')
    view = await guide.start(target, 'cloudflare')
    expect(view.stop).toEqual({ step: 'data', code: 'see-data', params: { service: 'Google Analytics', event: 'planaria_test', link: 'ga4Realtime' } })
    expect(view.measured?.state).toBe('sent')
    view = await guide.start(target, 'cloudflare', 'data')
    expect(view.stop).toBeUndefined()
    expect(view.measured?.state).toBe('confirmed')

    // Read, but it never came.
    arrival.mockResolvedValue({ check: async () => false } as never)
    writeFileSync(join(target.cwd, 'NOTES.md'), 'v3')
    view = await guide.start(target, 'cloudflare')
    expect(view.stop).toEqual({ step: 'data', code: 'no-data', params: { service: 'Google Analytics' } })
  })

  it('stops when a visit is counted twice or data leaves before consent', async () => {
    const twice = (url: string) => [0, 1].map(() => ({ url: 'https://region1.google-analytics.com/g/collect?v=2&tid=G-KITE1234&en=page_view&dl=' + encodeURIComponent(url) }))
    const { guide, target, pages } = await setup('webapp', { visit: pretend(twice), arrival: async () => undefined }, false)
    read = pages.fetch
    guide.choose(target, 'cloudflare', { site: 'kites-test', analytics: { provider: 'gtm', containerId: 'GTM-KITE12', measurementId: 'G-KITE1234' } })
    await guide.start(target, 'cloudflare')
    const view = await guide.signIn(target)
    expect(view.stop).toEqual({ step: 'data', code: 'double-count', params: { detail: '2' } })
    expect(guide.repair(target, 'cloudflare')).toContain('counts each visit more than once')
  })
})

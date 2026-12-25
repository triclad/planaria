import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { translate } from '../src/main/domain/language'
import { publishMessages } from '../src/main/domain/locales/publish'
import { bundleProblem, highestVersion, playProblem, standing, type PlayState } from '../src/main/domain/play'
import { StepStop, type PublishView } from '../src/main/domain/publish'
import { serviceAccountToken } from '../src/main/integrations/ga4'
import { createStarter } from '../src/main/products/bootstrap'
import { readBundle, zipEntries } from '../src/main/publish/aab'
import { gradleVersion } from '../src/main/publish/android-template'
import { runCommand, type RunCommand } from '../src/main/publish/commands'
import { PublishGuide, type PublishHost, type PublishTarget } from '../src/main/publish/guide'
import { keyAccess, packKey, PlayStore, serviceKey, unpackKey } from '../src/main/publish/play'
import { gitWithEnv } from '../src/main/workspaces/worktrees'
import { bundle, library, type Made } from './helpers/bundle'
import { FakePlay } from './helpers/play.mjs'

vi.setConfig({ testTimeout: 40_000 })
const git = gitWithEnv(process.env)
const appId = 'app.paperkite.mobile'
const temp = () => mkdtempSync(join(tmpdir(), 'play guide-'))
const open: PublishGuide[] = []
afterEach(() => { while (open.length) open.pop()!.close() })

/** A product in the guide with a stand-in build: it packs the version, the app's source and what the test asks for. */
async function setup(made: Made = {}, over: Partial<PublishHost> = {}) {
  const root = temp()
  const { product, workspace } = await createStarter({ name: 'Paper kite', slug: 'paper-kite', template: 'webapp', prompt: 'A list of kites.' }, join(root, 'products'), join(root, 'workspaces'), git)
  const play = new FakePlay(appId)
  const key = { saved: undefined as string | undefined }
  const builds: { cwd: string; version: number }[] = []
  const run: RunCommand = async (file, args, options) => {
    if (args.includes(':app:bundleRelease')) {
      const version = Number(options.env.PLANARIA_VERSION_CODE)
      builds.push({ cwd: options.cwd, version })
      const source = readFileSync(join(options.cwd, 'app', 'src', 'main', 'kotlin', 'app', 'paperkite', 'mobile', 'MainActivity.kt'))
      const out = join(options.cwd, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab')
      mkdirSync(dirname(out), { recursive: true })
      writeFileSync(out, bundle({ appId, version, ...made, files: { ...made.files, 'base/source.kt': source } }))
      return { code: 0, output: '' }
    }
    if (args[0] === '-genkeypair') writeFileSync(args[args.indexOf('-keystore') + 1], 'key')
    if (file.includes('jdk')) return { code: 0, output: 'jar verified.' }
    return runCommand(file, args, options)
  }
  const approve = vi.fn(async (_title: string, _detail: string) => true)
  const host: PublishHost = {
    env: process.env, node: process.execPath, root: join(root, 'publish'), git, fetch: play.fetch, run, approve, open: async () => {},
    text: (text, params) => translate('en', publishMessages, text, params), changed() {}, pace: { watch: 5, verify: [0, 1, 1] },
    toolchain: () => ({ java: join(root, 'jdk'), sdk: join(root, 'sdk') }),
    vault: () => ({ protect: value => Buffer.from(value), reveal: value => String(value) }),
    play: choice => { const saved = choice.play === 'key' ? unpackKey(key.saved) : undefined; return saved && keyAccess(saved, play.fetch) },
    playWays: () => ({ key: unpackKey(key.saved)?.email, gcloud: false }), ...over
  }
  const launcher = join(host.root, 'tools', 'gradle-' + gradleVersion, 'lib', 'gradle-gradle-cli-main-' + gradleVersion + '.jar')
  mkdirSync(dirname(launcher), { recursive: true }); writeFileSync(launcher, '')
  const target: PublishTarget = { product: product.id, name: product.name, addedAt: product.addedAt, cwd: workspace.path, workspace: workspace.id, starter: true }
  const guide = new PublishGuide(host)
  open.push(guide)
  guide.choose(target, 'android', { appId })
  const start = (done?: string) => guide.start(target, 'android', done)
  const store = () => dirname(guide.storeFolder(target))
  const source = join(workspace.path, 'android', 'app', 'src', 'main', 'kotlin', 'app', 'paperkite', 'mobile', 'MainActivity.kt')
  /** The owner's part up to the first upload, done by hand in Play Console. */
  const firstUpload = async () => {
    expect((await start()).stop?.code).toBe('play-account')
    expect((await start('play-account')).stop?.code).toBe('play-app')
    play.uploadByHand(readFileSync(join(store(), 'app-release.aab')), 1)
    const view = await start('play-app')
    expect(view.stop?.code).toBe('play-key')
    return view
  }
  const connect = () => { key.saved = packKey(serviceKey(play.keyFile)); guide.choose(target, 'android', { play: 'key' }); return start() }
  return { root, play, key, builds, approve, guide, target, start, store, source, firstUpload, connect }
}
const step = (view: PublishView, id: string) => view.steps.find(s => s.id === id)!
const stop = async (work: Promise<unknown>) => work.then(() => 'none', error => error instanceof StepStop ? error.code : String(error))

describe('Android bundle · read from the finished file', () => {
  const write = (made: Made) => { const file = join(temp(), 'app-release.aab'); writeFileSync(file, bundle(made)); return file }

  it('reads ID, version, target level, permissions and native libraries', () => {
    const facts = readBundle(write({ version: 300, permissions: ['android.permission.INTERNET', 'android.permission.CAMERA', appId + '.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'],
      files: { 'feature/lib/x86_64/old.so': library(4096), 'base/lib/arm64-v8a/new.so': library(16384), 'base/lib/armeabi-v7a/small.so': library(4096) } }))
    expect(facts).toEqual({ appId, version: 300, targetApi: 36, debuggable: false, permissions: ['android.permission.CAMERA', 'android.permission.INTERNET'], smallPages: ['old.so'] })
    expect(() => readBundle(join(__dirname, 'play.test.ts'))).toThrow('Not a readable Android App Bundle')
    expect(() => zipEntries(Buffer.alloc(10))).toThrow('Not a readable')
  })

  it('names the rule a file breaks', () => {
    const problem = (made: Made, version = 1) => bundleProblem(readBundle(write(made)), { appId, version })
    expect(problem({})).toBeUndefined()
    expect(problem({ appId: 'app.other.mobile' })).toEqual({ code: 'aab-id', params: { found: 'app.other.mobile', id: appId } })
    expect(problem({ target: 35 })).toEqual({ code: 'aab-target', params: { found: 35, needed: 36 } })
    expect(problem({ app: { debuggable: 'true' } })?.code).toBe('aab-debug')
    expect(problem({ app: { testOnly: 'true' } })?.code).toBe('aab-debug')
    expect(problem({ files: { 'base/lib/x86_64/old.so': library(4096) } })).toEqual({ code: 'aab-pages', params: { file: 'old.so' } })
    expect(problem({ version: 2 })?.code).toBe('bundle')
  })
})

describe('Google Play · rules', () => {
  const state = (over: Partial<PlayState> = {}): PlayState => ({ track: 'internal', bundles: [{ version: 4, sha256: 'AA' }], releases: [], ...over })
  it('tells what testers get apart', () => {
    expect(standing(state({ releases: [{ status: 'completed', versions: [4] }] }), 4, 'aa')).toBe('serving')
    expect(standing(state({ releases: [{ status: 'draft', versions: [4] }] }), 4, 'aa')).toBe('draft')
    expect(standing(state(), 4, 'aa')).toBe('unreleased')
    expect(standing(state(), 4, 'bb')).toBe('different')
    expect(standing(state(), 5, 'aa')).toBe('absent')
    expect(highestVersion(state({ releases: [{ status: 'halted', versions: [9] }] }))).toBe(9)
    expect(highestVersion({ track: 'qa', bundles: [], releases: [] })).toBe(0)
  })
  it('turns Google’s answers into something the owner can act on', () => {
    expect(playProblem(403, 'The caller does not have permission')).toBe('play-denied')
    expect(playProblem(403, 'Google Play Android Developer API has not been used in project 12 before or it is disabled.')).toBe('play-api')
    expect(playProblem(404, 'Package not found: app.x.y.')).toBe('play-missing')
    expect(playProblem(403, 'Version code 3 has already been used.')).toBe('play-version')
    expect(playProblem(403, 'APK has not been signed with the upload certificate')).toBe('play-signature')
    expect(playProblem(400, 'There are changes in review.')).toBe('play-review')
    expect(playProblem(400, 'Something new')).toBe('play-refused')
  })
})

describe('Google Play · access', () => {
  it('accepts only a service account key and keeps three fields of it', () => {
    const play = new FakePlay(appId)
    const key = serviceKey(play.keyFile)
    expect(Object.keys(key)).toEqual(['email', 'id', 'key'])
    const packed = packKey(key)
    // The keychain store takes one line without spaces and at most 4,096 characters.
    expect(packed).toMatch(/^[\w-]{100,4096}$/)
    expect(unpackKey(packed)).toEqual(key)
    expect(unpackKey('nonsense')).toBeUndefined()
    const other = (change: object) => JSON.stringify({ ...JSON.parse(play.keyFile), ...change })
    for (const text of ['', '{}', other({ type: 'authorized_user' }), other({ client_email: 'me@example.invalid' }), other({ private_key: 'x' })])
      expect(() => serviceKey(text)).toThrow('This is not a service account key')
  })

  it('signs in at Google only, whatever address the key file names, and never writes a token to the log', async () => {
    const play = new FakePlay(appId)
    play.uploadByHand(Buffer.from('one'), 1)
    const asked: string[] = [], lines: string[] = []
    const request = (async (url: string, init?: RequestInit) => { asked.push(new URL(url).host); return play.fetch(url, init) }) as typeof fetch
    const signal = new AbortController().signal
    const store = new PlayStore({ appId, access: keyAccess(serviceKey(play.keyFile), request), fetch: request, signal, log: text => { lines.push(text) } })
    expect((await store.look()).bundles).toHaveLength(1)
    expect([...new Set(asked)]).toEqual(['oauth2.googleapis.com', 'androidpublisher.googleapis.com'])
    // A look takes its edit back.
    expect(play.calls).toEqual(['token', 'POST edits', 'GET bundles', 'GET tracks', 'DELETE edit'])
    play.invited = false
    expect(await stop(store.look())).toBe('play-denied')
    expect(lines.join('')).toContain('does not have permission')
    expect(lines.join('')).not.toMatch(/ya29|PRIVATE/)
    const stranger = new FakePlay(appId)
    expect(await stop(keyAccess(serviceKey(stranger.keyFile), request).token(signal))).toBe('play-denied')
  })

  it('can use a profile’s gcloud sign-in for the service account instead of a key', async () => {
    const home = temp(), account = 'planaria@paper-kite.iam.gserviceaccount.com', scope = 'https://www.googleapis.com/auth/androidpublisher'
    const asked: { url: string; body?: string }[] = []
    const gcloud = vi.fn(async (args: string[]) => args[1] === 'list' ? 'max@example.invalid\n' : 'source-token')
    const request = async (url: string, init: RequestInit) => {
      asked.push({ url, body: init.body as string })
      return Response.json(url.includes('userinfo') ? { email: 'max@example.invalid', email_verified: true } : { accessToken: 'short-token' })
    }
    const env = { HOME: home, CLOUDSDK_CONFIG: join(home, '.config', 'gcloud'), PATH: dirname(process.execPath) }
    expect(await serviceAccountToken(env, account, scope, { gcloud, fetch: request })).toBe('short-token')
    expect(asked.at(-1)!.url).toContain('/serviceAccounts/' + account + ':generateAccessToken')
    expect(JSON.parse(asked.at(-1)!.body!)).toEqual({ scope: [scope], lifetime: '600s' })
    await expect(serviceAccountToken(env, account, scope, { gcloud: async () => '', fetch: request })).rejects.toThrow('Sign in to gcloud')
    await expect(serviceAccountToken({ PATH: '/bin' }, account, scope, { gcloud, fetch: request })).rejects.toThrow('named profile')
  })
})

describe('launch guide · internal test', () => {
  it('checks the first upload the owner made by hand, then sends and reads back later versions itself', async () => {
    const { play, approve, source, guide, target, start, firstUpload, connect } = await setup({ permissions: ['android.permission.INTERNET'] })
    await firstUpload()
    let view = await connect()
    expect(view.stop?.code).toBe('play-try')
    expect(step(view, 'inspect').note).toMatchObject({ params: { version: 1, target: 36, permissions: 'INTERNET' } })
    expect(step(view, 'upload').note?.text).toBe('Google Play already has exactly this file.')
    expect(step(view, 'verify').note?.params).toEqual({ version: 1 })
    expect(approve).not.toHaveBeenCalled()
    expect(guide.tested(target)).toBe(1)
    expect((await start('play-try')).stop?.code).toBe('play-submit')

    writeFileSync(source, readFileSync(source, 'utf8') + '\n// second\n')
    view = await start()
    expect(view.stop?.code).toBe('play-try')
    expect(approve).toHaveBeenCalledTimes(1)
    expect(approve.mock.calls[0][0]).toBe('Give version 2 to your testers?')
    expect(approve.mock.calls[0][1]).toContain(appId)
    expect(approve.mock.calls[0][1]).toContain(play.email)
    expect(play.releases).toEqual([{ name: '1.1', versionCodes: ['2'], status: 'completed' }])
    expect(view.releases.map(r => [r.version, r.state])).toEqual([[2, 'live'], [1, 'replaced']])
  })

  it('sends nothing without approval', async () => {
    const { play, approve, source, start, firstUpload, connect } = await setup()
    await firstUpload(); await connect()
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// second\n')
    approve.mockResolvedValueOnce(false)
    expect((await start()).stop?.code).toBe('play-approval')
    expect(play.bundles).toHaveLength(1)
    expect((await start()).stop?.code).toBe('play-try')
    expect(play.bundles).toHaveLength(2)
  })

  it('does not count the owner’s word about an earlier version for a newer one', async () => {
    const { play, source, start, firstUpload, connect } = await setup()
    await firstUpload(); await connect()
    expect((await start('play-try')).stop?.code).toBe('play-submit')
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// second\n')
    expect((await start('play-submit')).stop?.code).toBe('play-try')
    expect(play.bundles).toHaveLength(2)
    expect((await start('play-try')).stop?.code).toBe('play-submit')
    const view = await start('play-submit')
    expect(view.stop).toBeUndefined()
    expect(view.steps.every(s => s.state === 'done')).toBe(true)
  })

  it('leaves a draft while the app is not set up, and says whose turn it is', async () => {
    const { play, source, start, guide, target, firstUpload, connect } = await setup()
    await firstUpload(); await connect()
    play.setUp = false
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// second\n')
    const view = await start()
    expect(view.stop).toMatchObject({ code: 'play-draft', params: { version: 2 } })
    expect(play.releases.map(r => [r.versionCodes[0], r.status])).toEqual([['1', 'completed'], ['2', 'draft']])
    expect(guide.tested(target)).toBe(1)
    play.startDraft()
    expect((await start()).stop?.code).toBe('play-try')
    expect(guide.tested(target)).toBe(2)
  })

  it('takes the next number after the highest one Google has seen', async () => {
    const { play, builds, source, start, firstUpload, connect } = await setup()
    await firstUpload(); await connect()
    play.bundles.push({ versionCode: 41, sha256: 'from another computer' })
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// second\n')
    expect((await start()).stop?.code).toBe('play-try')
    expect(builds.at(-1)!.version).toBe(42)
    // The number is taken between the build and the upload: nothing is replaced, and trying again builds a new one.
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// third\n')
    let raced = false
    const answer = play.answer.bind(play)
    play.answer = (method, url, headers, body) => {
      if (builds.at(-1)!.version === 43 && !raced) { raced = true; play.bundles.push({ versionCode: 43, sha256: 'someone else' }) }
      return answer(method, url, headers, body)
    }
    expect((await start()).stop?.code).toBe('play-version')
    expect((await start()).stop?.code).toBe('play-try')
    expect(builds.at(-1)!.version).toBe(44)
    expect(play.bundles.find(b => b.versionCode === 43)!.sha256).toBe('someone else')
  })

  it('says what is missing when Google Play does not let it in', async () => {
    const { play, start, firstUpload, connect } = await setup()
    await firstUpload()
    play.apiEnabled = false
    expect((await connect()).stop?.code).toBe('play-api')
    play.apiEnabled = true; play.invited = false
    expect((await start()).stop).toMatchObject({ step: 'play-key', code: 'play-denied', params: { email: play.email } })
    play.invited = true; play.app = 'app.other.mobile'
    expect((await start()).stop).toMatchObject({ code: 'play-missing', params: { id: appId } })
    play.app = appId
    expect((await start()).stop?.code).toBe('play-try')
  })

  it('does not pull earlier changes out of Google’s review', async () => {
    const { play, source, start, firstUpload, connect } = await setup()
    await firstUpload(); await connect()
    play.inReview = true
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// second\n')
    expect((await start()).stop?.code).toBe('play-review')
    expect(play.withdrawn).toBeUndefined()
    play.inReview = false
    expect((await start()).stop?.code).toBe('play-try')
  })

  it('lets the owner keep uploading by hand and does not claim to have checked it', async () => {
    const { play, source, guide, target, start, firstUpload } = await setup()
    await firstUpload()
    guide.choose(target, 'android', { play: 'hand' })
    let view = await start()
    expect(view.stop?.code).toBe('play-try')
    expect(step(view, 'upload').note?.text).toBe('You uploaded this version yourself.')
    expect(step(view, 'verify').note?.text).toContain('Not checked')
    expect(guide.tested(target)).toBeUndefined()
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// second\n')
    view = await start()
    expect(view.stop).toMatchObject({ code: 'play-hand', params: { version: 2 } })
    expect((await start('upload')).stop?.code).toBe('play-try')
    expect(play.calls).toEqual([])
  })

  it('stops before the store when the file breaks a rule, and builds again after the repair', async () => {
    const made: Made = { target: 34 }
    const { builds, guide, target, start } = await setup(made)
    expect((await start()).stop).toMatchObject({ step: 'inspect', code: 'aab-target', params: { found: 34, needed: 36 } })
    expect(guide.repair(target, 'android')).toContain('Set targetSdk')
    made.target = 36
    expect((await start()).stop?.code).toBe('play-account')
    expect(builds.map(b => b.version)).toEqual([1, 2])
  })

  it('sends earlier work again under a higher number, from its own commit, and cleans up', async () => {
    const { play, builds, approve, source, guide, target, start, firstUpload, connect } = await setup()
    await firstUpload(); await connect()
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// broken work\n')
    const view = await start()
    const first = view.releases.find(r => r.version === 1)!
    approve.mockResolvedValueOnce(false)
    await guide.rollback(target, 'android', first.id)
    expect(play.bundles).toHaveLength(2)
    const again = await guide.rollback(target, 'android', first.id)
    expect(approve.mock.calls.at(-1)![0]).toBe('Send the earlier version 1 to your testers again?')
    expect(again.releases.map(r => [r.version, r.state, r.restores])).toEqual([[3, 'live', first.id], [2, 'replaced', undefined], [1, 'replaced', undefined]])
    expect(play.releases.map(r => r.versionCodes)).toEqual([['3']])
    const sent = zipEntries(readFileSync(join(dirname(guide.storeFolder(target)), 'app-release.aab'))).get('base/source.kt')!().toString()
    expect(sent).not.toContain('broken work')
    // The product's own folder still has the newer work, and the temporary copy is gone.
    expect(readFileSync(source, 'utf8')).toContain('broken work')
    expect(existsSync(builds.at(-1)!.cwd)).toBe(false)
    expect((await git(['worktree', 'list', '--porcelain'], target.cwd)).match(/^worktree /gm)).toHaveLength(2)
  })

  it('builds again when the finished file of a launch is gone', async () => {
    const { builds, start, store } = await setup()
    expect((await start()).stop?.code).toBe('play-account')
    rmSync(join(dirname(store()), 'builds'), { recursive: true })
    expect((await start('play-account')).stop?.code).toBe('play-app')
    expect(builds.map(b => b.version)).toEqual([1, 2])
  })

  it('needs access to Google Play to send an earlier version again', async () => {
    const { key, source, guide, target, start, firstUpload, connect } = await setup()
    await firstUpload(); await connect()
    writeFileSync(source, readFileSync(source, 'utf8') + '\n// second\n')
    const { releases } = await start()
    key.saved = undefined
    await expect(guide.rollback(target, 'android', releases[1].id)).rejects.toThrow('Let Planaria send versions to Google Play')
  })
})

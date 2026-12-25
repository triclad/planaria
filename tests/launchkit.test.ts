import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { load } from 'js-yaml'
import { translate } from '../src/main/domain/language'
import { releaseMessages } from '../src/main/domain/locales/release'
import { needNames, pageNeeds, slotNames, type ReleaseAction } from '../src/main/domain/release'
import { ReleaseCenter } from '../src/main/release/center'
import type { Run } from '../src/main/release/github'
import { ownLaunchkit, terraformSums, terraformTool, terraformVersion } from '../src/main/release/launchkit'
import { profileRuntime } from '../src/main/terminals/profile-env'
import type { StartOptions } from '../src/main/terminals/pty-manager'
import { LanguageContext } from '../src/renderer/src/i18n'
import { ReleaseNeeds } from '../src/renderer/src/ReleaseNeeds'
import { strangers } from '../scripts/check-contents.mjs'
import { findPython, tooNewForMacs } from '../scripts/pack-launchkit.mjs'
import { zip } from './helpers/bundle'

const exe = (name: string) => process.platform === 'win32' ? name + '.exe' : name
const folder = () => mkdtempSync(join(tmpdir(), 'launchkit-'))
const put = (dir: string, name: string) => { mkdirSync(dir, { recursive: true }); const file = join(dir, exe(name)); writeFileSync(file, '', { mode: 0o700 }); return file }
const service = 'operator@fictional-ops.iam.gserviceaccount.com'

function product(options: { own?: string; path?: string[]; tools?: ReturnType<typeof terraformTool>; run?: Run } = {}) {
  const root = folder()
  const runtime = profileRuntime(root, { id: 'sample', name: 'Studio' }, { PATH: (options.path ?? []).join(delimiter) })
  // Other tools of this computer must not decide what the test finds.
  runtime.env.PATH = (options.path ?? []).join(delimiter)
  const target = { product: 'example', cwd: runtime.directory }
  writeFileSync(join(target.cwd, 'launch.yaml'), 'version: 1\nproduct: {name: Example, slug: example}\ngoogle: {gcp_project: fictional-app}\n')
  const host = {
    launchkit: options.own, tools: options.tools, approve: vi.fn(async () => true), changed: vi.fn(), open: vi.fn(), agent: vi.fn(),
    selectEvidence: vi.fn(), terminal: vi.fn((_t: unknown, _p: NonNullable<StartOptions['program']>, _e: Record<string, string>) => 'pty')
  }
  const center = new ReleaseCenter(runtime, host, options.run)
  center.configure({ agent: service, ops: 'fictional-ops' })
  writeFileSync(join(runtime.env.CLOUDSDK_CONFIG!, 'application_default_credentials.json'), JSON.stringify({
    type: 'impersonated_service_account', source_credentials: { type: 'authorized_user' },
    service_account_impersonation_url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + service + ':generateAccessToken'
  }))
  return { host, center, target, view: () => center.view(target), act: (action: ReleaseAction) => center.perform(target, { product: 'example', action, agent: 'codex' }) }
}

function shop(body = 'the program', answer?: () => Promise<Response>) {
  const archive = zip({ 'LICENSE.txt': Buffer.from('terms'), [exe('terraform')]: Buffer.from(body) })
  const system = (process.platform === 'win32' ? 'windows' : process.platform) + '_' + (process.arch === 'x64' ? 'amd64' : process.arch)
  const root = folder()
  const fetch = vi.fn(answer ?? (async () => new Response(new Uint8Array(archive))))
  const sums = { [system]: createHash('sha256').update(archive).digest('hex') }
  return { root, fetch, sums, tool: (own = sums) => terraformTool({ root, fetch: fetch as unknown as typeof globalThis.fetch, sums: own }) }
}

it('uses the Launchkit inside Planaria before any program called launch on the computer', () => {
  const inside = put(folder(), 'launch')
  const other = put(folder(), 'launch')
  expect(ownLaunchkit(dirname(inside))).toBe(inside)
  expect(ownLaunchkit(folder())).toBeUndefined()
  const f = product({ own: inside, path: [dirname(other)] })
  expect(f.view()).toMatchObject({ cli: inside, builtIn: true })
  // An owner can still use their own.
  f.center.choose(other)
  expect(f.view()).toMatchObject({ cli: other, builtIn: false })
  expect(product({ path: [dirname(other)] }).view()).toMatchObject({ cli: other, builtIn: false })
  expect(product().view()).toMatchObject({ cli: undefined, builtIn: false, terraform: undefined })
})

it('downloads Terraform once, only when it is exactly the published file', async () => {
  const good = shop()
  const tool = good.tool()
  expect(tool.ready()).toBeUndefined()
  const [first, second] = await Promise.all([tool.fetch(), tool.fetch()])
  expect(first).toBe(second)
  expect(readFileSync(first, 'utf8')).toBe('the program')
  expect(tool.ready()).toBe(first)
  await good.tool().fetch()
  expect(good.fetch).toHaveBeenCalledTimes(1)
  expect(String((good.fetch.mock.calls as unknown[][])[0][0])).toMatch(/^https:\/\/releases\.hashicorp\.com\/terraform\//)
  expect(readdirSync(good.root)).toEqual(['terraform-' + terraformVersion])

  const changed = shop('something else')
  await expect(changed.tool(good.sums).fetch()).rejects.toThrow('not the file HashiCorp published')
  expect(readdirSync(changed.root)).toEqual([])
  const offline = shop('', async () => { throw new TypeError('fetch failed') })
  await expect(offline.tool().fetch()).rejects.toThrow('Check the network')
  await expect(shop('', async () => new Response('', { status: 503 })).tool().fetch()).rejects.toThrow('Check the network')
  await expect(good.tool({}).fetch()).resolves.toBe(first)
  await expect(shop().tool({}).fetch()).rejects.toThrow('no version for this computer')
  for (const system of ['darwin_arm64', 'linux_amd64', 'windows_amd64']) expect(terraformSums[system]).toMatch(/^[0-9a-f]{64}$/)
})

it('asks before the Terraform download, then runs the plan with it', async () => {
  const { tool, fetch } = shop()
  const f = product({ own: put(folder(), 'launch'), tools: tool() })
  expect(f.view().terraform).toBe('fetch')
  f.host.approve.mockResolvedValueOnce(false)
  await f.act('plan')
  expect(fetch).not.toHaveBeenCalled()
  expect(f.host.terminal).not.toHaveBeenCalled()
  await f.act('plan')
  expect(f.view().terraform).toBe('ready')
  const [, program, env] = f.host.terminal.mock.calls[0]
  expect(program.args.slice(0, 3)).toEqual(['plan', '--only', 'google'])
  expect(existsSync(join(env.PATH.split(delimiter)[0], exe('terraform')))).toBe(true)
  program.onExit(0)
  // The next plan has it already and asks nothing.
  f.host.approve.mockClear()
  await f.act('plan')
  expect(f.host.approve).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('leaves the profile usable when the download fails', async () => {
  const f = product({ own: put(folder(), 'launch'), tools: shop('', async () => { throw new TypeError('fetch failed') }).tool() })
  await expect(f.act('plan')).rejects.toThrow('Check the network')
  expect(f.view().busy).toBeUndefined()
  expect(f.host.terminal).not.toHaveBeenCalled()
})

it('keeps what the three pages still need in one place', () => {
  const m = { slug: 'example', name: 'Example', events: [] }
  expect(pageNeeds('Infrastructure', {})).toEqual(['google-project', 'google-agent', 'google-ops'])
  expect(pageNeeds('Infrastructure', { manifest: { ...m, project: 'fictional-app', ops: 'fictional-ops' } })).toEqual(['google-agent'])
  expect(pageNeeds('Infrastructure', { manifest: { ...m, project: 'fictional-app', ops: 'fictional-ops', agent: service } })).toEqual([])
  for (const page of ['Repository', 'Delivery'] as const) {
    expect(pageNeeds(page, { manifest: m })).toEqual(['github-sign-in', 'github-repository'])
    expect(pageNeeds(page, { manifest: { ...m, repo: 'fictional/example' } })).toEqual(['github-sign-in'])
  }
  for (const name of Object.values(needNames)) expect(translate('zh-CN', releaseMessages, name)).not.toBe(name)
})

it('shows the list with the ways to it, and nothing once all is there', () => {
  const view = { organization: {}, activity: [], servers: [], planned: false, previewed: false }
  const render = (props: Parameters<typeof ReleaseNeeds>[0]) => renderToStaticMarkup(createElement(LanguageContext.Provider, { value: 'zh-CN' }, createElement(ReleaseNeeds, props)))
  const github = render({ page: 'Repository', view, signIn: vi.fn() })
  expect(github).toContain('data-needs="github-sign-in github-repository"')
  expect(github).toContain('登录 GitHub')
  expect(render({ page: 'Infrastructure', view, organization: vi.fn() })).toContain('去填写')
  const manifest = { slug: 'example', name: 'Example', events: [], project: 'fictional-app', ops: 'fictional-ops', agent: service }
  expect(render({ page: 'Infrastructure', view: { ...view, manifest } })).toBe('')
})

it('names every finding in plain words in all three languages', () => {
  for (const name of Object.values(slotNames)) {
    for (const language of ['zh-CN', 'zh-TW'] as const) expect(translate(language, releaseMessages, name), name).not.toBe(name)
  }
})

it('packs into every installer and asks for a Python that is new enough', () => {
  const builder = load(readFileSync('electron-builder.yml', 'utf8')) as { extraResources: { from: string; to: string }[]; files: string[] }
  expect(builder.extraResources).toContainEqual({ from: 'out/launchkit', to: 'launchkit' })
  expect(builder.files).toContain('!out/launchkit/**')
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
  for (const name of ['dist:win', 'dist:linux', 'dist:dir']) expect(scripts[name], name).toMatch(/build:launchkit && electron-builder/)
  expect(readFileSync('scripts/pack-mac.mjs', 'utf8')).toContain('scripts/pack-launchkit.mjs')
  const found = (versions: Record<string, string>) => findPython(file => file in versions ? { code: 0, output: versions[file] } : { code: -1, output: '' }, {})
  expect(found({ python3: '3.10', python: '3.12' })).toMatchObject({ file: 'python', version: '3.12' })
  expect(() => found({ python3: '3.9' })).toThrow('3.11 or newer')
})

it('packs what runs and nothing else of the repository', () => {
  expect(strangers(['/node_modules/node-pty/lib/index.js', '\\out\\main\\index.js', '/package.json', '/resources/icon.png'])).toEqual([])
  expect(strangers(['/out/main/index.js', '/docs/plan.md', '\\src\\main\\index.ts', '/AGENTS.md', '/docs'])).toEqual(['AGENTS.md', 'docs', 'src'])
  const config = load(readFileSync('electron-builder.yml', 'utf8')) as { afterPack: string; publish: unknown; mac: { files: string[] }; linux: { files: string[] }; win: { files: string[] } }
  expect(config.afterPack).toBe('scripts/check-contents.mjs')
  // Left out, electron-builder writes the address of the private repository into every package.
  expect(config.publish).toBeNull()
  // With exclusions alone electron-builder adds everything in the repository.
  for (const system of [config.mac, config.linux, config.win]) expect(system.files.some(pattern => !pattern.startsWith('!'))).toBe(true)
})

it('refuses to pack for the Mac with a Python that only runs on a new macOS', () => {
  expect(['10.13', '11', '12.0'].map(tooNewForMacs)).toEqual([false, false, false])
  expect(['14.0', '15'].map(tooNewForMacs)).toEqual([true, true])
})

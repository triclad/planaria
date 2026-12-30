import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { profileFlags } from '../src/main/browser/profile-mcp'
import { checkedCommand, freeName, knownServers, line, mergePlugins, parseRepo, plainAddress, readMarkets, readPlugins, readRegistry, skillHead, type ExtensionAgent } from '../src/main/domain/extensions'
import { extensionsMessages } from '../src/main/domain/locales/extensions'
import { ExtensionCenter, agentCommand, savedExtensions, type Answer, type RunAgent } from '../src/main/integrations/extensions'
import { SkillCatalog, type Tree } from '../src/main/integrations/skills'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { saveSetup } from '../src/main/terminals/setup'

const claudeList = JSON.stringify({
  installed: [{ id: 'kite-notes@kite-market', version: '1.0.0', scope: 'user', enabled: false, installPath: '/x', mcpServers: { kite: { type: 'http', url: 'https://kite.example/mcp' }, local: { command: 'kite' }, keyed: { type: 'http', url: 'https://kite.example/keyed', headers: { Authorization: 'x' } } } }, { id: 'core@builtin', enabled: true }],
  available: [{ pluginId: 'kite-notes@kite-market', name: 'kite-notes' }, { pluginId: 'sail@kite-market', name: 'sail', description: 'Sails\nand ropes', version: 'unknown' }, { pluginId: '--evil', name: 'x' }]
})
const codexList = JSON.stringify({ installed: [], available: [{ pluginId: 'kite-notes@kite-market', name: 'kite-notes', marketplaceName: 'kite-market', version: '1.0.0', installed: false, enabled: false }] })
const claudeMarkets = JSON.stringify([{ name: 'kite-market', source: 'github', repo: 'kite-studio/market', installLocation: '/x' }])
const codexMarkets = JSON.stringify({ marketplaces: [{ name: 'kite-market', root: '/x', marketplaceSource: { sourceType: 'git', source: 'https://github.com/kite-studio/market.git' } }] })

function fixture(answer: (agent: ExtensionAgent, args: string[]) => Partial<Answer> | undefined = () => ({})) {
  const root = mkdtempSync(join(tmpdir(), 'extensions-'))
  const runtime = profileRuntime(root, { id: 'studio', name: 'Studio' }, { PATH: '/bin:/usr/bin', USER: 'local' })
  const files: Record<string, string> = {
    'skills/tide/SKILL.md': '---\nname: tide\ndescription: "Reads the tide table"\n---\nLook it up.', 'skills/tide/run.py': 'print(1)',
    '.claude-plugin/marketplace.json': JSON.stringify({ name: 'kite-market', plugins: [{}, {}] }),
    '.mcp.json': JSON.stringify({ mcpServers: { Tide: { type: 'http', url: 'https://tide.example/mcp' }, keyed: { url: 'https://tide.example/k', headers: { a: 'b' } } } })
  }
  const tree: Tree = { sha: 'a'.repeat(40), files: Object.entries(files).map(([path, text]) => ({ path, mode: '100644', size: text.length })), folders: new Map([['skills/tide', 'v1']]) }
  const github = { tree: vi.fn(async () => tree), file: vi.fn(async (_repo: string, _sha: string, path: string) => Buffer.from(files[path])) }
  const asked: string[] = [], trashed: string[] = [], runs: string[] = []
  let yes = true
  const run: RunAgent = async (agent, args) => {
    runs.push(agent + ' ' + args.join(' '))
    const special = answer(agent, args)
    if (!special) return undefined
    const out = args[1] === 'list' ? agent === 'claude' ? claudeList : codexList : args[2] === 'list' ? agent === 'claude' ? claudeMarkets : codexMarkets : '{}'
    return { code: 0, out, problems: '', ...special }
  }
  const catalog = new SkillCatalog(runtime.env.HOME!, join(root, 'nobody'), () => savedExtensions(root).origins)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(files[url.split('/').slice(6).join('/')])))
  const center = new ExtensionCenter(runtime, catalog, run, {
    language: () => 'en', approve: async (title, detail) => { asked.push(title + '\n' + detail); return yes }, save: prefs => { saveSetup(runtime, prefs) },
    trash: async path => { trashed.push(path); const { rmSync } = await import('node:fs'); rmSync(path, { recursive: true }) }, changed: () => {},
    fetch: vi.fn(async () => Response.json({ servers: [] })) as unknown as typeof fetch
  }, github)
  return { root, runtime, center, asked, trashed, runs, tree, files, refuse: () => { yes = false } }
}

it('reads what Claude Code and Codex print, one line per plugin', () => {
  const [kite, sail, ...rest] = mergePlugins([readPlugins('claude', 'A notice\n' + claudeList), readPlugins('codex', codexList)])
  expect(rest).toEqual([])
  expect(kite).toMatchObject({ id: 'kite-notes@kite-market', name: 'kite-notes', market: 'kite-market', agents: { claude: { installed: true, enabled: false, version: '1.0.0' }, codex: { installed: false } } })
  // Only an address without a key can be handed to the profile.
  expect(kite.servers).toEqual([{ name: 'kite', url: 'https://kite.example/mcp' }])
  expect(sail).toMatchObject({ description: 'Sails and ropes', agents: { claude: { installed: false, enabled: false } } })
  expect(sail.agents.claude!.version).toBeUndefined()
  expect(readMarkets('claude', claudeMarkets)).toEqual([{ name: 'kite-market', source: 'kite-studio/market', agents: ['claude'] }])
  expect(readMarkets('codex', codexMarkets)).toEqual([{ name: 'kite-market', source: 'kite-studio/market', agents: ['codex'] }])
  for (const text of ['', 'unknown command', '{}']) expect(() => readPlugins('claude', text)).toThrow()
})

it('accepts only GitHub names, plain addresses and commands without keys', () => {
  expect(parseRepo(' https://github.com/kite-studio/market.git ')).toBe('kite-studio/market')
  expect(parseRepo('kite-studio/market')).toBe('kite-studio/market')
  for (const bad of ['', '--upload-pack=x/y', '../x', 'a/b/c', 'https://example.com/a/b', 'git@github.com:a/b.git', null]) expect(() => parseRepo(bad), String(bad)).toThrow('Enter a public')
  expect(plainAddress('https://kite.example/mcp')).toBe('https://kite.example/mcp')
  for (const bad of ['http://kite.example', 'https://u:p@kite.example', 'https://kite.example/?key=1', 'https://{host}/mcp', 7]) expect(plainAddress(bad), String(bad)).toBeUndefined()
  expect(checkedCommand('npx -y @kite/mcp@1.2.0')).toEqual(['npx', '-y', '@kite/mcp@1.2.0'])
  for (const bad of ['', 'npx --api-key abc', 'KITE_TOKEN=1 npx x', '$(id)', ['npx', 7]]) expect(() => checkedCommand(bad), String(bad)).toThrow()
  expect(freeName('Planaria Docs!', [])).toBe('my-planaria-docs')
  expect(freeName('kite', ['kite', 'kite-2'])).toBe('kite-3')
  expect(line('safe\u{202e}txt\nnext')).toBe('safe txt next')
  for (const { url } of knownServers) expect(plainAddress(url)).toBe(url)
})

it('reads the head of a skill, whichever way its description is written', () => {
  expect(skillHead('---\nname: a\ndescription: \'One line\'\n---\nBody')).toEqual({ description: 'One line' })
  expect(skillHead('---\ndescription: >-\n  Two\n  lines\nname: a\n---\n')).toEqual({ description: 'Two lines' })
  expect(skillHead('# No head\ndescription: x')).toEqual({})
})

it('offers from the registry only what needs no key', () => {
  const remote = (url: string, headers?: unknown) => ({ remotes: [{ type: 'streamable-http', url, headers }] })
  const local = (extra = {}) => ({ packages: [{ registryType: 'npm', identifier: '@kite/mcp', version: '1.2.0', transport: { type: 'stdio' }, ...extra }] })
  const entry = (name: string, rest: object) => ({ server: { name, description: 'About', ...rest } })
  const found = readRegistry({ metadata: { nextCursor: 'more' }, servers: [entry('a.example/open', remote('https://a.example/mcp')), entry('a.example/keyed', remote('https://a.example/mcp', [{ name: 'X', isSecret: true }])),
    entry('a.example/blank', remote('https://{tenant}.example/mcp')), entry('a.example/npm', local()), entry('a.example/env', local({ environmentVariables: [{ name: 'K', isRequired: true }] })), entry('a.example/args', local({ packageArguments: [{ value: 'x' }] })), entry('bad name', {})] })
  expect(found.rows.map(row => [row.name, row.kind])).toEqual([['open', 'remote'], ['keyed', 'key'], ['blank', 'other'], ['npm', 'local'], ['env', 'key'], ['args', 'other']])
  expect(found.rows[3].command).toEqual(['npx', '-y', '@kite/mcp@1.2.0'])
  expect(found.next).toBe('more')
  expect(() => readRegistry({ error: 1 })).toThrow('unexpected answer')
})

it('shows what a repository offers, and installs a skill only after the owner agreed', async () => {
  const f = fixture(), found = await f.center.inspect('https://github.com/kite-studio/market')
  expect(found).toMatchObject({ repo: 'kite-studio/market', market: { name: 'kite-market', plugins: 2 }, servers: [{ name: 'tide', url: 'https://tide.example/mcp' }], skills: [{ name: 'tide', description: 'Reads the tide table', installed: false }] })
  expect((await f.center.readSkill(found.skills[0].id)).files).toEqual(['SKILL.md', 'run.py'])
  const view = await f.center.installSkill(found.skills[0].id)
  expect(f.asked[0]).toContain('Install the skill “tide”?\nSource · kite-studio/market · aaaaaaaa')
  expect(f.asked[0]).toContain('Scripts · 1')
  expect(view.skills).toEqual([{ name: 'tide', description: 'Reads the tide table', agents: ['claude', 'codex'], repo: 'kite-studio/market' }])
  // The folder has another content now: that is an update, and the old one goes to the Trash.
  f.tree.folders.set('skills/tide', 'v2')
  const later = await f.center.inspect('kite-studio/market')
  expect(later.skills[0]).toMatchObject({ installed: true, update: true })
  await f.center.installSkill(later.skills[0].id)
  expect(f.asked[1]).toContain('Replace the skill')
  expect(f.trashed).toHaveLength(2)
  expect((await f.center.inspect('kite-studio/market')).skills[0].update).toBeUndefined()
  expect((await f.center.removeSkill('tide')).skills).toEqual([])
  await expect(f.center.removeSkill('../..')).rejects.toThrow('not installed')
  vi.unstubAllGlobals()
})

it('changes nothing when the owner says no', async () => {
  const f = fixture(), before = JSON.stringify(f.runtime.prefs), found = await f.center.inspect('kite-studio/market')
  f.refuse()
  for (const step of [() => f.center.installSkill(found.skills[0].id), () => f.center.changePlugin('sail@kite-market', 'install'), () => f.center.removeMarket('kite-market'), () => f.center.addServer({ name: 'kite', command: 'npx -y kite' })])
    await expect(step()).rejects.toThrow('Cancelled')
  expect(existsSync(join(f.runtime.env.HOME!, '.claude', 'skills', 'tide'))).toBe(false)
  expect(f.runs.filter(line => !/ list/.test(line))).toEqual([])
  expect(JSON.stringify(f.runtime.prefs)).toBe(before)
  vi.unstubAllGlobals()
})

it('runs plugin steps only for the assistants they concern, and passes on a refusal', async () => {
  const f = fixture()
  await f.center.changePlugin('kite-notes@kite-market', 'install')
  await f.center.changePlugin('kite-notes@kite-market', 'on')
  await f.center.changePlugin('kite-notes@kite-market', 'remove')
  await f.center.updateMarket('kite-market')
  expect(f.runs.filter(line => !/ list/.test(line))).toEqual(['codex plugin add kite-notes@kite-market', 'claude plugin enable kite-notes@kite-market --scope user', 'claude plugin uninstall kite-notes@kite-market --scope user --json',
    'claude plugin marketplace update kite-market', 'codex plugin marketplace upgrade kite-market'])
  expect(f.asked).toHaveLength(2)
  await expect(f.center.changePlugin('other@kite-market', 'install')).rejects.toThrow('Choose a plugin')
  await expect(f.center.addMarket('kite-studio/market')).rejects.toThrow('already in the list')
  const refused = fixture((_agent, args) => args[1] === 'install' ? { code: 1, out: '{"outcome":"failed","message":"Not found"}\n', problems: 'x' } : {})
  await expect(refused.center.changePlugin('sail@kite-market', 'install')).rejects.toThrow('Claude Code: Not found')
  // A command that the plugin itself brings is never agreed to on the owner's behalf.
  const own = fixture((_agent, args) => args[1] === 'install' ? { code: 1, out: '{"shownCommand":"curl x"}\n' } : {})
  await expect(own.center.changePlugin('sail@kite-market', 'install')).rejects.toThrow('a command of its own')
  expect(own.runs.join()).not.toMatch(/ -y|--yes/)
  vi.unstubAllGlobals()
})

it('says which assistant is missing or did not answer', async () => {
  const f = fixture((agent, args) => agent === 'codex' ? undefined : args[1] === 'list' ? { out: 'unknown command' } : {})
  expect(await f.center.plugins()).toEqual({ markets: [], plugins: [], missing: ['codex'], failed: ['claude'] })
  await expect(fixture(() => undefined).center.addMarket('kite-studio/market')).rejects.toThrow('Install Claude Code or Codex first')
  vi.unstubAllGlobals()
})

it('gives servers and programs to new sessions of both assistants', async () => {
  const f = fixture()
  await f.center.addServer({ name: 'Kite Docs', url: 'https://kite.example/mcp' })
  expect(f.asked).toEqual([])
  const view = await f.center.addServer({ name: 'kite', command: 'npx -y @kite/mcp@1.2.0' })
  expect(f.asked[0]).toContain('npx -y @kite/mcp@1.2.0')
  expect(view).toMatchObject({ servers: [{ name: 'kite-docs' }], programs: [{ name: 'kite', command: ['npx', '-y', '@kite/mcp@1.2.0'] }] })
  await expect(f.center.addServer({ name: 'again', url: 'https://kite.example/mcp' })).rejects.toThrow('already connected')
  await expect(f.center.addServer({ name: 'keyed', url: 'https://kite.example/mcp?key=1' })).rejects.toThrow('without a key')
  // Both survive a restart.
  const { prefs } = profileRuntime(f.root, f.runtime.profile), claude = profileFlags('claude', undefined, prefs.servers, undefined, prefs.programs), codex = profileFlags('codex', undefined, prefs.servers, undefined, prefs.programs)
  expect(JSON.parse(claude[claude.indexOf('--mcp-config') + 1]).mcpServers).toEqual({ 'kite-docs': { type: 'http', url: 'https://kite.example/mcp' }, kite: { command: 'npx', args: ['-y', '@kite/mcp@1.2.0'] } })
  expect(codex).toContain('mcp_servers.kite.args=["-y","@kite/mcp@1.2.0"]')
  const wrapper = join(f.root, 'bin', 'planaria-claude')
  // PowerShell does not install a POSIX launcher. Both session configurations
  // above must still carry the registered program on every operating system.
  if (process.platform === 'win32') expect(existsSync(wrapper)).toBe(false)
  else expect(readFileSync(wrapper, 'utf8')).toContain('@kite/mcp@1.2.0')
  expect(await f.center.removeServer('kite')).toMatchObject({ programs: [], servers: [{ name: 'kite-docs' }] })
  vi.unstubAllGlobals()
})

it('keeps the list of repositories, and ignores a damaged file', () => {
  const f = fixture()
  f.center.keepRepo('kite-studio/market', true)
  expect(f.center.keepRepo('Kite-Studio/market', true).repos).toEqual(['Kite-Studio/market'])
  expect(f.center.keepRepo('kite-studio/market', false).repos).toEqual([])
  writeFileSync(join(f.root, 'extensions.json'), '{"repos":["../x",7,"a/b"],"origins":{"tide":{"repo":"a/b","dir":"other","version":"1"}}}')
  expect(savedExtensions(f.root)).toEqual({ repos: ['a/b'], origins: {} })
  writeFileSync(join(f.root, 'extensions.json'), '{')
  expect(savedExtensions(f.root)).toEqual({ repos: [], origins: {} })
  vi.unstubAllGlobals()
})

it.skipIf(process.platform === 'win32')('runs the profile’s own program without a prompt from Git', async () => {
  const root = mkdtempSync(join(tmpdir(), 'extension-run-')), bin = join(root, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\necho "$GIT_TERMINAL_PROMPT $HOME $*"\necho problem >&2\nexit 3\n')
  chmodSync(join(bin, 'claude'), 0o700)
  const answer = await agentCommand(() => ({ PATH: bin + ':/bin:/usr/bin', HOME: root }), root)('claude', ['plugin', 'list'])
  expect(answer).toEqual({ code: 3, out: '0 ' + root + ' plugin list\n', problems: 'problem\n' })
})

it('has every text of the page in all languages', () => {
  const page = readFileSync(join(import.meta.dirname, '../src/renderer/src/Extensions.tsx'), 'utf8')
  const texts = [...page.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)].map(match => match[1])
  expect(texts.length).toBeGreaterThan(60)
  const builtIn = new SkillCatalog('/nowhere', '/nowhere').industry().map(skill => skill.description!)
  for (const text of [...texts, ...builtIn, ...knownServers.map(server => server.about)]) expect(Object.hasOwn(extensionsMessages, text), text).toBe(true)
})

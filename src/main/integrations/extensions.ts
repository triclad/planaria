import { spawn } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { agentEnvironment } from '../agents/environment'
import { agentNames, checkedCommand, extensionAgents, freeName, line, marketName, mergeMarkets, mergePlugins, parseRepo, plainAddress, pluginId, readMarkets, readPlugins, readRegistry,
  type ExtensionAgent, type ExtensionView, type MarketRow, type PluginList, type PluginRow, type RegistryPage, type RepoView, type ServerRow } from '../domain/extensions'
import { translate, type Language, type Parameters } from '../domain/language'
import { extensionsMessages } from '../domain/locales/extensions'
import type { Preferences } from '../domain/setup'
import type { ProfileRuntime } from '../terminals/profile-env'
import { agentProgram } from '../terminals/shells'
import { publicFile, publicTree, type Origin, type SkillCatalog, type Tree } from './skills'

export interface Answer { code: number | null; out: string; problems: string }
export type RunAgent = (agent: ExtensionAgent, args: string[], limit?: number) => Promise<Answer | undefined>
/** The profile's own Claude Code or Codex, only for its plugin commands. No model is asked. Undefined when it is not installed. */
export function agentCommand(base: () => NodeJS.ProcessEnv, cwd: string): RunAgent {
  return (agent, args, limit = 120_000) => new Promise(resolve => {
    const env = agentEnvironment(base()), app = agentProgram(agent, env)
    if (!app) return resolve(undefined)
    // Git must not stop at a question that nobody sees.
    const child = spawn(app.file, [...app.args, ...args], { cwd, env: { ...env, GIT_TERMINAL_PROMPT: '0', PLANARIA_BROWSER_RESTRICTED: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    let size = 0, problems = ''
    child.stdout.on('data', (data: Buffer) => { size += data.length; if (size > 32 * 1024 * 1024) child.kill('SIGKILL'); else out.push(data) })
    child.stderr.on('data', data => { problems = (problems + data).slice(-8192) })
    const timer = setTimeout(() => child.kill('SIGKILL'), limit)
    const end = (code: number | null) => { clearTimeout(timer); resolve({ code, out: Buffer.concat(out).toString('utf8'), problems: stripVTControlCharacters(problems) }) }
    child.once('error', () => end(null))
    child.once('close', end)
  })
}

export interface ExtensionHost {
  language(): Language
  approve(title: string, detail: string, accept?: string): Promise<boolean>
  save(prefs: Preferences): void
  trash(path: string): Promise<void>
  fetch: typeof fetch
  changed(): void
}
interface Saved { repos: string[]; origins: Record<string, Origin> }
const cancelled = 'Cancelled. Nothing was changed.'

export function savedExtensions(root: string): Saved {
  const file = join(root, 'extensions.json')
  try {
    const value = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    const repos = (Array.isArray(value.repos) ? value.repos : []).flatMap((row: unknown) => { try { return [parseRepo(row)] } catch { return [] } }).slice(0, 50)
    const origins = Object.fromEntries(Object.entries(value.origins ?? {}).filter((entry): entry is [string, Origin] => {
      const origin = entry[1] as Origin
      return typeof origin?.repo === 'string' && typeof origin.dir === 'string' && basename(origin.dir) === entry[0] && typeof origin.version === 'string'
    }))
    return { repos, origins }
  } catch { return { repos: [], origins: {} } }
}

/** Everything the assistants of one profile can do beyond their own abilities. What runs a stranger's code is asked first. */
export class ExtensionCenter {
  private working = false
  private trees = new Map<string, { at: number; tree: Tree }>()
  constructor(private readonly runtime: Pick<ProfileRuntime, 'root' | 'prefs' | 'profile'>, private readonly catalog: SkillCatalog, private readonly run: RunAgent, private readonly host: ExtensionHost,
    private readonly github = { tree: publicTree, file: publicFile }) {}

  private t(key: string, params?: Parameters) { return translate(this.host.language(), extensionsMessages, key, params) }
  private saved() { return savedExtensions(this.runtime.root) }
  private write(saved: Saved) {
    const file = join(this.runtime.root, 'extensions.json')
    writeFileSync(file + '.tmp', JSON.stringify(saved), { mode: 0o600 })
    renameSync(file + '.tmp', file)
    this.host.changed()
  }
  private async once<T>(work: () => Promise<T>): Promise<T> {
    if (this.working) throw new Error('Wait until the current step is done.')
    this.working = true
    try { return await work() } finally { this.working = false }
  }
  private async ask(title: string, params: Parameters, lines: (string | false | undefined)[], accept: string) {
    if (!await this.host.approve(this.t(title, params), lines.filter(Boolean).join('\n'), this.t(accept))) throw new Error(cancelled)
  }

  view(): ExtensionView {
    const { servers, programs = [] } = this.runtime.prefs
    return { skills: this.catalog.installed(), servers, programs, repos: this.saved().repos }
  }

  // GitHub repositories

  private async tree(repo: string): Promise<Tree> {
    const known = this.trees.get(repo)
    if (known && Date.now() - known.at < 5 * 60_000) return known.tree
    const tree = await this.github.tree(repo).catch(error => {
      if (/\(404\)/.test(String(error))) throw new Error('GitHub has no public repository with this name.')
      if (/\((?:403|429)\)/.test(String(error))) throw new Error('GitHub allows only a few requests per hour without a sign-in. Try again later.')
      throw error
    })
    this.trees.set(repo, { at: Date.now(), tree })
    return tree
  }
  /** What a repository offers. Reads public files only; nothing is installed. */
  async inspect(input: unknown): Promise<RepoView> {
    const repo = parseRepo(input), tree = await this.tree(repo)
    const has = (path: string) => tree.files.find(f => f.path === path && f.size < 2 * 1024 * 1024)
    const json = async (path: string): Promise<Record<string, unknown> | undefined> => {
      const file = has(path)
      if (!file) return
      try {
        const value = JSON.parse((await this.github.file(repo, tree.sha, path, file.size)).toString('utf8'))
        return value && typeof value === 'object' ? value : undefined
      } catch { return undefined }
    }
    const market = await json('.claude-plugin/marketplace.json') ?? await json('.agents/plugins/marketplace.json')
    // Descriptions of the first skills only: a large collection has hundreds, one request each.
    const heads = new Map<string, string>(), wanted = tree.files.filter(f => f.path.endsWith('/SKILL.md') && f.size < 128 * 1024).slice(0, 80)
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let next = wanted.shift(); next; next = wanted.shift()) {
        const { path, size } = next
        heads.set(dirname(path), await this.github.file(repo, tree.sha, path, size).then(b => b.toString('utf8'), () => ''))
      }
    }))
    const asked = (await json('.mcp.json'))?.mcpServers
    const servers: ServerRow[] = asked && typeof asked === 'object' ? Object.entries(asked as Record<string, { url?: unknown; headers?: unknown }>).flatMap(([name, server]) => {
      const url = server && !server.headers ? plainAddress(server.url) : undefined
      return url ? [{ name: freeName(name, []), url }] : []
    }).slice(0, 20) : []
    const name = line(market?.name, 100)
    return { repo, skills: this.catalog.fromTree(repo, tree, heads), servers,
      ...(market && marketName.test(name) ? { market: { name, plugins: Array.isArray(market.plugins) ? market.plugins.length : 0 } } : has('.claude-plugin/plugin.json') || has('.codex-plugin/plugin.json') ? { plugin: true } : {}) }
  }
  keepRepo(input: unknown, keep: unknown): ExtensionView {
    const repo = parseRepo(input), saved = this.saved(), others = saved.repos.filter(row => row.toLowerCase() !== repo.toLowerCase())
    if (keep && others.length >= 50) throw new Error('Remove a repository first. The list holds 50.')
    this.write({ ...saved, repos: keep ? [...others, repo] : others })
    return this.view()
  }

  // Skills

  async readSkill(id: string) {
    const { name, source, files } = await this.catalog.open(id)
    return { name, source, text: files.get('SKILL.md')!.content.toString('utf8').slice(0, 60_000), files: [...files.keys()].sort() }
  }
  installSkill(id: string): Promise<ExtensionView> {
    return this.once(async () => {
      const { name, source, origin, files } = await this.catalog.open(id), there = this.catalog.installed().some(row => row.name === name)
      const programs = [...files].filter(([path, file]) => file.executable || /\.(?:py|js|mjs|cjs|ts|sh|rb|pl|ps1)$/i.test(path)).length
      if (origin || there) await this.ask(there ? 'Replace the skill “{name}”?' : 'Install the skill “{name}”?', { name }, [
        this.t('Source · {source}', { source }), this.t('For · {agents}', { agents: 'Claude Code, Codex' }), this.t('Files · {count}', { count: files.size }), this.t('Scripts · {count}', { count: programs }), '\n' +
        this.t('A skill tells the assistant what to do, and its scripts run with your rights. Planaria has not reviewed it. Read it first if you do not know the source.'),
        there && this.t('The version you have goes to the Trash, with any changes you made to it.')
      ], there ? 'Replace' : 'Install')
      await this.catalog.install(id, there ? this.host.trash : undefined, files)
      const saved = this.saved(), { [name]: _, ...origins } = saved.origins
      this.write({ ...saved, origins: origin ? { ...origins, [name]: origin } : origins })
      return this.view()
    })
  }
  removeSkill(name: string): Promise<ExtensionView> {
    return this.once(async () => {
      if (!this.catalog.installed().some(row => row.name === name)) throw new Error('This skill is not installed.')
      await this.ask('Remove the skill “{name}”?', { name }, [this.t('Its folder goes to the Trash. Running sessions keep it until they end.')], 'Remove')
      await this.catalog.remove(name, this.host.trash)
      const saved = this.saved(), { [name]: _, ...origins } = saved.origins
      this.write({ ...saved, origins })
      return this.view()
    })
  }

  // Plugins

  async plugins(): Promise<PluginList> {
    const missing: ExtensionAgent[] = [], failed: ExtensionAgent[] = [], markets: MarketRow[][] = [], plugins: PluginRow[][] = []
    await Promise.all(extensionAgents.map(async agent => {
      const list = await this.run(agent, ['plugin', 'list', '--available', '--json'])
      if (!list) { missing.push(agent); return }
      try {
        const known = await this.run(agent, ['plugin', 'marketplace', 'list', '--json'])
        const rows = readPlugins(agent, list.out), places = readMarkets(agent, known?.out ?? '')
        plugins.push(rows)
        markets.push(places)
      } catch { failed.push(agent) }
    }))
    return { markets: mergeMarkets(markets), plugins: mergePlugins(plugins), missing, failed }
  }
  /** Runs one step for each assistant. What one of them refuses does not undo the other. */
  private async each(agents: ExtensionAgent[], args: (agent: ExtensionAgent) => string[]) {
    const problems: string[] = []
    for (const agent of agents) {
      const answer = await this.run(agent, args(agent), 300_000)
      if (answer?.code === 0) continue
      let said = answer?.problems ?? ''
      const row = answer && /^\{.*\}$/m.exec(answer.out)?.[0]
      if (row) try {
        const value = JSON.parse(row)
        if (value.shownCommand) said = this.t('This plugin installs by running a command of its own. Install it yourself in a terminal, where you can read the command.')
        else if (typeof value.message === 'string') said = value.message
      } catch { /* The plain text has to do. */ }
      problems.push(agentNames[agent] + ': ' + (line(said.replace(/^.*?(?:Error:|✘)\s*/s, ''), 400) || this.t('It did not answer. Try again.')))
    }
    this.host.changed()
    if (problems.length) throw new Error(problems.join('\n'))
  }
  private async ready() {
    const { missing, ...rest } = await this.plugins(), agents = extensionAgents.filter(agent => !missing.includes(agent))
    if (!agents.length) throw new Error('Install Claude Code or Codex first. Plugins run inside them.')
    return { ...rest, agents }
  }
  addMarket(input: unknown): Promise<PluginList> {
    return this.once(async () => {
      const repo = parseRepo(input), { agents, markets } = await this.ready(), { market } = await this.inspect(repo)
      if (!market) throw new Error('This repository is not a plugin marketplace.')
      const known = markets.find(row => row.name === market.name)?.agents ?? [], wanted = agents.filter(agent => !known.includes(agent))
      if (!wanted.length) throw new Error('This marketplace is already in the list.')
      await this.ask('Add the marketplace “{name}”?', { name: market.name }, [this.t('Source · {source}', { source: 'github.com/' + repo }), this.t('For · {agents}', { agents: wanted.map(a => agentNames[a]).join(', ') }),
        this.t('Plugins · {count}', { count: market.plugins }), '\n' + this.t('This downloads the list. No plugin is installed yet; you choose each one.')], 'Add')
      await this.each(wanted, agent => ['plugin', 'marketplace', 'add', 'https://github.com/' + repo + '.git', ...(agent === 'claude' ? ['--scope', 'user'] : []), '--json'])
      return this.plugins()
    })
  }
  removeMarket(name: string): Promise<PluginList> {
    return this.once(async () => {
      const { markets, plugins } = await this.ready(), market = markets.find(row => row.name === name)
      if (!market) throw new Error('This marketplace is no longer in the list.')
      const used = plugins.filter(row => row.market === name && Object.values(row.agents).some(state => state.installed))
      await this.ask('Remove the marketplace “{name}”?', { name }, [this.t('Source · {source}', { source: market.source }), used.length > 0 && this.t('Installed from it · {names}', { names: used.map(row => row.name).join(', ') }),
        used.length > 0 && '\n' + this.t('These plugins may be removed with it or stop working.')], 'Remove')
      await this.each(market.agents, () => ['plugin', 'marketplace', 'remove', name])
      return this.plugins()
    })
  }
  updateMarket(name: string): Promise<PluginList> {
    return this.once(async () => {
      const market = (await this.ready()).markets.find(row => row.name === name)
      if (!market) throw new Error('This marketplace is no longer in the list.')
      await this.each(market.agents, agent => ['plugin', 'marketplace', agent === 'claude' ? 'update' : 'upgrade', name])
      return this.plugins()
    })
  }
  changePlugin(id: string, action: 'install' | 'update' | 'remove' | 'on' | 'off'): Promise<PluginList> {
    return this.once(async () => {
      if (typeof id !== 'string' || !pluginId.test(id) || !['install', 'update', 'remove', 'on', 'off'].includes(action)) throw new Error('Choose a plugin from the list.')
      const { plugins, markets } = await this.ready(), plugin = plugins.find(row => row.id === id)
      if (!plugin) throw new Error('Choose a plugin from the list.')
      const having = extensionAgents.filter(agent => plugin.agents[agent]?.installed)
      // Codex has no command to switch or update a single plugin.
      const agents = action === 'install' ? extensionAgents.filter(agent => plugin.agents[agent] && !having.includes(agent)) : action === 'remove' ? having : having.filter(agent => agent === 'claude')
      if (!agents.length) throw new Error('Nothing to change for this plugin.')
      const source = markets.find(row => row.name === plugin.market)?.source || plugin.market
      if (action !== 'on' && action !== 'off') await this.ask(action === 'install' ? 'Install the plugin “{name}”?' : action === 'update' ? 'Update the plugin “{name}”?' : 'Remove the plugin “{name}”?', { name: plugin.name }, [
        this.t('Source · {source}', { source }), this.t('For · {agents}', { agents: agents.map(agent => agentNames[agent]).join(', ') }),
        action !== 'remove' && '\n' + this.t('A plugin can bring skills, commands, hooks and programs. They run on this computer with your rights. Planaria has not reviewed it.')
      ], action === 'install' ? 'Install' : action === 'update' ? 'Update' : 'Remove')
      const claude = { install: ['install', id, '--scope', 'user', '--json'], update: ['update', id, '--scope', 'user', '--json'], remove: ['uninstall', id, '--scope', 'user', '--json'], on: ['enable', id, '--scope', 'user'], off: ['disable', id, '--scope', 'user'] }
      await this.each(agents, agent => ['plugin', ...(agent === 'claude' ? claude[action] : [action === 'install' ? 'add' : 'remove', id])])
      return this.plugins()
    })
  }

  // MCP servers

  async registry(query: unknown, cursor?: unknown): Promise<RegistryPage> {
    const search = line(query, 80), url = new URL('https://registry.modelcontextprotocol.io/v0.1/servers')
    if (search) url.searchParams.set('search', search)
    url.searchParams.set('limit', '40')
    url.searchParams.set('version', 'latest')
    if (typeof cursor === 'string' && cursor && cursor.length <= 300) url.searchParams.set('cursor', cursor)
    const answer = await this.host.fetch(url.href, { signal: AbortSignal.timeout(20_000), redirect: 'error' }).catch(() => undefined)
    if (!answer?.ok) throw new Error('Cannot reach the MCP registry. Check your connection and try again.')
    return readRegistry(await answer.json().catch(() => undefined))
  }
  addServer(input: unknown): Promise<ExtensionView> {
    return this.once(async () => {
      const { name, url, command } = (input ?? {}) as { name?: unknown; url?: unknown; command?: unknown }, { prefs } = this.runtime
      const wanted = freeName(line(name, 60), [...prefs.servers, ...prefs.programs ?? []].map(row => row.name))
      if (command === undefined) {
        const address = plainAddress(url)
        if (!address) throw new Error('Enter an HTTPS address without a key in it.')
        if (prefs.servers.some(row => row.url === address)) throw new Error('This server is already connected.')
        if (prefs.servers.length >= 16) throw new Error('Disconnect a server first. The list holds 16.')
        this.host.save({ ...prefs, servers: [...prefs.servers, { name: wanted, url: address }] })
      } else {
        const words = checkedCommand(command)
        if (prefs.programs?.some(row => row.command.join(' ') === words.join(' '))) throw new Error('This server is already connected.')
        if ((prefs.programs?.length ?? 0) >= 16) throw new Error('Disconnect a server first. The list holds 16.')
        await this.ask('Run the MCP server “{name}” on this computer?', { name: wanted }, [this.t('For · {agents}', { agents: 'Claude Code, Codex' }), '\n' +
          this.t('Each new session starts this command. It runs with your rights, and may download the program first. Planaria has not reviewed it.'), '\n' + words.join(' ')], 'Add')
        const now = this.runtime.prefs
        this.host.save({ ...now, programs: [...now.programs ?? [], { name: wanted, command: words }] })
      }
      this.host.changed()
      return this.view()
    })
  }
  removeServer(name: string): Promise<ExtensionView> {
    return this.once(async () => {
      const has = () => [...this.runtime.prefs.servers, ...this.runtime.prefs.programs ?? []].some(row => row.name === name)
      if (!has()) throw new Error('This server is no longer in the list.')
      await this.ask('Disconnect the MCP server “{name}”?', { name }, [this.t('New sessions no longer get its tools. Services that you linked through it need another connection.')], 'Disconnect')
      const { programs = [], ...rest } = this.runtime.prefs, left = programs.filter(row => row.name !== name)
      this.host.save({ ...rest, servers: rest.servers.filter(row => row.name !== name), ...(left.length ? { programs: left } : {}) })
      this.host.changed()
      return this.view()
    })
  }
}

// Skills, plugins and MCP servers of one profile, and where they come from.
export const extensionAgents = ['claude', 'codex'] as const
export type ExtensionAgent = typeof extensionAgents[number]
export const agentNames: Record<ExtensionAgent, string> = { claude: 'Claude Code', codex: 'Codex' }

export interface SkillRow {
  id: string
  name: string
  source: string
  description?: string
  installed?: boolean
  /** The source has another version than the installed one. */
  update?: boolean
}
export interface InstalledSkill { name: string; description?: string; agents: ExtensionAgent[]; repo?: string; builtIn?: boolean }
export interface PluginState { installed: boolean; enabled: boolean; version?: string }
export interface PluginRow {
  id: string
  name: string
  market: string
  description?: string
  agents: Partial<Record<ExtensionAgent, PluginState>>
  /** Remote MCP servers that the installed plugin asks for. */
  servers: ServerRow[]
}
export interface MarketRow { name: string; source: string; agents: ExtensionAgent[] }
export interface ServerRow { name: string; url: string }
export interface ProgramRow { name: string; command: string[] }
export interface PluginList { markets: MarketRow[]; plugins: PluginRow[]; missing: ExtensionAgent[]; failed: ExtensionAgent[] }
export interface ExtensionView { skills: InstalledSkill[]; servers: ServerRow[]; programs: ProgramRow[]; repos: string[] }
export interface RepoView { repo: string; market?: { name: string; plugins: number }; skills: SkillRow[]; servers: ServerRow[]; plugin?: boolean }
export interface RegistryRow {
  id: string
  name: string
  title: string
  description: string
  site?: string
  /** 'key' and 'other' cannot be added with one click. */
  kind: 'remote' | 'local' | 'key' | 'other'
  url?: string
  command?: string[]
}
export interface RegistryPage { rows: RegistryRow[]; next?: string }

/** Each address answered an MCP request without a key on 2026-12-27: openly, or by asking for a sign-in in the browser. */
export const knownServers: (ServerRow & { title: string; about: string })[] = [
  { name: 'notion', title: 'Notion', about: 'Read and write pages and databases', url: 'https://mcp.notion.com/mcp' },
  { name: 'linear', title: 'Linear', about: 'Issues, projects and comments', url: 'https://mcp.linear.app/mcp' },
  { name: 'sentry', title: 'Sentry', about: 'Errors, traces and releases', url: 'https://mcp.sentry.dev/mcp' },
  { name: 'stripe', title: 'Stripe', about: 'Payments, customers and products', url: 'https://mcp.stripe.com/' },
  { name: 'cloudflare', title: 'Cloudflare', about: 'Workers, Pages, DNS and storage', url: 'https://mcp.cloudflare.com/mcp' },
  { name: 'vercel', title: 'Vercel', about: 'Projects, deployments and logs', url: 'https://mcp.vercel.com/' },
  { name: 'supabase', title: 'Supabase', about: 'Database, storage and functions', url: 'https://mcp.supabase.com/mcp' },
  { name: 'neon', title: 'Neon', about: 'Postgres projects and branches', url: 'https://mcp.neon.tech/mcp' },
  { name: 'posthog', title: 'PostHog', about: 'Product analytics and feature flags', url: 'https://mcp.posthog.com/mcp' },
  { name: 'context7', title: 'Context7', about: 'Current documentation of code libraries', url: 'https://mcp.context7.com/mcp' },
  { name: 'huggingface', title: 'Hugging Face', about: 'Models, datasets and papers', url: 'https://huggingface.co/mcp' },
  { name: 'canva', title: 'Canva', about: 'Search, create and export designs', url: 'https://mcp.canva.com/mcp' }
]
export const suggestedRepos = ['anthropics/skills', 'openai/skills', 'anthropics/claude-plugins-official']

type Fields = Record<string, unknown>
const isRow = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value)
const rows = (value: unknown) => Array.isArray(value) ? value.filter(isRow) : []
/** Names and descriptions come from strangers: one plain line of a bounded length, without control or direction marks. */
export const line = (value: unknown, max = 300) => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, max) : ''

/** owner/repository, or the address of one on GitHub. */
export function parseRepo(input: unknown): string {
  const text = typeof input === 'string' ? input.trim() : ''
  const repo = /^(?:https:\/\/github\.com\/)?([a-z\d](?:[a-z\d-]{0,38})\/[\w-][\w.-]{0,99}?)(?:\.git)?\/?$/i.exec(text)?.[1]
  if (!repo) throw new Error('Enter a public GitHub repository, like owner/name.')
  return repo
}

export const pluginId = /^[a-z0-9][\w.-]{0,99}@[a-z0-9][\w.-]{0,99}$/i
export const marketName = /^[a-z0-9][\w.-]{0,99}$/i
const serverName = /^[a-z][a-z0-9_-]{0,39}$/

function parsed(text: string): unknown {
  // Either program may print a notice before its answer.
  const start = text.search(/^[[{]/m)
  try { return start < 0 ? undefined : JSON.parse(text.slice(start)) } catch { return undefined }
}
export function readMarkets(agent: ExtensionAgent, text: string): MarketRow[] {
  const value = parsed(text), list = agent === 'claude' ? value : isRow(value) ? value.marketplaces : undefined
  if (!Array.isArray(list)) throw new Error('Unexpected plugin list')
  return rows(list).flatMap(row => {
    const from = isRow(row.marketplaceSource) ? row.marketplaceSource.source : undefined
    const name = line(row.name, 100), source = line(row.repo ?? row.url ?? row.path ?? from ?? row.root)
    return marketName.test(name) ? [{ name, source: source.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, ''), agents: [agent] }] : []
  })
}
export function readPlugins(agent: ExtensionAgent, text: string): PluginRow[] {
  const value = parsed(text)
  if (!isRow(value) || !Array.isArray(value.installed)) throw new Error('Unexpected plugin list')
  const row = (entry: Fields, installed: boolean): PluginRow[] => {
    const id = line(entry.pluginId ?? entry.id, 201)
    // Parts of the assistant itself are listed as plugins too. They are not the owner's choice.
    if (!pluginId.test(id) || id.endsWith('@builtin')) return []
    const cut = id.lastIndexOf('@'), version = line(entry.version, 40), description = line(entry.description ?? entry.summary)
    const servers = isRow(entry.mcpServers) ? Object.entries(entry.mcpServers).flatMap(([name, server]) => {
      const url = isRow(server) && server.type === 'http' && !server.headers ? plainAddress(server.url) : undefined
      return url && serverName.test(name) ? [{ name, url }] : []
    }) : []
    return [{ id, name: id.slice(0, cut), market: id.slice(cut + 1), ...(description ? { description } : {}), servers,
      agents: { [agent]: { installed, enabled: installed && entry.enabled !== false, ...(version && version !== 'unknown' ? { version } : {}) } } }]
  }
  const installed = rows(value.installed).flatMap(entry => row(entry, true)), known = new Set(installed.map(entry => entry.id))
  return [...installed, ...rows(value.available).flatMap(entry => row(entry, false)).filter(entry => !known.has(entry.id))]
}
/** One line per plugin and per market, whichever assistant knows it. */
export function mergePlugins(lists: PluginRow[][]): PluginRow[] {
  const all = new Map<string, PluginRow>()
  for (const row of lists.flat()) {
    const before = all.get(row.id)
    all.set(row.id, before ? { ...before, description: before.description ?? row.description, agents: { ...before.agents, ...row.agents }, servers: before.servers.length ? before.servers : row.servers } : row)
  }
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
}
export function mergeMarkets(lists: MarketRow[][]): MarketRow[] {
  const all = new Map<string, MarketRow>()
  for (const row of lists.flat()) all.set(row.name, { ...row, agents: [...all.get(row.name)?.agents ?? [], ...row.agents] })
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** The line of a SKILL.md head that a person needs. */
export function skillHead(text: string): { description?: string } {
  const head = /^\p{Cf}?---\r?\n([\s\S]*?)\r?\n---/u.exec(text)?.[1]
  if (!head) return {}
  const found = /^description:[ \t]*(?:[>|][+-]?[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$))+)|(.*))/m.exec(head)
  const description = line((found?.[1] ?? found?.[2] ?? '').replace(/\s+/g, ' ').trim().replace(/^(["'])(.*)\1$/, '$2'), 400)
  return description ? { description } : {}
}

/** An address that can stand in a file: no key, no user, nothing to fill in. */
export function plainAddress(value: unknown): string | undefined {
  const url = typeof value === 'string' && value.length <= 512 && !/[{}\s]/.test(value) ? URL.parse(value) : null
  return url && url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash ? url.href : undefined
}
const secretWord = /api[-_]?key|token|secret|passw|bearer|authorization/i
/** A program that offers tools on this computer. Its words are kept in a file and seen by other programs, so keys stay out. */
export function checkedCommand(value: unknown): string[] {
  const words: unknown[] = Array.isArray(value) ? value : typeof value === 'string' ? value.trim().split(/\s+/) : []
  if (!words.length || words.length > 24 || !words.every((word): word is string => typeof word === 'string' && !!word && word.length <= 300 && !/\p{Cc}/u.test(word)) || !/^(?:\/[\w./ -]+|[\w.-]+)$/.test(words[0]))
    throw new Error('Enter the program and its options, like npx -y package-name.')
  if (words.some(word => secretWord.test(word))) throw new Error('Leave keys and tokens out of the command. Servers that need one are not supported here yet.')
  return words
}
/** A short name that the settings accept and that is not taken. */
export function freeName(wanted: string, taken: string[]): string {
  const base = wanted.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[^a-z]+|-+$/g, '').replace(/^planaria/, 'my-planaria').slice(0, 36) || 'server'
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(base + '-' + n)) return base + '-' + n
}

/** One page of the official MCP registry. What needs a key or another installer is shown, but not offered as one click. */
export function readRegistry(value: unknown): RegistryPage {
  if (!isRow(value) || !Array.isArray(value.servers)) throw new Error('The MCP registry sent an unexpected answer. Try again.')
  const seen = new Set<string>()
  const list = rows(value.servers).flatMap((entry): RegistryRow[] => {
    const server = isRow(entry.server) ? entry.server : {}, id = line(server.name, 200)
    if (!/^[\w.-]+\/[\w.-]+$/.test(id) || seen.has(id)) return []
    seen.add(id)
    const short = id.slice(id.indexOf('/') + 1), repo = isRow(server.repository) ? plainAddress(server.repository.url) : undefined
    const site = plainAddress(server.websiteUrl) ?? repo
    const base = { id, name: short, title: line(server.title, 80) || short, description: line(server.description), ...(site ? { site } : {}) }
    const remotes = rows(server.remotes).filter(remote => remote.type === 'streamable-http'), packages = rows(server.packages)
    const needs = (list: unknown) => rows(list).some(item => item.isRequired === true || item.isSecret === true)
    const open = remotes.find(remote => plainAddress(remote.url) && !needs(remote.headers))
    if (open) return [{ ...base, kind: 'remote', url: plainAddress(open.url) }]
    const program = packages.find(item => item.registryType === 'npm' && isRow(item.transport) && item.transport.type === 'stdio' && !needs(item.environmentVariables) && !rows(item.packageArguments).length && !rows(item.runtimeArguments).length &&
      /^(?:@[\w.-]+\/)?[\w.-]+$/.test(line(item.identifier)) && /^\d[\w.+-]{0,40}$/.test(line(item.version)))
    if (program) return [{ ...base, kind: 'local', command: ['npx', '-y', line(program.identifier) + '@' + line(program.version)] }]
    return [{ ...base, kind: remotes.some(remote => needs(remote.headers)) || packages.some(item => needs(item.environmentVariables)) ? 'key' : 'other' }]
  })
  const next = isRow(value.metadata) ? line(value.metadata.nextCursor, 300) : ''
  return { rows: list, ...(next ? { next } : {}) }
}

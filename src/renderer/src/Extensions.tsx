import { Button, Dialog } from './ui'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { agentNames, extensionAgents, knownServers, suggestedRepos, type ExtensionAgent, type ExtensionView, type InstalledSkill, type PluginList, type PluginRow, type RegistryPage, type RepoView, type ServerRow, type SkillRow } from '../../main/domain/extensions'
import { extensionsMessages } from '../../main/domain/locales/extensions'
import { toolsMessages } from '../../main/domain/locales/tools'
import type { ToolInfo } from '../../main/domain/setup'
import { errorText } from './ErrorText'
import { Icon, type IconName } from './Icon'
import { ServiceIcon } from './ServiceIcon'
import { useLanguage, useText } from './i18n'
import { DialogControls } from './WindowControls'
import './extensions.css'

export type ExtensionTab = 'installed' | 'skills' | 'plugins' | 'mcp' | 'repos'
const tabs: { id: ExtensionTab; title: string; icon: IconName }[] = [
  { id: 'installed', title: 'Installed', icon: 'check' }, { id: 'skills', title: 'Skills', icon: 'skills' }, { id: 'plugins', title: 'Plugins', icon: 'layers' },
  { id: 'mcp', title: 'MCP servers', icon: 'mcp' }, { id: 'repos', title: 'GitHub repositories', icon: 'github' }]
const api = window.planaria.extensions
const clean = (error: unknown) => String(error instanceof Error ? error.message : error).replace(/^(?:Error: )?(?:Error invoking remote method '[^']+': )?(?:\w*Error: )?/, '')
const cancelled = 'Cancelled. Nothing was changed.'
const page = 60
const has = (query: string, ...texts: (string | undefined)[]) => texts.join(' ').toLowerCase().includes(query.trim().toLowerCase())

function Card({ name, mark, meta, about, state, children, ...rest }: { name: string; mark?: ReactNode; meta?: ReactNode; about?: string; state?: ReactNode; children?: ReactNode; 'data-row'?: string }) {
  return <li className="surface-card ext-card" {...rest}>
    <div className="ext-card-head"><span className="ext-mark" aria-hidden="true">{mark ?? name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1).toUpperCase()}</span>
      <span className="ext-name"><b title={name}>{name}</b>{meta && <small>{meta}</small>}</span>{state}</div>
    {about && <p title={about}>{about}</p>}
    {children && <div className="ext-actions">{children}</div>}
  </li>
}
function Agents({ list }: { list: ExtensionAgent[] }) {
  return <span className="ext-agents">{extensionAgents.filter(agent => list.includes(agent)).map(agent => <span key={agent} title={agentNames[agent]} aria-label={agentNames[agent]} role="img"><ServiceIcon id={agent} size={18}/></span>)}</span>
}
const Done = ({ children }: { children: ReactNode }) => <span className="ext-done"><Icon name="check" size={13}/>{children}</span>

/** Skills, plugins and MCP servers of one profile: what is there, and where more comes from. */
export function Extensions({ name, tab, go, update, openTerminalSetup }: { name: string; tab: ExtensionTab; go(tab: ExtensionTab): void; update(info: ToolInfo): void; openTerminalSetup(): void }) {
  const t = useText(extensionsMessages), lang = useLanguage()
  const [view, setView] = useState<ExtensionView>(), [plugins, setPlugins] = useState<PluginList>(), [repo, setRepo] = useState<RepoView>()
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(''), [wanted, setWanted] = useState('')
  const [reading, setReading] = useState<{ name: string; source: string; text: string; files: string[] }>()
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  /** One step at a time. The page keeps what it shows when a step fails or the owner says no. */
  const run = useCallback(async (label: string, work: () => Promise<string | void>) => {
    setBusy(label); setError(''); setNotice('')
    try { const said = await work(); if (live.current && said) setNotice(said); return true }
    catch (e) { const said = clean(e); if (live.current && said !== cancelled) setError(said); return false }
    finally { if (live.current) setBusy('') }
  }, [])
  const readPlugins = useCallback(() => api.plugins().then(list => { if (live.current) setPlugins(list) }, e => { if (live.current) setError(clean(e)) }), [])
  useEffect(() => {
    const read = () => void api.view().then(next => { if (live.current) setView(next) }, e => { if (live.current) setError(clean(e)) })
    read()
    void readPlugins()
    // The profile settings hold the servers too. A stale copy there would undo what this page saved.
    return api.subscribe(() => { read(); void window.planaria.setup.get().then(update, () => {}) })
  }, [readPlugins, update])
  const openRepo = (address: string) => run('repo', async () => {
    const found = await api.repo(address)
    setView(await api.keep(found.repo, true))
    setRepo(found); setWanted(''); go('repos')
  })
  const change = (tab: ExtensionTab) => { setError(''); setNotice(''); go(tab) }
  const skill: SkillActions = {
    busy: !!busy, installed: view?.skills ?? [],
    install: row => void run(row.id, async () => { setView(await api.install(row.id)); return t('Installed. New sessions can use it.') }),
    remove: name => void run(name, async () => { setView(await api.removeSkill(name)) }),
    read: row => void run(row.id, async () => { setReading(await api.read(row.id)) })
  }
  const addServer = (server: { name: string; url?: string; command?: string[] | string }) => run(server.name, async () => { setView(await api.addServer(server)); return t('Added. New sessions can use it.') })
  const plugin = (id: string, action: PluginAction) => void run(id, async () => { setPlugins(await api.plugin(id, action)); if (action !== 'remove') return t('Done. Start a new session to use the change.') })
  const installed = plugins?.plugins.filter(row => extensionAgents.some(agent => row.agents[agent]?.installed)) ?? []
  const servers = [...view?.servers ?? [], ...view?.programs ?? []]
  const counts: Partial<Record<ExtensionTab, number>> = { installed: (view?.skills.length ?? 0) + installed.length + servers.length, repos: view?.repos.length }
  const pluginProps = { list: plugins, busy: !!busy, act: plugin, connect: addServer, connected: view?.servers ?? [] }
  return <div className="extensions" data-extension-tab={tab}>
    <div className="ext-page">
      <header className="ext-head">
        <div><h1>{t('Skills, plugins and MCP')}</h1><p>{t('What Claude Code and Codex can do in {name}. Other profiles are not affected.', { name })}</p></div>
        <form className="ext-add" onSubmit={(e: FormEvent) => { e.preventDefault(); void openRepo(wanted) }}>
          <span><Icon name="github"/><input aria-label={t('GitHub repository')} placeholder={t('owner/name or a GitHub address')} value={wanted} onChange={e => setWanted(e.target.value)} name="repo"/></span>
          <Button type="submit" variant="primary" data-action="add-repo" disabled={!!busy || !wanted.trim()}><Icon name="add"/>{t('Add repository')}</Button>
        </form>
      </header>
      <nav className="ext-tabs" aria-label={t('Skills, plugins and MCP')}>{tabs.map(row => <Button key={row.id} data-tab={row.id} aria-current={row.id === tab ? 'page' : undefined} onClick={() => change(row.id)}>
        <Icon name={row.icon} size={15}/>{t(row.title)}{!!counts[row.id] && <small>{counts[row.id]}</small>}</Button>)}</nav>
      {error && <div role="alert" className="error">{errorText(lang, t(error))}</div>}
      {notice && <p role="status" className="ext-notice"><Icon name="check"/>{notice}</p>}
      {busy === 'repo' && <p role="status">{t('Reading the repository…')}</p>}
      {!view ? <p role="status">{t('Loading…')}</p>
        : tab === 'installed' ? <Installed view={view} plugins={pluginProps} installed={installed} skill={skill} busy={!!busy} go={change}
            disconnect={name => void run(name, async () => { setView(await api.removeServer(name)) })}/>
        : tab === 'skills' ? <Skills view={view} skill={skill} fail={setError}/>
        : tab === 'plugins' ? <Plugins {...pluginProps} refresh={() => void run('plugins', async () => { await readPlugins() })}
            market={(name, action) => void run(name, async () => { setPlugins(await api.market(name, action)) })}/>
        : tab === 'mcp' ? <Servers view={view} busy={!!busy} add={addServer} fail={setError} openTerminalSetup={openTerminalSetup}/>
        : <Repositories view={view} repo={repo} busy={!!busy} skill={skill} connect={addServer} open={address => void openRepo(address)} close={() => setRepo(undefined)}
            forget={address => void run(address, async () => { setView(await api.keep(address, false)); if (repo?.repo === address) setRepo(undefined) })}
            markets={plugins} addMarket={address => void run(address, async () => { setPlugins(await api.market(address, 'add')); return t('Marketplace added. Its plugins are under Plugins.') })} go={change}/>}
    </div>
    {reading && <Reader {...reading} close={() => setReading(undefined)}/>}
  </div>
}

interface SkillActions { busy: boolean; installed: InstalledSkill[]; install(row: SkillRow): void; remove(name: string): void; read(row: SkillRow): void }
type PluginAction = 'install' | 'update' | 'remove' | 'on' | 'off'
type Connect = (server: { name: string; url?: string; command?: string[] | string }) => Promise<boolean>

function Empty({ text, children }: { text: string; children?: ReactNode }) { return <div className="ext-empty"><p>{text}</p>{children && <div className="ext-actions">{children}</div>}</div> }

function Installed({ view, plugins, installed, skill, busy, disconnect, go }: { view: ExtensionView; plugins: PluginProps; installed: PluginRow[]; skill: SkillActions; busy: boolean; disconnect(name: string): void; go(tab: ExtensionTab): void }) {
  const t = useText(extensionsMessages)
  const head = (title: string, count: number, tab: ExtensionTab, action: string) => <div className="ext-section"><h2>{t(title)}</h2>{count > 0 && <small>{count}</small>}<Button variant="ghost" onClick={() => go(tab)}><Icon name="add"/>{t(action)}</Button></div>
  return <>
    <section>{head('MCP servers', view.servers.length + view.programs.length, 'mcp', 'Add a server')}
      {!view.servers.length && !view.programs.length ? <Empty text={t('No server yet. A server gives the assistant tools of another service, such as Notion or Sentry.')}/> : <ul className="ext-grid">
        {view.servers.map(row => <Card key={row.name} data-row={row.name} name={row.name} meta={row.url.replace(/^https:\/\//, '')} state={<Agents list={[...extensionAgents]}/>}>
          <Button variant="ghost" data-action="disconnect" disabled={busy} onClick={() => disconnect(row.name)}>{t('Disconnect')}</Button></Card>)}
        {view.programs.map(row => <Card key={row.name} data-row={row.name} name={row.name} meta={t('Runs on this computer')} about={row.command.join(' ')} state={<Agents list={[...extensionAgents]}/>}>
          <Button variant="ghost" data-action="disconnect" disabled={busy} onClick={() => disconnect(row.name)}>{t('Disconnect')}</Button></Card>)}
      </ul>}
      {view.servers.length > 0 && <SignInHint/>}</section>
    <section>{head('Plugins', installed.length, 'plugins', 'Find plugins')}
      {!plugins.list ? <p role="status">{t('Reading the plugins of Claude Code and Codex…')}</p> : !installed.length ? <Empty text={t('No plugin yet. A plugin bundles skills, commands and tools for one job.')}/>
        : <ul className="ext-grid">{installed.map(row => <PluginCard key={row.id} row={row} {...plugins}/>)}</ul>}</section>
    <section>{head('Skills', view.skills.length, 'skills', 'Find skills')}
      {!view.skills.length ? <Empty text={t('No skill yet. A skill is a written procedure that the assistant follows when a task fits.')}/> : <ul className="ext-grid">
        {view.skills.map(row => <Card key={row.name} data-row={row.name} name={row.name} meta={row.repo ?? t(row.builtIn ? 'Built in' : 'Added on this computer')} about={row.description && t(row.description)} state={<Agents list={row.agents}/>}>
          <Button variant="ghost" data-action="remove-skill" disabled={skill.busy} onClick={() => skill.remove(row.name)}>{t('Remove')}</Button></Card>)}</ul>}</section>
  </>
}
function SignInHint() {
  const t = useText(extensionsMessages)
  return <p className="ext-hint">{t('A service may ask you to sign in at first use. In Claude Code type /mcp and choose the server. For Codex run this in a Planaria terminal:')} <code>planaria-codex mcp login {'<name>'}</code></p>
}

function SkillGrid({ rows, skill, repo }: { rows: SkillRow[]; skill: SkillActions; repo?: string }) {
  const t = useText(extensionsMessages), [query, setQuery] = useState(''), [shown, setShown] = useState(page)
  const found = rows.filter(row => has(query, row.name, row.description && t(row.description)))
  return <>
    {rows.length > 8 && <input type="search" className="ext-search" aria-label={t('Search skills')} placeholder={t('Search skills')} value={query} onChange={e => { setQuery(e.target.value); setShown(page) }}/>}
    {!found.length && <Empty text={t(rows.length ? 'Nothing found.' : 'There is no skill here.')}/>}
    <ul className="ext-grid">{found.slice(0, shown).map(row => {
      const there = skill.installed.find(one => one.name === row.name), same = there && there.repo === repo
      return <Card key={row.id} data-row={row.name} name={row.name} about={row.description && t(row.description)} state={same && !row.update ? <Done>{t('Installed')}</Done> : undefined}>
        {!(same && !row.update) && <Button data-action="install-skill" disabled={skill.busy} onClick={() => skill.install(row)}>{t(!there ? 'Install' : same ? 'Update' : 'Replace')}</Button>}
        <Button variant="ghost" data-action="read-skill" disabled={skill.busy} onClick={() => skill.read(row)}>{t('Read')}</Button>
      </Card>
    })}</ul>
    {found.length > shown && <Button className="ext-more" onClick={() => setShown(shown + page)}>{t('Show more · {count}', { count: found.length - shown })}</Button>}
  </>
}
function Skills({ view, skill, fail }: { view: ExtensionView; skill: SkillActions; fail(error: string): void }) {
  const t = useText(extensionsMessages), [source, setSource] = useState('industry'), [rows, setRows] = useState<SkillRow[]>()
  const current = skill.installed.map(row => row.name + row.repo).join()
  useEffect(() => {
    let wanted = true
    setRows(undefined)
    void (source === 'industry' || source === 'local' ? window.planaria.setup.skills(source) : api.repo(source).then(found => found.skills))
      .then(list => { if (wanted) setRows(list) }, e => { if (wanted) { setRows([]); fail(clean(e)) } })
    return () => { wanted = false }
  }, [source, fail])
  // An update that was just installed is no longer an update.
  useEffect(() => { setRows(list => list?.map(row => row.update && !skill.busy ? { ...row, update: false } : row)) }, [current])
  const repos = [...new Set([...view.repos, ...suggestedRepos.slice(0, 2)])]
  return <section>
    <div className="ext-chips" role="group" aria-label={t('Source')}>
      {[['industry', t('Built in')], ['local', t('On this computer')], ...repos.map(repo => [repo, repo])].map(([id, label]) => <Button key={id} data-source={id} aria-pressed={id === source} onClick={() => setSource(id)}>{id.includes('/') && <Icon name="github" size={14}/>}{label}</Button>)}
    </div>
    <p className="ext-hint">{t(source === 'industry' ? 'Written for Planaria. They come with the app.' : source === 'local' ? 'Skills in your own .claude, .codex and .agents folders. Installing copies one into this profile.' : 'From a public GitHub repository. Planaria has not reviewed them; read a skill before you install it.')}</p>
    {!rows ? <p role="status">{t('Loading…')}</p> : <SkillGrid key={source} rows={rows} skill={skill} repo={source.includes('/') ? source : undefined}/>}
  </section>
}

interface PluginProps { list?: PluginList; busy: boolean; act(id: string, action: PluginAction): void; connect: Connect; connected: ServerRow[] }
function PluginCard({ row, busy, act, connect, connected }: PluginProps & { row: PluginRow }) {
  const t = useText(extensionsMessages)
  const having = extensionAgents.filter(agent => row.agents[agent]?.installed), open = extensionAgents.filter(agent => row.agents[agent] && !row.agents[agent]!.installed)
  const claude = row.agents.claude, version = Object.values(row.agents).find(state => state.version)?.version
  const missing = row.servers.filter(server => !connected.some(one => one.url === server.url))
  return <Card data-row={row.id} name={row.name} meta={[row.market, version].filter(Boolean).join(' · ')} about={row.description} state={<Agents list={having.length ? having : open}/>}>
    {open.length > 0 && <Button data-action="install-plugin" disabled={busy} onClick={() => act(row.id, 'install')}>{having.length ? t('Install for {agent}', { agent: agentNames[open[0]] }) : t('Install')}</Button>}
    {claude?.installed && <label className="ext-switch"><input type="checkbox" role="switch" checked={claude.enabled} disabled={busy} onChange={() => act(row.id, claude.enabled ? 'off' : 'on')}/>{t(claude.enabled ? 'On' : 'Off')}</label>}
    {missing.map(server => <Button key={server.name} data-action="plugin-server" disabled={busy} title={t('Planaria sessions use only the servers of the profile. Connect the one this plugin needs.')} onClick={() => void connect(server)}>{t('Connect {name}', { name: server.name })}</Button>)}
    {claude?.installed && <Button variant="ghost" disabled={busy} onClick={() => act(row.id, 'update')}>{t('Update')}</Button>}
    {having.length > 0 && <Button variant="ghost" data-action="remove-plugin" disabled={busy} onClick={() => act(row.id, 'remove')}>{t('Remove')}</Button>}
  </Card>
}
function Plugins(props: PluginProps & { refresh(): void; market(name: string, action: 'update' | 'remove'): void }) {
  const { list, busy, refresh, market } = props, t = useText(extensionsMessages)
  const [from, setFrom] = useState(''), [query, setQuery] = useState(''), [shown, setShown] = useState(page)
  const current = list?.markets.find(row => row.name === from)
  // Claude Code brings a directory of its own with thousands of plugins. It is no marketplace that the owner added.
  const markets = useMemo(() => {
    const sizes = new Map<string, number>()
    for (const row of list?.plugins ?? []) sizes.set(row.market, (sizes.get(row.market) ?? 0) + 1)
    return [...(list?.markets ?? []).map(row => row.name), ...[...sizes.keys()].filter(name => !list!.markets.some(row => row.name === name))].map(name => ({ name, count: sizes.get(name) ?? 0, source: list!.markets.find(row => row.name === name)?.source }))
  }, [list])
  const found = useMemo(() => {
    const words = query.trim().toLowerCase(), added = new Set(list?.markets.map(row => row.name))
    // What is installed first, then a match in the name, then the marketplaces that the owner chose.
    const rank = (row: PluginRow) => (Object.values(row.agents).some(state => state.installed) ? 0 : 8) + (!words || row.name.toLowerCase().startsWith(words) ? 0 : row.name.toLowerCase().includes(words) ? 2 : 4) + (added.has(row.market) ? 0 : 1)
    return (list?.plugins ?? []).filter(row => (!from || row.market === from) && has(query, row.name, row.description)).map(row => ({ row, at: rank(row) })).sort((a, b) => a.at - b.at).map(({ row }) => row)
  }, [list, from, query])
  if (!list) return <p role="status">{t('Reading the plugins of Claude Code and Codex…')}</p>
  if (list.missing.length === extensionAgents.length) return <Empty text={t('Install Claude Code or Codex first. Plugins run inside them.')}/>
  return <section>
    <div className="ext-chips" role="group" aria-label={t('Marketplaces')}>
      <Button aria-pressed={!from} onClick={() => { setFrom(''); setShown(page) }}>{t('All marketplaces')}<small>{list.plugins.length}</small></Button>
      {markets.map(row => <Button key={row.name} data-market={row.name} aria-pressed={row.name === from} title={row.source} onClick={() => { setFrom(row.name); setShown(page) }}>{row.name}<small>{row.count}</small></Button>)}
      <Button variant="icon" title={t('Refresh')} aria-label={t('Refresh')} disabled={busy} onClick={refresh}><Icon name="updates" size={15}/></Button>
    </div>
    {list.failed.length > 0 && <p className="ext-hint">{t('{agent} did not show its plugins. Its version may be too old; update it in the update center.', { agent: list.failed.map(agent => agentNames[agent]).join(', ') })}</p>}
    {current ? <div className="ext-market"><span><b>{current.name}</b><small>{current.source}</small></span><Agents list={current.agents}/>
      <Button disabled={busy} onClick={() => market(current.name, 'update')}>{t('Refresh this marketplace')}</Button>
      <Button variant="ghost" data-action="remove-market" disabled={busy} onClick={() => market(current.name, 'remove')}>{t('Remove')}</Button></div>
      : <p className="ext-hint">{t('A marketplace is a GitHub repository with a list of plugins. Add one with the field at the top.')}</p>}
    <input type="search" className="ext-search" aria-label={t('Search plugins')} placeholder={t('Search plugins')} value={query} onChange={e => { setQuery(e.target.value); setShown(page) }}/>
    {!found.length && <Empty text={t(list.plugins.length ? 'Nothing found.' : 'No plugin list yet. Add a marketplace with the field at the top.')}/>}
    <ul className="ext-grid">{found.slice(0, shown).map(row => <PluginCard key={row.id} row={row} {...props}/>)}</ul>
    {found.length > shown && <Button className="ext-more" onClick={() => setShown(shown + page)}>{t('Show more · {count}', { count: found.length - shown })}</Button>}
  </section>
}

const marks = { cloudflare: 'cloudflare', vercel: 'vercel', supabase: 'supabase', posthog: 'posthog' } as const
function Servers({ view, busy, add, fail, openTerminalSetup }: { view: ExtensionView; busy: boolean; add: Connect; fail(error: string): void; openTerminalSetup(): void }) {
  const t = useText(extensionsMessages), [query, setQuery] = useState(''), [found, setFound] = useState<RegistryPage & { query: string }>(), [searching, setSearching] = useState(false)
  const [kind, setKind] = useState<'url' | 'command'>('url'), [name, setName] = useState(''), [value, setValue] = useState('')
  const taken = (row: { url?: string; command?: string[] }) => row.url ? view.servers.some(one => one.url === row.url) : view.programs.some(one => one.command.join(' ') === row.command?.join(' '))
  const search = async (next?: string) => {
    const text = next ? found!.query : query
    setSearching(true); fail('')
    try { const answer = await api.registry(text, next); setFound(before => ({ query: text, rows: next ? [...before!.rows, ...answer.rows.filter(row => !before!.rows.some(one => one.id === row.id))] : answer.rows, next: answer.next })) }
    catch (e) { fail(clean(e)) } finally { setSearching(false) }
  }
  return <>
    <section><div className="ext-section"><h2>{t('Common services')}</h2></div>
      <p className="ext-hint">{t('Addresses that the services run themselves. No key to paste: you sign in on their own page at first use.')}</p>
      <ul className="ext-grid">{knownServers.map(row => <Card key={row.name} data-row={row.name} name={row.title} meta={URL.parse(row.url)!.host} about={t(row.about)}
        mark={row.name in marks ? <ServiceIcon id={marks[row.name as keyof typeof marks]} size={30}/> : undefined} state={taken(row) ? <Done>{t('Added')}</Done> : undefined}>
        {!taken(row) && <Button data-action="add-server" disabled={busy} onClick={() => void add({ name: row.name, url: row.url })}><Icon name="add"/>{t('Add')}</Button>}</Card>)}</ul>
      <SignInHint/></section>
    <section><div className="ext-section"><h2>{t('Search the MCP registry')}</h2></div>
      <p className="ext-hint">{t('The public list of MCP servers. Anyone can publish there, and Planaria has not reviewed the entries. Your search words go to registry.modelcontextprotocol.io.')}</p>
      <form className="ext-row" onSubmit={e => { e.preventDefault(); void search() }}><input type="search" name="registry" aria-label={t('Search the MCP registry')} placeholder={t('For example github, postgres or calendar')} value={query} onChange={e => setQuery(e.target.value)}/>
        <Button type="submit" data-action="search-registry" disabled={searching}><Icon name="search"/>{t(searching ? 'Searching…' : 'Search')}</Button></form>
      {found && !found.rows.length && <Empty text={t('Nothing found.')}/>}
      {found && <ul className="ext-grid">{found.rows.map(row => <Card key={row.id} data-row={row.id} name={row.title} meta={row.id} about={row.description} state={taken(row) && (row.url || row.command) ? <Done>{t('Added')}</Done> : undefined}>
        {(row.kind === 'remote' || row.kind === 'local') && !taken(row) && <Button data-action="add-server" disabled={busy} onClick={() => void add({ name: row.name, ...(row.url ? { url: row.url } : { command: row.command }) })}><Icon name="add"/>{t('Add')}</Button>}
        <small>{t(row.kind === 'remote' ? 'Online service' : row.kind === 'local' ? 'Runs on this computer' : row.kind === 'key' ? 'Needs a key. Not supported here yet.' : 'Needs its own installation.')}</small></Card>)}</ul>}
      {found?.next && <Button className="ext-more" disabled={searching} onClick={() => void search(found.next)}>{t('Show more')}</Button>}</section>
    <section><div className="ext-section"><h2>{t('Add your own')}</h2></div>
      <form className="ext-own" onSubmit={e => { e.preventDefault(); void add(kind === 'url' ? { name, url: value.trim() } : { name, command: value }).then(ok => { if (ok) { setName(''); setValue('') } }) }}>
        <div className="ext-chips" role="group" aria-label={t('Kind of server')}>{([['url', 'Online address'], ['command', 'Program on this computer']] as const).map(([id, title]) => <Button key={id} data-kind={id} aria-pressed={kind === id} onClick={() => { setKind(id); setValue('') }}>{t(title)}</Button>)}</div>
        <div className="ext-row"><input name="server-name" aria-label={t('Short name')} placeholder={t('Short name')} value={name} onChange={e => setName(e.target.value)}/>
          <input name="server-value" className="ext-wide" aria-label={t(kind === 'url' ? 'HTTPS address' : 'Command')} placeholder={kind === 'url' ? 'https://example.com/mcp' : 'npx -y package-name'} value={value} onChange={e => setValue(e.target.value)}/>
          <Button type="submit" variant="primary" data-action="add-own-server" disabled={busy || !name.trim() || !value.trim()}>{t('Add')}</Button></div>
        <small>{t('Never enter a key or a token here. The address and the command are stored as plain text.')}</small>
      </form></section>
    <section><div className="ext-section"><h2>{t('Let other tools call Planaria')}</h2><Button variant="ghost" onClick={openTerminalSetup}>{t('Open the setting')}<Icon name="arrow"/></Button></div>
      <p className="ext-hint">{t('Planaria is an MCP server too. Your other coding tools can hand tasks to this profile.')}</p></section>
  </>
}

function Repositories({ view, repo, busy, skill, connect, open, close, forget, markets, addMarket, go }: { view: ExtensionView; repo?: RepoView; busy: boolean; skill: SkillActions; connect: Connect; open(address: string): void; close(): void; forget(address: string): void; markets?: PluginList; addMarket(address: string): void; go(tab: ExtensionTab): void }) {
  const t = useText(extensionsMessages)
  if (repo) {
    const nothing = !repo.skills.length && !repo.market && !repo.servers.length
    const known = repo.market && markets?.markets.find(row => row.name === repo.market!.name)
    return <section data-repo={repo.repo}>
      <div className="ext-section"><Button variant="icon" title={t('All repositories')} aria-label={t('All repositories')} onClick={close}><span className="ext-back"><Icon name="arrow"/></span></Button><Icon name="github" size={18}/><h2>{repo.repo}</h2></div>
      {nothing && <Empty text={t(repo.plugin ? 'This is a single plugin, not a marketplace. Add the marketplace that lists it.' : 'Planaria found no skill, plugin list or MCP server in this repository.')}/>}
      {repo.market && <div className="ext-market"><Icon name="layers" size={18}/><span><b>{t('Plugin marketplace · {name}', { name: repo.market.name })}</b><small>{t('{count} plugins', { count: repo.market.plugins })}</small></span>
        {known ? <><Done>{t('Added')}</Done><Button onClick={() => go('plugins')}>{t('Show plugins')}</Button></> : <Button variant="primary" data-action="add-market" disabled={busy || !markets} onClick={() => addMarket(repo.repo)}>{t('Add marketplace')}</Button>}</div>}
      {repo.servers.map(server => <div key={server.name} className="ext-market"><Icon name="mcp" size={18}/><span><b>{server.name}</b><small>{server.url}</small></span>
        {view.servers.some(row => row.url === server.url) ? <Done>{t('Added')}</Done> : <Button disabled={busy} onClick={() => void connect(server)}>{t('Add')}</Button>}</div>)}
      {repo.skills.length > 0 && <><div className="ext-section"><h2>{t('Skills')}</h2><small>{repo.skills.length}</small></div>
        <p className="ext-hint">{t('From a public GitHub repository. Planaria has not reviewed them; read a skill before you install it.')}</p><SkillGrid rows={repo.skills} skill={skill} repo={repo.repo}/></>}
    </section>
  }
  const others = suggestedRepos.filter(address => !view.repos.includes(address))
  const row = (address: string, saved: boolean) => <Card key={address} data-row={address} name={address} mark={<Icon name="github" size={17}/>} meta={saved ? undefined : t('Suggestion')}>
    <Button data-action="open-repo" disabled={busy} onClick={() => open(address)}>{t(saved ? 'Open' : 'Add')}</Button>
    {saved && <Button variant="ghost" data-action="forget-repo" disabled={busy} onClick={() => forget(address)}>{t('Remove from the list')}</Button>}</Card>
  return <section>
    <p className="ext-hint">{t('Planaria looks in a public repository for skills, a plugin marketplace and MCP servers. You choose what to install.')}</p>
    {!view.repos.length && <Empty text={t('No repository yet. Enter one at the top, or start with a suggestion.')}/>}
    <ul className="ext-grid">{view.repos.map(address => row(address, true))}{others.map(address => row(address, false))}</ul>
    {view.repos.length > 0 && <p className="ext-hint">{t('Removing a repository from the list keeps what you installed from it.')}</p>}
  </section>
}

function Reader({ name, source, text, files, close }: { name: string; source: string; text: string; files: string[]; close(): void }) {
  const t = useText(extensionsMessages)
  return <Dialog className="setup ext-reader" aria-label={name} onDismiss={close}>
    <header><strong>{name}</strong><span className="path">{source}</span><DialogControls name="skill" closeLabel={t('Close')}/></header>
    <article><details><summary>{t('Files · {count}', { count: files.length })}</summary><small>{files.join('\n')}</small></details><pre>{text}</pre></article>
  </Dialog>
}

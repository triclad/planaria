import { DialogControls, useWindowState, restoreWindow } from './WindowControls'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { inventoryLifetimeMs, isNative } from '../../main/domain/accounts'
import { isRegistrar, type Registrar } from '../../main/domain/enrollment'
import { isService, type Checklist, type ServiceId } from '../../main/domain/infrastructure'
import { accountsMessages } from '../../main/domain/locales/accounts'
import { appMessages } from '../../main/domain/locales/app'
import { infrastructureMessages } from '../../main/domain/locales/infrastructure'
import { openingMessages } from '../../main/domain/locales/openings'
import { toolsMessages } from '../../main/domain/locales/tools'
import { workbenchMessages } from '../../main/domain/locales/workbench'
import { AGENT_LABELS, type AgentKind, type BrowserAgent } from '../../main/domain/model'
import { providers, resourceIds, type ResourceId } from '../../main/domain/resources'
import {
  connectionSkills, defaultTask, filterServices, keyServices, needsAccountReview, serviceRows, takesKey, taskSkills, tasks,
  validTask, type Filters, type ServiceRow, type TaskId, type TaskScope, type WorkbenchData
} from '../../main/domain/workbench'
import { AgentSetup } from './AgentSetup'
import { ResourceInventory } from './Accounts'
import { ConnectionPlan, newChecklist } from './ConnectionPlan'
import { ErrorText } from './ErrorText'
import { ServiceIcon } from './ServiceIcon'
import { Icon } from './Icon'
import { useText } from './i18n'
import './workbench.css'

const categories = [...new Set(resourceIds.map(id => providers[id].group))]
const filters = { all: 'All', auth: 'Sign-in', api: 'API keys', mcp: 'MCP', resources: 'Resources' }
const initial: Filters = { method: 'all', query: '', group: '', configured: false, review: false }
const states = { verified: 'Verified', unverified: 'Unverified', expired: 'Expired', stale: 'Rebind', failed: 'Failed' }
const infraStates = {
  unchecked: 'Not checked', 'signed-out': 'Not signed in', expired: 'Sign in again', 'wrong-account': 'Another account',
  'no-target': 'Nothing in it yet', choose: 'Connected', ready: 'Ready', trouble: 'Needs attention'
}

export interface AgentProps {
  agents: Record<AgentKind, boolean>
  preferred?: BrowserAgent
  prefer(agent: BrowserAgent): void
  recheck(): Promise<boolean>
  activate(id: string): void
}
interface Props extends AgentProps {
  name: string
  reload: boolean
  initialMethod: Filters['method']
  enroll(selected: Registrar[]): void
  register(id: ResourceId): void
  choice: TaskScope
  choose(scope: TaskScope): void
  open(scope: TaskScope, servers?: boolean): void
  infrastructure(id: ServiceId): void
  guide(id: 'github' | 'gcp'): void
  library(): void
  manageServers(): void
  children: ReactNode
}

export function AgentPicker({ agents, value, choose, disabled }: {
  agents: AgentProps['agents']; value: BrowserAgent; choose(agent: BrowserAgent): void; disabled: boolean
}) {
  const app = useText(appMessages)
  return <select aria-label={app('Agent')} value={value} disabled={disabled}
    onChange={e => choose(e.target.value as BrowserAgent)}>
    {(['claude', 'codex'] as const).map(id => <option key={id} value={id} disabled={!agents[id]}>
      {AGENT_LABELS[id]}{agents[id] ? '' : app(' · unavailable')}
    </option>)}
  </select>
}

function ConnectionState({ row, api }: { row: ServiceRow; api: boolean }) {
  const t = useText(workbenchMessages)
  const a = useText(accountsMessages)
  const infra = useText(infrastructureMessages)
  const { saved, infrastructure, hasKey } = row
  if (api) return <span className="desk-status">{hasKey ? t('Key saved') : t('No key')}</span>
  if (infrastructure?.pending) return <span className="desk-status">{infra('Checking…')}</span>
  if (saved?.status === 'verified' && needsAccountReview(row)) return <span className="desk-status" data-tone="warn">{t('Review connection')}</span>
  const state = infrastructure?.state
  const native = !saved || saved.via === 'native'
  if (native && state && state !== 'unchecked' && (!saved || (saved.account === infrastructure?.account &&
    (state === 'wrong-account' || saved.status === 'unverified')))) {
    return <span className="desk-status" data-tone={state === 'ready' || state === 'choose' ? 'good' : 'warn'}>{infra(infraStates[state])}</span>
  }
  return <span className="desk-status" data-tone={saved?.status === 'verified' ? 'good' :
    saved && saved.status !== 'unverified' ? 'warn' : ''}>
    {saved ? a(states[saved.status]) : hasKey ? t('Key saved') : infrastructure?.account ? infra('Not checked') : a('Not set')}
  </span>
}

function ServiceLine({ row, filter }: { row: ServiceRow; filter: Filters['method'] }) {
  const t = useText(workbenchMessages)
  const a = useText(accountsMessages)
  const { id, saved, infrastructure, hasKey } = row
  const api = filter === 'api' || (filter === 'all' && row.method === 'api')
  const unlinked = filter === 'mcp' && saved?.via !== 'mcp'
  const name = saved?.account || infrastructure?.account
  const method = api ? t('API key') : unlinked ? 'MCP' : saved?.via === 'mcp' ? 'MCP · ' + saved.server :
    saved?.reviewOnly ? a('Web review') : saved?.via === 'browser' ? 'Chrome' : hasKey && !name ? t('API key') : isNative(id) ? t('Sign-in') : 'Chrome'
  return <>
    <ServiceIcon id={id} size={32}/>
    <span className="desk-summary"><strong>{providers[id].name}</strong>
      <small title={name}><bdi>{name || (api ? t('Profile key') : t('No account linked'))}</bdi></small></span>
    <span className="desk-info">{unlinked ? <span className="desk-status">{t('Not linked')}</span> : <ConnectionState row={row} api={api}/>}
      <small>{(filter === 'resources' || row.matching) && row.inventory ? t('Resources · {count}', { count: row.inventory.resources.length }) :
        method + (!api && hasKey && name ? ' + API' : '')}</small></span>
  </>
}

function TaskLibrary({ initial, close, select, more }: {
  initial: TaskScope; close(): void; select(scope: TaskScope): void; more(): void
}) {
  const t = useText(workbenchMessages)
  const dialog = useRef<HTMLDialogElement>(null)
  const [id, setId] = useState(initial.id)
  const [task, choose] = useState<TaskId>(initial.task)
  const supported: readonly ResourceId[] = task === 'key' ? keyServices : resourceIds
  const service = supported.includes(id) ? id : supported[0]
  const scope = { id: service, task }
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog className="setup desk-library" ref={dialog} onCancel={close} aria-label={t('Skills library')}>
    <header><strong>{t('Skills library')}</strong>
      <DialogControls name="library"><button data-window="close" className="icon" aria-label={t('Close')} onClick={close}><Icon name="close"/></button></DialogControls>
    </header>
    <div className="desk-library-body">
      <p>{t('Choose a goal and a service. Each built-in task combines several Skills. Review it before starting AI.')}</p>
      <div className="desk-recipes">
        {(Object.keys(tasks) as TaskId[]).map(key => <button key={key} data-task={key} aria-pressed={task === key}
          onClick={() => choose(key)}>
          <Icon name={key === 'account' ? 'user' : key === 'key' ? 'setup' : key === 'web' ? 'globe' : 'link'} />
          {t(tasks[key].title)}
        </button>)}
      </div>
      <label>{t('Choose a service')}
        <select name="service" value={service} onChange={e => setId(e.target.value as ResourceId)}>
          {supported.map(key => <option key={key} value={key}>{providers[key].name}</option>)}
        </select>
      </label>
      <div className="desk-skills"><b>{t('Built-in Skills')}</b>
        <ol>{taskSkills(scope).map(key => <li key={key}><span>{t(connectionSkills[key].title)}
          <code>{key}</code></span></li>)}</ol>
      </div>
      <div className="actions">
        <button className="ghost" onClick={more} data-action="more-skills">{t('Manage other Skills')}</button>
        <button className="primary" onClick={() => select(scope)} data-action="select-task">{t('Review in workspace')}<Icon name="arrow"/></button>
      </div>
    </div>
  </dialog>
}

function TaskPanel({ row, method, open, infrastructure, resources, guide, enroll, register, agents, recheck, activate, servers, choice, choose, preferred, prefer }: {
  row: ServiceRow; method: Filters['method']; servers: WorkbenchData['servers']; resources(): void
} & AgentProps & Pick<Props, 'open' | 'infrastructure' | 'guide' | 'choice' | 'choose' | 'enroll' | 'register'>) {
  const t = useText(workbenchMessages)
  const account = useText(accountsMessages)
  const opening = useText(openingMessages)
  const { id, saved } = row
  const create = !saved && !row.infrastructure?.account && !isRegistrar(id)
  const task = choice.id === id ? choice.task : defaultTask(row, method)
  const agent = preferred && agents[preferred] ? preferred : agents.claude ? 'claude' : 'codex'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const scope = { id, task }
  const skills = taskSkills(scope)
  const hasAgent = agents.claude || agents.codex
  const connect = task === 'account' && isService(id) && (!saved || saved.via === 'native')
  const nativeCheck = task === 'account' && saved?.via === 'native'
  const manual = task === 'key' ? id === 'cloudflare' ? 'Choose a website' : 'Manage key' : task === 'web' ? 'Review tab permission' :
    task === 'mcp' ? servers.length ? 'Link a server' : 'Add a server' : 'Edit account'
  async function start() {
    setBusy(true)
    setError('')
    try { activate((await window.planaria.workbench.start(scope, agent)).id) }
    catch (e) { setError(String(e)); setBusy(false) }
  }
  return <section className="desk-plan" aria-label={t('Skills for this service')}>
    <div className="desk-target">
      <div><strong className="desk-title"><ServiceIcon id={id} size={30}/>{providers[id].name}</strong><ConnectionState row={row} api={task === 'key'}/></div>
      {(saved || row.infrastructure?.account) && <p><bdi>{saved?.account ?? row.infrastructure?.account}</bdi>
        {saved?.server && ' · MCP · ' + saved.server}</p>}
      {saved && row.infrastructure?.account && row.infrastructure.account !== saved.account &&
        <p>{t('Infrastructure account')} · <bdi>{row.infrastructure.account}</bdi></p>}
      {row.infrastructure?.target && <p>{t('Default target')} · <bdi>{row.infrastructure.target.label || row.infrastructure.target.id}</bdi></p>}
      {row.infrastructure?.seen && <p className="desk-warning">{t('Signed in as {account}', { account: row.infrastructure.seen })}</p>}
      {takesKey(id) && <p>{id === 'cloudflare' ? t('Domain token') : t('API key')} · {row.hasKey ? t('Key saved') : t('No key')}</p>}
      {id === 'cloudflare' && task === 'key' && <p>{t('Manage this domain token in the launch guide of the site that uses it.')}</p>}
      {connect && <div className="desk-manual">
        {!saved && !row.infrastructure?.account && isRegistrar(id) &&
          <button className="desk-register" data-action="enroll-service" disabled={busy} onClick={() => enroll([id])}>
            <Icon name="agent"/>{t('Create an account with AI')}</button>}
        {create && <button className="desk-register" data-action="open-account" disabled={busy} onClick={() => register(id)}>
            <Icon name="user"/>{opening('Create an account')}</button>}
        <button data-action="manual" disabled={busy} onClick={() => infrastructure(id)}>
          {t(!saved && !row.infrastructure?.account ? 'Connect existing account' : 'Account and resources')}<Icon name="arrow" size={14}/></button>
      </div>}
      <div className="desk-links">
        {row.inventory && !row.matching && method !== 'resources' && task === 'account' &&
          <button className="line" data-action="view-inventory" onClick={resources}>
            {t('View resources ({count})', { count: row.inventory.resources.length })}</button>}
        {connect ? <button className="line" onClick={() => open(scope)}>{t('Edit connection method')}</button> :
          isService(id) && <button className="line" onClick={() => infrastructure(id)}>{t('Sign-in and defaults')}</button>}
        {(id === 'github' || id === 'gcp') && <button className="line" onClick={() => guide(id)}>{t('Guided setup')}<Icon name="arrow" size={13}/></button>}
        {task !== 'account' && <button className="line" onClick={() => open({ id, task: 'account' })}>{account('Accounts & connections')}</button>}
      </div>
      {row.inventory && (row.matching || method === 'resources') &&
        <ResourceInventory key={saved?.revision + ':' + saved?.checkedAt} id={id} inventory={row.inventory}
          checkedAt={saved?.checkedAt} workspace={row.matching ? 'matches' : 'all'}/>}
    </div>
    <h2><Icon name="agent"/>{t('Choose a task')}</h2>
    <select aria-label={t('Choose a Skills task')} value={task} disabled={busy} onChange={e => { choose({ id, task: e.target.value as TaskId }); setError('') }}>
      {(Object.keys(tasks) as TaskId[]).filter(key => validTask({ id, task: key })).map(key =>
        <option key={key} value={key}>{t(tasks[key].title)}</option>)}
    </select>
    <div className="desk-skills"><b>{t('Built-in Skills')}</b>
      <ol>{skills.map(key => <li key={key} title={key}>
        {key === 'verify-access' && !nativeCheck ? t('Identify what is needed to verify access') : t(connectionSkills[key].title)}
      </li>)}</ol>
    </div>
    {!connect && <div className="desk-manual">
      {create && <button className="desk-register" data-action="open-account" disabled={busy} onClick={() => register(id)}>
        <Icon name="user"/>{opening('Create an account')}</button>}
      <button data-action="manual" disabled={busy} onClick={() => open(scope, task === 'mcp' && !servers.length)}>
        {t(manual)}<Icon name="arrow" size={14}/></button>
      {task === 'mcp' && !!servers.length && <button className="ghost" disabled={busy} onClick={() => open(scope, true)}>{t('Manage servers')}</button>}
    </div>}
    <div className="desk-ai">
      {hasAgent ? <>
        <div className="desk-run">
          <AgentPicker agents={agents} value={agent} choose={prefer} disabled={busy}/>
          <button className="primary" data-action="run-skills" disabled={busy} onClick={() => void start()}>
            <Icon name="agent"/>{t('Let AI operate')}</button>
        </div>
        <p>{t('AI can open these settings. You approve checks, enter keys and grant tab access. AI usage may cost money.')}</p>
      </> : <details><summary>{t('Set up Claude Code or Codex to use AI')}</summary><AgentSetup recheck={recheck}/></details>}
      {error && <div role="alert" className="error"><ErrorText message={error}/></div>}
    </div>
  </section>
}

export function Workbench(props: Props) {
  const { name, reload, manageServers, library, children, choice, choose } = props
  const t = useText(workbenchMessages)
  const a = useText(accountsMessages)
  const tools = useText(toolsMessages)
  const [data, setData] = useState<WorkbenchData>()
  const [error, setError] = useState('')
  const [filtersNow, change] = useState<Filters>({ ...initial, method: props.initialMethod })
  const selected = choice.id
  const [showTasks, setShowTasks] = useWindowState('library', false)
  const [plan, remember] = useState<Checklist>()
  const [planning, setPlanning] = useState(false)
  const [retry, setRetry] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const { query, group, method, configured } = filtersNow

  useEffect(() => {
    let seq = 0
    let timer: number | undefined
    const refresh = async () => {
      const ticket = ++seq
      try {
        const next = await window.planaria.workbench.view()
        if (ticket !== seq) return
        setError('')
        setData(next)
        window.clearTimeout(timer)
        const now = Date.now()
        const expiry = Math.min(...[...next.connections, ...next.services].map(c => (c.checkedAt ?? 0) + inventoryLifetimeMs).filter(time => time > now))
        if (Number.isFinite(expiry)) timer = window.setTimeout(refresh, expiry - now + 1)
      } catch (e) { if (ticket === seq) { setError(String(e)); setData(undefined) } }
    }
    void refresh()
    const off = [window.planaria.release.subscribe(refresh), window.planaria.infrastructure.subscribe(refresh)]
    window.addEventListener('focus', refresh)
    return () => {
      seq++
      window.clearTimeout(timer)
      off.forEach(stop => stop())
      window.removeEventListener('focus', refresh)
    }
  }, [reload, retry])
  function filter(patch: Partial<Filters>) {
    const next = { ...filtersNow, ...(patch.method ? { review: false } : {}), ...patch }
    change(next)
    if (data && patch.method) {
      const matches = filterServices(data, next, tools)
      const row = matches.find(r => r.id === selected) ?? matches[0]
      if (row) choose({ id: row.id, task: defaultTask(row, patch.method) })
    }
    list.current?.scrollTo(0, 0)
  }
  const rows = data ? filterServices(data, filtersNow, tools) : []
  const emptyInventory = method === 'resources' && data && !serviceRows(data).some(row => row.inventory)
  const current = rows.find(c => c.id === selected) ?? rows[0]
  const allRows = data ? serviceRows(data) : []
  const saved = allRows.filter(c => c.configured).length
  const review = allRows.filter(needsAccountReview).length
  const servers = data?.servers ?? []
  return <div className="desk">
    <div className="desk-head">
      <div><h1>{t('Account workspace')}</h1>
        <p><bdi>{name}</bdi>{data && ' · ' + t('Configured services · {count}', { count: saved }) + ' · ' + t('MCP servers · {count}', { count: servers.length })}</p>
      </div>
      <div className="desk-actions">
        <button data-action="connect-services" className={!saved || data?.resume ? 'primary' : undefined} disabled={!data}
          onClick={() => { if (!restoreWindow('connect')) { remember(data?.resume ?? newChecklist); setPlanning(true) } }}>
          <Icon name={data?.resume ? 'arrow' : 'add'}/>{t(data?.resume ? 'Resume setup' : 'Connect services')}</button>
        <button data-action="library" onClick={() => setShowTasks(true)}><Icon name="layers"/>{t('Skills library')}</button>
      </div>
    </div>
    {error && <div role="alert" className="error"><ErrorText message={error}/><button onClick={() => setRetry(retry + 1)}>{tools('Try again')}</button></div>}
    {!error && !data && <p role="status">{a('Loading accounts…')}</p>}
    {data && <div className="desk-layout">
      <section className="desk-services" aria-label={a('Services')}>
        <div className="desk-filter">
          <nav aria-label={tools('Connection method')}>
            {(Object.keys(filters) as Filters['method'][]).map(key => <button key={key} data-method={key}
              aria-pressed={method === key} onClick={() => filter({ method: key })}>{t(filters[key])}</button>)}
          </nav>
          <div className="desk-search">
            <label className="search"><Icon name="search" size={14}/>
              <input type="search" aria-label={t('Search services, accounts or resources')} placeholder={t('Search services, accounts or resources')}
                value={query} onChange={e => filter({ query: e.target.value })}/>
            </label>
            <select aria-label={t('Service category')} value={group} onChange={e => filter({ group: e.target.value })}>
              <option value="">{t('All categories')}</option>
              {categories.map(g => <option key={g} value={g}>{tools(g)}</option>)}
            </select>
          </div>
          <div className="desk-count">{method === 'resources' ?
            <span>{t('Resources · {count}', { count: rows.reduce((n, row) => n + (row.inventory?.resources.length ?? 0), 0) })}</span> :
            <label><input type="checkbox" checked={configured} onChange={e => filter({ configured: e.target.checked })}/>{t('Configured only')}</label>}
            {(review > 0 || filtersNow.review) && method === 'all' &&
              <button data-action="review-accounts" aria-pressed={!!filtersNow.review}
                onClick={() => filter({ ...initial, review: !filtersNow.review })}>{t('Needs review · {count}', { count: review })}</button>}
            <small role="status">{t('Services · {count}', { count: rows.length })}</small></div>
        </div>
        <div className="desk-list" ref={list}>
          {method === 'mcp' && <section className="desk-servers">
            <div><b>{t('MCP servers')}</b><button onClick={manageServers}>{t('Manage servers')}</button></div>
            {servers.map(s => <p key={s.name}><bdi>{s.name}</bdi> · <bdi>{s.host}</bdi></p>)}
            <p>{t('Add a server, then select a service to link it. Check access in the provider’s tool.')}</p>
          </section>}
          {!rows.length && <div className="desk-empty"><p>{emptyInventory ? t('No recent resource lists') : a('No matching services.')}</p>
            {emptyInventory && <p>{t('Connect a service or check an existing account. Lists stay here for 15 minutes.')}</p>}
            <button onClick={() => filter(initial)}>{t('Show all services')}</button></div>}
          {categories.map(category => {
            const matches = rows.filter(c => providers[c.id].group === category)
            return matches.length > 0 && <section key={category}><h2>{tools(category)}</h2>
              {matches.map(row => <button key={row.id} className="desk-service" data-service={row.id}
                aria-pressed={row.id === current?.id} onClick={() => choose({ id: row.id, task: defaultTask(row, method) })}>
                <ServiceLine row={row} filter={method}/>
              </button>)}
            </section>
          })}
        </div>
      </section>
      {current ? <TaskPanel key={method + current.id} {...props} row={current} method={method} servers={servers}
        resources={() => filter({ method: 'resources' })}/> :
        <div className="desk-placeholder"><Icon name="layers" size={24}/><p>{t(method === 'resources' ?
          'Search covers the resources returned in the last 15 minutes. Some lists are partial.' : 'Select a service to see its account and Skills.')}</p></div>}
    </div>}
    <section className="profile-toolbar"><span>{t('Launch a tool')}</span>{children}</section>
    {planning && <ConnectionPlan name={name} plan={plan ?? newChecklist} change={remember} pause={() => setPlanning(false)}
      skills={id => {
        setPlanning(false)
        change(initial)
        choose({ id, task: 'account' })
        requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }))
      }}
      finish={id => {
        setPlanning(false)
        remember(undefined)
        if (!id) return
        change({ ...initial, method: 'resources' })
        choose({ id, task: 'account' })
        list.current?.scrollTo(0, 0)
      }}/>}
    {showTasks && <TaskLibrary initial={current && current.id !== selected ? { id: current.id, task: defaultTask(current, method) } : choice} close={() => setShowTasks(false)}
      more={() => { setShowTasks(false); library() }}
      select={scope => {
        change(initial)
        choose(scope)
        setShowTasks(false)
        requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }))
      }}/>}
  </div>
}

import { AccountBrowser } from './AccountBrowser'
import { ErrorText } from './ErrorText'
import { useEffect, useRef, useState } from 'react'
import { AGENT_LABELS, type AgentKind, type BrowserAgent, type SessionProfile } from '../../main/domain/model'
import type { ManifestView, ReleaseScope } from '../../main/domain/release'
import { conflict, manifestTarget, providers, resourceIds, type Binding, type ResourceId, type ResourcesView } from '../../main/domain/resources'
import { inventoryLifetimeMs, type ConnectionView } from '../../main/domain/accounts'
import { accountsMessages } from '../../main/domain/locales/accounts'
import { toolsMessages } from '../../main/domain/locales/tools'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'
import './resources.css'

interface Props {
  scope: ReleaseScope
  profile: SessionProfile
  manifest?: ManifestView
  agents: Record<AgentKind, boolean>
  activate(id: string): Promise<void>
  initial?: ResourceId
  onAccounts?(id: ResourceId): void
  navigate(page: 'GA4 reports' | 'Infrastructure' | 'Repository' | 'Cloud setup'): void
}

const groups = [...new Set(resourceIds.map(id => providers[id].group))]
const message = (e: unknown) => e instanceof Error ? e.message.replace(/^.*Error: /, '') : 'Could not access resource settings.'
const methods = { browser: 'Chrome profile', mcp: 'MCP', native: 'Built-in' }

interface ListProps {
  view: ResourcesView
  query: string
  search(value: string): void
  choose(id: ResourceId): void
  setup(): void
}

export function ResourceList({ view, query, search, choose, setup }: ListProps) {
  const t = useText(toolsMessages)
  const matches = resourceIds.filter(id => {
    const service = providers[id]
    const saved = view.bindings.find(row => row.id === id)
    return [id, service.name, service.group, t(service.group), service.auth, t(service.auth), t(service.label), 'native' in service ? service.native : '', saved?.target,
      saved?.server, saved && methods[saved.via], saved && t(methods[saved.via])].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  return <>
    <div className="resource-toolbar">
      <label className="search"><Icon name="search" size={15}/>
        <input type="search" aria-label={t('Search resources')} placeholder={t('Search services, groups or saved targets')}
          value={query} onChange={e => search(e.target.value)}/>
      </label>
      <small>{t('{count} of {total} saved', { count: view.bindings.length, total: resourceIds.length })}</small>
      <button type="button" onClick={setup}>{t('Cloud setup')}<Icon name="arrow" size={13}/></button>
    </div>
    {!matches.length && <p role="status">{t('No matches. Try a service name or clear the search.')}</p>}
    <div className="resource-groups">{groups.map(group => {
      const ids = matches.filter(id => providers[id].group === group)
      return ids.length > 0 && <section key={group} className="resource-group">
        <h2>{t(group)}</h2>
        {ids.map(id => {
          const service = providers[id]
          const saved = view.bindings.find(row => row.id === id)
          const stale = view.stale.includes(id)
          return <button type="button" data-resource={id} key={id} title={saved?.target} onClick={() => choose(id)}>
            <span>
              <strong>{service.name}</strong>
              <small>{saved?.target ?? ('native' in service ? service.native + ' · MCP · Chrome' : 'MCP · Chrome')}</small>
            </span>
            {saved && <span className={stale ? 'resource-warning' : 'resource-badge'}>
              {t(stale ? 'Rebind' : id === 'ga4' && view.lastGa4Read ? 'API read ✓' : methods[saved.via])}
            </span>}
            <Icon name="arrow" size={14}/>
          </button>
        })}
      </section>
    })}</div>
  </>
}

function GoogleFields({ google, change, disabled }: {
  google: NonNullable<Binding['google']>
  change(value: NonNullable<Binding['google']>): void
  disabled: boolean
}) {
  const t = useText(toolsMessages)
  return <>
    <div className="resource-fields">
      <label>{t('Google account')}
        <input aria-label={t('Google account')} type="email" required value={google.account} autoComplete="off" disabled={disabled}
          placeholder={t('Active gcloud user email')} onChange={e => change({ ...google, account: e.target.value })}/>
      </label>
      <label>{t('Quota project · optional')}
        <input aria-label={t('Quota project')} value={google.quotaProject ?? ''} autoComplete="off" disabled={disabled}
          placeholder={t('Cloud project ID')} onChange={e => change({ ...google, quotaProject: e.target.value })}/>
      </label>
    </div>
    <label>{t('Service account · optional')}
      <input aria-label={t('Service account')} type="email" value={google.serviceAccount ?? ''} autoComplete="off" disabled={disabled}
        placeholder={t('Service account email for short-lived impersonation')} onChange={e => change({ ...google, serviceAccount: e.target.value })}/>
    </label>
    <details>
      <summary>{t('Set up GA4 read access · {method}', { method: t(google.serviceAccount ? 'Service account' : 'User credentials') })}</summary>
      <p>{t('Enable the Google Analytics Data API. In this profile’s terminal, run')} <code>gcloud auth login</code>{t(' with the Google account above.')}</p>
      {google.serviceAccount ? <p>{t('Enable the IAM Credentials API. The user needs Service Account Token Creator on this service account. Grant the service account Viewer on this GA4 property.')}</p> : <>
        <p>{t('Grant the user Viewer on this property. Use your own desktop OAuth client with the same user. Replace CLIENT_FILE with its local path.')}</p>
        <small className="resource-warning">{t('This replaces Application Default Credentials (ADC) in this profile. Use a service account above to preserve Launchkit credentials.')}</small>
        <code>gcloud auth application-default login --client-id-file=CLIENT_FILE --scopes=openid,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/analytics.readonly</code>
      </>}
    </details>
  </>
}

interface EditorProps extends Props {
  id: ResourceId
  view: ResourcesView
  update(view: ResourcesView): void
  back(): void
}

// The editor can keep edits when switching methods. Only persist the chosen method's fields.
export function bindingPayload({ id, target, via, server, google }: Binding): Binding {
  const binding: Binding = { id, target: target.trim(), via }
  if (via === 'mcp') binding.server = server
  if (via === 'native' && id === 'ga4' && google) {
    binding.google = { account: google.account.trim() }
    if (google.serviceAccount?.trim()) binding.google.serviceAccount = google.serviceAccount.trim()
    if (google.quotaProject?.trim()) binding.google.quotaProject = google.quotaProject.trim()
  }
  return binding
}

interface ChoiceProps {
  connection?: ConnectionView
  saved?: Binding
  busy: boolean
  blocked: boolean
  target: string
  select(target: string): void
  refresh(): void
  bind(): void
  configure?(): void
}

export function canAdopt(connection: ConnectionView, target: string, now: number) {
  if (connection.reviewOnly || connection.status === 'stale' || !target.trim()) return false
  if (connection.via !== 'native') return true
  return connection.status === 'verified' && !!connection.checkedAt && now < connection.checkedAt + inventoryLifetimeMs &&
    !!connection.inventory?.resources.some(row => row.target === target && !row.readOnly)
}

export function AccountChoice({ connection, saved, busy, blocked, target, select, refresh, bind, configure }: ChoiceProps) {
  const t = useText(accountsMessages)
  const tool = useText(toolsMessages)
  const native = connection?.via === 'native'
  const rows = native && connection.status === 'verified' && connection.checkedAt &&
    Date.now() < connection.checkedAt + inventoryLifetimeMs ? connection.inventory?.resources : undefined
  const identity = saved?.identity ?? saved?.google
  if (!connection && !configure && !identity) return null
  return <section className="resource-account">
    {identity && <small>{t('Bound account')} · <bdi>{identity.account}</bdi>
      {identity.serviceAccount && <> · <bdi>{identity.serviceAccount}</bdi></>} · <bdi>{saved?.target}</bdi></small>}
    <div className="resource-toolbar">
      <strong>{t('Profile default')}</strong>
      {configure && <button type="button" className="ghost" data-action="accounts" disabled={busy}
        onClick={configure}>{t('Accounts & connections')}<Icon name="arrow" size={13}/></button>}
    </div>
    {connection ? <>
      <div className="resource-default">
        <Icon name="user" size={14}/>
        <span><bdi>{connection.account}</bdi>
          {connection.serviceAccount && <> · <bdi>{connection.serviceAccount}</bdi></>}
          {connection.quotaProject && <> · {tool('Quota project')} <bdi>{connection.quotaProject}</bdi></>}
        </span>
        <small>{connection.reviewOnly ? t('Web review') : tool(methods[connection.via])}{connection.server && ' · ' + connection.server}</small>
      </div>
      {native && <div className="resource-toolbar">
        <select aria-label={t('Discovered resources')} name="discoveredTarget" value={target}
          disabled={busy || !rows?.length} onChange={e => select(e.target.value)}>
          <option value="">{rows ? rows.length ? t('Choose a target') : t('No resources visible to this account.') :
            t('Verify this account to list targets')}</option>
          {rows?.map(row => <option key={row.target} value={row.target} disabled={row.readOnly}>
            {row.label && row.label !== row.target ? row.label + ' · ' : ''}{row.target}{row.readOnly && ' · ' + t('View only')}
          </option>)}
        </select>
        <button type="button" disabled={busy} data-action="discover" onClick={refresh}>
          {t(rows ? 'Refresh resources' : 'Verify & list resources')}
        </button>
      </div>}
      {rows && connection.inventory?.truncated && <small>{t('Partial list. You can enter a missing target manually in Resources.')}</small>}
      {connection.reviewOnly ? <small>{t('This name is for web review only. Choose another connection method to bind a product.')}</small> :
        connection.status === 'stale' ? <small className="resource-warning">{t('Rebind this server in Accounts & connections.')}</small> :
        blocked ? <small className="resource-warning">{t('Save or discard manual edits before using this account.')}</small> : <>
          {!native && <small>{t('Manual connection. Enter the target above and check the account yourself.')}</small>}
          {target && <div className="resource-toolbar">
            <small>{saved && <span className="resource-warning">{t('Replaces')} <bdi>{saved.target}</bdi> · </span>}
              <bdi>{connection.account}</bdi> → <strong><bdi>{target}</bdi></strong>
            </small>
            <button type="button" data-action="bind" disabled={busy || !canAdopt(connection, target, Date.now())}
              onClick={bind}>{t(saved ? 'Replace product binding' : 'Bind to product')}</button>
          </div>}
        </>}
    </> : <small>{t('Set up an account for this service or bind a target manually.')}</small>}
  </section>
}

export function ResourceEditor({ id, view, update, scope, profile, agents, activate, manifest, navigate, back, onAccounts }: EditorProps) {
  const t = useText(toolsMessages)
  const accountText = useText(accountsMessages)
  const lang = useLanguage()
  const service = providers[id]
  const saved = view.bindings.find(row => row.id === id)
  const stale = view.stale.includes(id)
  const [draft, setDraft] = useState<Binding>()
  const [agent, setAgent] = useState<BrowserAgent>(agents.codex ? 'codex' : 'claude')
  const [pending, setPending] = useState<'save' | 'unlink' | 'open' | 'review' | 'discover' | 'bind'>()
  const [connection, setConnection] = useState<ConnectionView>()
  const [choice, setChoice] = useState('')
  const [methodEdited, setMethodEdited] = useState(false)
  const [reload, setReload] = useState(0)
  const [connectionError, setConnectionError] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const { target, via, server, google } = draft ?? saved ?? {
    target: '', via: 'native' in service ? 'native' : 'browser'
  }
  const account = google ?? { account: profile.email ?? '' }
  const ga4 = id === 'ga4' && via === 'native'
  const busy = !!pending
  const selected = stale && !draft ? undefined : server
  const suggestion = manifestTarget(id, manifest)
  const warning = conflict(id, saved?.target, manifest)
  const page = id === 'github' ? 'Repository' : 'Infrastructure'
  const valid = !!target.trim() && (!ga4 || !!account.account.trim()) &&
    (via !== 'mcp' || view.servers.some(s => s.name === selected))
  const adoptionTarget = connection?.via === 'native' ? choice : target.trim()
  const blocked = !!draft && (methodEdited || connection?.via === 'native')

  useEffect(() => {
    let revision = 0
    const refresh = () => {
      const current = ++revision
      void window.planaria.accounts.view().then(data => {
        if (current !== revision) return
        setConnection(data.connections.find(row => row.id === id))
        setConnectionError('')
      }, e => {
        if (current === revision) { setConnection(undefined); setConnectionError(message(e)) }
      })
    }
    refresh()
    const unsubscribe = window.planaria.release.subscribe(refresh)
    window.addEventListener('focus', refresh)
    return () => { revision++; unsubscribe(); window.removeEventListener('focus', refresh) }
  }, [id, reload])

  useEffect(() => {
    setChoice('')
    if (connection?.status !== 'verified' || !connection.checkedAt) return
    const timer = window.setTimeout(() => {
      setChoice('')
      setConnection(row => row && { ...row, status: 'expired', inventory: undefined })
    }, Math.max(0, connection.checkedAt + inventoryLifetimeMs - Date.now()))
    return () => window.clearTimeout(timer)
  }, [connection?.revision, connection?.status, connection?.checkedAt])

  function change(fields: Partial<Binding>) {
    if (!draft || fields.target === undefined) setMethodEdited(fields.target === undefined)
    setDraft({ id, target, via, server: selected, google, ...fields })
    setStatus('')
    setError('')
  }

  async function act(op: NonNullable<typeof pending>) {
    if (busy) return
    setPending(op)
    setError('')
    setStatus('')
    const api = window.planaria.resources
    try {
      if (op === 'discover' && connection) {
        setChoice('')
        const next = await window.planaria.accounts.discover(id, connection.revision)
        setConnection(next.connections.find(row => row.id === id))
      } else if (op === 'bind' && connection) {
        if (blocked || !canAdopt(connection, adoptionTarget, Date.now())) return
        update(await window.planaria.accounts.bind(scope.product, id, connection.revision, adoptionTarget))
        setDraft(undefined)
        setChoice('')
        setStatus('Binding saved locally. Access is unverified.')
      } else if (op === 'save') {
        const binding = bindingPayload({ id, target, via, server: selected, google: account })
        update(await api.save(scope.product, binding))
        setDraft(undefined)
        setChoice('')
        setStatus('Binding saved locally. Access is unverified.')
      } else if (op === 'unlink') {
        const next = await api.unlink(scope.product, id)
        update(next)
        setDraft(undefined)
        setChoice('')
        setStatus(next.bindings.some(row => row.id === id) ? 'Unlink cancelled.' : 'Local binding removed.')
      } else if (op === 'open') {
        await api.open(scope.product, id)
        setStatus('Check the signed-in account and target in the Planaria panel.')
      } else if (op === 'review') {
        const session = await api.review(scope, id, agent)
        if (session) await activate(session)
        else setStatus('Review cancelled.')
      }
    } catch (e) {
      if (op === 'discover' || op === 'bind') {
        setConnection(undefined); setChoice(''); setReload(n => n + 1)
      }
      setError(message(e))
    }
    finally { setPending(undefined) }
  }

  return <>
    <div className="resource-toolbar">
      <button type="button" className="ghost resource-back" disabled={busy} onClick={back}><Icon name="arrow" size={14}/>{t('All resources')}</button>
      <strong>{service.name}</strong>
      <small>{ga4 && view.lastGa4Read && !draft ? t('Last API read · {time}', { time: new Date(view.lastGa4Read).toLocaleString(lang) })
        : t(saved ? 'Saved · access unverified' : 'No binding')}</small>
    </div>
    <div className="resource-fields">
      <label>{t(service.label)}
        <input aria-label={t('Resource target')} value={target} maxLength={180} autoComplete="off" spellCheck={false} required
          disabled={busy} onChange={e => change({ target: e.target.value })} placeholder={t(service.example)}/>
      </label>
      <label>{t('Connection method')}
        <select aria-label={t('Connection method')} value={via} disabled={busy}
          onChange={e => change({ via: e.target.value as Binding['via'] })}>
          {'native' in service && <option value="native">{service.native}</option>}
          <option value="browser">{t('Chrome profile')}</option>
          <option value="mcp">{t('MCP server')}</option>
        </select>
      </label>
    </div>
    <small>{t('Access · {auth}. Enter public IDs and emails only. Keep credentials out of these fields.', { auth: t(service.auth) })}</small>
    {connectionError && <div className="error" role="alert"><ErrorText message={connectionError}/></div>}
    <AccountChoice connection={connection} saved={saved} busy={busy} blocked={blocked} target={adoptionTarget}
      select={setChoice} refresh={() => void act('discover')} bind={() => void act('bind')}
      configure={onAccounts ? () => onAccounts(id) : undefined}/>
    {suggestion && suggestion !== target.trim() && <div className="resource-toolbar">
      {warning ? <small className="resource-warning" role="alert">{t('{service} · {value} in launch.yaml differs from {target} in Resources.',
        { service: service.name, value: suggestion, target: saved?.target ?? '' })}</small> : <small>launch.yaml · {suggestion}</small>}
      <button type="button" disabled={busy} onClick={() => change({ target: suggestion })}>{t('Use from manifest')}</button>
    </div>}
    {profile.directory && (via === 'browser' || ga4) && <small>
      {t('Chrome profile')} · <bdi>{[profile.directory, profile.email].filter(Boolean).join(' · ')}</bdi>
    </small>}
    {ga4 && <GoogleFields google={account} change={google => change({ google })} disabled={busy}/>}
    {ga4 && profile.email && account.account && profile.email.toLowerCase() !== account.account.trim().toLowerCase() &&
      <small className="resource-warning">{t('This Google user differs from the Chrome profile. Reports use the specified gcloud identity.')}</small>}
    {id === 'ga4' && !ga4 && <small>{t('Choose GA4 Data API to run reports in Planaria.')}</small>}
    {via === 'native' && !ga4 && <small>{t('{page} uses launch.yaml from the selected checkout. Conflicting targets block release actions.', { page: t(page) })}</small>}
    {via === 'mcp' && <>
      {stale && <small className="resource-warning" role="alert">{t('Saved MCP endpoint for {server} changed or is missing. Review the host and rebind before requesting a review.', { server: saved?.server ?? '' })}</small>}
      <label>{t('MCP server')}
        <select aria-label={t('MCP server')} disabled={busy || !view.servers.length} value={selected ?? ''}
          onChange={e => change({ server: e.target.value })}>
          <option value="">{t('Choose a server from Profile setup')}</option>
          {view.servers.map(s => <option value={s.name} key={s.name}>{s.name} · {s.host}</option>)}
        </select>
      </label>
      <small>{t('Manage servers in Profile setup → MCP servers. Confirm the host and grant read-only access to this target.')}</small>
    </>}
    {draft && saved?.identity && <small className="resource-warning">{accountText('A manual save replaces the saved account reference.')}</small>}
    <div className="resource-buttons">
      {saved && <button type="button" disabled={busy || !!draft} onClick={() => void act('unlink')}>{t('Unlink…')}</button>}
      {draft && <button type="button" className="ghost" disabled={busy} onClick={() => {
        setDraft(undefined); setError(''); setStatus('')
      }}>{t('Discard edits')}</button>}
      <button type="button" className="primary" disabled={busy || !valid || (!!saved && !draft)}
        onClick={() => void act('save')}>{t(pending === 'save' ? 'Saving…' : 'Save binding')}</button>
    </div>
    {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
    {status && <small role="status">{t(status)}</small>}
    <div className="resource-tools">
      <Icon name="globe" size={16}/>
      <small>{t('Service console')} · {profile.name}
        {!saved && t(' · Opens the service home until you save a target.')}</small>
      <button type="button" data-action="open-console" disabled={busy || !profile.directory || (!!saved && !!draft)}
        onClick={() => void act('open')}>{t('Open console')}<Icon name="external" size={13}/></button>
    </div>
    {!profile.directory && <AccountBrowser profile={profile}/>}
    {via === 'native' && <div className="resource-buttons">
      <button type="button" disabled={busy || !!draft} onClick={() => navigate(ga4 ? 'GA4 reports' : page)}>
        {t(ga4 ? 'GA4 reports' : page)}<Icon name="arrow" size={14}/>
      </button>
    </div>}
    {via === 'mcp' && <>
      <div className="resource-tools">
        <Icon name="agent" size={16}/>
        <select aria-label={t('Review agent')} value={agent} disabled={busy} onChange={e => setAgent(e.target.value as BrowserAgent)}>
          {(['codex', 'claude'] as const).map(a => <option key={a} value={a} disabled={!agents[a]}>{AGENT_LABELS[a]}</option>)}
        </select>
        <button type="button" disabled={busy || !agents[agent] || !saved || stale || !!draft}
          onClick={() => void act('review')}>{t('Review with agent…')}</button>
      </div>
      <small>{!agents[agent] && t('Install Codex or Claude Code first. ')}{t('A review can share project context and tool results and use agent quota. CLI permissions apply. Check each tool request.')}</small>
    </>}
  </>
}

export function Resources(props: Props) {
  return <ProductResources key={JSON.stringify([props.profile.id, props.scope.product, props.scope.workspace])} {...props}/>
}

function ProductResources(props: Props) {
  const t = useText(toolsMessages)
  const [id, choose] = useState(props.initial)
  const [query, search] = useState('')
  const [view, update] = useState<ResourcesView>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    setError('')
    void window.planaria.resources.view(props.scope.product).then(
      next => { if (active) update(next) }, e => { if (active) setError(message(e)) })
    return () => { active = false }
  }, [props.scope.product, retry])
  useEffect(() => { root.current?.closest('article')?.scrollTo(0, 0) }, [id])
  return <div className="resources" ref={root}>
    <small>{t('Local to this product in {name} across all worktrees. Saving a binding does not verify access.', { name: props.profile.name })}</small>
    {view ? id ? <ResourceEditor {...props} id={id} view={view} update={update} back={() => choose(undefined)}/> :
      <ResourceList view={view} choose={choose} query={query} search={search} setup={() => props.navigate('Cloud setup')}/> :
      error ? <div className="error" role="alert"><ErrorText message={error}/><button onClick={() => setRetry(i => i + 1)}>{t('Try again')}</button></div> :
        <small role="status">{t('Loading resources…')}</small>}
  </div>
}

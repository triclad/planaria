import { SplitBody } from './ui/SplitBody'
import { Button, Dialog } from './ui'
import { DialogControls } from './WindowControls'
import { useEffect, useReducer, useState } from 'react'
import { inventoryLifetimeMs, isNative, type AccountsView, type Connection, type ConnectionView } from '../../main/domain/accounts'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { accountsMessages } from '../../main/domain/locales/accounts'
import { toolsMessages } from '../../main/domain/locales/tools'
import type { SessionProfile } from '../../main/domain/model'
import { isService } from '../../main/domain/infrastructure'
import { providers, resourceIds, type ResourceId } from '../../main/domain/resources'
import { AccountBrowser } from './AccountBrowser'
import { ErrorText } from './ErrorText'
import { ServiceIcon } from './ServiceIcon'
import { Icon } from './Icon'
import { useLanguage, useText } from './i18n'
import './accounts.css'

interface Props {
  profile: SessionProfile
  initial?: ResourceId
  initialMcp?: boolean
  returnWeb?: boolean
  close(): void
  activate(id: string): void
  setup(): void
  /** Signing in and choosing defaults in one place, for the services it covers. */
  infrastructure?(id: ResourceId): void
}

type Operation = 'save' | 'discover' | 'forget' | 'login' | 'open'
interface Edit { value: Connection; revision?: string }
const groups = [...new Set(resourceIds.map(id => providers[id].group))]
const statuses = { verified: 'Verified', unverified: 'Unverified', expired: 'Connected', stale: 'Rebind', failed: 'Failed' }
const nativeMethods = { github: 'GitHub CLI', gcp: 'Google Cloud CLI', firebase: 'Google Cloud CLI', ga4: 'GA4 Admin API', cloudflare: 'Cloudflare Wrangler' }

// A saved view contains server-side metadata. Send only identifiers for the selected method.
export function accountInput({ id, account, via, server, serviceAccount, quotaProject }: Connection): Connection {
  const input: Connection = { id, via, account: account.trim() }
  if (via === 'mcp' && server) input.server = server
  if (via === 'native' && id !== 'github' && id !== 'cloudflare') {
    if (serviceAccount?.trim()) input.serviceAccount = serviceAccount.trim()
    if (quotaProject?.trim()) input.quotaProject = quotaProject.trim()
  }
  return input
}

export function currentAccount(row: ConnectionView, now: number): ConnectionView {
  if (row.status === 'verified' && (!row.checkedAt || now >= row.checkedAt + inventoryLifetimeMs)) {
    return { ...row, status: 'expired', inventory: undefined }
  }
  return row
}

/** The time of the last check, with the day when that was not today. */
export function checkedTime(at: number, language: string, now = Date.now()) {
  const today = new Date(at).toDateString() === new Date(now).toDateString()
  return new Date(at).toLocaleString(language, { ...(today ? {} : { month: 'numeric', day: 'numeric' }), hour: '2-digit', minute: '2-digit' })
}

function Status({ saved, time }: { saved?: ConnectionView; time?: boolean }) {
  const t = useText(accountsMessages), language = useLanguage()
  return <span className="account-status" data-status={saved?.status ?? 'empty'}
    title={saved?.checkedAt ? t('Last checked {time}', { time: checkedTime(saved.checkedAt, language) }) : undefined}>
    {saved ? t(statuses[saved.status]) : t('Not set')}
    {time && saved?.checkedAt && ' · ' + t('Last checked {time}', { time: checkedTime(saved.checkedAt, language) })}
  </span>
}

export function AccountServices({ connections, selected, disabled, choose }: {
  connections: ConnectionView[]; selected: ResourceId; disabled: boolean; choose(id: ResourceId): void
}) {
  const t = useText(accountsMessages)
  const tool = useText(toolsMessages)
  const [query, search] = useState('')
  const matches = resourceIds.filter(id => {
    const saved = connections.find(row => row.id === id)
    const service = providers[id]
    return [id, service.name, service.group, tool(service.group), saved?.account, saved?.server]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  return <aside>
    <label className="search"><Icon name="search" size={14}/>
      <input type="search" aria-label={t('Search services')} placeholder={t('Search services or accounts')}
        value={query} onChange={e => search(e.target.value)}/>
    </label>
    <nav aria-label={t('Services')}>
      {!matches.length && <small role="status">{t('No matching services.')}</small>}
      {groups.map(group => {
        const ids = matches.filter(id => providers[id].group === group)
        return ids.length > 0 && <section key={group}>
          <h2>{tool(group)}</h2>
          {ids.map(id => {
            const saved = connections.find(row => row.id === id)
            return <Button key={id} data-service={id} title={saved?.account}
              aria-pressed={selected === id} disabled={disabled} onClick={() => choose(id)}>
              <span className="service-label"><ServiceIcon id={id} size={21}/>{providers[id].name}</span>{saved ? <Status saved={saved}/> : <Icon name="add" size={13}/>}
            </Button>
          })}
        </section>
      })}
    </nav>
  </aside>
}

export function ResourceInventory({ id, inventory, checkedAt, workspace }: {
  id: ResourceId; inventory: NonNullable<ConnectionView['inventory']>; checkedAt?: number; workspace?: 'all' | 'matches'
}) {
  const lang = useLanguage()
  const t = useText(accountsMessages)
  const [filter, search] = useState('')
  const [copied, setCopied] = useState<string | null>()
  useEffect(() => {
    if (copied === undefined) return
    const timer = setTimeout(() => setCopied(undefined), 2200)
    return () => clearTimeout(timer)
  }, [copied])
  async function copy(target: string) {
    try { await navigator.clipboard.writeText(target); setCopied(target) }
    catch { setCopied(null) }
  }
  const { resources, truncated } = inventory
  const rows = resources.filter(row => (row.target + ' ' + row.label).toLowerCase().includes(filter.trim().toLowerCase()))
  return <section className="accounts-inventory">
    <div className="account-row">
      <strong>{t(workspace === 'matches' ? 'Matching resources' : 'Visible resources')} · {resources.length}</strong>
      {checkedAt && <small>{new Date(checkedAt).toLocaleString(lang)}</small>}
    </div>
    {!workspace && <small>{t('To use a target, open Resources in a product and select {service}.', { service: providers[id].name })}</small>}
    {truncated && <small className="account-warning">{t('Partial list. You can enter a missing target manually in Resources.')}</small>}
    {!workspace && resources.length > 5 && <input type="search" value={filter} onChange={e => search(e.target.value)}
      placeholder={t('Filter by name or ID')} aria-label={t('Filter resources')}/>}
    {rows.length ? <ul aria-label={t('Visible resources')} tabIndex={0}>
      {rows.map(row => <li key={row.target}>
        <span className="account-resource">{row.label && row.label !== row.target && <bdi>{row.label}</bdi>}<code><bdi>{row.target}</bdi></code></span>
        {row.readOnly && <small>{t('View only')}</small>}
        {workspace && <Button variant="icon" data-action="copy-resource"
          aria-label={t('Copy ID · {id}', { id: row.target })} title={t('Copy ID · {id}', { id: row.target })}
          onClick={() => void copy(row.target)}><Icon name={copied === row.target ? 'check' : 'copy'} size={15}/></Button>}
      </li>)}
    </ul> : <p role="status">{resources.length ? t('No matching resources.') : t('No resources visible to this account.')}</p>}
    {copied !== undefined && <small role="status">{t(copied === null ? 'Select the ID and copy it manually.' : 'ID copied')}</small>}
  </section>
}

interface EditorProps {
  id: ResourceId
  profile: SessionProfile
  returnWeb?: boolean
  servers: AccountsView['servers']
  saved?: ConnectionView
  draft?: Edit
  pending?: Operation
  change(value?: Edit): void
  run(op: Operation, input?: Connection): void
  setup(): void
  infrastructure?(id: ResourceId): void
}

export function AccountEditor({ id, profile, servers, saved, draft, pending, change, run, setup, infrastructure, returnWeb }: EditorProps) {
  const t = useText(accountsMessages)
  const tool = useText(toolsMessages)
  const on = useText(onboardingMessages)
  const service = providers[id]
  const busy = !!pending
  const value: Connection = draft?.value ?? saved ?? {
    id, via: !returnWeb && isNative(id) ? 'native' : 'browser',
    account: !returnWeb && isNative(id) && id !== 'github' ? profile.email ?? '' : ''
  }
  const { via, account } = value
  const native = via === 'native'
  const reviewOnly = via === 'browser' && !profile.directory
  const cloudflare = id === 'cloudflare'
  const google = native && id !== 'github' && !cloudflare
  const stale = saved?.status === 'stale'
  const server = stale && !draft ? undefined : value.server
  const conflict = draft && draft.revision !== saved?.revision
  const valid = !!account && !/\s/.test(account) && account.length <= 254 && !conflict &&
    (via !== 'mcp' || servers.some(s => s.name === server))
  const accountLabel = google ? tool('Google account') : native && !cloudflare ? t('Expected GitHub login') : t('Expected username or email')
  function edit(fields: Partial<Connection>) {
    change({ value: { ...value, server, ...fields }, revision: draft ? draft.revision : saved?.revision })
  }
  return <>
    <div className="account-row"><h1>{service.name}</h1>
      {draft ? <span className="account-warning">{t('Unsaved changes')}</span> : <Status saved={saved} time/>}
    </div>
    <small>{t('One default per service in this profile. Each product keeps its own resource bindings.')}</small>
    {isService(id) && infrastructure && <div className="account-row">
      <small>{t('The infrastructure profile signs in, checks and sets the default in one place.')}</small>
      <Button data-action="infrastructure" disabled={busy} onClick={() => infrastructure(id)}>{t('Infrastructure profile')}<Icon name="arrow" size={13}/></Button>
    </div>}
    <div className="account-fields">
      <label>{tool('Connection method')}
        <select name="via" aria-label={tool('Connection method')} disabled={busy} value={via}
          onChange={e => edit({ via: e.target.value as Connection['via'] })}>
          {isNative(id) && <option value="native">{nativeMethods[id]}</option>}
          <option value="browser">{profile.directory ? tool('Chrome profile') : t('Web review')}</option>
          <option value="mcp">{tool('MCP server')}</option>
        </select>
      </label>
      <label>{accountLabel}
        <input name="account" aria-label={accountLabel} disabled={busy} maxLength={254} autoComplete="off" spellCheck={false}
          value={account} required onChange={e => edit({ account: e.target.value })}/>
      </label>
      {google && <>
        <label>{tool('Service account · optional')}
          <input name="serviceAccount" aria-label={tool('Service account')} autoComplete="off" spellCheck={false}
            placeholder={t('Service account email')} disabled={busy} value={value.serviceAccount ?? ''}
            onChange={e => edit({ serviceAccount: e.target.value })}/>
        </label>
        <label>{tool('Quota project · optional')}
          <input name="quotaProject" aria-label={tool('Quota project')} autoComplete="off" spellCheck={false}
            placeholder={tool('Cloud project ID')} disabled={busy} value={value.quotaProject ?? ''}
            onChange={e => edit({ quotaProject: e.target.value })}/>
        </label>
      </>}
    </div>
    <small className={/\s/.test(account) ? 'account-warning' : ''}>{t('Use a public login without spaces. Never enter passwords, tokens or private keys.')}</small>
    {via === 'mcp' && <>
      <div className="account-row">
        <select name="server" aria-label={tool('MCP server')} disabled={busy || !servers.length} value={server ?? ''}
          onChange={e => edit({ server: e.target.value })}>
          <option value="">{tool('Choose a server from Profile setup')}</option>
          {servers.map(s => <option key={s.name} value={s.name}>{s.name} · {s.host}</option>)}
        </select>
        <Button disabled={busy} onClick={setup}>{tool('Profile setup')}<Icon name="arrow" size={13}/></Button>
      </div>
      {stale && <small role="alert" className="account-warning">{t('The saved server changed or was removed. Check the host, then select and save a server again.')}</small>}
    </>}
    {conflict && <small role="alert" className="account-warning">{t('Settings changed. Discard edits and review the current account.')}</small>}
    <div className="account-buttons">
      {saved && <Button data-action="forget" disabled={busy || !!draft}
        onClick={() => run('forget')}>{t('Forget…')}</Button>}
      {draft && <Button variant="ghost" disabled={busy} onClick={() => change()}>{tool('Discard edits')}</Button>}
      <Button data-action="save" variant="primary" disabled={busy || (!!saved && !draft) || !valid}
        onClick={() => run('save', value)}>{pending === 'save' ? t('Saving…') :
          returnWeb ? t('Save and return to tab permissions') : t('Save account')}</Button>
    </div>
    {native && <>
      {draft && <small>{t('Save this account before signing in or verifying access.')}</small>}
      {id === 'ga4' && !value.serviceAccount &&
        <small>{t('For direct GA4 access, also set up ADC with analytics.readonly. See Resources → Google Analytics 4.')}</small>}
      {google && profile.email && account && profile.email.toLowerCase() !== account.toLowerCase() &&
        <small className="account-warning">{t('This differs from the linked Chrome account. Check the active gcloud identity.')}</small>}
    </>}
    {reviewOnly && <small>{t('Only the public account name is saved. To review access, choose the website task and authorize a tab in Chrome.')}</small>}
    {!(reviewOnly && returnWeb) && via !== 'mcp' && !(native && cloudflare) && <div className="account-access">
      <Icon name={native ? 'terminal' : 'globe'}/>
      <div>
        <strong>{native ? on('Sign in with Planaria') : tool('Service console')}</strong>
        <small>{profile.name}</small>
      </div>
      {native ? <Button data-action="login" disabled={busy || !!draft || !infrastructure}
        onClick={() => infrastructure?.(id)}>{t('Sign in…')}<Icon name="arrow" size={13}/></Button> :
        <Button data-action="open" disabled={busy || !profile.directory}
          onClick={() => run('open')}>{tool('Open console')}<Icon name="external" size={13}/></Button>}
    </div>}
    {!(reviewOnly && returnWeb) && via !== 'mcp' && !native && <AccountBrowser profile={profile}/>}
    {native ? <>
      <div className="account-row account-discover">
        <small>{t('Check identity and list resources with read-only requests. Write access stays unverified. The list is kept for 15 minutes; the account stays connected.')}</small>
        <Button data-action="discover" disabled={busy || !!draft || saved?.via !== 'native'}
          onClick={() => run('discover')}>{pending === 'discover' ? t('Checking…') :
            saved?.status === 'verified' ? t('Refresh resources') : t('Verify & list resources')}</Button>
      </div>
      {!draft && !busy && saved?.status === 'verified' && saved.inventory &&
        <ResourceInventory key={saved.checkedAt} id={id} inventory={saved.inventory} checkedAt={saved.checkedAt}/>}
    </> : !reviewOnly && <small>{t('Manual connection · {auth}. Check this identity yourself before using it in Resources.', { auth: tool(service.auth) })}</small>}
  </>
}

export function Accounts(props: Props) {
  return <ProfileAccounts key={props.profile.id} {...props}/>
}

function ProfileAccounts({ profile, initial, initialMcp, activate, setup, infrastructure, close, returnWeb }: Props) {
  const t = useText(accountsMessages)
  const tool = useText(toolsMessages)
  const [id, select] = useState<ResourceId>(initial ?? 'github')
  const [view, setView] = useState<AccountsView>()
  const [drafts, setDrafts] = useState<Partial<Record<ResourceId, Edit>>>({})
  const [pending, setPending] = useState<Operation>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [retry, reload] = useReducer(n => n + 1, 0)
  const [tick, redraw] = useReducer(n => n + 1, 0)
  const now = Date.now()
  const connections = view?.connections.map(row => currentAccount(row, now)) ?? []
  const expiry = Math.min(...connections.filter(row => row.status === 'verified').map(row => row.checkedAt! + inventoryLifetimeMs))
  const saved = connections.find(row => row.id === id)
  const draft = drafts[id]

  useEffect(() => {
    let active = true
    setError('')
    void window.planaria.accounts.view().then(data => {
      if (!active) return
      setView(data)
      if (initial && initialMcp) {
        const row = data.connections.find(c => c.id === initial)
        if (row?.via !== 'mcp') setDrafts({ [initial]: {
          value: { id: initial, via: 'mcp', account: row?.account ?? '' }, revision: row?.revision
        } })
      }
    },
      e => { if (active) setError(String(e)) })
    return () => { active = false }
  }, [retry, initial, initialMcp])
  useEffect(() => {
    if (!Number.isFinite(expiry)) return
    const timer = window.setTimeout(redraw, Math.max(1, expiry - Date.now()))
    window.addEventListener('focus', redraw)
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', redraw) }
  }, [expiry, tick])

  function reset() { setError(''); setNotice('') }
  function change(value?: Edit) {
    reset()
    setDrafts(current => ({ ...current, [id]: value }))
  }
  async function run(op: Operation, input?: Connection) {
    if (pending) return
    reset()
    setPending(op)
    const api = window.planaria.accounts
    try {
      if (op === 'save' && input) {
        setView(await api.save(accountInput(input), draft?.revision))
        if (returnWeb && id === initial) return close()
        change()
        setNotice('Default saved locally. Access is unverified.')
      } else if (op === 'forget' && saved) {
        const next = await api.forget(id, saved.revision)
        setView(next)
        setNotice(next.connections.some(row => row.id === id) ? 'Cancelled.' :
          'Profile default removed. Product bindings and credentials are unchanged.')
      } else if (op === 'discover' && saved) {
        setView(await api.discover(id, saved.revision))
      } else if (op === 'login') {
        const session = await api.login(id)
        if (session) activate(session)
        else setNotice('Cancelled.')
      } else if (op === 'open') {
        await window.planaria.profiles.openLink(providers[id].console)
        setNotice('Check the signed-in account in the linked Chrome.')
      }
    } catch (e) {
      setError(String(e))
      try { setView(await api.view()) } catch { setView(undefined) }
    } finally { setPending(undefined) }
  }

  return <Dialog className="setup accounts" aria-label={t('Accounts & connections')}
    dismissDisabled={!!pending} onDismiss={close}>
    <header>
      <Icon name="link"/><strong>{t('Accounts & connections')}</strong>
      <span className="path">{profile.name}</span>
      <DialogControls name="accounts" closeLabel={t('Close accounts')} closeAction="close"/>
    </header>
    <SplitBody className="setup-body">
      <AccountServices connections={connections} selected={id} disabled={!!pending || !view}
        choose={key => { reset(); select(key) }}/>
      <article key={id} aria-busy={!!pending}>
        {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
        {notice && <small className="account-note" role="status">{t(notice)}</small>}
        {view ? <AccountEditor {...{ id, profile, saved, draft, pending, setup, infrastructure, change, run }}
          returnWeb={returnWeb && id === initial} servers={view.servers}/> :
          error ? <Button onClick={reload}>{tool('Try again')}</Button> : <small role="status">{t('Loading accounts…')}</small>}
      </article>
    </SplitBody>
  </Dialog>
}

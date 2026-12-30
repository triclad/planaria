import { SplitBody } from './ui/SplitBody'
import { Button } from './ui'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { inventoryLifetimeMs } from '../../main/domain/accounts'
import { registrars, type Registrar } from '../../main/domain/enrollment'
import { accountConnected, accountVerified, connectionOrder, googleService, registrationPage, services,
  type ServiceId, type ServiceView } from '../../main/domain/infrastructure'
import { AGENT_KINDS, AGENT_LABELS, isBrowserAgent, type AgentKind, type BrowserAgent } from '../../main/domain/model'
import type { AccountAction, Filters } from '../../main/domain/workbench'
import { enrollmentMessages } from '../../main/domain/locales/enrollment'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { workbenchMessages } from '../../main/domain/locales/workbench'
import type { LocalIdentity, LocalSetup } from '../../main/integrations/local-setup'
import { AgentSetup } from './AgentSetup'
import { ErrorText } from './ErrorText'
import { ServiceIcon } from './ServiceIcon'
import { Icon } from './Icon'
import { useText } from './i18n'
import './profile-start.css'

type Agents = Record<AgentKind, boolean>
const order: ServiceId[] = ['gcp', 'github', 'cloudflare', 'firebase', 'ga4']
const toolNames = { gcp: 'gcloud', github: 'gh', cloudflare: 'Wrangler', firebase: 'gcloud', ga4: 'gcloud' }

function useLocalSetup(profile: boolean) {
  const [scan, setScan] = useState<LocalSetup>()
  const [rows, setRows] = useState<ServiceView[]>([])
  const [error, setError] = useState('')
  const seq = useRef(0)
  const refresh = useCallback(async () => {
    const ticket = ++seq.current
    try {
      const [machine, next] = await Promise.all([window.planaria.desktop.localSetup(),
        profile ? window.planaria.infrastructure.plan() : Promise.resolve([])])
      if (ticket === seq.current) { setScan(machine); setRows(next); setError('') }
    } catch (e) {
      if (ticket === seq.current) { setError(String(e)); setRows([]); setScan(undefined) }
    }
  }, [profile])
  useEffect(() => {
    void refresh()
    const off = profile ? [window.planaria.infrastructure.subscribe(refresh), window.planaria.release.subscribe(refresh)] : []
    window.addEventListener('focus', refresh)
    window.addEventListener('planaria-tools-changed', refresh)
    return () => {
      ++seq.current
      off.forEach(fn => fn())
      window.removeEventListener('focus', refresh)
      window.removeEventListener('planaria-tools-changed', refresh)
    }
  }, [refresh, profile])
  useEffect(() => {
    const expiry = Math.min(...rows.flatMap(row => accountVerified(row, Date.now()) ? [row.checkedAt! + inventoryLifetimeMs] : []))
    if (!Number.isFinite(expiry)) return
    const timer = setTimeout(refresh, Math.max(1, expiry - Date.now() + 1))
    return () => clearTimeout(timer)
  }, [rows, refresh])
  return { scan, rows, refresh, error }
}

function ToolLine({ scan, recheck, agents, detected }: {
  scan?: LocalSetup; recheck(): Promise<unknown>; agents: Agents; detected: boolean
}) {
  const t = useText(onboardingMessages)
  const [stage, setStage] = useState<'idle' | 'checking' | 'done' | 'failed'>('idle')
  const checking = !detected || stage === 'checking'
  useEffect(() => {
    if (stage !== 'done') return
    const timer = setTimeout(() => setStage('idle'), 3500)
    return () => clearTimeout(timer)
  }, [stage])
  const run = async () => {
    setStage('checking')
    try { await recheck(); setStage('done') }
    catch { setStage('failed') }
  }
  const tool = (name: string, present?: boolean) => {
    const label = name + ' · ' + t(present === undefined ? 'Checking…' : present ? 'Installed' : 'Not found')
    return <span key={name} title={label} role="img" aria-label={label} data-present={present}>{name}</span>
  }
  return <div className="local-tools" role="group" aria-label={t('Git and AI tools')} title={t('Tool detection does not check sign-in.')}>
    <strong>{t('Installed tools')}</strong>
    {tool('Git', scan?.git)}
    {AGENT_KINDS.map(kind => tool(AGENT_LABELS[kind], detected ? agents[kind] : undefined))}
    <Button className="line" data-action="rescan" data-stage={stage} disabled={checking} aria-live="polite"
      title={t('Refresh detection')} onClick={run}><Icon name={!checking && stage === 'done' && scan ? 'check' : 'search'} size={14}/>
      {t(checking ? 'Checking…' : stage === 'done' && scan ? 'Detection complete' : stage === 'failed' ? 'Retry detection' : 'Refresh detection')}</Button>
  </div>
}

function toolState(id: ServiceId, scan?: LocalSetup) {
  if (!scan) return 'Checking…'
  if (scan.gcloudFromShell && toolNames[id] === 'gcloud') return 'Installed (terminal)'
  return scan.services[id].installed ? 'Installed' : id === 'cloudflare' ? 'Set up at sign-in' : 'Not found'
}
function configState(id: ServiceId, scan?: LocalSetup, account?: string) {
  if (account) return 'Saved in this profile'
  if (!scan) return 'Checking…'
  if (id === 'firebase') return 'Shares Google sign-in'
  const hint = scan.services[id]
  return hint.profileConfig ? 'Profile configuration' : hint.systemConfig ? 'System configuration' : 'No configuration found'
}

/** Device-only hints are visible before choosing a profile. No account operation is available here. */
export function LocalSummary({ agents, detected, recheck, expand }: { agents: Agents; detected: boolean; recheck(): Promise<boolean>; expand: number }) {
  const t = useText(onboardingMessages)
  const { scan, refresh, error } = useLocalSetup(false)
  const box = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (expand && box.current) {
      box.current.open = true
      box.current.scrollIntoView({ block: 'nearest' })
    }
  }, [expand])
  return <details ref={box} className="surface-card local-summary" open data-local-summary="">
    <summary><Icon name="laptop"/>{t('Local checks')}</summary>
    {error && <div role="alert"><ErrorText message={error}/></div>}
    {order.slice(0, 3).map(id => <div className="local-preview" key={id} data-local-tool={id}>
      <b className="service-label"><ServiceIcon id={id} size={22}/>{services[id].name}</b><span>{toolNames[id]} · {t(toolState(id, scan))}</span><span>{t(configState(id, scan))}</span>
    </div>)}
    <ToolLine agents={agents} detected={detected} scan={scan} recheck={() => Promise.all([refresh(), recheck()])}/>
    <small>{t('Open a profile to check sign-ins. These results only show tools and configuration files.')}</small>
  </details>
}

function LocalName({ id, disabled }: { id: LocalIdentity; disabled: boolean }) {
  const t = useText(onboardingMessages)
  const [value, show] = useState<string>()
  const [busy, setBusy] = useState(false)
  const read = async () => {
    if (value !== undefined) return show(undefined)
    setBusy(true)
    try {
      const name = await window.planaria.desktop.localIdentity(id)
      if (name !== null) show(name ?? '')
    } catch { show('') }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (value === undefined) return
    const timer = setTimeout(() => show(undefined), 60_000)
    return () => clearTimeout(timer)
  }, [value])
  const text = busy ? t('Checking…') : value === undefined ? t('Show local account') :
    value ? t('On this computer · {name}', { name: value }) : t('No active login found')
  return <Button data-action="local-identity" variant="ghost" className="local-identity" disabled={busy || disabled}
    title={value === undefined ? text : text + ' · ' + t('Hide local account')} onClick={read}>{text}</Button>
}

function accountState(row: ServiceView | undefined, scan: LocalSetup | undefined, now: number) {
  if (!row || row.checking) return 'Checking…'
  if (row.signing) return 'Waiting for you'
  if (accountVerified(row, now)) return 'Verified'
  if (accountConnected(row, now)) return 'Connected'
  if (row.trouble === 'needs-google') return 'Check Google Cloud first'
  if (row.trouble === 'tool') return 'No tool found'
  if (row.trouble === 'offline' || row.trouble === 'timeout') return 'Could not connect'
  if (row.trouble === 'denied' || row.trouble === 'api-off') return 'Permission needed'
  if (row.trouble === 'needs-project') return 'Choose a quota project'
  if (row.state === 'expired') return 'Sign in again'
  if (row.state === 'wrong-account' || row.trouble === 'other-user') return 'Account changed'
  if (row.state === 'trouble') return 'Needs attention'
  if (row.account) return 'Verify sign-in'
  if (scan?.services[row.id].systemConfig && !scan.services[row.id].profileConfig) return 'Not linked to this profile'
  if (row.id === 'ga4' && !row.quotaProject) return 'Choose a quota project'
  return 'Sign-in needed'
}

interface StartProps {
  name: string
  /** What the profile already works on, above the checks. */
  products?: ReactNode
  agents: Agents
  detected: boolean
  selected: ServiceId[]
  setSelected(ids: ServiceId[]): void
  service: ServiceId
  setService(id: ServiceId): void
  preferred?: BrowserAgent
  prefer(agent: BrowserAgent): void
  recheck(): Promise<boolean>
  starting: boolean
  workspace(method?: Filters['method']): void
  enroll(selected: Registrar[]): void
  open(id: ServiceId): void
  assist(id: ServiceId, agent: BrowserAgent, action: AccountAction): void
  create(): void
  add(): void
}

export function ProfileStart({ name, products, agents, detected, recheck, starting, workspace, open, enroll, assist, create, add,
  selected, setSelected, service, setService, preferred, prefer }: StartProps) {
  const t = useText(onboardingMessages)
  const work = useText(workbenchMessages)
  const account = useText(enrollmentMessages)
  const { scan, rows, refresh, error } = useLocalSetup(true)
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const [failure, setFailure] = useState('')
  const available = AGENT_KINDS.filter(isBrowserAgent).filter(id => agents[id])
  const agent = preferred && agents[preferred] ? preferred : available[0]
  const scope = connectionOrder(selected)
  const batch = registrars.filter(id => scope.includes(id))
  const now = Date.now()
  const find = (id: ServiceId) => rows.find(row => row.id === id)
  const passed = scope.filter(id => accountConnected(find(id), now))
  const complete = !!scope.length && passed.length === scope.length
  const locked = busy || starting || rows.some(row => row.checking || row.signing)
  const needsGoogle = selected.some(googleService)
  const target = find(service)
  const check = async () => {
    if (locked || !scope.length) return
    setBusy(true); setManual(false); setFailure(''); setResult('')
    try {
      const ran = await window.planaria.infrastructure.inspectLocal(scope)
      setResult(ran === null ? 'No local sign-in can be checked. Review the tools and connection methods above.' :
        ran ? 'Checks complete. Review the services that still need attention.' : 'Check cancelled. No accounts changed.')
    } catch (e) { setFailure(String(e)) }
    finally { await refresh(); setBusy(false) }
  }
  const run = (action: AccountAction) => { if (agent) assist(service, agent, action) }
  return <div className="profile-start" data-ready={complete} data-manual={manual && !complete}>
    <div className="local-page">
      <div className="local-head">
        <div><h1>{t('Local checks')}</h1><bdi title={name}>{name}</bdi></div>
        <nav className="local-shortcuts" aria-label={t('Open the workspace by connection type')}>
          <Button variant="ghost" data-open-method="api" onClick={() => workspace('api')}><Icon name="connections"/>{work('API keys')}</Button>
          <Button variant="ghost" data-open-method="mcp" onClick={() => workspace('mcp')}><Icon name="mcp"/>{work('MCP')}</Button>
          <Button variant="ghost" data-open-method="resources" onClick={() => workspace('resources')}><Icon name="resources"/>{work('Resources')}</Button>
          <Button variant="ghost" data-action="open-workbench" onClick={() => workspace()}>{work('Account workspace')}<Icon name="arrow"/></Button>
        </nav>
      </div>
      {products}
      <ol className="local-steps" aria-label={t('Profile setup progress')}>
        <li data-complete="true"><i><Icon name="check" size={14}/></i>{t('Profile')}</li>
        <li data-complete={complete} aria-current={!complete && !manual ? 'step' : undefined}><i>{complete ? <Icon name="check" size={14}/> : 2}</i>{t('Accounts')}</li>
        <li aria-current={complete || manual ? 'step' : undefined}><i>3</i>{t('Program')}</li>
      </ol>
      <SplitBody className="local-body">
        <section className="surface-card local-list">
          <div className="local-check" aria-busy={busy}>
            <div><h2 role="status">{t('Verified accounts · {done}/{total}', { done: passed.length, total: scope.length })}</h2>
              <p>{t('Check sign-ins for the selected services. This does not set defaults.')}</p></div>
            <Button variant={complete ? 'ghost' : 'primary'} data-action="inspect-local" disabled={locked || !scope.length || !scan} onClick={check}>
              <Icon name="search"/>{t(busy ? 'Checking accounts…' : 'Read local configuration')}</Button>
          </div>
          {!!scope.length && <progress className="local-progress" value={passed.length} max={scope.length}
            aria-label={t('Verified accounts · {done}/{total}', { done: passed.length, total: scope.length })}/>}
          {(error || failure) && <div role="alert" className="error"><ErrorText message={error || failure}/></div>}
          <div className="local-table">
            <div className="local-columns" aria-hidden="true"><span>{t('Service')}</span><span>{t('Local tool')}</span><span>{t('Account status')}</span><span>{t('Action')}</span></div>
            {order.map(id => {
              const row = find(id)
              const ok = accountConnected(row, now)
              const required = needsGoogle && id === 'gcp'
              const button = ok || row?.signing ? 'Details' : row?.trouble === 'tool' ? 'Install or locate' :
                row?.state === 'unchecked' ? 'Check' : row?.state === 'signed-out' && registrationPage(id) ? 'Sign in or register' : 'Set up'
              return <div className="local-row" data-local-service={id} key={id} data-ok={ok} data-selected={scope.includes(id)}>
                <label title={required ? t('Google Cloud is also checked for Firebase and Analytics.') : undefined}>
                  <input type="checkbox" checked={scope.includes(id)} disabled={locked || required}
                    onChange={e => {
                      setSelected(e.target.checked ? [...selected, id] : selected.filter(item => item !== id))
                      setManual(false); setResult('')
                    }}/>
                  <b className="service-label"><ServiceIcon id={id} size={22}/>{services[id].name}</b>
                </label>
                <div className="local-config">
                  <span>{toolNames[id]} · {t(toolState(id, scan))}</span>
                  {!row?.account && (id === 'github' || id === 'gcp') && scan?.services[id].installed && scan.services[id].systemConfig ?
                    <LocalName id={id} disabled={locked}/> : <small>{t(configState(id, scan, row?.account))}</small>}
                </div>
                <div className="local-account"><strong>{ok && <Icon name="check" size={14}/>}{t(accountState(row, scan, now))}</strong>
                  {row?.account && <bdi title={row.account}>{row.account}</bdi>}</div>
                <Button data-action="setup-service" aria-label={services[id].name + ' · ' + t(button)} disabled={!row || busy || !!row.checking || locked && !row.signing}
                  onClick={() => { setService(id); open(id) }}>{t(button)}</Button>
              </div>
            })}
          </div>
          <ToolLine agents={agents} detected={detected} scan={scan} recheck={() => Promise.all([refresh(), recheck()])}/>
          <small className="local-note" role="status">{t(!scope.length ? 'Select at least one service to check, or continue manually.' :
            result && !complete ? result : scope.some(id => !find(id)?.account && scan?.services[id].systemConfig && !scan.services[id].profileConfig) ?
              'System configuration is a hint. Sign in to link that account to this profile.' : 'Google Cloud is also checked for Firebase and Analytics.')}</small>
        </section>
        <section className="surface-card local-assist">
          <div className="local-batch">
            <h2><Icon name="agent"/>{t('Set up multiple accounts')}</h2>
            <p>{t(batch.length ? 'Review registration and sign-in for the selected services. Start with an isolated rehearsal.' :
              'Select GitHub, Google Cloud or Cloudflare to start.')}</p>
            <div className="batch-services" aria-label={t('Selected services')} role="group">
              {batch.map(id => <span key={id} title={services[id].name}><ServiceIcon id={id} size={21}/>{services[id].name}</span>)}
            </div>
            <Button data-action="assist-signup" disabled={locked || !batch.length} onClick={() => enroll(batch)}>
              {account('AI account setup')}<Icon name="arrow" size={15}/></Button>
          </div>
          <h2 className="single-heading">{t('Help with one service')}</h2>
          {!detected ? <p role="status">{t('Looking for AI assistants…')}</p> : agent ? <>
            <label>{t('Service')}<select aria-label={t('Service')} value={service} onChange={e => setService(e.target.value as ServiceId)}>
              {order.map(id => <option key={id} value={id}>{services[id].name}</option>)}</select></label>
            <label>{t('AI assistant')}<select aria-label={t('AI assistant')} value={agent} onChange={e => prefer(e.target.value as BrowserAgent)}>
              {available.map(id => <option key={id} value={id}>{AGENT_LABELS[id]}</option>)}</select></label>
            <div className="local-ai-actions">
              <Button data-action="assist-login" disabled={locked || !target} onClick={() => run(target?.account && target.state !== 'expired' ? 'verify' : 'login')}>
                <Icon name="user"/>{t(target?.account && target.state !== 'expired' ? 'Help me verify' : 'Help me sign in')}</Button>
            </div>
            <small>{t('AI can request this step. You handle passwords, verification and consent. Uses your AI plan.')}</small>
          </> : <><p>{t('No AI assistant detected')}</p>
            <details><summary>{t('Install an AI assistant')}</summary><AgentSetup recheck={recheck}/></details></>}
        </section>
      </SplitBody>
      <div className="surface-card local-next">
        <div aria-live="polite">{complete ? <><h2><Icon name="check"/>{t('All selected accounts verified')}</h2>
          <p>{t('Only account status was checked. Review release settings before publishing.')}</p></> :
          <><h2>{t('Create or import a program')}</h2><p>{t(manual ? 'Continuing manually. Unverified accounts stay unverified.' : 'Not all accounts are verified. You can continue now and finish setup later.')}</p></>}</div>
        {manual && !complete && <Button variant="ghost" onClick={() => setManual(false)}>{t('Review checks')}</Button>}
        {complete || manual ? <>
          <Button disabled={starting} data-action="import-program" onClick={add}><Icon name="folder"/>{t('Import existing program')}</Button>
          <Button variant="primary" disabled={starting} data-action="create-program" onClick={create}><Icon name="add"/>{t('Create a program')}</Button>
        </> : <Button disabled={starting} data-action="continue-anyway" onClick={() => setManual(true)}>{t('Continue anyway')}<Icon name="arrow"/></Button>}
      </div>
    </div>
  </div>
}

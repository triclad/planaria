import { SplitBody } from './ui/SplitBody'
import { Button, Dialog } from './ui'
import { DialogControls } from './WindowControls'
import type { ResourceId } from '../../main/domain/resources'
import type { GuideId } from '../../main/domain/guided'
import { ErrorText } from './ErrorText'
import { deliveryTemplate, workflows, type Platform } from '../../main/domain/workflows'
import { useEffect, useState } from 'react'
import { criteria, pageNeeds, routeSlot, slotNames, type Organization, type ReleaseAction, type ReleaseView } from '../../main/domain/release'
import type { AgentKind, BrowserAgent, Product, SessionProfile, Workspace } from '../../main/domain/model'
import { guidedMessages } from '../../main/domain/locales/guided'
import { releaseMessages } from '../../main/domain/locales/release'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'
import { CloudSetup } from './CloudSetup'
import { Dashboards } from './Dashboards'
import { Resources } from './Resources'
import { Tracker } from './Tracker'
import { ReleaseNeeds } from './ReleaseNeeds'

const tabs = ['Readiness', 'Resources', 'Analytics', 'Tasks', 'Cloud setup', 'Organization', 'Development', 'Infrastructure', 'Repository', 'Delivery', 'Activity'] as const
/** The parts of a product in the list. Each shows only its own pages. */
const groups: (typeof tabs[number])[][] = [['Tasks'], ['Analytics'], ['Resources', 'Cloud setup', 'Organization', 'Infrastructure', 'Repository'], ['Readiness', 'Development', 'Delivery', 'Activity']]
const api = window.planaria.release
const clean = (e: unknown) => String(e).replace(/^.*Error: /,'')
interface Props {
  initial: 'Readiness' | 'Resources' | 'Analytics' | 'Tasks'
  product: Product
  profile: SessionProfile
  workspaces: Workspace[]
  agents: Record<AgentKind, boolean>
  onAccounts?(id: ResourceId): void
  onGuide?(id: GuideId): void
  close(): void
  activate(id: string): Promise<void>
}

export function Release({ product, profile, workspaces, agents, close, activate, initial, onAccounts, onGuide }: Props) {
  const t = useText(releaseMessages)
  const g = useText(guidedMessages)
  const lang = useLanguage()
  const [page, setPage] = useState<typeof tabs[number]>(initial)
  const [editGa4, setEditGa4] = useState(false)
  const group = groups.find(list => list.includes(page))!
  const productPage = page === 'Analytics' || page === 'Tasks' || page === 'Resources'
  const [workspace, setWorkspace] = useState(() => workspaces.find(w => w.starter)?.id ?? '')
  const [view, setView] = useState<ReleaseView>()
  const [error, setError] = useState('')
  const [platform, setPlatform] = useState<Platform>('deploy')
  const [org, setOrg] = useState<Organization>()
  const [enteredLogin, setLogin] = useState('')
  const expectedLogin = view?.identities?.github?.account
  const login = expectedLogin ?? enteredLogin
  const [waiting, setWaiting] = useState(false)
  const [agent, setAgent] = useState<BrowserAgent>(agents.codex ? 'codex' : 'claude')
  const scope = { product: product.id, workspace: workspace || undefined }
  useEffect(() => {
    let revision = 0
    const refresh = () => {
      const current = ++revision
      void api.view(scope).then(data => {
        if (current === revision) setView(data)
      }, e => { if (current === revision) { setView(undefined); setError(clean(e)) } })
    }
    refresh()
    const off = api.subscribe(refresh)
    window.addEventListener('focus', refresh)
    return () => { revision++; off(); window.removeEventListener('focus', refresh) }
  }, [workspace, product.id])
  const run = async (action: ReleaseAction | 'choose') => {
    setWaiting(true)
    setError('')
    try {
      if (action === 'choose') await api.choose()
      else {
        const session = await api.perform({ ...scope, login: login.trim(), agent, action })
        if (session) await activate(session)
      }
    } catch (e) { setError(clean(e)) }
    finally { setWaiting(false) }
  }
  const busy = waiting || !!view?.busy
  const m = view?.manifest
  const button = (action: ReleaseAction | 'choose', label: string, enabled = true, params?: Record<string, number>) =>
    <Button disabled={busy || !enabled} onClick={() => run(action)}>{t(label, params)}</Button>
  const github = !!m?.repo && !!login.trim()
  const last = view?.activity[0]
  return <Dialog className="setup release product-page" data-maximized="true" aria-label={t('Release')} onDismiss={close}>
    <header><strong>{product.name}</strong>
      <span className="path">{profile.name}</span>
      <DialogControls name="release" full closeLabel={t('Close release')}/>
    </header>
    <SplitBody className={group.length > 1 ? 'setup-body' : 'setup-body single'}>
      <nav hidden={group.length === 1}>{group.map(tab => <Button key={tab} aria-pressed={page === tab} onClick={() => { setEditGa4(false); setPage(tab); if (view) setError('') }}>{t(tab)}</Button>)}</nav>
      <article key={page}>
        {page !== 'Tasks' && <div className="actions">
          <h1>{t(page)}</h1>
          {page !== 'Analytics' && <select aria-label={t('Release checkout')} value={workspace} disabled={waiting} onChange={e => {
            setView(undefined); setError(''); setWorkspace(e.target.value)
          }}>
            <option value="">{t('Original checkout')}</option>
            {workspaces.map(w => <option key={w.id} value={w.id}>{w.starter && w.name === 'bootstrap' ? t('First version') : w.name} · {w.branch}</option>)}
          </select>}
        </div>}
        {!productPage && <>
          {error && <div className="error" role="alert"><ErrorText message={error} release/></div>}
          {view && !m && <p>{t('Add launch.yaml v1 here, or ask an agent to draft it under Development.')}</p>}
          {view?.busy ? <p role="status">{t('Running {action} in this profile…', { action: t(view.busy) })}</p> : last && page !== 'Activity' && page !== 'Cloud setup' &&
            <small role="status">{t('Latest')} · {t(last.action)} · {t(last.phase)} {last.run && '#' + last.run}</small>}
        </>}
        {page === 'Resources' && <Resources key={String(editGa4)} scope={scope} profile={profile} manifest={m} agents={agents}
          activate={activate} initial={editGa4 ? 'ga4' : undefined} navigate={setPage} onAccounts={onAccounts} />}
        {page === 'Tasks' && <Tracker key={product.id} product={product.id} agents={agents} activate={id => void activate(id)}/>}
        {page === 'Analytics' && <Dashboards product={product.id} agents={agents} activate={id => void activate(id)} resources={() => {
          setEditGa4(true); setPage('Resources')
        }} />}
        {page === 'Cloud setup' && <CloudSetup expectedLogin={expectedLogin} key={workspace} scope={scope} profile={profile} agents={agents}
          busy={busy} activate={activate} readiness={() => setPage('Readiness')} organization={() => setPage('Organization')}
          starter={!!workspaces.find(w => w.id === workspace)?.starter}/>}
        {page === 'Readiness' && <>
          <Button className="cloud-entry" onClick={() => setPage('Cloud setup')}>
            <Icon name="layers" size={18} /><span>{t('Set up cloud services')}<small>{t('Choose dependencies or resume a saved plan')}</small></span><Icon name="arrow"/>
          </Button>
          <div className="release-buttons">
            {button('offline', 'Check offline', !!view?.cli && !!m)}
            {button('ready', 'Check live', !!view?.cli && !!m)}
            {button('review', 'Live + evidence…', !!view?.cli && !!m)}
          </div>
          <small>{view?.report ? t(view.report.evidence ? 'Live + reviewed evidence' : view.report.online ? 'Live' : 'Offline') + ' · ' + new Date(view.report.at).toLocaleString(lang) :
            t('Offline checks use local files. Live checks can query the site and Google.')}</small>
          {criteria.map((key,i) => {
            const r = view?.report?.readings[i]
            return <div className="reading" key={key}>
              <div className="bundle"><strong>{t(key)}</strong><span data-state={r?.state}>{t(r?.state ?? 'Not checked')}</span></div>
              {!!r?.missing.length && <small>{t('Not done or not known yet:')}</small>}
              {r?.missing.map(s => <small key={s} title={s}>{slotNames[s] ? t(slotNames[s]) : s} · {t(routeSlot(s))}</small>)}
            </div>
          })}
          {view && (view.cli ? <details>
            <summary>{t(view.builtIn ? 'Launchkit comes with Planaria. Nothing to install.' : 'Launchkit')}</summary>
            <div className="bundle"><span className="path">{view.cli}</span>{button('choose', 'Use another Launchkit')}</div>
          </details> : <div className="bundle"><span>{t('This Planaria was started without its Launchkit. Choose one on this computer.')}</span>{button('choose', 'Choose CLI')}</div>)}
        </>}
        {page === 'Development' && <>
          <p>{t(workspace ? 'Start an agent in this worktree.' : 'Create a new worktree from the default base. Commit the manifest first so the agent can see it.')}</p>
          <select aria-label={t('Delivery agent')} value={agent} onChange={e => setAgent(e.target.value as BrowserAgent)}>
            <option disabled={!agents.codex} value="codex">Codex</option>
            <option disabled={!agents.claude} value="claude">Claude Code</option>
          </select>
          {button('develop', 'Develop or fix code gaps', agents[agent])}
          {button('instrument', 'Wire GA4 events & tests', agents[agent])}
          <small>{m?.events.join(' · ') || t('Define analytics.events in launch.yaml')}</small>
          {button('integrate', 'Set up mobile SDKs & store CI', agents[agent])}
          {Object.keys(view?.targets ?? {}).length ?
            <Button onClick={() => { setEditGa4(false); setPage('Resources') }}>{t('Review a bound MCP service')}</Button> :
            button('evidence', 'Request profile-wide MCP review', agents[agent] && !!view?.servers.length)}
          <small>{t('Profile MCP')} · {view?.servers.join(', ') || t('Connect servers in Profile setup')}</small>
          <p>{t('Review each tool request. The agent runs with its own CLI permissions.')}</p>
        </>}
        {page === 'Organization' && <>
          <p>{t('Defaults for all products in {profile}. launch.yaml takes precedence. Enter public identifiers only.', { profile: profile.name })}</p>
          {([['agent','Service account email'],['ops','Operations project ID'],['parent','Parent · folders/… or organizations/…'],
            ['analytics','GA4 account number'],['tags','Tag Manager account number']] as const).map(([key,label]) =>
            <label key={key}>{t(label)}<input value={(org ?? view?.organization)?.[key] ?? ''} onChange={e =>
              setOrg({ ...(org ?? view?.organization), [key]: e.target.value.trim() })} /></label>)}
          <Button disabled={busy || !org} onClick={async () => {
            if (!org) return
            setWaiting(true)
            try { await api.configure(org); setOrg(undefined); setError(''); setPage('Infrastructure') }
            catch (e) { setError(clean(e)) }
            finally { setWaiting(false) }
          }}>{t('Save for profile')}</Button>
        </>}
        {page === 'Infrastructure' && <>
          <h2>Google Cloud · Firebase · Analytics</h2>
          {view && <ReleaseNeeds page={page} view={view} organization={() => setPage('Organization')} guide={onGuide && (() => onGuide('google'))} />}
          <p>{m?.project || t('Set google.gcp_project')} · {m?.parent || t('Existing project')}<br/>{m?.agent || t('Set google.agent')}<br/>{t('Ops')} · {m?.ops ?? t('Set google.ops_project')}</p>
          <p>{t('Use this profile’s terminal to sign in with short-lived service account impersonation.')}</p>
          <code>gcloud auth application-default login --impersonate-service-account={m?.agent ?? 'SERVICE_ACCOUNT'}</code>
          {view && onGuide && !pageNeeds('Infrastructure', view).length && <div className="release-buttons"><Button data-action="guide" onClick={() => onGuide('google')}><Icon name="agent"/>{g('Set it up with me')}</Button></div>}
          <small>{!view?.cli && t('Choose Launchkit in Readiness') + ' · '}{t(view?.terraform === 'ready' ? 'Terraform is ready' :
            view?.terraform ? 'Planaria downloads Terraform at the first plan, after asking you' : 'Terraform not found')}</small>
          <div className="release-buttons">
            {button('plan','Run plan', !!view && !pageNeeds('Infrastructure', view).length && !!view.cli && !!view.terraform)}
            {button('apply','Review apply', !!view?.planned)}
          </div>
          <p>{t('Inspect changes in the terminal. A pending plan is valid for 15 minutes. Apply may create a billable state bucket before its second confirmation.')}</p>
        </>}
        {(page === 'Repository' || page === 'Delivery') && <>
          {m?.repo && <p><strong>{m.repo}</strong></p>}
          {view && <ReleaseNeeds page={page} view={view} signIn={onAccounts && (() => onAccounts('github'))} guide={onGuide && (() => onGuide('github'))} />}
          {workspaces.some(w => w.starter) && <p>{t('Organization setup creates a separate initial commit. Integrate its history before opening a pull request. Never force push the starter.')}</p>}
          <input aria-label={t('Expected GitHub login')} value={login} readOnly={!!expectedLogin} placeholder={t('Expected GitHub login')} autoComplete="off" onChange={e => setLogin(e.target.value)} />
          {page === 'Repository' ? <>
            <p>{t('Sign in with gh in this profile. Review the organization’s launch-control preview in Actions, then check its result to enable creation.')}</p>
            <div className="release-buttons">
              {button('preview','Preview private repo',github)}
              {button('create','Create private repo',github && !!view?.previewed)}
            </div>
          </> : <>
            <p>{t('Commit reviewed changes first. Push can trigger production deployments. Check push workflows by commit before dispatching another build.')}</p>
            <div className="release-buttons">
              {button('push','Review push',github)}
              {button('checks','Check push CI',github)}
            </div>
            {m && <details>
              <summary>{t('Review a CI template')}</summary>
              <select aria-label={t('Workflow template')} value={platform} onChange={e => setPlatform(e.target.value as Platform)}>
                {Object.entries(workflows).map(([k,file]) => <option value={k} key={k}>{file}</option>)}
              </select>
              {platform === 'deploy' || m[platform] ? <>
                <p>{t('Supply the build script, signing and protected environment before dispatch. This creates a new file locally.')}</p>
                <textarea aria-label={t('Workflow preview')} readOnly rows={7} value={deliveryTemplate(platform,m)} />
                {button(platform === 'deploy' ? 'draftWeb' : platform === 'ios' ? 'draftIos' : 'draftAndroid','Add workflow to checkout')}
              </> : <p>{t('Declare this app in launch.yaml first.')}</p>}
            </details>}
            <h2>{t('Manual workflows')}</h2>
            <p>{t('Requires a protected workflow with expected_sha input. Confirm the remote environment and store track.')}</p>
            <div className="release-buttons">
              {button('deploy','Deploy web',github)}
              {button('ios','TestFlight',github && !!m?.ios)}
              {button('android','Play internal',github && !!m?.android)}
            </div>
          </>}
          {view?.run && <div className="release-buttons">
            {button('run','Open run #{number}',!!profile.directory, { number: view.run })}
            {button('status','Check run',github)}
          </div>}
        </>}
        {page === 'Activity' && (!view?.activity.length ? <p>{t('No events for this checkout.')}</p> :
          view.activity.map((item,i) => <div key={i} className="bundle">
            <small>{new Date(item.at).toLocaleString(lang)}</small>
            <span>{t(item.action)} · {t(item.phase)} {item.criterion && t(item.criterion)} {item.run && '#' + item.run} {item.commit?.slice(0,8)}</span>
          </div>))}
      </article>
    </SplitBody>
  </Dialog>
}

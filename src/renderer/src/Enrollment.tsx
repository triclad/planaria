import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { registrars, type EnrollmentAgent, type EnrollmentCommand, type EnrollmentMode,
  type EnrollmentRow, type EnrollmentView, type Registrar } from '../../main/domain/enrollment'
import { AGENT_LABELS, type AgentKind, type BrowserAgent } from '../../main/domain/model'
import { services, type ServiceView } from '../../main/domain/infrastructure'
import { enrollmentMessages } from '../../main/domain/locales/enrollment'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { openingMessages } from '../../main/domain/locales/openings'
import { resourceIds } from '../../main/domain/resources'
import { AccountBrowser, useProfile } from './AccountBrowser'
import { Icon } from './Icon'
import { ServiceIcon } from './ServiceIcon'
import { DialogControls, minimizeDialogs, restoreWindow } from './WindowControls'
import { useText } from './i18n'
import './enrollment.css'

const labels = {
  waiting: 'Waiting', checking: 'Checking this profile', queued: 'Queued', registering: 'Registering',
  authorizing: 'Authorizing', reading: 'Reading resources', attention: 'Needs attention', verified: 'Verified', skipped: 'Skipped'
}
const activity = {
  checked: 'Checked profile sign-ins', reused: 'Verified an existing login and resource list',
  'scheduled-registration': 'Queued registration', 'scheduled-login': 'Queued sign-in',
  registered: 'Created a temporary account', 'email-confirmed': 'Verified the test email',
  presented: 'Requested personal registration', challenge: 'Started authorization',
  redeemed: 'Redeemed a one-time grant', read: 'Verified identity and read resources',
  blocked: 'Could not verify access', skipped: 'Skipped'
}
const instructions = {
  github: 'Create your GitHub account yourself and verify your email. Planaria will then show the device code.',
  gcp: 'Finish the Google signup and any identity checks. Google will ask you to authorize Google Cloud in the linked Chrome.',
  cloudflare: 'Finish signing up with Cloudflare and confirm your email. Then allow access to view accounts.'
}
const problems = {
  tool: 'Install or locate {tool} to continue. You can skip this service for now.',
  changed: 'The active account changed. Review it in Accounts & connections before running again.',
  alternative: 'This service uses another connection method. It has been preserved. Review it in Accounts & connections.',
  busy: 'Another operation is using this profile. Wait until it finishes, then check again.',
  offline: 'Check your connection, then try again. Existing registrations are preserved.',
  denied: 'The service denied access. Check the account and permissions, then retry.',
  timeout: 'Authorization timed out. Start sign-in again to get a new challenge.',
  unverified: 'The account could not be verified. Finish sign-in or try the check again.'
}

function Challenge({ view, row, act }: { view: EnrollmentView; row: EnrollmentRow; act(command: EnrollmentCommand): void }) {
  const t = useText(enrollmentMessages)
  const on = useText(onboardingMessages)
  const { id, step, issue } = row
  const [service, show] = useState<ServiceView>()
  const [copied, copy] = useState<'done' | 'failed'>()
  useEffect(() => {
    if (step !== 'authorizing') return
    const api = window.planaria.infrastructure
    let sequence = 0
    const read = () => {
      const current = ++sequence
      void api.plan().then(data => {
        if (current === sequence) show(data.find(s => s.id === id))
      }).catch(() => {})
    }
    const off = api.subscribe(read)
    read()
    return () => { off(); sequence++ }
  }, [id, step])
  const signing = service?.signing
  const name = services[id].name
  const code = signing?.code
  const button = (command: EnrollmentCommand, text: string, primary = false) => <button data-do={command}
    className={primary ? 'primary' : undefined} onClick={() => act(command)}>{t(text)}</button>
  return <section className="enroll-handoff" data-challenge={id} role="region" aria-label={name}>
    <h3><Icon name="user"/>{name} · {t(step === 'registering' ? 'Complete registration' :
      step === 'authorizing' ? service?.checking ? 'Reading resources' : !signing || signing.preparing ? 'Preparing sign-in' : 'Approve access' : 'Needs attention')}</h3>
    {step === 'registering' ? <>
      <p>{t(instructions[id])}</p>
      {issue === 'offline' && <p role="alert">{t('Could not open the linked Chrome. Try Open signup again.')}</p>}
      <p>{t('The page opens in the linked Chrome. When you have finished there, continue here. Planaria then checks the account.')}</p>
      {view.mail && <p>{t('The email opens in the linked Chrome, filtered to this service. Planaria does not read your mailbox.')}</p>}
      <div>{button('reopen', 'Open signup')}
        {view.mail && button('mail', 'Find verification email')}{button('authorize', 'Continue to sign-in', true)}</div>
    </> : step === 'authorizing' ? <>
      {signing && !signing.preparing && <>
        <p>{code ? on('Enter this device code on the {service} verification page, then approve access.', { service: name })
          : on('Choose your {service} account in the browser and review the requested permissions.', { service: name })}</p>
        {code && <div className="enroll-code">
          <code dir="ltr">{code}</code>
          <button data-do="copy" onClick={() => void navigator.clipboard.writeText(code).then(() => copy('done'), () => copy('failed'))}>
            <Icon name={copied === 'done' ? 'check' : 'copy'}/>{t(copied === 'done' ? 'Copied' : 'Copy code')}</button>
          {copied === 'failed' && <small>{on('Select the code to copy it manually.')}</small>}
        </div>}
        {signing.browser === 'failed' && <p role="alert">{on('The browser could not open. Retry or use the other device option if available.')}</p>}
        <div>{button('reopen', signing.browser === 'available' ? 'Open verification page' : 'Reopen verification page', true)}
          {id === 'cloudflare' && !signing.elsewhere && button('device', 'Use a device code')}</div>
      </>}
      <p role="status">{service?.checking ? t('Checking identity and resources…') : on('Waiting for authorization. Planaria will check your account automatically.')}</p>
    </> : issue && <>
      <p>{t(problems[issue], { tool: id === 'github' ? 'GitHub CLI' : 'Google Cloud CLI' })}</p>
      <div>
        {issue === 'tool' && <>{button('locate', 'Locate tool')}{button('help', 'Installation guide')}</>}
        {['timeout', 'unverified', 'denied'].includes(issue) && <>
          {button('authorize', 'Sign in again')}{id === 'cloudflare' && button('device', 'Use a device code')}</>}
        {issue !== 'alternative' && issue !== 'changed' && button('retry', 'Check again', true)}
      </div>
    </>}
  </section>
}

interface Props {
  name: string
  initialServices: readonly Registrar[]
  initialMode?: EnrollmentMode
  agents: Record<AgentKind, boolean>
  preferred?: BrowserAgent
  close(): void
  signIn(agent: BrowserAgent): Promise<void>
  showResults(service: Registrar): void
  /** Accounts at the services this plan does not cover. */
  others(): void
}

export function EnrollmentDialog({ name, agents, preferred, initialServices, initialMode = 'practice', close, signIn, showResults, others }: Props) {
  const t = useText(enrollmentMessages)
  const open = useText(openingMessages)
  const profile = useProfile()
  const api = window.planaria.enrollment
  const dialog = useRef<HTMLDialogElement>(null)
  const choices = (['codex', 'claude'] as const).filter(id => agents[id])
  const [mode, setMode] = useState<EnrollmentMode>(initialMode)
  const [agent, setAgent] = useState<EnrollmentAgent>(preferred && agents[preferred] ? preferred : choices[0] ?? (initialMode === 'live' ? 'ollama' : 'local'))
  const [models, setModels] = useState<string[]>()
  const [model, setModel] = useState('')
  const [scan, rescan] = useState(0)
  const [selected, select] = useState<Registrar[]>(() => [...initialServices])
  const [existing, known] = useState<Registrar[]>([])
  const [view, update] = useState<EnrollmentView>()
  const [error, fail] = useState(false)
  const [pending, wait] = useState(false)
  const [closing, confirm] = useState(false)
  const practice = mode === 'practice'
  const available = agent === 'local' ? practice : agent === 'ollama' ? !!model && !!models?.includes(model) : agents[agent]
  const active = !!view && ['assistant', 'owner', 'running'].includes(view.phase)
  const verified = view?.rows.filter(row => row.step === 'verified').length ?? 0
  const completed = view?.phase === 'finished' && verified === view.rows.length
  const firstVerified = view?.rows.find(row => row.step === 'verified')
  const current = view?.rows.find(row => row.id === view.current)
  const title = t('AI account setup')
  const chooseMode = (value: EnrollmentMode) => {
    setMode(value)
    if (value === 'live' && agent === 'local') setAgent(choices[0] ?? 'ollama')
  }
  const reset = () => { update(undefined); fail(false); confirm(false) }
  const requestClose = () => { if (!pending) active ? confirm(true) : close() }
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    const off = api.subscribe(next => {
      update(next)
      fail(false)
      if (next.phase === 'owner' || next.phase === 'failed') restoreWindow('enrollment')
      if (next.phase !== 'owner') confirm(false)
    })
    return () => { off(); el.close() }
  }, [api])
  useEffect(() => {
    if (agent !== 'ollama') return
    let live = true
    setModels(undefined)
    void api.models().catch((): string[] => []).then(list => {
      if (live) {
        setModels(list)
        setModel(previous => list.includes(previous) ? previous : list[0] ?? '')
      }
    })
    return () => { live = false }
  }, [agent, api, scan])
  const start = async () => {
    if (pending || active || !selected.length || !available) return
    wait(true)
    fail(false)
    const services = registrars.filter(id => selected.includes(id))
    try {
      await api.start({ agent, ...(agent === 'ollama' ? { model } : {}), mode, services, register: services.filter(id => practice || !existing.includes(id)) })
    } catch { fail(true) }
    finally { wait(false) }
  }
  const act = (command: EnrollmentCommand) => {
    if (!view) return
    if (command === 'reopen' && restoreWindow('browser')) return
    fail(false)
    void api.act(view.key, view.turn, command).then(ok => { if (!ok) fail(true) }, () => fail(true))
  }
  const login = async () => {
    if (agent === 'local' || agent === 'ollama') return
    try { await signIn(agent); reset(); minimizeDialogs() } catch { fail(true) }
  }
  const toggle = (list: Registrar[], id: Registrar) => list.includes(id) ? list.filter(k => k !== id) : [...list, id]
  const who = agent === 'local' ? t('Local simulation') : agent === 'ollama' ? 'Ollama · ' + model : AGENT_LABELS[agent]
  const status = !view ? '' : view.phase === 'assistant' ? t(agent === 'local' ? 'Preparing the rehearsal' : '{agent} is preparing the steps', { agent: who }) :
    view.phase === 'stopped' ? t('Task stopped') : view.phase === 'failed' ? t('Task paused') : view.phase === 'owner' ? t('Your turn') :
    view.phase === 'running' ? t('Setting up accounts') : !completed ? t('Some accounts still need attention') : t(practice ? 'Rehearsal complete' : 'Accounts verified')
  return <dialog className="setup enrollment" ref={dialog} data-phase={view?.phase ?? 'plan'} data-mode={mode}
    aria-label={title} onCancel={event => { event.preventDefault(); requestClose() }}>
    <header><strong><Icon name="agent"/>{title}</strong>
      <DialogControls name="enrollment">
        <button className="icon" data-window="close" title={t('Close')} aria-label={t('Close')} onClick={requestClose}><Icon name="close"/></button>
      </DialogControls>
    </header>
    <article>
      {!view ? <>
        <div className="enroll-title"><h2>{t('Set up resource accounts')}</h2><bdi>{name}</bdi></div>
        <div className="enroll-mode" role="group" aria-label={t('Setup mode')}>
          <button aria-pressed={practice} data-choice="practice" onClick={() => chooseMode('practice')}><Icon name="laptop"/>{t('Isolated rehearsal')}</button>
          <button aria-pressed={!practice} data-choice="live" onClick={() => chooseMode('live')}><Icon name="globe"/>{t('Real accounts')}</button>
        </div>
        <p>{t(practice ? 'Create temporary identities, confirm test emails, authorize access and read sample resources. Nothing is linked to your profile.' :
          'Reuse verified profile sign-ins. When a login is missing, choose whether to open registration or sign in directly.')}</p>
        {!practice && <AccountBrowser profile={profile}/>}
        <div className="enroll-list">
          {registrars.map(id => <div key={id} data-registrar={id}>
            <label><input type="checkbox" checked={selected.includes(id)} onChange={() => select(toggle(selected, id))}/>
              <ServiceIcon id={id} size={30}/><strong>{services[id].name}</strong></label>
            {practice ? <span>{t('Temporary identity')}</span> : <select aria-label={services[id].name} disabled={!selected.includes(id)}
              value={existing.includes(id) ? 'login' : 'register'} onChange={() => known(toggle(existing, id))}>
              <option value="register">{t('Register if needed')}</option><option value="login">{t('Sign in only')}</option>
            </select>}
          </div>)}
        </div>
        <button className="ghost enroll-more" data-do="others" onClick={others}>
          {open('{n} more services, such as {names}', { n: resourceIds.length - registrars.length, names: 'AWS, Vercel, PostHog' })}<Icon name="arrow" size={14}/></button>
        <label className="enroll-agent"><strong>{t('Run with')}</strong>
          <select value={agent} data-agent="" onChange={e => setAgent(e.target.value as EnrollmentAgent)}>
            {choices.map(id => <option key={id} value={id}>{AGENT_LABELS[id]}</option>)}
            {practice && <option value="local">{t('Local simulation')}</option>}
            <option value="ollama">{t('Ollama on this computer')}</option>
          </select></label>
        {agent === 'ollama' && <label className="enroll-agent"><strong>{t('Local model')}</strong>
          {models?.length ? <select data-model="" value={model} onChange={e => setModel(e.target.value)}>
            {models.map(id => <option key={id} value={id}>{id}</option>)}
          </select> : <button disabled={!models} onClick={() => rescan(n => n + 1)}>{t(models ? 'Check again' : 'Looking for models…')}</button>}
        </label>}
        <div className="enroll-note"><Icon name={practice ? 'laptop' : 'user'}/><div>
          <p>{t(agent === 'ollama' && !available ? 'Start Ollama with a downloaded model, then check again. Cloud models are excluded.' :
            agent === 'ollama' ? 'Run {model} on this computer. The model receives service names and setup steps only.' :
            agent === 'local' ? 'Uses built-in steps without calling an AI assistant.' :
              'Use {agent} once. Your AI plan may be charged. It receives service names and setup steps only.', { agent: who, model })}</p>
          {!practice && <p>{t('Only you enter passwords, complete verification and approve permissions. No project or default will be selected.')}</p>}
        </div></div>
      </> : <>
        <div className="enroll-title"><h2 role="status">{status}</h2><strong>{verified} / {view.rows.length}</strong></div>
        <p className="enroll-meta"><Icon name={practice ? 'laptop' : 'globe'}/>{t(practice ? 'Isolated rehearsal' : 'Real accounts')} · {who} · <bdi>{name}</bdi></p>
        <progress value={verified} max={view.rows.length} aria-label={t('Verified')}/>
        <div className="enroll-list">
          {view.rows.map(row => <div key={row.id} data-registrar={row.id} data-step={row.step} data-current={active && row.id === view.current}>
            <ServiceIcon id={row.id} size={30}/><strong>{services[row.id].name}</strong>
            <span>{row.step === 'verified' ? <><Icon name="check"/>{t(row.created ? 'Test account verified' : 'Verified')}
              {' · '}{t(row.result?.partial ? '{n}+ resources' : '{n} resources', { n: row.result?.count ?? 0 })}</> :
              !active && !['skipped', 'attention'].includes(row.step) ? t('Not completed') :
              t(row.step === 'queued' && row.path === 'register' ? 'Ready to register' : labels[row.step])}</span>
          </div>)}
        </div>
        {view.phase === 'owner' && current && !closing && <Challenge key={view.turn} row={current} view={view} act={act}/>}
        {view.phase === 'failed' && <div className="enroll-handoff" role="alert">
          <p>{t(view.error === 'assistant-login' ? 'Sign in to {agent} in this profile, then run the plan again.' :
            view.error === 'expired' ? 'The task expired. Check your existing sign-ins before trying again.' :
            view.error === 'busy' ? problems.busy : agent === 'ollama' ? 'The local model could not produce a valid plan. Check Ollama or try another model.' :
              '{agent} did not finish the plan. Check its login or choose another assistant.', { agent: who })}</p>
          {agent !== 'local' && (view.error === 'assistant-login' || view.error === 'assistant') &&
            <div>{agent !== 'ollama' && <button data-do="agent-login" onClick={login}>{t('Sign in to {agent}', { agent: who })}</button>}
              {practice && <button data-do="local" onClick={() => { setAgent('local'); reset() }}>{t('Use local simulation')}</button>}</div>}
        </div>}
        {view.phase === 'finished' && <div className="enroll-note"><Icon name={completed ? 'check' : 'status'}/>
          <p>{t(practice ? 'Test emails confirmed and one-time grants redeemed. Temporary accounts have been cleared. Your real connections are unchanged.' :
            completed ? 'Identity and resource checks passed. Existing defaults are unchanged.' :
              'Verified connections remain available. You can check skipped services later in Local checks.')}</p></div>}
        {view.phase === 'stopped' && <p>{t(practice ? 'Temporary accounts have been cleared.' :
          'Verified connections remain. If you finished registration, use Sign in only next time.')}</p>}
        {!!view.history.length && !closing && <details className="enroll-log"><summary>{t('Activity')} · {view.history.length}</summary>
          <ol>{view.history.map(({ id, event, at }, index) => <li key={index}>
            <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString([], { hour12: false })}</time>
            <strong>{services[id].name}</strong><span>{t(activity[event])}</span>
          </li>)}</ol>
        </details>}
        {closing && active && <div role="alert" className="enroll-handoff"><h3>{t('Stop this task?')}</h3>
          <p>{t('This stops pending checks. Accounts already created on provider websites will remain.')}</p></div>}
      </>}
      {error && <p role="alert">{t('This action is unavailable. Close other sign-in pages and retry.')}</p>}
    </article>
    <footer>
      {!view ? <><button className="ghost" disabled={pending} onClick={close}>{t('Cancel')}</button>
        <button className="primary" data-do="start" disabled={!available || !selected.length || pending || !practice && !profile?.directory} onClick={start}>
          <Icon name={agent === 'local' ? 'laptop' : 'agent'}/>{t(practice ? 'Start rehearsal' : 'Review and start')}</button></> :
        active ? closing ? <><button data-do="stop" onClick={() => act('stop')}>{t('Stop task')}</button>
          <button className="primary" onClick={() => confirm(false)}>{t('Keep running')}</button></> :
          <><button className="ghost" data-do="ask-stop" onClick={requestClose}><Icon name="stop"/>{t('Stop task')}</button>
            {view.phase === 'owner' && <button data-do="skip" onClick={() => act('skip')}>{t('Skip this service')}</button>}</> :
          <><button data-do="reset" onClick={reset}>{t('Review plan')}</button>
            {completed && practice && <button data-do="live-plan" onClick={() => { reset(); chooseMode('live') }}>{t('Set up real accounts')}</button>}
            <button className="primary" data-do="finish" onClick={firstVerified && !practice ? () => showResults(firstVerified.id) : close}>
              {t(verified && !practice ? 'View resources' : 'Done')}</button></>}
    </footer>
  </dialog>
}

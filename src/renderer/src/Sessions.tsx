import { chromeChecks } from '../../main/domain/claude-browser'
import { browserMessages } from '../../main/domain/locales/claude-browser'
import { WindowControls } from './WindowControls'
import { windowMessages } from '../../main/domain/locales/windows'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { isService } from '../../main/domain/infrastructure'
import { isBrowserAgent } from '../../main/domain/model'
import { ConnectionAssist, type Assistance } from './ConnectionAssist'
import { ErrorText } from './ErrorText'
import { appMessages } from '../../main/domain/locales/app'
import { workbenchMessages } from '../../main/domain/locales/workbench'
import { providers } from '../../main/domain/resources'
import { tasks, type TaskProgress, type TaskScope } from '../../main/domain/workbench'
import { useText, useLanguage } from './i18n'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { SessionInfo, SessionProfile, SessionStatus, Workspace } from '../../main/domain/model'
import { Icon } from './Icon'
import { Terminal } from './Terminal'

const labels: Record<SessionStatus, string> = {
  running: 'Running', waiting: 'Waiting for input', stopping: 'Stopping…',
  stopped: 'Stopped', failed: 'Failed', ended: 'Ended'
}
const progress: Record<TaskProgress, string> = {
  inspected: 'AI checked the connection status.', checking: 'Read-only check requested.',
  verified: 'Read-only check passed.', opened: 'AI opened the settings for you to review.',
  blocked: 'Action stopped. Review the service in the workspace.', revoked: 'Planaria access ended.'
}

interface Props {
  sessions: SessionInfo[]
  covered: boolean
  children: ReactNode
  title: string
  inspector: boolean
  toggleInspector: () => void
  profile?: SessionProfile | null
  workspaces: Workspace[]
  active: string | null
  activate: (id: string) => void
  minimize(): void
  browserCenter(): void
  assistance: Assistance
  backToTask(scope: TaskScope): void
}

export function Sessions({ sessions, covered, children, title, inspector, toggleInspector, profile, workspaces, active, activate, backToTask, assistance, minimize, browserCenter }: Props) {
  const browserText = useText(browserMessages)
  const t = useText(appMessages)
  const work = useText(workbenchMessages)
  const language = useLanguage()
  const windows = useText(windowMessages)
  const onboard = useText(onboardingMessages)
  const [maximized, maximize] = useState(false)
  const [closing, confirmClose] = useState<string>()
  const [stopping, setStopping] = useState<string>()
  const prompt = useRef<HTMLDialogElement>(null)
  const tabs = useRef<HTMLElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const names = new Map(workspaces.map((w) => [w.id, w.name]))
  if (profile) names.set('profile', profile.name)
  const visible = sessions.filter((s) => !s.panel && s.profileId === profile?.id && names.has(s.workspaceId))
  const hasStarter = workspaces.some(w => w.starter)
  const current = active === 'new' || (hasStarter && active === 'starter') ? undefined : visible.find((s) => s.id === active) ?? visible.at(-1)
  useEffect(() => { maximize(false); confirmClose(undefined) }, [current?.id])
  useEffect(() => {
    const bar = tabs.current
    if (!bar) return
    const reveal = () => bar.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    const resized = new ResizeObserver(reveal)
    resized.observe(bar)
    return () => resized.disconnect()
  }, [current?.id, active, language, title])
  useEffect(() => {
    if (closing && closing === current?.id) prompt.current?.showModal()
  }, [closing, current?.id])
  useEffect(() => {
    if (!stopping || !sessions.some(s => s.id === stopping && s.endedAt)) return
    setStopping(undefined)
    void window.planaria.sessions.dismiss(stopping).catch(error => setError(String(error)))
    if (stopping === current?.id) minimize()
  }, [sessions, stopping, current?.id, minimize])
  const close = async () => {
    if (!current || busy) return
    if (!current.endedAt && closing !== current.id) return confirmClose(current.id)
    confirmClose(undefined)
    if (current.endedAt) {
      await run('dismiss')
      minimize()
    } else {
      setStopping(current.id)
      try { await window.planaria.sessions.stop(current.id) }
      catch (error) { setStopping(undefined); setError(String(error)) }
    }
  }
  const foreground = !covered && current?.connectionTask && !current.endedAt ? current.id : undefined
  useEffect(() => {
    if (!profile) return
    void window.planaria.workbench.focus(foreground).catch(e => setError(String(e)))
  }, [profile, foreground])

  const openPreview = async (url: string) => {
    setError('')
    try { await window.planaria.profiles.openLink(url) } catch (e) { setError(String(e)) }
  }
  const run = async (action: 'stop' | 'resume' | 'dismiss'): Promise<void> => {
    if (!current) return
    setBusy(true)
    setError('')
    try {
      const result = await window.planaria.sessions[action](current.id)
      if (result) activate(result.id)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={covered ? 'sessions covered' : 'sessions'} data-maximized={!!current && maximized && !covered} aria-label={t('Sessions')}>
      <div className="tab-strip">
        <nav ref={tabs}>
          {hasStarter && <button className={'tab ' + (!current && active !== 'new' ? 'active' : '')}
            onClick={() => activate('starter')}><Icon name="layers" />{t('Starter')}</button>}
          {!current && (!hasStarter || active === 'new') && <button className="tab active" title={title}>
            <Icon name="edit" /><span className="tab-label">{title}</span></button>}
          {visible.map((s) => {
            const label = s.connectionTask ? providers[s.connectionTask.id].name + ' · ' + (s.connectionAction ? onboard(s.connectionAction === 'login' ?
              'Help me sign in' : s.connectionAction === 'signup' ? 'Help me sign up' : 'Help me verify') : work(tasks[s.connectionTask.task].title))
              : s.program ?? ((s.ideaResearch || s.marketResearch ? t('Research') : names.get(s.workspaceId)) + ' · ' + s.agent)
            return <button key={s.id} className={s.id === current?.id ? 'tab active' : 'tab'}
              title={label + ' · ' + t(labels[s.status])} aria-pressed={s.id === current?.id} onClick={() => activate(s.id)}>
              <Icon name={s.agent === 'shell' ? 'terminal' : s.agent === 'claude' ? 'agent' : 'code'} />
              <span className="tab-label">{label}</span>
              <i className={'dot ' + s.status} />
              {s.account && !s.account.matches && <span className="mismatch">{t('Account mismatch')}</span>}
            </button>
          })}
          <button className="icon" title={title} aria-label={title} onClick={() => activate('new')}><Icon name="add"/></button>
        </nav>
        <div className="tab-tools">
          {!maximized && <button className="icon" title={t('Toggle details')} aria-label={t('Toggle details')} aria-pressed={inspector}
            onClick={toggleInspector}><Icon name="right" /></button>}
          {current && !covered && <WindowControls minimize={minimize} maximized={maximized} resize={() => maximize(!maximized)}>
            <button type="button" className="icon" data-window="close" title={windows('Close tab')} aria-label={windows('Close tab')}
              disabled={busy || current.id === stopping} onClick={() => void close()}><Icon name="close"/></button>
          </WindowControls>}
        </div>
      </div>
      {closing && current && <dialog ref={prompt} className="session-close" aria-label={windows('Stop and close this session?')}
        onCancel={() => confirmClose(undefined)}>
        <h2>{windows('Stop and close this session?')}</h2>
        <p>{windows('This will interrupt the running task. Minimize to leave it running.')}</p>
        <div className="actions">
          <button data-action="keep-session" onClick={() => confirmClose(undefined)}>{windows('Keep open')}</button>
          <button onClick={() => { confirmClose(undefined); minimize() }}>{windows('Minimize')}</button>
          <button data-action="stop-close" onClick={() => void close()}>{windows('Stop and close')}</button>
        </div>
      </dialog>}
      {error && <div className="error notice" role="alert"><ErrorText message={error}/>
        <button className="icon" aria-label={t('Dismiss error')} onClick={() => setError('')}><Icon name="close"/></button>
      </div>}
      {!current ? children : (current.connectionAction || current.assistantNeedsLogin) && isBrowserAgent(current.agent) && current.connectionTask && isService(current.connectionTask.id) ? <>
        <ConnectionAssist key={current.id} current={current} agent={current.agent} action={current.connectionAction}
          service={current.connectionTask.id} assistance={assistance} sessions={sessions} onError={setError}
          backToTask={() => backToTask(current.connectionTask!)}/>

      </> : <>
      <div className="session-actions">
        <span className={'status ' + current.status}>{t(labels[current.status])}</span>
        {current.chromeCheck && <>
          <span role="status" data-chrome-check={current.chromeCheck}>{browserText(chromeChecks[current.chromeCheck])}</span>
          <button data-action="session-browser" onClick={browserCenter}><Icon name="globe"/>{browserText('AI & browser')}</button>
        </>}
        {current.connectionTask && <span role="status" data-progress={current.connectionProgress}>
          {current.connectionProgress ? work(progress[current.connectionProgress]) :
            !current.endedAt && work('Planaria controls · selected task only')}
        </span>}
        <span className="path">{t('Started')} {new Date(current.startedAt).toLocaleTimeString(language)}</span>
        {profile?.directory && <span className="path">{t('{key}-click links', { key: window.planaria.mac ? '⌘' : 'Ctrl' })} · {profile.directory}</span>}
        {current.sharedOrigin && <span>{current.liveTab ? t('Tab task') : t('Shared selection')} · {current.sharedOrigin}</span>}
        {current.resourceReview && <span>{t('MCP review')} · {current.resourceReview}</span>}
        {current.marketResearch && <span>{t('Market research')} · {current.marketResearch}</span>}
        {current.lane && <span>
          Chrome :{current.lane.port} · {current.lane.expectedAccount ?? t('No account set')}
          {current.account && <span className={current.account.matches ? '' : 'mismatch'}>
            {current.account.matches ? ' ✓ ' : ' ✗ '}{current.account.account}
          </span>}
        </span>}
        {current.connectionTask && <button data-action="return-to-task" onClick={() => backToTask(current.connectionTask!)}>
          {work('Back to workspace')}</button>}
        {current.endedAt ? <>
          <span>{current.signal ? t('Signal') + ' ' + current.signal : t('Exit') + ' ' + current.exitCode}</span>
          {current.connectionTask || current.chromeCheck ? null :
            current.ideaResearch ? <span>{t('Open Ideas to review the report.')}</span> :
            current.resourceReview ? <span>{t('Approve another review in Resources.')}</span> :
            current.marketResearch ? <span>{t('Open Directions to load the result.')}</span> :
            current.program ? <span>{t('Use the original action to run again.')}</span> : current.lane || current.sharedOrigin ? <span>{t('Start a new task to authorize browser access again.')}</span> :
            <button disabled={busy} onClick={() => run('resume')}>
              {current.agent === 'shell' ? t('Reopen shell') : current.agent === 'opencode' || current.agent === 'gemini' ? t('Resume latest') : t('Resume conversation…')}
            </button>}

        </> : (
          <>
            {current.preview && <button className="primary" data-action="open-preview" onClick={() => void openPreview(current.preview!)}><Icon name="external"/>{t('Open the preview')}</button>}
            <button disabled={busy || current.status === 'stopping'} onClick={() => run('stop')}>{t('Stop session')}</button>
          </>
        )}
      </div>
      <Terminal key={current.id} sessionId={current.id} onError={setError} />
      </>}
    </section>
  )
}

import { Grip, PanelGrip } from './ui/Dock'
import { moveTile, resizeTile } from '../../main/domain/tiles'
import { Button, Dialog } from './ui'
import { canUseChrome, chromeChecks } from '../../main/domain/claude-browser'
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
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { AGENT_LABELS, type AgentKind, type BrowserAgent, type SessionInfo, type SessionProfile, type SessionStatus, type Workspace } from '../../main/domain/model'
import { closePane, focusedPane, focusPane, isHome, mostPanes, panesOf, places, resizeSplit, setPane, settle, showChat, showsTab, showTab, splitPane, startLayout,
  type Direction, type Layout, type Pane, type Split } from '../../main/domain/layout'
import { paneMessages } from '../../main/domain/locales/panes'
import { isPreview, Preview } from './Preview'
import type { Row } from '../../main/domain/tracker'
import { Chat } from './Chat'
import { Icon } from './Icon'
import { Terminal } from './Terminal'
import { Tracker } from './Tracker'
import './panes.css'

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
  /** Only follow the focused window. Unlike activate, this starts nothing anew. */
  select(id: string): void
  product?: string
  agents: Record<AgentKind, boolean>
  /** Lets the window menu divide the view. */
  divide: MutableRefObject<((direction: Direction) => void) | undefined>
  /** The owner tried this worktree and wants it online. */
  goLive(workspace: string): void
  minimize(): void
  browserCenter(): void
  assistance: Assistance
  backToTask(scope: TaskScope): void
}

export function Sessions({ sessions, covered, children, title, inspector, toggleInspector, profile, workspaces, active, activate, select, product, agents, divide, goLive, backToTask, assistance, minimize, browserCenter }: Props) {
  const browserText = useText(browserMessages)
  const t = useText(appMessages)
  const work = useText(workbenchMessages)
  const language = useLanguage()
  const windows = useText(windowMessages)
  const onboard = useText(onboardingMessages)
  const pane = useText(paneMessages)
  const [maximized, maximize] = useState(false)
  const [closing, confirmClose] = useState<string>()
  const [stopping, setStopping] = useState<string>()
  const tabs = useRef<HTMLElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const names = new Map(workspaces.map((w) => [w.id, w.name]))
  if (profile) names.set('profile', profile.name)
  const visible = sessions.filter((s) => !s.panel && s.profileId === profile?.id && names.has(s.workspaceId))
  const hasStarter = workspaces.some(w => w.starter)
  // Each product keeps its own division for as long as this window is open.
  const [layouts, setLayouts] = useState<Record<string, Layout>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const place = (profile?.id ?? '') + '/' + (product ?? '')
  const kept = layouts[place], here = new Set(visible.map(s => s.id)), met = useRef(new Set<string>())
  for (const id of here) met.current.add(id)
  const home = hasStarter ? 'starter' : 'new'
  const known = (tab: string) => here.has(tab) || tab === 'new' || (hasStarter && tab === 'starter')
  // A session that has just started can become active before it is on the list. Until then the view stays as it is.
  const coming = !!active && !isHome(active) && !here.has(active) && !met.current.has(active)
  const wanted = active && known(active) ? active : coming && kept && (kept.seen === active || known(kept.seen)) ? kept.seen : visible.at(-1)?.id ?? home
  const layout = kept ? settle(kept, wanted) : startLayout(wanted)
  const latest = useRef(layout)
  latest.current = layout
  useEffect(() => { if (layouts[place] !== layout) setLayouts(all => ({ ...all, [place]: layout })) })
  const focused = focusedPane(layout), panes = panesOf(layout.root), count = panes.length
  const tab = showsTab(focused) ? focused.tab : ''
  const current = visible.find(s => s.id === tab)
  const homes = panes.filter(row => row.view === 'session' && isHome(row.tab))
  const homePane = homes.find(row => row.id === focused.id) ?? homes[0]
  const change = (to: (layout: Layout) => Layout) => {
    const next = to(latest.current)
    if (next === latest.current) return
    latest.current = next
    setLayouts(all => ({ ...all, [place]: next }))
    const now = focusedPane(next)
    if (showsTab(now) && now.tab !== active) select(now.tab)
  }
  const show = (id: string) => { change(l => showTab(l, id)); activate(id) }
  const split = (direction: Direction) => { if (!covered) change(l => splitPane(l, direction)) }
  useEffect(() => { divide.current = split; return () => { divide.current = undefined } })
  useEffect(() => { if (count === 1) maximize(false); confirmClose(undefined) }, [current?.id])
  // Which task a worktree belongs to. This reads only this computer.
  const [taskRows, setTaskRows] = useState<Row[]>([])
  useEffect(() => {
    setTaskRows([])
    if (!product || !profile || count < 2) return
    let live = true
    const look = () => { void window.planaria.tracker.view(product).then(view => { if (live) setTaskRows(view.tasks) }, () => {}) }
    look()
    const timer = setInterval(look, 5000)
    return () => { live = false; clearInterval(timer) }
  }, [product, profile?.id, count > 1])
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

  const run = async (action: 'dismiss') => {
    if (!current) return
    setBusy(true)
    setError('')
    try { await window.planaria.sessions[action](current.id) } catch (e) { setError(String(e)) } finally { setBusy(false) }
  }
  const plainLabel = (s: SessionInfo) => s.connectionTask ? providers[s.connectionTask.id].name + ' · ' + (s.connectionAction ? onboard(s.connectionAction === 'login' ?
    'Help me sign in' : s.connectionAction === 'signup' ? 'Help me sign up' : 'Help me verify') : work(tasks[s.connectionTask.task].title))
    : s.program ?? ((s.ideaResearch || s.marketResearch ? t('Research') : names.get(s.workspaceId)) + ' · ' + s.agent)
  /** Two sessions of one kind in one worktree get a number, so that a message is not sent to the wrong one. */
  const labelOf = (s: SessionInfo) => {
    const label = plainLabel(s), nth = visible.filter(other => plainLabel(other) === label).findIndex(other => other.id === s.id)
    return nth > 0 ? label + ' ' + (nth + 1) : label
  }
  const talks = (s: SessionInfo) => isBrowserAgent(s.agent) && !s.connectionTask && (!s.program && !s.chromeCheck || s.chromeCheck === 'matched')
  const taskOf = (s: SessionInfo) => taskRows.find(row => row.worktree?.id === s.workspaceId)
  const beside = (id: string) => change(l => {
    const wider = splitPane(l, 'row')
    return wider === l ? showTab(l, id) : { ...setPane(wider, wider.focused, { tab: id, view: 'session' }), seen: id }
  })
  const content = (row: Pane) => {
    const s = showsTab(row) ? visible.find(entry => entry.id === row.tab) : undefined
    if (row.view === 'tasks' && product) return <div className="pane-tasks"><Tracker key={product} product={product} agents={agents} activate={show}/></div>
    if (row === homePane) return children
    // A session that was asked for here is on its way.
    if (!s && row.view === 'session' && !isHome(row.tab) && row.tab && !met.current.has(row.tab)) return null
    if (!s) return <PaneChoice sessions={visible.filter(entry => !panes.some(other => other.tab === entry.id && other.view === 'session'))} label={labelOf} talks={talks}
      workspaces={workspaces} product={product} agents={agents} onError={setError} home={homePane ? undefined : () => show(home)}
      show={show} chat={id => { change(l => setPane(l, row.id, { tab: id, view: 'chat' })); select(id) }} board={profile ? () => change(l => setPane(l, row.id, { tab: '', view: 'tasks' })) : undefined}/>
    if ((s.connectionAction || s.assistantNeedsLogin) && isBrowserAgent(s.agent) && s.connectionTask && isService(s.connectionTask.id)) return <ConnectionAssist key={s.id} current={s} agent={s.agent} action={s.connectionAction}
      service={s.connectionTask.id} assistance={assistance} sessions={sessions} onError={setError} backToTask={() => backToTask(s.connectionTask!)}/>
    return <SessionPane key={s.id} current={s} profile={profile} focused={row.id === focused.id} browserCenter={browserCenter} backToTask={backToTask} activate={show} onError={setError} goLive={goLive}
      view={talks(s) ? row.view === 'chat' ? 'chat' : 'session' : undefined} setView={view => {
        // One terminal cannot have two sizes: it moves here from the window that showed it.
        change(l => {
          const other = view === 'session' ? panesOf(l.root).find(entry => entry.id !== row.id && entry.tab === s.id && entry.view === 'session') : undefined
          return setPane(other ? setPane(l, other.id, { view: 'chat' }) : l, row.id, { view })
        })
      }}>
      {row.view === 'chat' && talks(s) && <Chat key={s.id} session={s} agents={agents} onError={setError} draft={drafts[s.id] ?? ''} setDraft={text => setDrafts(all => ({ ...all, [s.id]: text }))}
        others={visible.filter(entry => entry.id !== s.id && !entry.endedAt && talks(entry)).map(entry => ({ id: entry.id, label: labelOf(entry) }))}
        quote={(target, text) => {
          setDrafts(all => ({ ...all, [target]: text + (all[target] ?? '') }))
          change(l => showChat(l, target))
        }}
        handOver={async (agent: BrowserAgent) => beside((await window.planaria.chat.handOver(s.id, agent)).id)}/>}
    </SessionPane>
  }
  const divided = places(layout.root)

  return (
    <section className={covered ? 'sessions covered' : 'sessions'} data-maximized={!!current && maximized && !covered} aria-label={t('Sessions')}>
      <div className="tab-strip">
        {!maximized && <PanelGrip name="main"/>}
        <nav ref={tabs}>
          {hasStarter && <Button className={'tab ' + (tab === 'starter' ? 'active' : '')}
            onClick={() => show('starter')}><Icon name="layers" />{t('Starter')}</Button>}
          {homePane?.tab === 'new' && <Button className={tab === 'new' ? 'tab active' : 'tab'} title={title} onClick={() => change(l => focusPane(l, homePane.id))}>
            <Icon name="edit" /><span className="tab-label">{title}</span></Button>}
          {visible.map((s) => {
            const label = labelOf(s)
            return <Button key={s.id} className={s.id === current?.id ? 'tab active' : 'tab'}
              title={label + ' · ' + t(labels[s.status])} aria-pressed={s.id === current?.id} onClick={() => show(s.id)}>
              <Icon name={s.agent === 'shell' ? 'terminal' : s.agent === 'claude' ? 'agent' : 'code'} />
              <span className="tab-label">{label}</span>
              <i className={'dot ' + s.status} />
              {s.account && !s.account.matches && <span className="mismatch">{t('Account mismatch')}</span>}
            </Button>
          })}
          <Button variant="icon" title={title} aria-label={title} onClick={() => show('new')}><Icon name="add"/></Button>
        </nav>
        <div className="tab-tools">
          {!covered && (['row', 'column'] as const).map(direction => {
            const label = pane(direction === 'row' ? 'Split right' : 'Split down')
            return <Button key={direction} variant="icon" data-split={direction} aria-label={label} disabled={count >= mostPanes}
              title={count >= mostPanes ? pane('Up to {count} windows fit here.', { count: mostPanes }) : label} onClick={() => split(direction)}><Icon name={direction === 'row' ? 'splitRight' : 'splitDown'}/></Button>
          })}
          {!maximized && <Button variant="icon" title={t('Toggle details')} aria-label={t('Toggle details')} aria-pressed={inspector}
            onClick={toggleInspector}><Icon name="right" /></Button>}
          {current && !covered && <WindowControls minimize={minimize} maximized={maximized} resize={() => maximize(!maximized)}>
            <Button variant="icon" data-window="close" title={windows('Close tab')} aria-label={windows('Close tab')}
              disabled={busy || current.id === stopping} onClick={() => void close()}><Icon name="close"/></Button>
          </WindowControls>}
        </div>
      </div>
      {closing && closing === current?.id && <Dialog className="session-close" aria-label={windows('Stop and close this session?')}
        onDismiss={() => confirmClose(undefined)}>
        <h2>{windows('Stop and close this session?')}</h2>
        <p>{windows('This will interrupt the running task. Minimize to leave it running.')}</p>
        <div className="actions">
          <Button data-action="keep-session" onClick={() => confirmClose(undefined)}>{windows('Keep open')}</Button>
          <Button onClick={() => { confirmClose(undefined); minimize() }}>{windows('Minimize')}</Button>
          <Button variant="danger" data-action="stop-close" onClick={() => void close()}>{windows('Stop and close')}</Button>
        </div>
      </Dialog>}
      {error && <div className="error notice" role="alert"><ErrorText message={error}/>
        <Button variant="icon" aria-label={t('Dismiss error')} onClick={() => setError('')}><Icon name="close"/></Button>
      </div>}
      <div className="panes" data-count={count}>
        {divided.panes.map(({ pane: row, place: at }) => {
          const s = showsTab(row) ? visible.find(entry => entry.id === row.tab) : undefined, task = s && taskOf(s)
          const branch = s && workspaces.find(w => w.id === s.workspaceId)?.branch
          const name = row.view === 'tasks' ? pane('Tasks') : s ? labelOf(s) : row === homePane ? pane('Home') : pane('What should this window show?')
          const enter = () => { if (latest.current.focused !== row.id) change(l => focusPane(l, row.id)) }
          return <div key={row.id} className={row.id === focused.id ? 'pane focused' : 'pane'} data-tile={row.id} data-pane={row.id} data-view={row.view}
            style={{ left: at.x + '%', top: at.y + '%', width: at.width + '%', height: at.height + '%' }} onPointerDownCapture={enter} onFocusCapture={enter}>
            {count > 1 && <header className="pane-bar">
              <Grip id={row.id} move={(from, to, zone) => change(l => ({ ...l, root: moveTile<Pane>(l.root, from, to, zone) }))}
                reset={() => change(l => ({ ...l, root: places(l.root).bars.reduce((root, bar) => resizeTile<Pane>(root, bar.split.id, .5), l.root) }))}/>
              <b>{name}</b>{task && <span className="issue" title={task.title}>{task.issue ? pane('Issue #{number}', { number: task.issue.number }) : task.title.slice(0, 40)}</span>}
              {branch && <span className="path"><Icon name="branch" size={12}/> {branch}</span>}
              <Button variant="icon" data-action="close-pane" title={pane('Close this window')} aria-label={pane('Close this window')} onClick={() => change(l => closePane(l, row.id))}><Icon name="close" size={13}/></Button>
            </header>}
            {content(row)}
          </div>
        })}
        {divided.bars.map(({ split: line, area }) => <Divider key={line.id} line={line} area={area} label={pane('Resize the windows')} move={ratio => change(l => resizeSplit(l, line.id, ratio))}/>)}
      </div>
    </section>
  )
}

interface SessionPaneProps {
  current: SessionInfo
  profile?: SessionProfile | null
  focused: boolean
  /** Only where a session can also be read as a conversation. */
  view?: 'session' | 'chat'
  setView(view: 'session' | 'chat'): void
  children: ReactNode
  activate(id: string): void
  browserCenter(): void
  backToTask(scope: TaskScope): void
  goLive(workspace: string): void
  onError: (message: string) => void
}
/** One session: what it is doing, what the owner can do, and its terminal or its conversation. */
function SessionPane({ current, profile, focused, view, setView, children, activate, browserCenter, backToTask, goLive, onError: setError }: SessionPaneProps) {
  const browserText = useText(browserMessages), t = useText(appMessages), work = useText(workbenchMessages), pane = useText(paneMessages), language = useLanguage()
  const [busy, setBusy] = useState(false), [tried, setTried] = useState(false)
  const openPreview = async (url: string) => {
    setError('')
    try { await window.planaria.profiles.openLink(url); setTried(true) } catch (e) { setError(String(e)) }
  }
  const run = async (action: 'stop' | 'resume'): Promise<void> => {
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
  /** Everything is checked again in the main process. What is missing is explained on the page for Chrome. */
  const useChrome = async () => {
    setBusy(true)
    setError('')
    try {
      const seen = await window.planaria.claudeBrowser.inspect()
      if (!seen.review || seen.binding === 'different') return browserCenter()
      const next = await window.planaria.claudeBrowser.launch(seen.review, false, current.id)
      if (next) activate(next.id)
    } catch (e) { setError(String(e)) } finally { setBusy(false) }
  }
  const [voice, setVoice] = useState<HTMLSpanElement | null>(null)
  if (isPreview(current)) return <Preview current={current} focused={focused} busy={busy} stop={() => void run('stop')} onError={setError}
    openChrome={url => void openPreview(url)} goLive={current.workspaceId === 'profile' ? undefined : () => goLive(current.workspaceId)}/>

  return <>
      <div className="session-actions">
        <span className={'status ' + current.status}>{t(labels[current.status])}</span>
        {view && <span className="pane-views" role="group" aria-label={pane('View')}>
          {(['session', 'chat'] as const).map(id => <Button key={id} data-view-switch={id} aria-pressed={view === id} onClick={() => { if (view !== id) setView(id) }}>
            <Icon name={id === 'chat' ? 'chat' : 'terminal'} size={13}/>{pane(id === 'chat' ? 'Conversation' : 'Terminal')}</Button>)}
        </span>}
        {current.chromeCheck && <>
          <span role="status" data-chrome-check={current.chromeCheck}>{browserText(chromeChecks[current.chromeCheck])}</span>
          <Button data-action="session-browser" onClick={browserCenter}><Icon name="globe"/>{browserText('AI & browser')}</Button>
        </>}
        {profile && canUseChrome(current) && <Button disabled={busy || current.status === 'stopping'} data-action="use-chrome" onClick={() => void useChrome()}
          title={browserText('Claude works in the linked Chrome through its official extension. The conversation goes on.')}><Icon name="globe"/>{browserText('Use Chrome in this session')}</Button>}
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
        {current.connectionTask && <Button data-action="return-to-task" onClick={() => backToTask(current.connectionTask!)}>
          {work('Back to workspace')}</Button>}
        {current.endedAt ? <>
          <span>{current.signal ? t('Signal') + ' ' + current.signal : t('Exit') + ' ' + current.exitCode}</span>
          {current.connectionTask || current.chromeCheck && current.workspaceId === 'profile' ? null :
            current.ideaResearch ? <span>{t('Open Ideas to review the report.')}</span> :
            current.resourceReview ? <span>{t('Approve another review in Resources.')}</span> :
            current.marketResearch ? <span>{t('Open Directions to load the result.')}</span> :
            current.program && !current.chromeCheck ? <span>{t('Use the original action to run again.')}</span> : current.lane || current.sharedOrigin ? <span>{t('Start a new task to authorize browser access again.')}</span> :
            <Button disabled={busy} onClick={() => run('resume')}>
              {current.agent === 'shell' ? t('Reopen shell') : current.agent === 'opencode' || current.agent === 'gemini' ? t('Resume latest') : t('Resume conversation…')}
            </Button>}

        </> : (
          <>
            {current.preview && <Button variant={tried ? undefined : 'primary'} data-action="open-preview" onClick={() => void openPreview(current.preview!)}><Icon name="external"/>{t('Open the preview')}</Button>}
            {current.preview && current.workspaceId !== 'profile' && <Button variant={tried ? 'primary' : undefined} data-action="go-live" title={pane('Merges this version into the main copy, then opens the launch guide. Both ask you first.')}
              onClick={() => goLive(current.workspaceId)}><Icon name="up"/>{pane('It looks right: put it online')}</Button>}
            {view !== 'chat' && current.status !== 'stopping' && <span key="terminal-voice" ref={setVoice}/>}
            <Button disabled={busy || current.status === 'stopping'} onClick={() => run('stop')}>{t('Stop session')}</Button>
          </>
        )}
      </div>
      {view === 'chat' ? children : <Terminal voice={voice} sessionId={current.id} autoFocus={focused} onError={setError}/>}
  </>
}

function PaneChoice({ sessions, label, talks, workspaces, product, agents, home, show, chat, board, onError }: {
  sessions: SessionInfo[]; label(s: SessionInfo): string; talks(s: SessionInfo): boolean; workspaces: Workspace[]; product?: string; agents: Record<AgentKind, boolean>
  home?(): void; show(id: string): void; chat(id: string): void; /** Tasks belong to a profile, so this computer’s own view has none. */ board?(): void; onError(message: string): void
}) {
  const t = useText(paneMessages), [picked, pick] = useState(''), [busy, setBusy] = useState(false)
  const workspace = workspaces.find(w => w.id === picked) ?? workspaces[0]
  const start = async (agent: AgentKind | 'shell') => {
    if (!workspace || busy) return
    setBusy(true); onError('')
    try { show((await window.planaria.sessions.start(workspace.id, agent)).id) } catch (e) { onError(String(e)) } finally { setBusy(false) }
  }
  return <div className="pane-choose"><div>
    <h2>{t('What should this window show?')}</h2>
    {home && <Button data-choice="home" onClick={home}><Icon name="layers"/>{t('Home')}</Button>}
    {product && board && <Button data-choice="tasks" onClick={board}><Icon name="board"/>{t('Tasks and issues of this product')}</Button>}
    {sessions.length > 0 && <h3>{t('Open sessions')}</h3>}
    {sessions.map(s => <div key={s.id} className="choice">
      <Button data-choice="session" data-session={s.id} onClick={() => show(s.id)}><Icon name={s.agent === 'shell' ? 'terminal' : s.agent === 'claude' ? 'agent' : 'code'}/><span>{label(s)}</span></Button>
      {talks(s) && <Button data-choice="chat" data-session={s.id} onClick={() => chat(s.id)}><Icon name="chat"/>{t('Conversation')}</Button>}
    </div>)}
    {workspace && <><h3>{t('Start here')}</h3>
      {workspaces.length > 1 && <select value={workspace.id} aria-label={t('Worktree')} onChange={e => pick(e.target.value)}>{workspaces.map(w => <option key={w.id} value={w.id}>{w.name} · {w.branch}</option>)}</select>}
      <div className="actions">
        <Button data-choice="shell" disabled={busy} onClick={() => void start('shell')}><Icon name="terminal"/>{t('Terminal')}</Button>
        {(['claude', 'codex'] as const).filter(id => agents[id]).map(id => <Button key={id} data-choice={id} disabled={busy} onClick={() => void start(id)}><Icon name={id}/>{AGENT_LABELS[id]}</Button>)}
      </div></>}
  </div></div>
}

function Divider({ line, area, label, move }: { line: Split; area: { x: number; y: number; width: number; height: number }; label: string; move(ratio: number): void }) {
  const row = line.direction === 'row'
  return <div className="pane-line" role="separator" tabIndex={0} aria-label={label} aria-orientation={row ? 'vertical' : 'horizontal'} aria-valuenow={Math.round(line.ratio * 100)} aria-valuemin={15} aria-valuemax={85}
    style={row ? { left: area.x + area.width * line.ratio + '%', top: area.y + '%', height: area.height + '%' } : { top: area.y + area.height * line.ratio + '%', left: area.x + '%', width: area.width + '%' }}
    onKeyDown={e => {
      const step = ({ ArrowLeft: row && -.05, ArrowRight: row && .05, ArrowUp: !row && -.05, ArrowDown: !row && .05 } as Record<string, number | false>)[e.key]
      if (step) { e.preventDefault(); move(line.ratio + step) }
    }}
    onPointerDown={e => {
      const bar = e.currentTarget, box = bar.parentElement!, all = box.getBoundingClientRect()
      e.preventDefault(); bar.setPointerCapture(e.pointerId); box.classList.add('moving')
      const drag = (p: PointerEvent) => move(row ? ((p.clientX - all.left) / all.width * 100 - area.x) / area.width : ((p.clientY - all.top) / all.height * 100 - area.y) / area.height)
      const end = () => { box.classList.remove('moving'); bar.removeEventListener('pointermove', drag); bar.removeEventListener('lostpointercapture', end) }
      bar.addEventListener('pointermove', drag); bar.addEventListener('lostpointercapture', end)
    }}/>
}

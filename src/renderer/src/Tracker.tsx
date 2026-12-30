import { branchLabel, TaskEditor, TaskLocation, TaskPath } from './TaskEditor'
import { useWindowState } from './WindowControls'
import { Button, Segment, SegmentedControl } from './ui'
import { SplitBody } from './ui/SplitBody'
import { useContext, useEffect, useRef, useState } from 'react'
import { trackerMessages } from '../../main/domain/locales/tracker'
import type { Marker } from '../../main/domain/loop'
import { AGENT_KINDS, AGENT_LABELS, type AgentKind } from '../../main/domain/model'
import { stageNames, type Origin, type Outcome, type Row, type TrackerView } from '../../main/domain/tracker'
import { ErrorText } from './ErrorText'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'
import './dashboards.css'
import './tracker.css'

const api = () => window.planaria.tracker
const clean = (error: unknown) => String(error instanceof Error ? error.message : error).replace(/^.*Error: /, '')
const originNames: Record<Origin, string> = { numbers: 'From the numbers', owner: 'Written by you', assistant: 'Proposed by an assistant' }

/** Each task follows the one it comes from, so a chain of work reads from top to bottom. */
export function inOrder(tasks: Row[]): { row: Row; depth: number }[] {
  const out: { row: Row; depth: number }[] = [], seen = new Set<string>(), known = new Set(tasks.map(row => row.id))
  const visit = (row: Row, depth: number) => { if (seen.has(row.id)) return; seen.add(row.id); out.push({ row, depth }); for (const next of tasks.filter(task => task.parent === row.id)) visit(next, depth + 1) }
  for (const row of tasks) if (!row.parent || !known.has(row.parent)) visit(row, 0)
  for (const row of tasks) visit(row, 0)
  return out
}

export type TaskFilter = 'Open' | 'Needs me' | 'Closed'

export function matches(row: Row, filter: TaskFilter, query: string) {
  if (filter === 'Closed' ? !row.outcome : !!row.outcome) return false
  if (filter === 'Needs me' && !['waiting', 'review', 'online'].includes(row.stage)) return false
  return [row.title, row.detail, row.worktree?.branch, row.issue && '#' + row.issue.number, row.pull && 'PR #' + row.pull.number]
    .some(value => value?.toLowerCase().includes(query.trim().toLowerCase()))
}

interface CardProps {
  row: Row; depth: number; busy: boolean; repo?: string; markers: Marker[]; agent?: AgentKind
  expanded?: boolean; side?: boolean; toggle?(): void
  act: {
    edit?(): void; session?(): void; flow?(): void; start(): void; issue(): void; open(what: 'issue' | 'pull'): void
    update(input: { marker?: string | null; outcome?: Outcome | null }): void; follow(): void
  }
}

function TaskDetail({ row, busy, repo, markers, agent, act, side }: CardProps) {
  const t = useText(trackerMessages), lang = useLanguage(), { trace, issue, pull } = row
  const later = markers.filter(marker => marker.at >= row.at), closed = !!row.outcome
  return <div className="task-inspect">
    {side && <div className="task-kicker"><span>{t(stageNames[row.stage])}</span>
      <small>{t(originNames[row.origin])} · {new Date(row.at).toLocaleDateString(lang)}</small></div>}
    {side && <h3>{row.title}</h3>}
    {row.detail && <p className="task-detail">{row.detail}</p>}
    <TaskPath row={row} agent={agent}/>
    {trace?.exists && (trace.ahead > 0 || trace.changed > 0) && <small>{t('{commits} commits, {files} files not committed', { commits: String(trace.ahead), files: String(trace.changed) })}</small>}
    {row.worktree && trace && !trace.exists && <small>{t('The worktree is gone')}</small>}
    <div className="task-links">
      {issue && <Button disabled={busy} onClick={() => act.open('issue')}>#{issue.number}{issue.state === 'closed' && ' ✓'}<Icon name="external" size={12}/></Button>}
      {pull && <Button disabled={busy} onClick={() => act.open('pull')}>PR #{pull.number}<Icon name="external" size={12}/></Button>}
      {!closed && !issue && repo && <Button data-do="issue" disabled={busy} onClick={act.issue}>{t('Create issue')}</Button>}
      {!closed && row.worktree && <select aria-label={t('Went online with')} disabled={busy} value={row.marker ?? ''} onChange={e => act.update({ marker: e.target.value || null })}><option value="">{t('Not online yet')}</option>{later.map(marker => <option key={marker.id} value={marker.id}>{marker.label}</option>)}</select>}
    </div>
    <div className="task-tools">
      {!closed && act.flow && <Button className="refine" data-do="workflow" disabled={busy} onClick={act.flow}><Icon name="journey" size={15}/>{t('Run workflow')}</Button>}
      <Button variant="ghost" data-do="follow" disabled={busy} onClick={act.follow}><Icon name="add" size={14}/>{t('Add follow-up')}</Button>
      {!closed && <><Button variant="ghost" data-do="done" disabled={busy} onClick={() => act.update({ outcome: 'done' })}><Icon name="check" size={14}/>{t('Done')}</Button>
        <Button variant="ghost" disabled={busy} onClick={() => act.update({ outcome: 'dropped' })}>{t('Drop')}</Button></>}
    </div>
  </div>
}

export function TaskCard(props: CardProps) {
  const { row, depth, busy, agent, act, expanded = true, toggle, side } = props
  const t = useText(trackerMessages), lang = useLanguage()
  const { trace, issue, pull } = row
  const closed = !!row.outcome, stage = t(stageNames[row.stage])
  return <li className={expanded && !side ? 'task-row surface-card' : 'task-row'} data-selected={side && expanded} data-task={row.id} data-stage={row.stage}
    style={{ marginInlineStart: Math.min(depth, 3) * 13 }}>
    <div className="task-line">
      <Button variant="ghost" className="task-title" data-do="inspect" aria-expanded={expanded} onClick={toggle}>
        <span className="stage-dot" aria-hidden="true">{closed && <Icon name={row.stage === 'done' ? 'check' : 'close'} size={12}/>}</span>
        <span className="task-caption"><strong>{depth > 0 && <span title={t('Follow-up')}>↳ </span>}{row.title}</strong>
          <span className="task-meta"><span>{stage}</span>
            {issue && <span>#{issue.number}</span>}{pull && <span>PR #{pull.number}</span>}
            <span title={row.worktree?.branch}>{row.worktree ? branchLabel(row.worktree.branch) : t(originNames[row.origin])}</span>
            {!side && expanded && <time>{new Date(row.at).toLocaleDateString(lang)}</time>}
          </span>
        </span>
      </Button>
      <div className="task-next">
        {closed ? <Button variant="ghost" disabled={busy} onClick={() => act.update({ outcome: null })}>{t('Open again')}</Button>
          : act.session ? <Button className="refine" disabled={busy} onClick={act.session}><Icon name="terminal" size={14}/>{t('Session')}</Button>
          : !trace?.session && !row.marker && <Button variant="ghost" data-do="start" disabled={busy || !agent} onClick={act.start}>
            {t(trace?.exists ? 'Continue' : 'Start')}<Icon name="arrow" size={14}/></Button>}
        {act.edit && <Button variant="icon" title={t('Edit task')} data-do="edit-task" disabled={busy} onClick={act.edit}><Icon name="edit" size={14}/></Button>}
      </div>
    </div>
    {expanded && !side && <TaskDetail {...props}/>}
  </li>
}

export function RepoForm({ view, busy, save }: { view: TrackerView; busy: boolean; save(repo: string | null, auto: boolean): void }) {
  const t = useText(trackerMessages), [repo, setRepo] = useState(view.repo ?? view.suggested ?? '')
  const kept = view.repo ?? null
  return <details className="board-place"><summary>{view.repo ? 'GitHub · ' + view.repo : t('Connect a GitHub repository')}</summary>
    <div className="board-add"><input aria-label={t('Repository (owner/name)')} placeholder="owner/name" value={repo} disabled={busy} onChange={e => setRepo(e.target.value.trim())}/>
      <Button data-do="repo" disabled={busy || repo === (view.repo ?? '')} onClick={() => save(repo || null, false)}>{t(repo || !view.repo ? 'Save repository' : 'Disconnect')}</Button></div>
    <label className="task-auto"><input type="checkbox" data-do="auto" checked={view.auto} disabled={busy} onChange={e => save(kept, e.target.checked)}/>{t(view.repo ? 'Turn new problems in the numbers into tasks and GitHub issues by themselves' : 'Turn new problems in the numbers into tasks by themselves')}</label></details>
}

interface Props { product: string; agents: Record<AgentKind, boolean>; activate(session: string): void }
export function Tracker({ product, agents, activate }: Props) {
  const t = useText(trackerMessages), [view, setView] = useState<TrackerView>(), [markers, setMarkers] = useState<Marker[]>([])
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [filter, setFilter] = useState<TaskFilter>('Open'), [query, setQuery] = useState(''), [expanded, expand] = useState<string>()
  const { workflow, sessions } = useContext(TaskLocation)
  const revision = useRef(0)
  const [wide, setWide] = useState(false), host = useRef<HTMLDivElement>(null)
  const loaded = !!view
  useEffect(() => {
    if (!host.current) return
    const resize = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 780))
    resize.observe(host.current)
    return () => resize.disconnect()
  }, [loaded])
  const [editor, setEditor] = useWindowState<Row | 'new' | { follow: Row }>('task-editor')
  const installed = AGENT_KINDS.filter(id => agents[id]), [picked, setAgent] = useState<AgentKind>(), agent = picked ?? installed[0]
  useEffect(() => {
    let live = true
    const load = () => {
      const started = revision.current
      void api().view(product).then(next => {
        // A slower Git status read must not replace a task edited meanwhile.
        if (live && started === revision.current) setView(next)
      }, problem => { if (live && started === revision.current) setError(clean(problem)) })
      void window.planaria.loop.view(product).then(next => { if (live) setMarkers(next.markers) }, () => {})
    }
    load()
    // Commits and sessions move on their own, so look again while the page is open. This reads only this computer.
    const timer = setInterval(load, 5000)
    return () => { live = false; clearInterval(timer) }
  }, [product])
  const act = async (work: () => Promise<TrackerView | void>) => {
    if (busy) return
    setBusy(true); setError('')
    try {
      const next = await work()
      revision.current++
      if (next) setView(next)
    } catch (problem) { setError(clean(problem)) } finally { setBusy(false) }
  }
  if (!view) return error ? <div className="error" role="alert"><ErrorText message={error}/></div> : null
  const ordered = inOrder(view.tasks), shown = ordered.filter(({ row }) => matches(row, filter, query))
  const tabs: TaskFilter[] = ['Open', 'Needs me', 'Closed']
  const rowToEdit = editor && editor !== 'new' && 'id' in editor ? editor : undefined
  const parent = editor && editor !== 'new' && 'follow' in editor ? editor.follow : undefined
  const shownIds = new Set(shown.map(({ row }) => row.id))
  const empty = !view.tasks.length
  const selected = shown.find(entry => entry.row.id === expanded) ?? (wide && expanded !== '' ? shown[0] : undefined)
  const side = wide && !!selected
  const cards: CardProps[] = shown.map(({ row, depth }) => {
    const live = row.worktree && sessions.find(s => s.workspaceId === row.worktree?.id && !s.panel && !s.endedAt && s.agent !== 'shell')
    return { row, depth: row.parent && shownIds.has(row.parent) ? depth : 0, busy, repo: view.repo, markers, agent, side,
      expanded: selected?.row.id === row.id, toggle: () => expand(selected?.row.id === row.id ? '' : row.id), act: {
        edit: () => setEditor(row), flow: workflow && (() => workflow(row)),
        session: live ? () => activate(live.id) : undefined,
        start: () => void act(async () => { const started = await api().start(product, row.id, agent!); setView(started.view); activate(started.session) }),
        issue: () => void act(() => api().issue(product, row.id)), open: what => void act(() => api().open(product, row.id, what)),
        update: input => void act(() => api().update(product, row.id, input)), follow: () => setEditor({ follow: row })
      } }
  })
  const detail = cards.find(card => card.expanded)
  return <div ref={host} className="boards tracker" aria-busy={busy}>
    <div className="tracker-top">
      <h2>{t('Tasks')}</h2>
      <div className="task-agent">
        {installed.length > 0 ? <><Icon name="agent" size={15}/>
          <select aria-label={t('Assistant')} value={agent} disabled={busy} onChange={e => setAgent(e.target.value as AgentKind)}>
            {installed.map(id => <option key={id} value={id}>{AGENT_LABELS[id]}</option>)}
          </select></> : <small>{t('Install a coding assistant first.')}</small>}
      </div>
      <Button size="regular" variant="primary" className="task-create" data-do="new-task" disabled={busy} onClick={() => setEditor('new')}>
        <Icon name="add" size={15}/>{t('New task')}</Button>
    </div>
    {!empty && <div className="task-filters">
      <SegmentedControl label={t('Filter tasks')}>{tabs.map(tab => <Segment variant="ghost" key={tab} data-filter={tab}
        selected={tab === filter} onClick={() => setFilter(tab)}>{t(tab)}
        <span>{view.tasks.filter(row => matches(row, tab, '')).length}</span></Segment>)}</SegmentedControl>
      <label><Icon name="search" size={14}/><input type="search" aria-label={t('Search tasks')} placeholder={t('Search tasks')}
        value={query} onChange={e => setQuery(e.target.value)}/></label>
    </div>}
    {error && <div className="error" role="alert">{Object.hasOwn(trackerMessages, error) ? t(error) : <ErrorText message={error}/>}</div>}
    {shown.length ? <SplitBody className={side ? 'task-worklist' : 'task-worklist single'}>
      <ul className="task-list">{cards.map(card => <TaskCard key={card.row.id} {...card}/>)}</ul>
      {side && detail && <section className="surface-card task-preview" key={detail.row.id}><TaskDetail {...detail}/></section>}
    </SplitBody> : <div className="task-empty" role="status">
      <div className="task-art" aria-hidden="true"><span className="surface-card"><Icon name="check" size={13}/></span><Icon name="agent" size={22}/></div>
      <strong>{t(empty ? 'What needs to change?' : query ? 'No matching tasks' : filter === 'Needs me' ? 'Nothing needs your attention' : filter === 'Open' ? 'All caught up' : 'No closed tasks')}</strong>
      {empty && <p>{t('Start with a goal. Add research or metrics and refine it with AI.')}</p>}
      {!!query && <Button variant="ghost" onClick={() => setQuery('')}>{t('Clear search')}</Button>}
    </div>}
    <div className="task-settings">
      <RepoForm key={String(view.repo)} view={view} busy={busy} save={(repo, auto) => void act(() => api().settings(product, repo, auto))}/>
      {(view.repo || view.tasks.some(row => row.issue)) && <Button variant="ghost" data-do="sync" disabled={busy} onClick={() => void act(() => api().sync(product))}><Icon name="github" size={14}/>{t('Read from GitHub')}</Button>}
    </div>
    {editor && <TaskEditor product={product} row={rowToEdit} agent={agent} parent={parent?.title}
      initial={{ title: rowToEdit?.title ?? '', detail: rowToEdit?.detail ?? '' }}
      label={rowToEdit ? undefined : t(parent ? 'Add follow-up' : 'Add task')} close={() => setEditor(undefined)}
      submit={async draft => {
        const next = await (rowToEdit ? api().edit(product, rowToEdit.id, draft) : api().add(product, draft, parent?.id))
        revision.current++
        setView(next)
        if (!rowToEdit) { setFilter('Open'); setQuery(''); expand(next.tasks[0]?.id) }
      }}/>}
    {view.loose.length > 0 && <section className="board-setup"><h2>{t('Worktrees without a task')}</h2><ul className="loop-list">{view.loose.map(row => <li key={row.id}><span><b>{row.name}</b><small title={row.branch}>{branchLabel(row.branch)}</small></span>
      <Button data-do="adopt" disabled={busy} onClick={() => void act(() => api().adopt(product, row.id))}>{t('Track it')}</Button></li>)}</ul></section>}
  </div>
}

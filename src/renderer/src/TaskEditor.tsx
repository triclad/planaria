import { createContext, useContext, useEffect, useState } from 'react'
import { editorMessages } from '../../main/domain/locales/task-editor'
import { recommendedSkills, topicOf, type TaskDraft } from '../../main/domain/task-editor'
import { AGENT_LABELS, type AgentKind, type SessionInfo } from '../../main/domain/model'
import type { Idea } from '../../main/domain/ideas'
import { boardNotes, metricNames, type Source } from '../../main/domain/dashboard'
import { dashboardMessages } from '../../main/domain/locales/dashboard'
import type { Row } from '../../main/domain/tracker'
import { useLanguage, useText } from './i18n'
import { Button, ButtonPair, Dialog } from './ui'
import { DialogControls } from './WindowControls'
import { ErrorText } from './ErrorText'
import { Icon, type IconName } from './Icon'
import './task-editor.css'

export const TaskLocation = createContext<{ profile?: string; product: string; sessions: SessionInfo[]; workflow?(row: Row): void }>({ product: '', sessions: [] })

// The profile is already visible in the hierarchy. Preserve the actual ref
// for hover, search, Git and IPC while keeping the descriptive suffix legible.
export function branchLabel(branch: string) {
  return branch.replace(/^planaria\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\//i, 'planaria/')
}

export function TaskPath({ row, agent, worktree }: { row?: Row; agent?: AgentKind; worktree?: Row['worktree'] }) {
  const t = useText(editorMessages)
  const { profile, product, sessions } = useContext(TaskLocation)
  const work = worktree ?? row?.worktree
  const related = work ? sessions.filter(s => !s.panel && s.workspaceId === work.id) : []
  const pending = t('Created on start')
  const names = related.sort((a, b) => Number(!!a.endedAt) - Number(!!b.endedAt) || b.startedAt.localeCompare(a.startedAt)).map(s => (s.agent === 'shell' ? 'Shell' : AGENT_LABELS[s.agent]) + ' · ' + s.id.slice(0, 8))
  const levels: [IconName, string, string][] = [
    ['profiles', t('Profile'), profile || t('Local')], ['folder', t('Product'), product],
    ['branch', t('Worktree'), work?.branch ?? pending], ['terminal', t('Session'), names.join(', ') ||
      (work ? t('No session') : (agent ? AGENT_LABELS[agent] + ' · ' : '') + pending)]
  ]
  return <ol className="task-path" aria-label={t('Task location')}>{levels.map(([icon, title, text]) =>
    <li key={icon} title={title + ' · ' + text}><Icon name={icon}/><span><small>{title}</small><b>{icon === 'branch' ? branchLabel(text) : text}</b></span></li>)}</ol>
}

const methods = {
  analytics: ['Compare metrics', 'Compare matching periods and check sample size, tracking changes and missing data before attributing a change.'],
  product: ['Review research', 'Separate evidence from assumptions in the research. Identify the user problem, a counterexample and the smallest change worth testing.'],
  general: ['Plan verification', 'Define the expected result, a failure case and a reproducible acceptance test.']
} as const
const sources: Record<Source, string> = { ga4: 'GA4', posthog: 'PostHog', bigquery: 'BigQuery' }

export function TaskEditor({ product, initial, agent, row, close, submit, label, worktree, parent }: {
  product: string; initial: TaskDraft; agent?: AgentKind; row?: Row; worktree?: Row['worktree']; close(): void
  submit(value: TaskDraft): Promise<void>; label?: string; parent?: string
}) {
  const t = useText(editorMessages), metricText = useText(dashboardMessages), lang = useLanguage()
  const { profile } = useContext(TaskLocation)
  const [original] = useState(initial)
  const [draft, setDraft] = useState(initial), [suggestion, suggest] = useState<TaskDraft>(), [undo, remember] = useState<TaskDraft>()
  const [notes, setNotes] = useState(''), [notice, notify] = useState(''), [error, fail] = useState('')
  const [busy, setBusy] = useState(''), [discard, confirmDiscard] = useState(false)
  const [skills, setSkills] = useState<string[]>([]), [reports, setReports] = useState<Idea[]>([])
  const [source, setSource] = useState<Source>('ga4')
  const topic = topicOf(draft.title + ' ' + draft.detail)
  const ordered = recommendedSkills(skills, topic)
  const heading = t(row || original.title || original.detail ? 'Edit task' : 'New task')
  const dismiss = () => {
    if (discard) confirmDiscard(false)
    else if (draft.title !== original.title || draft.detail !== original.detail || notes || suggestion) confirmDiscard(true)
    else close()
  }
  useEffect(() => {
    let live = true
    const unavailable = () => { if (live) fail(t('Could not load skills or reports.')) }
    if (profile) void window.planaria.extensions.view().then(view => {
      if (live) setSkills(view.skills.filter(s => !agent || s.agents.some(target => target === agent)).map(s => s.name))
    }, unavailable)
    void window.planaria.ideas.list().then(ideas => {
      if (live) setReports(ideas.filter(i => i.study && !i.study.running && !i.study.stale && (!i.product || i.product.id === product)))
    }, unavailable)
    return () => { live = false }
  }, [product, profile, agent, t])

  const run = async (action: string, fn: () => Promise<void>) => {
    if (busy) return
    setBusy(action); fail(''); notify('')
    try { await fn() } catch (e) { fail(String(e)) } finally { setBusy('') }
  }
  const insert = (line: string) => {
    const detail = [draft.detail, line].filter(Boolean).join('\n')
    if (detail.length > 3000) { fail(t('Shorten the task before adding more.')); return }
    remember(draft); setDraft({ ...draft, detail }); suggest(undefined)
  }
  const reference = (name: string, text: string) => {
    const full = [notes, name + '\n' + text].filter(Boolean).join('\n\n').replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
    if (full.length > 5000) notify(t('Excerpt limited to {count} characters', { count: '5000' }))
    setNotes(full.slice(0, 5000)); suggest(undefined)
  }
  const read = () => run('read', async () => {
    const board = await window.planaria.dashboard.read(product, source)
    const period = t('Last {days} days compared with the previous period', { days: String(board.days) })
    const until = board.until && metricText('Numbers up to {day}', { day: board.until })
    const label = [sources[board.source], new Date(board.at).toLocaleDateString(lang), period, board.timeZone, until].filter(Boolean).join(' · ')
    const totals = board.totals.map(({ metric, before, value }) =>
      (Object.hasOwn(metricNames, metric) ? metricText(metricNames[metric]) : metric) + '  ' + before.toLocaleString(lang) + ' → ' + value.toLocaleString(lang))
    reference(label, [...totals, ...board.notes.map(note => metricText(boardNotes[note]))].join('\n'))
  })
  const research = <select aria-label={t('Research report')} value="" disabled={!!busy || !reports.length}
    onChange={e => {
      const idea = reports.find(i => i.id === e.target.value)
      if (idea) void run('read', async () => reference(idea.draft.title, await window.planaria.ideas.read({ id: idea.id, revision: idea.revision })))
    }}>
    <option value="">{t(reports.length ? 'Research report' : 'No completed research reports')}</option>
    {reports.map(i => <option key={i.id} value={i.id}>{i.draft.title}</option>)}
  </select>
  const data = profile && <div className="task-data">
    <select aria-label={t('Read data')} value={source} onChange={e => setSource(e.target.value as Source)}>
      {Object.entries(sources).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
    </select>
    <Button data-action="read-source" onClick={() => void read()}><Icon name="analytics"/>{t(busy === 'read' ? 'Reading…' : 'Read data')}</Button>
  </div>
  return <Dialog className="setup task-editor" onDismiss={dismiss} dismissDisabled={!!busy} aria-label={heading}>
    <header><strong>{heading}</strong><DialogControls name="task-editor" closeLabel={t('Close task editor')}/></header>
    <article>
      {parent && <small>↳ {parent}</small>}
      <TaskPath row={row} agent={agent} worktree={worktree}/>
      <fieldset disabled={!!busy} className="draft-fields">
        <input data-initial-focus="" aria-label={t('Title')} placeholder={t('What should change?')} maxLength={120} value={draft.title}
          onChange={e => { setDraft({ ...draft, title: e.target.value }); suggest(undefined) }}/>
        <textarea aria-label={t('Details')} placeholder={t('Describe the goal, constraints and how to verify the result.')}
          rows={5} maxLength={3000} value={draft.detail} onChange={e => { setDraft({ ...draft, detail: e.target.value }); suggest(undefined) }}/>
        <div className="draft-tools">
          <Icon name="skills"/>
          <select aria-label={t('Skills')} value="" data-action="task-skill" onChange={e => {
            const value = e.target.value
            if (value.startsWith('skill:')) insert(t('Use skill') + ' · ' + value.slice(6))
            else if (Object.hasOwn(methods, value)) insert(t(methods[value as keyof typeof methods][1]))
          }}>
            <option value="">{t('Add a skill')}</option>
            <optgroup label={t('Reference prompts')}>{Object.entries(methods).map(([key, [name]]) =>
              <option key={key} value={key}>{t(name)}</option>)}</optgroup>
            {ordered.length > 0 && <optgroup label={t('Installed skills')}>{ordered.map(name =>
              <option key={name} value={'skill:' + name}>{name}</option>)}</optgroup>}
          </select>
          <Button variant="ghost" className="method" data-action="suggested-skill" onClick={() => insert(t(methods[topic][1]))}>
            <Icon name="add" size={13}/>{t(methods[topic][0])}
          </Button>
          {undo && <Button variant="ghost" onClick={() => { setDraft(undo); remember(undefined); suggest(undefined) }}>{t('Undo')}</Button>}
          <Button className="refine" data-action="refine-task" disabled={!(draft.title.trim() || draft.detail.trim())} onClick={() =>
            void run('ai', async () => suggest(await window.planaria.tracker.refine(product, { ...draft, context: notes })))}>
            <Icon name="agent"/>{t(busy === 'ai' ? 'Refining…' : 'Refine with AI')}
          </Button>
        </div>
      </fieldset>
      {suggestion && <div className="surface-card draft-proposal" role="status">
        <div><Icon name="agent"/><b>{t('Suggestion')}</b><small>{t('Review this suggestion before applying it.')}</small></div>
        <strong>{suggestion.title}</strong><p>{suggestion.detail}</p>
        <div><Button variant="primary" data-action="use-suggestion" onClick={() => {
          remember(draft); setDraft(suggestion); suggest(undefined)
        }}>{t('Use suggestion')}</Button><Button variant="ghost" onClick={() => suggest(undefined)}>{t('Cancel')}</Button></div>
      </div>}
      <fieldset className="task-references" disabled={!!busy}>
        <legend>{t('References')}</legend>
        {!profile && <small>{t('Open a named profile for its skills and analytics.')}</small>}
        <div>{topic === 'product' ? research : data}{topic === 'product' ? data : research}</div>
        <textarea aria-label={t('References')} rows={notes ? 4 : 2} maxLength={5000}
          placeholder={t('Paste a research excerpt or notes')} value={notes} onChange={e => { setNotes(e.target.value); suggest(undefined) }}/>
        <small>{t('References are only sent when you approve AI refinement. They are not saved with the task.')}</small>
        {notice && <small role="status">{notice}</small>}
      </fieldset>
      {row && <small>{t('Local edits apply to the next run. They do not change a running session or a published issue.')}</small>}
      {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
    </article>
    <div className="draft-actions"><ButtonPair>{discard ? <>
      <Button disabled={!!busy} onClick={() => confirmDiscard(false)}>{t('Keep editing')}</Button>
      <Button variant="danger" disabled={!!busy} onClick={close}>{t('Discard changes')}</Button>
    </> : <>
      <Button disabled={!!busy} onClick={dismiss}>{t('Cancel')}</Button>
      <Button variant="primary" data-action="save-task" disabled={!!busy || (row || label ? !draft.title.trim() : !draft.title.trim() && !draft.detail.trim())}
        onClick={() => void run('save', async () => { await submit(draft); close() })}>
        <Icon name="check"/>{label || t(row ? 'Save changes' : 'Apply to draft')}
      </Button>
    </>}</ButtonPair></div>
  </Dialog>
}

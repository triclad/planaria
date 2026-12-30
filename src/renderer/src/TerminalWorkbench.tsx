import { SplitBody } from './ui/SplitBody'
import type { Row } from '../../main/domain/tracker'
import { useContext, useEffect, useState } from 'react'
import { checkTaskText } from '../../main/domain/task-editor'
import { flowMessages } from '../../main/domain/locales/workflow'
import { workflowFile, type WorkflowStep, type WorkflowTool } from '../../main/domain/workflow'
import type { Product, SessionInfo, Workspace } from '../../main/domain/model'
import { ErrorText } from './ErrorText'
import { Icon, type IconName } from './Icon'
import { useText } from './i18n'
import { DialogControls, minimizeDialogs } from './WindowControls'
import { branchLabel, TaskEditor, TaskLocation } from './TaskEditor'
import { Button, ButtonPair, Dialog } from './ui'
import './terminal-workbench.css'

const defaults: WorkflowStep[] = [
  { tool: 'duet', title: 'Define the change', brief: 'Clarify the goal and list acceptance criteria.' },
  { tool: 'claude', title: 'Implement', brief: 'Read the product instructions and implement the requested change with regression tests.' },
  { tool: 'shell', title: 'Check the result', brief: 'Run the checks described in the product documentation.' },
  { tool: 'review', title: 'Review changes', brief: 'Inspect the changes and test results before deciding whether to merge.' }
]
const tools: Record<WorkflowTool, [IconName, string, string]> = {
  duet: ['agent', 'Claude Duet', 'Open Claude Duet'], claude: ['code', 'Claude Code', 'Open Claude Code'],
  shell: ['terminal', 'Open terminal', 'Open terminal'], review: ['branch', 'Review changes', 'Review changes']
}

interface Props {
  product?: Product; products: Product[]; task?: Row; sessions: SessionInfo[]; claude: boolean
  close(): void; select(id: string): void; add(): void
  activate(id: string, workspace: Workspace): void
}

export function TerminalWorkbench({ product, products, task, sessions, claude, close, select, add, activate }: Props) {
  const t = useText(flowMessages), location = useContext(TaskLocation)
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const initial = task?.detail ?? ''
  const [steps, setSteps] = useState<WorkflowStep[]>([]), [custom, setCustom] = useState(false)
  const [index, setIndex] = useState(0), [work, setWork] = useState(task?.worktree?.id ?? '')
  const [notes, setNotes] = useState(initial), [briefs, setBriefs] = useState<Record<number, string>>({})
  const [review, setReview] = useState(''), [busy, setBusy] = useState(false), [error, fail] = useState('')
  const [copied, copy] = useState(false), [edit, setEdit] = useState(false), [discard, confirm] = useState(false)
  const step = steps[index], api = window.planaria.workflow
  const selected = workspaces.find(w => w.id === work)
  const running = sessions.filter(s => selected && s.workspaceId === selected.id && !s.endedAt && !s.panel)
  useEffect(() => {
    if (!product) return
    let live = true
    void Promise.all([api.read(product.id), window.planaria.workspaces.list(product.id)]).then(([flow, spaces]) => {
      if (!live) return
      setWorkspaces(spaces); setCustom(!!flow); setSteps(flow?.steps ?? defaults)
    }, error => { if (live) fail(String(error)) })
    return () => { live = false }
  }, [product?.id, api])
  const brief = briefs[index] ?? (step ? custom ? step.brief : t(step.brief) : '')
  const handoff = [task?.title, notes.trim(), brief].filter(Boolean).join('\n\n')
  const preview = (i: number) => { setIndex(i); copy(false); setReview(''); fail('') }
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); fail('')
    try { await fn() } catch (e) { fail(String(e)) } finally { setBusy(false) }
  }
  const open = (id: string, workspace: Workspace) => {
    setWorkspaces(list => list.some(w => w.id === workspace.id) ? list : [...list, workspace])
    setWork(workspace.id); minimizeDialogs(); activate(id, workspace)
  }
  const launch = () => run(async () => {
    if (!product || !step) return
    if (step.tool === 'duet') return api.duet(product.id)
    if (step.tool === 'review') {
      if (selected) setReview(await api.review(product.id, selected.id) || t('No changes found.'))
      return
    }
    const result = await api.start(product.id, work || null, step.tool, handoff, task?.id)
    if (result) open(result.session.id, result.workspace)
  })
  const dirty = notes !== initial || !!Object.keys(briefs).length
  const dismiss = () => dirty ? confirm(!discard) : close()
  return <Dialog className="setup flow" aria-label={t('Terminal Workbench')} onDismiss={dismiss} dismissDisabled={busy}>
    <header><strong>{t('Terminal Workbench')}</strong><span className="path">{location.profile || t('Local')}</span><DialogControls name="workflow" closeLabel={t('Close workbench')}/></header>
    <div className="flow-location">
      <label>{t('Product')}<select aria-label={t('Product')} value={product?.id ?? ''} disabled={busy || dirty || !!task} onChange={e => select(e.target.value)}>
        {!product && <option value="" disabled>{t('Choose a product to read its workflow.')}</option>}
        {products.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}
      </select></label>
      {product && <label>{t('Worktree')}<select aria-label={t('Worktree')} value={work} disabled={busy || !!task}
        onChange={e => { setWork(e.target.value); setReview('') }}>
        <option value="">{t('New worktree')}</option>
        {work && !selected && <option value={work}>{task?.worktree?.branch || work}</option>}
        {workspaces.map(w => <option key={w.id} title={w.branch} value={w.id}>{branchLabel(w.branch)}</option>)}
      </select></label>}
      {!product && <Button onClick={add}><Icon name="importFolder"/>{t('Add repository')}</Button>}
    </div>
    {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
    {product && !step && !error && <p role="status">{t('Loading…')}</p>}
    {product && step && <SplitBody className="setup-body">
      <nav><small>{custom ? workflowFile : t('Default workflow')}</small>
        {steps.map((item, i) => <Button key={i} aria-pressed={i === index} data-step={item.tool} disabled={busy}
          onClick={() => preview(i)}><Icon name={tools[item.tool][0]}/><span>{custom ? item.title : t(item.title)}</span></Button>)}
      </nav>
      <article>
        <div className="flow-heading"><span className="surface-icon"><Icon name={tools[step.tool][0]}/></span>
          <h1>{t(tools[step.tool][1])}</h1><small>{index + 1} / {steps.length}</small></div>
        {task && <strong className="flow-task">{task.title}</strong>}
        <label>{t('Goal and handoff notes')}<textarea rows={4} maxLength={3000} value={notes} disabled={busy}
          placeholder={t('Enter a goal or paste the result of the previous step.')} onChange={e => { setNotes(e.target.value); copy(false) }}/></label>
        <Button className="refine" disabled={busy} onClick={() => setEdit(true)}><Icon name="agent"/>{t('Edit with AI')}</Button>
        <label>{t('Step instructions')}<textarea rows={4} value={brief} maxLength={1800} disabled={busy}
          onChange={e => { setBriefs({ ...briefs, [index]: e.target.value }); copy(false) }}/></label>
        {step.tool === 'duet' && <p>{t('Paste the handoff in Duet and send it yourself. Bring the reply back to the notes.')}</p>}
        {!selected && (step.tool === 'claude' || step.tool === 'shell') && <p>{t('The new worktree starts from the current checkout’s last commit. Uncommitted changes stay in the original folder.')}</p>}
        {step.tool === 'shell' && <p>{t('The shell starts in this worktree. Commands are not run automatically.')}</p>}
        {step.tool === 'claude' && !claude && <p>{t('Install Claude Code first.')}</p>}
        {step.tool === 'review' && !selected && <p>{t('Select a worktree to review its changes.')}</p>}
        {review && <pre>{review}</pre>}
        <div className="flow-run">
          {step.tool === 'duet' && <Button disabled={busy} onClick={() => void run(async () => { checkTaskText(handoff); await navigator.clipboard.writeText(handoff); copy(true) })}>
            <Icon name="copy"/>{t(copied ? 'Copied' : 'Copy handoff')}</Button>}
          <Button size="large" variant="primary" data-action="run-step" disabled={busy || (step.tool === 'claude' && (!claude || !(task || notes.trim()) || running.some(s => s.agent !== 'shell'))) || (step.tool === 'review' && !selected)}
            onClick={() => void launch()}><Icon name={tools[step.tool][0]}/>{t(tools[step.tool][2])}</Button>
          {index < steps.length - 1 && <Button disabled={busy} onClick={() => preview(index + 1)}>{t('Next step')}<Icon name="arrow"/></Button>}
        </div>
        {selected && running.map(s => <Button variant="ghost" key={s.id} disabled={busy} onClick={() => open(s.id, selected)}>
          <Icon name="terminal"/>{t('Resume session')} · {s.agent} · {s.id.slice(0, 8)}</Button>)}
      </article>
    </SplitBody>}
    {discard && !busy && <div className="draft-actions"><ButtonPair><Button onClick={() => confirm(false)}>{t('Keep editing')}</Button>
      <Button variant="danger" onClick={close}>{t('Discard draft')}</Button></ButtonPair></div>}
    {edit && product && <TaskLocation.Provider value={{ ...location, product: product.name }}><TaskEditor product={product.id} agent="claude" initial={{title: '', detail: notes}}
      worktree={selected} close={() => setEdit(false)} submit={async draft => {
        const text = [draft.title, draft.detail].filter(Boolean).join('\n')
        if (text.length > 3000) throw new Error('Shorten the task before adding more.')
        setNotes(text); copy(false)
      }}/></TaskLocation.Provider>}
  </Dialog>
}

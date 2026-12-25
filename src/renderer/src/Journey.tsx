import { DialogControls } from './WindowControls'
import { useEffect, useRef, useState } from 'react'
import { useText } from './i18n'
import { journeyMessages } from '../../main/domain/locales/journey'
import {
  hostings, stageTitles, type Actor, type Hosting, type JourneyPanel, type JourneyStep, type JourneySummary,
  type JourneyView, type Platform, type StageView, type StepState
} from '../../main/domain/journey'
import type { ResourceId } from '../../main/domain/resources'
import type { SessionProfile } from '../../main/domain/model'
import { Icon } from './Icon'
import './journey.css'

export interface JourneyTarget {
  panel: Exclude<JourneyPanel, 'plan'>
  product?: string
  idea?: string
  resource?: ResourceId
}
interface Props {
  profile: SessionProfile | null
  initial?: string
  close(): void
  go(target: JourneyTarget): void
}

export const actorLabels: Record<Actor, string> = { planaria: 'Planaria', cli: 'CLI sign-in', browser: 'In your Chrome', owner: 'Only you' }
export const stateLabels: Record<StepState, string> = {
  done: 'Done', todo: 'To do', running: 'Running', blocked: 'Blocked', unknown: 'Cannot tell', unavailable: 'Not available yet', skipped: 'Skipped'
}
const hostingLabels: Record<Hosting, string> = { none: 'No hosting yet', cloudflare: 'Cloudflare Pages', vercel: 'Vercel' }
const platformLabels: Record<Platform, string> = { web: 'Web', android: 'Android', ios: 'iOS (planned)' }
const errorMessage = (error: unknown) => String(error).replace(/^.*Error: /, '')

/** Where a step's Go button leads; undefined when there is nowhere useful to go. */
export function stepTarget(view: JourneyView, step: JourneyStep): JourneyTarget | 'plan' | undefined {
  if (!step.panel || step.state === 'unavailable' || step.state === 'skipped') return
  if (step.panel === 'plan') return view.kind === 'product' ? 'plan' : undefined
  const id = view.key.slice(view.key.indexOf(':') + 1)
  const product = view.kind === 'product' ? id : undefined
  const productPanels: JourneyPanel[] = ['product', 'resources', 'release', 'ga4', 'publish']
  if (productPanels.includes(step.panel) && !product) return
  const idea = view.kind === 'idea' ? id : view.idea
  return { panel: step.panel, ...(product ? { product } : {}), ...(idea ? { idea } : {}), ...(step.resource ? { resource: step.resource } : {}) }
}

function Step({ view, step, busy, go, plan, confirm }: {
  view: JourneyView; step: JourneyStep; busy: boolean
  go(target: JourneyTarget): void; plan(): void; confirm(step: JourneyStep, done: boolean): void
}) {
  const t = useText(journeyMessages)
  const target = stepTarget(view, step)
  return <li className={'journey-step ' + step.state}>
    <span className="journey-dot" aria-hidden="true"/>
    <span className="journey-step-text">
      <strong>{t(step.title)}{step.optional && <small> · {t('Optional')}</small>}</strong>
      {step.detail && <small>{t(step.detail, step.params)}</small>}
      <small className="journey-meta">{t(stateLabels[step.state])} · {t(actorLabels[step.actor])}</small>
    </span>
    {step.confirmable && step.state === 'done' && <button disabled={busy} onClick={() => confirm(step, false)}>{t('Undo')}</button>}
    {step.confirmable && step.state !== 'done' && view.kind === 'product' &&
      <button disabled={busy} onClick={() => confirm(step, true)}>{t('Mark done')}</button>}
    {target && step.state !== 'done' && <button disabled={busy} onClick={() => target === 'plan' ? plan() : go(target)}>
      {t('Go')}<Icon name="arrow" size={13}/></button>}
  </li>
}

function Stage({ stage, children }: { stage: StageView; children: React.ReactNode }) {
  const t = useText(journeyMessages)
  const badge = stage.state === 'current' ? 'Current' : stage.state === 'done' ? 'Done' : stage.state === 'skipped' ? 'Skipped' : 'To do'
  return <details className={'journey-stage ' + stage.state} open={stage.state === 'current'}>
    <summary><strong>{t(stageTitles[stage.id])}</strong>
      <span className="journey-badge">{t(stage.live && stage.state !== 'current' ? 'Live' : badge)}{stage.live && stage.state === 'current' ? ' · ' + t('Live') : ''}{stage.blocked ? ' · ' + t('Blocked') : ''}</span></summary>
    <ul>{children}</ul>
  </details>
}

export function Journey({ profile, initial, close, go }: Props) {
  const t = useText(journeyMessages)
  const api = window.planaria.journey
  const dialog = useRef<HTMLDialogElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [rows, setRows] = useState<JourneySummary[]>([])
  const [view, setView] = useState<JourneyView>()
  const [choice, setChoice] = useState<{ platforms: Platform[]; hosting: Hosting }>({ platforms: ['web'], hosting: 'none' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  function show(next: JourneyView) {
    setView(next)
    setChoice({ platforms: next.plan.platforms, hosting: next.plan.hosting })
  }
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try { await task() } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  const open = (key: string) => run(async () => show(await api.view(key)))
  const refresh = async () => {
    const list = await api.list()
    setRows(list)
    return list
  }

  useEffect(() => {
    dialog.current?.showModal()
    void run(async () => {
      const list = await refresh()
      const key = list.some(row => row.key === initial) ? initial : list[0]?.key
      if (key) show(await api.view(key))
    })
  }, [])

  const confirm = (step: JourneyStep, done: boolean) => view && run(async () => {
    show(await api.confirm(view.key, step.id, done))
    await refresh()
  })
  const save = () => view && run(async () => {
    show(await api.choose(view.key, choice))
    await refresh()
    setMessage('Saved. The steps below follow these choices.')
  })
  const toggle = (platform: Platform, on: boolean) => setChoice(c => ({
    ...c, platforms: on ? [...c.platforms, platform] : c.platforms.filter(p => p !== platform)
  }))
  const next = view?.next
  const nextTarget = view && next && stepTarget(view, next)

  return <dialog ref={dialog} aria-label={t('Product journey')} className="setup journey" onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <header><Icon name="layers" size={16}/><strong>{t('Product journey')}</strong><span className="path">{profile?.name ?? t('Local')}</span>
      <DialogControls name="journey"><button data-window="close" aria-label={t('Close journey')} className="icon" disabled={busy} onClick={close}><Icon name="close"/></button></DialogControls>
    </header>
    <div className="setup-body">
      <nav>
        <h2>{t('Ideas and products')}</h2>
        {rows.map(row => <button key={row.key} aria-pressed={row.key === view?.key} disabled={busy} onClick={() => open(row.key)}>
          <span className="journey-row"><b>{row.title}</b>
            <small>{t(row.kind === 'product' ? 'Product' : 'Idea')} · {row.current ? t(stageTitles[row.current]) : t('All stages done')}</small>
          </span>
        </button>)}
      </nav>
      <article aria-busy={busy}>
        {error && <div role="alert" className="error">{t(error)}</div>}
        {message && <small role="status">{t(message)}</small>}
        {!rows.length && !busy && <div className="journey-empty">
          <p>{t('No ideas or products yet. Start with a product idea.')}</p>
          <button onClick={() => go({ panel: 'ideas' })}><Icon name="bulb"/>{t('Find a product idea')}</button>
        </div>}
        {view && <>
          <div className="actions">
            <h1>{view.title}</h1>
            <small>{t('{done} of {total} steps done', view.progress)}</small>
          </div>
          <progress max={view.progress.total || 1} value={view.progress.done}/>
          <ol className="journey-rail">{view.stages.map(stage =>
            <li key={stage.id} className={stage.state + (stage.blocked ? ' blocked' : '')}>{t(stageTitles[stage.id])}{stage.live && <small> · {t('Live')}</small>}</li>)}
          </ol>
          {next && <section className="journey-next">
            <h2>{t('Next step')}</h2>
            <div><span><strong>{t(next.title)}</strong>
              {next.detail && <small>{t(next.detail, next.params)}</small>}
              <small>{t(stateLabels[next.state])} · {t(actorLabels[next.actor])}</small></span>
              {nextTarget && <button className="primary" disabled={busy}
                onClick={() => nextTarget === 'plan' ? form.current?.scrollIntoView({ block: 'center' }) : go(nextTarget)}>
                {t('Go')}<Icon name="arrow" size={13}/></button>}
            </div>
          </section>}
          <small>{t('Planaria reads each step from your ideas, products, bindings and readiness checks. Every action still asks for your approval in its own panel.')}</small>
          {view.kind === 'product' ? <form ref={form} className="journey-plan" onSubmit={e => { e.preventDefault(); void save() }}>
            <fieldset><legend>{t('Platforms')}</legend>
              {(Object.keys(platformLabels) as Platform[]).map(platform => <label key={platform}>
                <input type="checkbox" checked={choice.platforms.includes(platform)} disabled={busy}
                  onChange={e => toggle(platform, e.target.checked)}/>{t(platformLabels[platform])}</label>)}
            </fieldset>
            <label>{t('Hosting')}<select value={choice.hosting} disabled={busy} onChange={e => setChoice(c => ({ ...c, hosting: e.target.value as Hosting }))}>
              {hostings.map(h => <option key={h} value={h}>{t(hostingLabels[h])}</option>)}
            </select></label>
            <button type="submit" disabled={busy || !choice.platforms.length}>{t('Save choices')}</button>
          </form> : <small>{t('Create the product to choose platforms and hosting.')}</small>}
          {view.stages.map(stage => <Stage key={stage.id} stage={stage}>
            {stage.steps.map(step => <Step key={step.id} view={view} step={step} busy={busy} go={go} confirm={confirm}
              plan={() => form.current?.scrollIntoView({ block: 'center' })}/>)}
          </Stage>)}
        </>}
      </article>
    </div>
  </dialog>
}

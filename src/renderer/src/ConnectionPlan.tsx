import { useSignInClose } from './SignInClose'
import { DialogControls } from './WindowControls'
import { useCallback, useEffect, useRef, useState } from 'react'
import { inventoryLifetimeMs } from '../../main/domain/accounts'
import {
  connected, connectionOrder, googleService, nextConnection, serviceIds, services,
  type Checklist, type ServiceId, type ServiceView
} from '../../main/domain/infrastructure'
import { infrastructureMessages } from '../../main/domain/locales/infrastructure'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { ServiceCard } from './Infrastructure'
import { useText } from './i18n'
import './connection-plan.css'

export const newChecklist: Checklist = { selected: [], skipped: [], page: 'pick' }

interface Props {
  name: string
  onReady?(ok: boolean): void
  temporary?: boolean
  trial?: boolean
  plan: Checklist
  change(plan: Checklist): void
  pause(): void
  skills?(id: ServiceId): void
  finish(id?: ServiceId): void
}

function StepStatus({ row, skipped }: { row: ServiceView; skipped?: boolean }) {
  const t = useText(infrastructureMessages)
  const complete = connected(row)
  const status = row.signing ? 'Waiting for you' : row.checking ? 'Checking…' : complete ? 'Connected' :
    row.trouble === 'needs-google' ? 'Connect Google Cloud first' : skipped ? 'Skipped' :
    row.state === 'wrong-account' ? 'Another account' : row.state === 'expired' ? 'Sign in again' :
    row.state === 'trouble' ? 'Needs attention' : row.account ? 'Saved · check access' : 'Not connected'
  const missing = !skipped && !row.signing && !row.checking && row.trouble === 'tool'
  return <small className="plan-status" data-complete={complete}>
    {missing ? t('Requires {tool}', { tool: services[row.id].tool.name }) : t(status)}
  </small>
}

interface StepsProps extends Props {
  data: ServiceView[]
  busy: boolean
  act(work: () => Promise<unknown>): void
}

export function ConnectionSteps({ data, plan, change, pause, skills, finish, busy, act, trial, temporary }: StepsProps) {
  const t = useText(infrastructureMessages)
  const { selected, page, skipped } = plan
  const chosen = connectionOrder(selected)
  const steps = data.filter(row => chosen.includes(row.id))
  const done = steps.filter(connected)
  const google = data.find(row => row.id === 'gcp')
  const needsGoogle = selected.some(googleService)
  const active = data.find(row => row.signing)
  const row = active ?? steps.find(step => step.id === page)
  const locked = !!active || busy || !!row?.checking
  const go = (page: Checklist['page']) => change({ selected, page, skipped: skipped.filter(key => key !== page) })
  const edit = (ids: ServiceId[]) => change({ page: 'pick', selected: ids, skipped: [] })
  const totals = t('Connected · {count} of {total}', { count: done.length, total: steps.length })

  if (!active && page === 'pick') return <>
    <article>
      <div className="plan-title"><h1>{t('Choose the accounts you want to review')}</h1>
        <button className="line" data-action="toggle-all" onClick={() => edit(chosen.length === data.length ? [] : [...serviceIds])}>
          {t(chosen.length === data.length ? 'Clear selection' : 'Select all')}</button>
      </div>
      <p>{t('Choose any number of services. You approve each connection separately. No defaults are set here.')}</p>
      <div className="plan-options">
        {data.map(item => {
          const { id } = item
          const required = needsGoogle && id === 'gcp'
          return <label key={id} data-selected={chosen.includes(id)} data-plan-option={id}>
            <input type="checkbox" checked={chosen.includes(id)} disabled={required}
              onChange={e => edit(e.target.checked ? [...selected, id] : selected.filter(key => key !== id))}/>
            <span><b>{services[id].name}{required && <small> · {t('Required')}</small>}</b>
              <small>{t(services[id].use)}</small></span>
            <StepStatus row={item}/>
          </label>
        })}
      </div>
      {needsGoogle && <p className="plan-hint">{t('Google Cloud is required for Firebase and Analytics. Its default project can stay blank.')}</p>}
    </article>
    <div className="plan-actions">
      <small role="status">{chosen.length ? t('Selected · {count}', { count: chosen.length }) : t('No services selected')}</small>
      <button className="primary" data-action="begin-plan" disabled={!chosen.length}
        onClick={() => go(nextConnection(steps, [])?.id ?? 'results')}>{t('Review selection')}<Icon name="arrow"/></button>
    </div>
  </>

  if (!row) return <>
    <article>
      <div className="plan-title"><h1>{t('Connection results')}</h1><b role="status">{totals}</b></div>
      <p>{t('Select a service to review it again. Resource lists expire after 15 minutes.')}</p>
      <div className="plan-options">
        {steps.map(item => <button key={item.id} data-plan-result={item.id} onClick={() => go(item.id)}>
          <Icon name={connected(item) ? 'check' : 'layers'}/>
          <span><b>{services[item.id].name}</b>{item.account && <small><bdi>{item.account}</bdi></small>}</span>
          {connected(item) ? <small className="plan-status" data-complete="true">
            {t('Resources · {count}', { count: item.inventory!.resources.length })}{item.inventory!.truncated && ' · ' + t('Partial list')}
          </small> : <StepStatus row={item} skipped={skipped.includes(item.id)}/>}
          <Icon name="arrow"/>
        </button>)}
      </div>
    </article>
    <div className="plan-actions">
      {!trial && <button className="ghost" data-action="edit-plan" onClick={() => edit(selected)}>{t('Choose services')}</button>}
      <button className="primary" data-action="finish-plan" onClick={() => finish(done[0]?.id)}>
        {t(trial ? 'Back to test results' : done.length ? 'View resource lists' : 'Finish')}<Icon name="arrow"/></button>
    </div>
  </>

  const { id } = row
  const complete = connected(row)
  const passed = skipped.filter(key => key !== id)
  if (!complete) passed.push(id)
  const next = nextConnection(steps, passed)
  const progress = steps.length ? steps : [row]
  return <>
    <div className="plan-active">
      <nav aria-label={t('Service checklist')}>
        <b role="status">{totals}</b>
        {progress.map((step, i) => <button key={step.id} data-plan-step={step.id}
          aria-current={step.id === id ? 'step' : undefined} disabled={locked}
          onClick={() => go(step.id)}>
          <span className="plan-number" data-complete={connected(step)}>{connected(step) ? <Icon name="check" size={14}/> : i + 1}</span>
          <span>{services[step.id].name}<StepStatus row={step} skipped={skipped.includes(step.id)}/></span>
        </button>)}
        {!trial && !temporary && <button className="line" data-action="edit-plan" disabled={locked} onClick={() => edit(selected)}>
          <Icon name="edit" size={14}/>{t('Choose services')}</button>}
      </nav>
      <article key={id}>
        <ServiceCard checklist trial={trial} row={row} google={google?.account} projects={connected(google) ? google?.targets : []}
          registering={plan.registering} register={enabled => change({ selected, page: id, skipped, ...(enabled ? { registering: true } : {}) })}
          otherBusy={busy && !row.signing} goToGoogle={() => go('gcp')} act={act}/>
        {active ? <small>{t('Finish or cancel the current sign-in before changing services.')}</small> :
          skills && <button className="line" data-action="plan-skills" disabled={locked} onClick={() => skills(id)}>
            <Icon name="agent" size={14}/>{t('Review Skills in workspace')}</button>}
      </article>
    </div>
    <div className="plan-actions">
      <button className={temporary && complete && !next ? 'primary' : 'ghost'} data-action="pause-plan" disabled={locked} onClick={pause}>
        {temporary ? t(complete && !next ? 'Done, return to checks' : 'Back to local checks') : t('Pause setup')}</button>
      {(!temporary || next && complete) && <button className={complete ? 'primary' : undefined} data-action="next-plan" disabled={locked}
        onClick={() => change({ selected, skipped: passed, page: next?.id ?? 'results' })}>
        {t(!complete ? 'Skip for now' : next ? 'Next service' : 'Review results')}<Icon name="arrow"/></button>}
    </div>
  </>
}

/** All passive events below only read local state. Provider actions live on the selected ServiceCard. */
export function ConnectionPlan(props: Props) {
  const t = useText(infrastructureMessages)
  const dialog = useRef<HTMLDialogElement>(null)
  const [rows, setRows] = useState<ServiceView[]>()
  const [error, setError] = useState('')
  const [loadingError, setLoadingError] = useState('')
  const [saveFailed, setSaveFailed] = useState(false)
  const [pending, setPending] = useState(0)
  const seq = useRef(0)
  const refresh = useCallback(async () => {
    const ticket = ++seq.current
    try {
      const next = await window.planaria.infrastructure.plan()
      if (ticket === seq.current) { setLoadingError(''); setRows(next) }
    } catch (e) {
      if (ticket === seq.current) { setLoadingError(String(e)); setRows(undefined) }
    }
  }, [])
  useEffect(() => {
    dialog.current?.showModal()
    void refresh()
    const api = window.planaria
    const off = [api.infrastructure.subscribe(refresh), api.release.subscribe(refresh)]
    window.addEventListener('focus', refresh)
    return () => {
      seq.current++
      off.forEach(stop => stop())
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  useEffect(() => {
    if (!rows) return
    const expiry = Math.min(...rows.flatMap(row => row.inventory && row.checkedAt ? [row.checkedAt + inventoryLifetimeMs] : []))
    const due = Math.min(expiry - Date.now() + 1, rows.some(row => row.trouble === 'tool') ? 4000 : Infinity)
    if (!Number.isFinite(due)) return
    const timer = setTimeout(refresh, Math.max(1, due))
    return () => clearTimeout(timer)
  }, [rows, refresh])
  async function act(work: () => Promise<unknown>) {
    setPending(n => n + 1)
    setError('')
    try { await work() } catch (e) { setError(String(e)) }
    finally { await refresh(); setPending(n => n - 1) }
  }
  const notified = useRef(false)
  useEffect(() => {
    if (!props.onReady || notified.current || !rows && !loadingError) return
    notified.current = true
    props.onReady(!!rows && !!dialog.current?.open && rows.some(row => row.id === props.plan.page))
  }, [rows, loadingError, props.onReady, props.plan.page])
  const saving = useRef(false)
  const active = rows?.find(row => row.signing)
  const locked = !!active || pending > 0
  const leave = async (then: () => void, finished = false) => {
    if (locked || saving.current) return
    if (props.temporary) return then()
    saving.current = true
    setSaveFailed(false)
    try {
      await window.planaria.infrastructure.savePlan(finished || !props.plan.selected.length ? null : props.plan)
    } catch { setSaveFailed(true); return }
    finally { saving.current = false }
    then()
  }
  const pause = () => { void leave(props.pause) }
  const guard = useSignInClose(active?.id, pause, setError, pending > 0)
  return <dialog ref={dialog} className="setup connection-plan" data-single={props.temporary && connectionOrder(props.plan.selected).length === 1} aria-label={t('Connect services')}
    onCancel={e => { e.preventDefault(); guard.request() }}>
    {guard.prompt}
    <header><Icon name="layers"/><strong>{t('Connect services')}</strong>
      <span className="path"><bdi>{props.name}</bdi></span>
      <DialogControls name={props.temporary ? 'quick' : 'connect'}
        service={active ?? rows?.find(row => row.id === props.plan.page)}>
        <button data-window="close" className="icon" aria-label={props.temporary ? t('Back to local checks') : t('Pause setup')} disabled={locked && !active} onClick={guard.request}><Icon name="close"/></button>
      </DialogControls>
    </header>
    {(error || loadingError) && <div className="error" role="alert"><ErrorText message={loadingError || error}/>
      {loadingError && <button onClick={() => void refresh()}>{t('Try again')}</button>}</div>}
    {saveFailed && <div className="error" role="alert">
      {t('Could not save the checklist. Check write access to this profile.')}
      <button disabled={locked} onClick={props.pause}>{t('Close without saving')}</button>
    </div>}
    {rows ? <ConnectionSteps {...props} change={plan => { setError(''); props.change(plan) }} data={rows} act={act} busy={pending > 0}
      pause={pause} skills={props.skills ? id => void leave(() => props.skills?.(id)) : undefined} finish={id => void leave(() => props.finish(id), true)}/> :
      !loadingError && <article><p role="status">{t('Checking…')}</p></article>}
  </dialog>
}

import { Button } from './ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { inventoryLifetimeMs } from '../../main/domain/accounts'
import type { TrialView } from '../../main/domain/account-trial'
import { connected, services, type Checklist, type ServiceId, type ServiceView } from '../../main/domain/infrastructure'
import { infrastructureMessages } from '../../main/domain/locales/infrastructure'
import { ConnectionPlan } from './ConnectionPlan'
import { Icon } from './Icon'
import { useText } from './i18n'
import './account-trial.css'

export function TrialSummary({ data, rows, busy, open, check, submit, exit }: {
  data: TrialView
  rows: ServiceView[]
  busy: boolean
  open(id?: ServiceId): void
  check(): void
  submit(): void
  exit(): void
}) {
  const t = useText(infrastructureMessages)
  const count = rows.filter(connected).length
  const complete = count === data.services.length && count > 0
  const title = t(data.kind === 'sandbox' ? 'Local registration test' : 'Test accounts only')
  return <>
    <header><span><Icon name="layers"/> Planaria · {data.version}</span>
      <strong>{title}</strong></header>
    <h1>{t('Verify service connections')}</h1>
    <p>{t(data.kind === 'sandbox' ? 'Simulated services. This run cannot approve a public release.' :
      'Use a dedicated account for each service. Register here or sign in with an existing test account. Confirm access one service at a time.')}</p>
    <div className="trial-count"><b role="status">{t('Connected · {count} of {total}', { count, total: rows.length })}</b>
      <Button className="line" data-action="trial-check" onClick={check}
        disabled={busy || data.recorded || !rows.some(row => row.account)}>{t('Recheck saved test accounts')}</Button>
    </div>
    <div className="trial-rows">
      {rows.map(row => {
        const done = connected(row)
        const status = row.checking ? t('Checking…') : row.signing ? t('Waiting for you') :
          done ? row.inventory!.resources.length ? t('Resources · {count}', { count: row.inventory!.resources.length }) :
            t('Connected · no visible resources') :
          row.state === 'wrong-account' ? t('Another account') : row.trouble === 'needs-google' ? t('Connect Google Cloud first') :
          row.trouble === 'tool' ? t('Requires {tool}', { tool: services[row.id].tool.name }) :
          row.state === 'trouble' ? t('Needs attention') : row.account ? t('Saved · check access') : t('Not connected')
        return <Button key={row.id} data-trial-service={row.id} data-complete={done} onClick={() => open(row.id)}
          disabled={busy || data.recorded}>
          <Icon name={done ? 'check' : 'user'} size={17}/>
          <span><b>{services[row.id].name}</b>{row.account && <small><bdi>{row.account}</bdi></small>}</span>
          <span>{status}{row.inventory?.truncated && ' · ' + t('Partial list')}</span><Icon name="arrow"/>
        </Button>
      })}
    </div>
    <p>{t('Only verification results go into the report. Recheck expired lists before submitting.')}</p>
    <div className="actions">
      <Button variant="ghost" data-action="trial-exit" onClick={exit} disabled={busy}>{t(data.recorded ? 'Close' : 'Exit and resume later')}</Button>
      {data.recorded ? <b role="status">{t('Results saved. Close this window to finish.')}</b> :
        complete ? <Button variant="primary" data-action="trial-submit" onClick={submit} disabled={busy}>{t('Review and record results')}<Icon name="check"/></Button> :
          <Button variant="primary" data-action="trial-start" onClick={() => open()} disabled={busy}>{t(data.resume ? 'Resume verification' : 'Register or sign in')}<Icon name="arrow"/></Button>}
    </div>
  </>
}

export function AccountTrialWindow() {
  const t = useText(infrastructureMessages)
  const [state, set] = useState<{ data: TrialView; rows: ServiceView[] }>()
  const [plan, change] = useState<Checklist>()
  const [busy, block] = useState(false)
  const [error, fail] = useState(false)
  const [declined, incomplete] = useState(false)
  const sequence = useRef(0)
  const api = window.planaria
  const refresh = useCallback(async () => {
    const ticket = ++sequence.current
    try {
      const [data, rows] = await Promise.all([api.trial.view(), api.infrastructure.plan()])
      if (ticket === sequence.current) set({ data, rows })
    } catch { if (ticket === sequence.current) { set(undefined); fail(true) } }
  }, [api])
  useEffect(() => {
    document.documentElement.dataset.theme = 'midnight'
    const off = api.infrastructure.subscribe(refresh)
    window.addEventListener('focus', refresh)
    void refresh()
    return () => { sequence.current++; off(); window.removeEventListener('focus', refresh) }
  }, [api, refresh])
  useEffect(() => {
    if (!state) return
    api.trial.ready()
    const expiry = Math.min(...state.rows.flatMap(row => row.inventory && row.checkedAt ? [row.checkedAt + inventoryLifetimeMs] : []))
    if (!Number.isFinite(expiry)) return
    const timer = setTimeout(refresh, Math.max(5, expiry - Date.now() + 1))
    return () => clearTimeout(timer)
  }, [state, refresh, api])
  async function act(work: () => Promise<unknown>) {
    fail(false)
    incomplete(false)
    block(true)
    try { await work() } catch { fail(true) }
    finally { await refresh(); block(false) }
  }
  const open = (id?: ServiceId) => {
    if (!state) return
    const { data, rows } = state
    fail(false)
    const page = id ?? rows.find(row => !connected(row))?.id ?? 'results'
    const draft = data.resume
    change(draft && (!id || id === draft.page) ? draft : { selected: data.services, page, skipped: [] })
  }
  const close = () => { change(undefined); void refresh() }
  return <div className="account-trial"><section>
    {error && <div role="alert" className="error">{t('Could not complete the check. Review the service status and try again.')}
      <Button onClick={() => void act(refresh)}>{t('Try again')}</Button></div>}
    {declined && <p role="status">{t('Nothing was saved. Review the accounts and confirm again when ready.')}</p>}
    {state && <TrialSummary {...state} busy={busy} open={open}
      check={() => void act(api.infrastructure.verifySaved)}
      submit={() => void act(async () => incomplete(!await api.trial.submit()))} exit={() => void api.trial.exit()}/>}
    {plan && <ConnectionPlan trial name={t('Test accounts only')} plan={plan} change={change} pause={close} finish={close}/>}
  </section></div>
}

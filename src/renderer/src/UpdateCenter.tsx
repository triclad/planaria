import { Button, ButtonPair, Dialog } from './ui'
import { DialogControls, useWindowState } from './WindowControls'
import { useEffect, useRef, useState } from 'react'
import { updateMessages } from '../../main/domain/locales/updates'
import { toolGroups, toolNames, type AppStage, type AppUpdate, type ToolId, type ToolPlan,
  type ToolState, type ToolVersion, type UpdateSnapshot } from '../../main/domain/updates'
import { useLanguage, useText } from './i18n'
import { ServiceIcon } from './ServiceIcon'
import { Icon } from './Icon'
import mark from './planaria-mark.svg'
import './updates.css'

const stages: Record<AppStage, string> = {
  idle: 'Check Planaria and local tools.', checking: 'Checking the Planaria release…', current: 'Up to date',
  paused: 'No public update is available yet.', unsupported: 'In-app updates are unavailable for this system.',
  available: 'Version {version} is available.', downloading: 'Downloading and verifying {version}…',
  ready: 'Version {version} is ready.', installing: 'Preparing to restart…', failed: '',
  manual: 'Version {version} needs the official installer.'
}
const issues: Record<NonNullable<AppUpdate['error']>, string> = {
  check: 'Could not check for updates. Try again when online.',
  download: 'The download or verification failed. Try downloading again.',
  install: 'The installer could not start. Check the installation and try again.',
  busy: 'Finish active sessions, commands and service setup before restarting.',
  signature: 'This copy cannot self-update. Install a signed release first.',
  changed: 'This release changed or was withdrawn. Check again.'
}
const states: Record<ToolState, string> = {
  missing: 'Not installed', available: 'Available', current: 'Up to date', unknown: 'Version unknown', incompatible: 'Incompatible', offline: 'Check failed', managed: 'Pinned'
}
const scopeText: Record<ToolPlan['scope'], string> = {
  sdk: 'Changes the shared SDK. Review any licenses in the terminal.',
  system: 'Runs in a new terminal. This changes a shared tool on this computer.',
  user: 'Runs in a new terminal for the current system user.'
}
const filters = ['All', 'Updates', 'Installed', 'Not installed'] as const
type Filter = typeof filters[number]

export function useUpdates(recheck: () => Promise<unknown>) {
  const [state, setState] = useState<UpdateSnapshot>()
  const [open, setOpen] = useWindowState('updates', false)
  useEffect(() => {
    const api = window.planaria.updates
    let newer = false, installing = false
    const off = api.onChanged(value => {
      newer = true
      if (installing && !value.running) {
        void recheck()
        window.dispatchEvent(new Event('planaria-tools-changed'))
      }
      installing = !!value.running
      setState(value)
    })
    void api.get().then(value => { if (!newer) { installing = !!value.running; setState(value) } })
    return () => { newer = true; off() }
  }, [recheck])
  const show = () => setOpen(true)
  const close = () => setOpen(false)
  const count = state ? state.tools.filter(tool => tool.state === 'available').length +
    (['available', 'ready', 'manual'].includes(state.app.stage) ? 1 : 0) : 0
  return { state, open, show, close, count }
}

/** Text the owner has typed and not sent yet, or an open window. A restart would lose it. */
function unsaved() {
  return !!document.querySelector('dialog[open]:not(.updates)') ||
    [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('.main textarea:not(.xterm-helper-textarea), .main input:not([type=search], [type=checkbox], [type=radio])')]
      .some(field => !field.readOnly && field.value !== field.defaultValue && !!field.value.trim())
}

/** Planaria is about to restart by itself: say so, count down, and let the owner put it off. */
export function UpdateNotice({ app }: { app: AppUpdate }) {
  const t = useText(updateMessages)
  const api = window.planaria.updates
  const at = app.stage === 'ready' ? app.restartAt : undefined
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!at) return
    const tick = () => {
      setNow(Date.now())
      if (unsaved()) void api.postpone('typing')
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [at, api])
  if (!at) return null
  return <aside className="update-notice" role="status">
    <img src={mark} width={26} height={26} alt=""/>
    <div><b>{t('Version {version} is ready.', { version: app.latest ?? '' })}</b>
      <small>{t('Planaria restarts in {seconds} s to update.', { seconds: Math.max(0, Math.ceil((at - now) / 1000)) })}</small></div>
    <Button variant="ghost" data-action="update-later" onClick={() => void api.postpone('later')}>{t('Later')}</Button>
    <Button variant="primary" data-action="update-now" onClick={() => void api.restart()}>{t('Restart now')}</Button>
  </aside>
}

interface Props {
  state: UpdateSnapshot
  product?: string
  close(): void
  terminal(id: string): void
}

export function UpdateCenter({ state, product, close, terminal }: Props) {
  const api = window.planaria.updates
  const list = useRef<HTMLDivElement>(null)
  const t = useText(updateMessages)
  const language = useLanguage()
  const [filter, setFilter] = useState<Filter>('All')
  const [query, setQuery] = useState('')
  const [plan, setPlan] = useState<ToolPlan>()
  const [restart, setRestart] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const { app, tools, scanning, automatic, running, last, checked, toolError } = state
  const locked = pending || !!running || app.stage === 'installing' || app.stage === 'downloading'
  useEffect(() => {
    if (!checked && automatic && !scanning) void api.check(false)
  }, [])
  useEffect(() => { list.current?.scrollTo(0, 0) }, [query, filter])
  useEffect(() => { if (scanning) setPlan(undefined) }, [scanning])
  useEffect(() => { if (app.stage !== 'ready') setRestart(false) }, [app.stage])
  const run = async (action: () => Promise<void>, message = 'Check again before installing.') => {
    if (pending) return
    setPending(true)
    setError('')
    try { await action() }
    catch { setError(message) }
    finally { setPending(false) }
  }
  const guide = (id: ToolId | 'planaria') => run(async () => { await api.guide(id); close() })
  const apply = (value: ToolPlan) => run(async () => {
    setPlan(undefined)
    const s = await api.execute(value.token, product)
    close()
    terminal(s.id)
  })
  const matches = (row: ToolVersion, kind: Filter) => kind === 'All' ||
    (kind === 'Installed' ? row.state !== 'managed' && row.state !== 'missing' :
      row.state === (kind === 'Updates' ? 'available' : 'missing'))
  const search = query.trim().toLowerCase()
  const filtered = tools.filter(row => matches(row, filter) && (toolNames[row.id] + ' ' + row.id).toLowerCase().includes(search))
  const groups = Object.entries(toolGroups).map(([title, ids]) => ({
    title, rows: filtered.filter(row => ids.some(id => row.id === id))
  })).filter(group => group.rows.length)
  const row = ({ id, source, installed, latest, action, versionHint, state: status }: ToolVersion) =>
    <div className="update-row" key={id} data-tool={id} data-state={status}>
      <div className="service-label"><ServiceIcon id={id} size={27}/><div className="update-name"><b>{toolNames[id]}</b>
        {versionHint ? <small>{t(versionHint === 'manual' ? 'Protected folder · Check for updates to read the version' :
          versionHint === 'unreadable' ? 'Version file not read. Check folder access and retry.' : 'Protected folder · Check the tool directly')}</small> :
          source && <small>{source === 'native' ? t('Native installer') : source === 'system' ? t('System installation') : source}</small>}
      </div></div>
      <code>{installed ?? '—'}</code>
      <code>{latest ?? '—'}</code>
      <span className="update-status">{t(states[status])}</span>
      {status !== 'managed' && <div className="update-actions">
        {action && <Button data-action="tool-review" disabled={locked || scanning || !!plan || restart}
          onClick={() => run(async () => setPlan(await api.prepare(id)))}>{t(action === 'install' ? 'Install' : 'Update')}</Button>}
        <Button variant={action ? 'icon' : 'ghost'} data-action="tool-guide" disabled={pending || !!plan || restart}
          title={t('Official guide')} aria-label={t('Official guide') + ' · ' + toolNames[id]} onClick={() => guide(id)}>
          {!action && t('Official guide')}<Icon name="globe" size={13}/></Button>
      </div>}
    </div>
  return <Dialog className="updates" data-action="update-center" aria-label={t('Update center')}
    onDismiss={() => {
      if (plan || restart) { setPlan(undefined); setRestart(false) }
      else close()
    }}>
    <header>
      <h1><Icon name="updates" size={19}/>{t('Update center')}</h1>
      {checked && <small>{t('Checked {time}', { time: new Date(checked).toLocaleString(language,
        { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}</small>}
      <Button data-action="updates-refresh" disabled={locked || scanning || !!plan || restart}
        onClick={() => run(() => api.check(), issues.check)}><Icon name="search" size={14}/>{t(scanning ? 'Checking…' : 'Check for updates')}</Button>
      <DialogControls name="updates" closeLabel={t('Close update center')} closeAction="updates-close"/>
    </header>
    <section className="update-planaria" data-stage={app.stage}>
      <img src={mark} width={34} height={34} alt=""/>
      <div role="status">
        <b>Planaria</b> <code>{app.version}</code>
        {stages[app.stage] && <p>{t(stages[app.stage], { version: app.latest ?? '' })}</p>}
        {app.stage === 'downloading' && <div className="update-progress"><progress max={100} value={app.percent ?? 0}/>{app.percent}%</div>}
        {app.waiting && <p>{t('It installs by itself when the running work is finished.')}</p>}
        {app.error && <div className="update-problem" role="alert">{t(issues[app.error])}</div>}
      </div>
      {app.stage === 'available' && <Button variant="primary" data-action="updates-download"
        disabled={locked || !!plan} onClick={() => run(() => api.download(), issues.download)}>
        {t('Download update')}{app.size ? ' · ' + Math.ceil(app.size / 1048576) + ' MB' : ''}</Button>}
      {app.stage === 'downloading' && <Button data-action="updates-cancel" onClick={() => void api.cancel()}>{t('Cancel')}</Button>}
      {app.stage === 'ready' && !restart && <Button variant="primary" data-action="updates-restart" disabled={locked || !!plan}
        onClick={() => setRestart(true)}>{t('Restart and install')}</Button>}
      {app.stage === 'manual' && <Button onClick={() => guide('planaria')}>{t('Official download')}</Button>}
    </section>
    <div className="updates-auto">
      <label><input type="checkbox" data-action="updates-auto" checked={automatic} disabled={!!plan || restart || pending}
        onChange={e => void api.automatic(e.target.checked).catch(() => setError(issues.check))}/>{t('Update Planaria automatically')}</label>
      <small>{t('Checks at startup and daily. Tools on this computer change only when you say so.')}</small>
    </div>
    {(restart || plan) && <div className="updates-review" role="group" aria-label={t(plan ? 'Run in terminal' : 'Restart and install')}>
      {plan && <>
        <b>{t('Review the command for {tool}', { tool: toolNames[plan.id] })}</b>
        <pre>{plan.command}</pre>
      </>}
      <p>{t(plan ? scopeText[plan.scope] : 'Save your work first. Restarting closes all terminal tabs.')}</p>
      <ButtonPair>
        <Button data-action="updates-back" onClick={() => { setPlan(undefined); setRestart(false) }}>{t('Cancel')}</Button>
        {plan ? <Button variant="primary" data-action="tool-run" disabled={locked || scanning}
          onClick={() => apply(plan)}>{t('Run in terminal')}</Button> :
          <Button variant="primary" data-action="updates-confirm" disabled={locked}
            onClick={() => { setRestart(false); void run(() => api.restart(), issues.install) }}>{t('Restart now')}</Button>}
      </ButtonPair>
    </div>}
    {error && <div className="update-problem" role="alert">{t(error)}</div>}
    {toolError && <div className="update-problem" role="alert">{t('Tool detection failed. Check again.')}</div>}
    {running ? <div className="update-result" role="status">{t('{tool} is running in the terminal.', { tool: toolNames[running] })}</div>
      : last && <div className="update-result" role="status">{t(last.ok ? 'Command finished. Check the detected version of {tool}.'
        : 'The command for {tool} did not finish successfully. See the terminal.', { tool: toolNames[last.id] })}</div>}
    <div className="updates-filter">
      <nav aria-label={t('Local tools')}>{filters.map(option =>
        <Button key={option} data-filter={option} aria-pressed={filter === option} onClick={() => setFilter(option)}>
          {t(option)}<small>{tools.filter(row => matches(row, option)).length}</small>
        </Button>)}</nav>
      <input type="search" aria-label={t('Filter tools')} placeholder={t('Filter tools')} value={query} onChange={e => setQuery(e.target.value)}/>
    </div>
    <div className="updates-list" aria-busy={scanning} ref={list}>
      {!!groups.length && <div className="update-row update-head"><span>{t('Local tools')}</span>
        <span>{t('Current')}</span><span>{t('Latest')}</span></div>}
      {groups.map(({ title, rows }) => <section key={title} aria-label={t(title)}>
        <h2>{t(title)}{title === 'Managed by Planaria' && <small>{t('Pinned for compatibility. These versions follow Planaria releases.')}</small>}</h2>
        {rows.map(row)}
      </section>)}
      {!groups.length && <p className="updates-empty" role="status">{t(scanning ? 'Checking tools on this computer…' :
        !checked ? 'Check to see installed tools and available versions.' : filter === 'Updates' && !search ?
        'No updates found for the selected tools.' : 'No matches')}</p>}
    </div>
  </Dialog>
}

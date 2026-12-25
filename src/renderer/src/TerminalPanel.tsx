import { WindowControls } from './WindowControls'
import { useEffect, useRef, useState } from 'react'
import { updateMessages } from '../../main/domain/locales/updates'
import { appMessages } from '../../main/domain/locales/app'
import type { Product, SessionInfo, SessionProfile } from '../../main/domain/model'
import { terminalChecks, type TerminalCheck } from '../../main/domain/terminal'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { useText } from './i18n'
import { Terminal } from './Terminal'
import './terminal-panel.css'

type Tab = SessionInfo & { panel: NonNullable<SessionInfo['panel']> }

/** Both session surfaces read one ordered stream. A fast check can exit before open() resolves. */
export function useTerminalPanel(profile: SessionProfile | null | undefined, product: Product | undefined,
  onError: (message: string) => void) {
  const [sessions, setSessions] = useState<SessionInfo[]>()
  const [visible, setVisible] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [selected, select] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  useEffect(() => {
    const api = window.planaria.sessions
    let updated = false
    const off = api.onChanged(list => { updated = true; setSessions(list) })
    void api.list().then(list => { if (!updated) setSessions(list) }, e => {
      if (!updated) { setSessions([]); onError(String(e)) }
    })
    return () => { updated = true; off() }
  }, [onError])

  const productId = product?.id
  const ready = profile !== undefined && !!sessions
  const tabs = (sessions ?? []).filter((s): s is Tab =>
    !!s.panel && s.profileId === profile?.id && s.panel.product === productId)
  const current = tabs.find(s => s.id === selected) ?? tabs.at(-1)
  const hide = () => { setVisible(false); setExpanded(false); setError('') }
  // Changing context must never send keystrokes to a previous product.
  useEffect(() => { hide(); select(undefined) }, [profile?.id, productId])

  const run = async (operation: () => Promise<SessionInfo | void>) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await operation()
      if (result) select(result.id)
    } catch (e) {
      setError(String(e))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const start = (check?: TerminalCheck) => {
    setVisible(true)
    return run(() => window.planaria.terminal.open({ product: productId, workspace: current?.panel.workspace, check }))
  }
  const toggle = () => {
    if (!ready) return
    if (visible) return hide()
    setVisible(true)
    if (!current) void start()
  }


  const action = (kind: 'stop' | 'resume' | 'dismiss') => {
    if (!current) return
    void run(async () => {
      const result = await window.planaria.sessions[kind](current.id)
      if (kind === 'dismiss' && tabs.length === 1) hide()
      return result
    })
  }
  const showSession = (id: string) => { setVisible(true); setError(''); select(id) }
  return { showSession, sessions: sessions ?? [], profile, product, ready, tabs, current, visible, expanded, setExpanded,
    toggle, hide, busy, error, setError, start, action, select }
}

type Panel = ReturnType<typeof useTerminalPanel>

export function TerminalToggle({ panel, compact = false }: { panel: Panel; compact?: boolean }) {
  const t = useText(appMessages)
  const label = t(panel.visible ? 'Hide terminal' : 'Open terminal')
  return <button className={compact ? 'icon' : 'subitem terminal-toggle'} data-action={compact ? 'terminal-icon' : 'toggle-terminal'}
    aria-label={compact ? label : t('Terminal')} aria-pressed={panel.visible} aria-keyshortcuts="Control+`"
    disabled={!panel.ready} title={label + ' (Ctrl + `)'} onClick={panel.toggle}>
    <Icon name="terminal" size={compact ? 18 : 16}/>
    {!compact && <>{t('Terminal')}{panel.tabs.some(s => !s.endedAt) && <i className="dot running"/>}<kbd>Ctrl + `</kbd></>}
  </button>
}

const heightInRange = (n: number) => Math.max(25, Math.min(72, Math.round(n)))

export function TerminalPanel({ panel }: { panel: Panel }) {
  const t = useText(appMessages)
  const { profile, product, current, tabs, busy, error, setError, expanded, setExpanded } = panel
  const [height, setHeight] = useState(42)
  const [ending, setEnding] = useState<string>()
  const host = useRef<HTMLElement>(null)
  const activeTab = useRef<HTMLButtonElement>(null)
  const focus = () => host.current?.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')?.focus()
  useEffect(() => {
    setEnding(undefined)
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current?.id, panel.visible])
  const u = useText(updateMessages)
  if (!panel.visible) return null
  const environment = profile ? t('Profile · {name}', { name: profile.name }) : t('System environment')
  const scope = current?.panel.install ? u('System installation') : product ? environment + ' / ' + product.name : environment
  const cwd = current?.panel.directory
  const sizeLabel = t(expanded ? 'Restore terminal' : 'Maximize terminal')
  const confirm = current && !current.endedAt && ending === current.id
  const stopping = current?.status === 'stopping'
  return <section className="terminal-panel" aria-label={t('Built-in terminal')} ref={host}
    style={{ flexBasis: expanded ? undefined : height + '%' }} data-expanded={expanded}>
    {!expanded && <div className="terminal-split" role="separator" tabIndex={0} aria-label={t('Resize terminal')}
      aria-orientation="horizontal" aria-valuemin={25} aria-valuemax={72} aria-valuenow={height}
      onDoubleClick={() => setHeight(42)}
      onKeyDown={e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        setHeight(n => heightInRange(n + (e.key === 'ArrowUp' ? 5 : -5)))
      }}
      onPointerDown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const rect = host.current!.parentElement!.getBoundingClientRect()
        setHeight(heightInRange(100 * (rect.bottom - e.clientY) / rect.height))
      }} />}
    <div className="terminal-toolbar">
      <strong><Icon name="terminal"/><span>{t('Terminal')}</span></strong>
      <span className="terminal-scope" title={scope + (cwd ? '\n' + t('Starting directory') + ' · ' + cwd : '')}>{scope}</span>
      <select data-action="terminal-check" value="" title={t('Run a command in a separate tab')}
        aria-label={t('Quick checks')} disabled={busy} onChange={e => void panel.start(e.target.value as TerminalCheck)}>
        <option disabled value="">{t('Quick checks')}</option>
        {Object.entries(terminalChecks).map(([key, args]) => (key !== 'status' || product) &&
          <option value={key} key={key}>{key === 'status' ? t('Git working tree status') : args.join(' ')}</option>)}
      </select>
      <button className="icon" data-action="terminal-new" title={t('New terminal')} aria-label={t('New terminal')}
        disabled={busy} onClick={() => void panel.start()}><Icon name="add"/></button>
      <WindowControls terminal={{ size: sizeLabel, hide: t('Hide terminal') }} maximized={expanded}
        minimize={panel.hide} resize={() => { setExpanded(!expanded); focus() }}>
        <button className="icon" data-window="close" data-action={current?.endedAt ? 'terminal-dismiss' : 'terminal-end'}
          title={t(current?.endedAt ? 'Close tab' : 'End terminal')} aria-label={t(current?.endedAt ? 'Close tab' : 'End terminal')}
          disabled={busy || stopping || !!confirm || !current}
          onClick={() => current?.endedAt ? panel.action('dismiss') : setEnding(current?.id)}><Icon name="close"/></button>
      </WindowControls>
    </div>
    {current && <div className="terminal-tabs">
      <nav aria-label={t('Terminal')}>
        {tabs.map((tab, i) => <button className="tab" key={tab.id} data-session={tab.id}
          ref={tab.id === current.id ? activeTab : undefined} aria-pressed={tab.id === current.id}
          title={(tab.program || tab.panel.shell) + '\n' + t('Starting directory') + ' · ' + tab.panel.directory}
          onClick={() => { panel.select(tab.id); setError(''); focus() }}>
          <i className={'dot ' + tab.status}/>{tab.program ?? (tab.panel.shell + ' ' + (i + 1))}
        </button>)}
      </nav>
      {current.endedAt ? <>
        <span role="status" className={current.status}>{current.status === 'stopped' ? t('Stopped')
          : current.signal ? t('Failed') : t('Exit code {code}', { code: String(current.exitCode ?? 0) })}</span>
        {!current.panel.install && !current.panel.assistantLogin && <button data-action="terminal-resume" disabled={busy} onClick={() => panel.action('resume')}>
          {t(current.panel.check ? 'Run again' : 'Reopen shell')}</button>}

      </> : <>
        {!current.panel.check && <button className="ghost" data-action="terminal-interrupt"
          aria-label={t('Interrupt command')} title={t('Interrupt command') + ' (Ctrl + C)'}
          disabled={busy || stopping || !!confirm}
          onClick={() => { window.planaria.terminal.write(current.id, '\x03'); focus() }}>Ctrl + C</button>}

      </>}
    </div>}
    {confirm && <div className="terminal-confirm" role="alert">
      <span>{t('End this terminal and stop its running commands?')}</span>
      <button onClick={() => { setEnding(undefined); focus() }}>{t('Cancel')}</button>
      <button data-action="terminal-stop" disabled={busy} onClick={() => { setEnding(undefined); panel.action('stop') }}>
        {t('End terminal')}</button>
    </div>}
    {error && <div role="alert" className="error notice"><ErrorText message={error}/>
      <button className="icon" title={t('Dismiss error')} aria-label={t('Dismiss error')} onClick={() => { setError(''); focus() }}>
        <Icon name="close"/></button>
    </div>}
    {current ? <Terminal key={current.id} sessionId={current.id} onError={setError}
      readOnly={!!current.panel.check || !!current.endedAt || stopping}/> :
      busy ? <p role="status">{t('Opening terminal…')}</p> :
      <button className="terminal-retry" onClick={() => void panel.start()}>{t('New terminal')}</button>}
  </section>
}

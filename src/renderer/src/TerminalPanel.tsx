import { PanelGrip } from './ui/Dock'
import { Button } from './ui'
import { accelerator, keyCaps, type CommandId } from '../../main/domain/app-menu'
import { useEffect, useRef, useState } from 'react'
import { updateMessages } from '../../main/domain/locales/updates'
import { appMessages } from '../../main/domain/locales/app'
import type { Product, SessionInfo, SessionProfile } from '../../main/domain/model'
import { signInState, terminalChecks, terminalCommands, type TerminalCheck, type TerminalCommand } from '../../main/domain/terminal'
import { AGENT_LABELS } from '../../main/domain/model'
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
  /** Leaves the command at the prompt. A running program or AI session may hold the terminal, so Enter stays with the owner. */
  const put = (key: TerminalCommand) => run(async () => {
    const api = window.planaria.terminal
    let shell: SessionInfo | undefined = current && !current.endedAt && !current.program && current.status !== 'stopping' ? current : undefined
    if (!shell) {
      shell = await api.open({ product: productId, workspace: current?.panel.workspace })
      // Text sent before the prompt is there would show twice.
      for (let i = 0; i < 20 && !(await api.snapshot(shell.id)).text; i++) await new Promise(done => setTimeout(done, 100))
    }
    api.write(shell.id, terminalCommands[key].text)
    return shell
  })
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
  const signInAgain = () => {
    const agent = current?.panel.assistantLogin
    if (agent) void run(() => window.planaria.agents.signIn(agent))
  }
  const showSession = (id: string) => { setVisible(true); setError(''); select(id) }
  return { showSession, signInAgain, sessions: sessions ?? [], profile, product, ready, tabs, current, visible, expanded, setExpanded,
    toggle, hide, busy, error, setError, start, put, action, select }
}

type Panel = ReturnType<typeof useTerminalPanel>

export function TerminalToggle({ panel, compact = false }: { panel: Panel; compact?: boolean }) {
  const t = useText(appMessages)
  const label = t(panel.visible ? 'Hide terminal' : 'Open terminal')
  return <Button variant={compact ? 'icon' : undefined} className={compact ? undefined : 'subitem terminal-toggle'} data-action={compact ? 'terminal-icon' : 'toggle-terminal'}
    aria-label={compact ? label : t('Terminal')} aria-pressed={panel.visible} aria-keyshortcuts="Control+`"
    disabled={!panel.ready} title={label + ' (Ctrl + `)'} onClick={panel.toggle}>
    <Icon name="terminal" size={compact ? 18 : 16}/>
    {!compact && <>{t('Terminal')}{panel.tabs.some(s => !s.endedAt) && <i className="dot running"/>}<kbd>Ctrl + `</kbd></>}
  </Button>
}

const signInNotes = {
  waiting: 'Finish signing in to {agent} in Chrome. Planaria continues by itself. Paste a code here only if the page shows one.',
  done: 'You are signed in to {agent}. There is no code to paste.',
  failed: 'The {agent} sign-in did not finish, and this terminal no longer takes a code. Start again to get a new one.'
}

const shortcut = (id: CommandId) => keyCaps(accelerator(id, window.planaria.mac)!).join(window.planaria.mac && id !== 'terminal' ? '' : ' + ')

export function TerminalPanel({ panel }: { panel: Panel }) {
  const t = useText(appMessages)
  const { profile, product, current, tabs, busy, error, setError, expanded, setExpanded } = panel
  const [ending, setEnding] = useState<string>()
  const host = useRef<HTMLElement>(null)
  const [voice, setVoice] = useState<HTMLSpanElement | null>(null)
  const activeTab = useRef<HTMLButtonElement>(null)
  const focus = () => host.current?.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')?.focus()
  useEffect(() => {
    setEnding(undefined)
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current?.id, panel.visible])
  const u = useText(updateMessages)
  const keys = (label: string, id: CommandId) => t(label) + ' (' + shortcut(id) + ')'
  if (!panel.visible) return null
  const environment = profile ? t('Profile · {name}', { name: profile.name }) : t('System environment')
  const scope = current?.panel.install ? u('System installation') : product ? environment + ' / ' + product.name : environment
  const cwd = current?.panel.directory
  const sizeLabel = t(expanded ? 'Restore terminal' : 'Maximize terminal')
  const confirm = current && !current.endedAt && ending === current.id
  const stopping = current?.status === 'stopping'
  const signIn = current && signInState(current)
  return <section className="terminal-panel" aria-label={t('Built-in terminal')} ref={host}
    data-expanded={expanded}>
    <div className="terminal-toolbar">
      <PanelGrip name="terminal"/>
      <strong><Icon name="terminal"/><span>{t('Terminal')}</span></strong>
      <span className="terminal-scope" title={scope + (cwd ? '\n' + t('Starting directory') + ' · ' + cwd : '')}>{scope}</span>
      <span className="terminal-actions" role="group" aria-label={t('Terminal actions')}>
        <select data-action="terminal-check" value="" title={t('Commands wait at the prompt until you press Enter')}
          aria-label={t('Quick commands')} disabled={busy} onChange={e => {
            const [kind, key] = e.target.value.split(':')
            void (kind === 'put' ? panel.put(key as TerminalCommand).then(focus) : panel.start(kind as TerminalCheck))
          }}>
          <option disabled value="">{t('Quick commands')}</option>
          <optgroup label={t('Put at the prompt')}>
            {Object.entries(terminalCommands).map(([key, command]) => (!('product' in command) || product) &&
              <option value={'put:' + key} key={key}>{command.text}</option>)}
          </optgroup>
          <optgroup label={t('Check in a new tab')}>
            {Object.entries(terminalChecks).map(([key, args]) => (key !== 'status' || product) &&
              <option value={key} key={key}>{key === 'status' ? t('Git working tree status') : args.join(' ')}</option>)}
          </optgroup>
        </select>
        <Button variant="icon" data-action="terminal-new" title={keys('New terminal', 'newTerminal')} aria-label={t('New terminal')}
          disabled={busy} onClick={() => void panel.start()}><Icon name="add"/></Button>
        <Button variant="icon" data-action={current?.endedAt ? 'terminal-dismiss' : 'terminal-end'}
          title={t(current?.endedAt ? 'Close tab' : 'End terminal')} aria-label={t(current?.endedAt ? 'Close tab' : 'End terminal')}
          disabled={busy || stopping || !!confirm || !current}
          onClick={() => current?.endedAt ? panel.action('dismiss') : setEnding(current?.id)}><Icon name="trash"/></Button>
        <i aria-hidden="true"/>
        <Button variant="icon" data-action="terminal-expand" title={sizeLabel + ' (' + shortcut('expand') + ')'} aria-label={sizeLabel}
          onClick={() => { setExpanded(!expanded); focus() }}><Icon name={expanded ? 'collapse' : 'chevronUp'}/></Button>
        <Button variant="icon" data-action="terminal-hide" data-window="minimize" title={keys('Hide terminal', 'terminal')} aria-label={t('Hide terminal')}
          onClick={panel.hide}><Icon name="close"/></Button>
      </span>
    </div>
    {current && <div className="terminal-tabs">
      <nav aria-label={t('Terminal')}>
        {tabs.map((tab, i) => <Button className="tab" key={tab.id} data-session={tab.id}
          ref={tab.id === current.id ? activeTab : undefined} aria-pressed={tab.id === current.id}
          title={(tab.program || tab.panel.shell) + '\n' + t('Starting directory') + ' · ' + tab.panel.directory}
          onClick={() => { panel.select(tab.id); setError(''); focus() }}>
          <i className={'dot ' + tab.status}/>{tab.program ?? (tab.panel.shell + ' ' + (i + 1))}
        </Button>)}
      </nav>
      {current.endedAt ? <>
        <span role="status" className={current.status}>{current.status === 'stopped' ? t('Stopped')
          : current.signal ? t('Failed') : t('Exit code {code}', { code: String(current.exitCode ?? 0) })}</span>
        {!current.panel.install && !current.panel.assistantLogin && <Button data-action="terminal-resume" disabled={busy} onClick={() => panel.action('resume')}>
          {t(current.panel.check ? 'Run again' : 'Reopen shell')}</Button>}

      </> : <>
        {!current.panel.check && !signIn && <span key="terminal-voice" ref={setVoice}/>}
        {!current.panel.check && <Button variant="ghost" data-action="terminal-interrupt"
          aria-label={t('Interrupt command')} title={t('Interrupt command') + ' (Ctrl + C)'}
          disabled={busy || stopping || !!confirm}
          onClick={() => { window.planaria.terminal.write(current.id, '\x03'); focus() }}>Ctrl + C</Button>}

      </>}
    </div>}
    {confirm && <div className="terminal-confirm" role="alert">
      <span>{t('End this terminal and stop its running commands?')}</span>
      <Button onClick={() => { setEnding(undefined); focus() }}>{t('Cancel')}</Button>
      <Button data-action="terminal-stop" disabled={busy} onClick={() => { setEnding(undefined); panel.action('stop') }}>
        {t('End terminal')}</Button>
    </div>}
    {error && <div role="alert" className="error notice"><ErrorText message={error}/>
      <Button variant="icon" title={t('Dismiss error')} aria-label={t('Dismiss error')} onClick={() => { setError(''); focus() }}>
        <Icon name="close"/></Button>
    </div>}
    {signIn && <div className="terminal-signin" data-signin={signIn} role="status">
      <span>{t(signInNotes[signIn], { agent: AGENT_LABELS[current.panel.assistantLogin!] })}</span>
      {signIn === 'done' && <Button variant="primary" data-action="signin-hide" onClick={panel.hide}>{t('Hide terminal')}</Button>}
      {signIn === 'failed' && <Button variant="primary" data-action="signin-again" disabled={busy} onClick={panel.signInAgain}>{t('Start a new sign-in')}</Button>}
    </div>}
    {current ? <Terminal voice={voice} key={current.id} sessionId={current.id} onError={setError}
      readOnly={!!current.panel.check || !!current.endedAt || stopping}/> :
      busy ? <p role="status">{t('Opening terminal…')}</p> :
      <Button className="terminal-retry" onClick={() => void panel.start()}>{t('New terminal')}</Button>}
  </section>
}

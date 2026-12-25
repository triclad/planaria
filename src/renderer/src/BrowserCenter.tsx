import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChromeProfile } from '../../main/browser/profiles'
import type { SessionInfo, SessionProfile } from '../../main/domain/model'
import { chromeChecks, type BrowserIdentity, type ClaudeAuthState } from '../../main/domain/claude-browser'
import { browserMessages } from '../../main/domain/locales/claude-browser'
import { appMessages } from '../../main/domain/locales/app'
import { updateMessages } from '../../main/domain/locales/updates'
import { useText } from './i18n'
import { DialogControls } from './WindowControls'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { ServiceIcon } from './ServiceIcon'
import './browser-center.css'

/** Only the profile selector can list the machine's Chrome profiles. */
export function ChromeLink({ profile, profiles, close, save }: {
  profile: SessionProfile; profiles: SessionProfile[]
  close(): void; save(updated: SessionProfile[]): void
}) {
  const t = useText(browserMessages)
  const app = useText(appMessages)
  const title = t('Link Chrome to {name}', { name: profile.name })
  const ref = useRef<HTMLDialogElement>(null)
  const [choices, setChoices] = useState<ChromeProfile[]>([])
  const [selection, select] = useState<ChromeProfile>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const request = useRef(0)
  const load = useCallback(async (choose = false) => {
    const n = ++request.current
    setBusy(true)
    setError('')
    select(undefined)
    try {
      const rows = await window.planaria.profiles.list(choose)
      if (n === request.current && rows) setChoices(rows)
    } catch (e) {
      if (n === request.current) { setChoices([]); setError(String(e)) }
    } finally { if (n === request.current) setBusy(false) }
  }, [])
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    void load()
    return () => { request.current++; dialog.close() }
  }, [load])
  const link = async () => {
    if (!selection || busy) return
    setBusy(true)
    setError('')
    try {
      save(await window.planaria.profiles.link(profile.id, selection.directory, selection.email ?? ''))
    } catch (e) { setError(String(e)); select(undefined) }
    finally { setBusy(false) }
  }
  return <dialog className="setup chrome-link" ref={ref} aria-label={title}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <header>
      <strong>{title}</strong>
      <DialogControls name="chrome-link">
        <button className="icon" data-window="close" aria-label={t('Close')} disabled={busy} onClick={close}><Icon name="close"/></button>
      </DialogControls>
    </header>
    <article>
      <p>{t('Choose a different Chrome profile for each workspace. Projects and service accounts stay where they are.')}</p>
      <div className="chrome-choices" role="radiogroup" aria-label={app('Chrome profile')}>
        {choices.map(c => {
          const owner = profiles.find(p => p.directory === c.directory &&
            (p.email ?? '').toLowerCase() === (c.email ?? '').toLowerCase())
          return <label key={c.directory} data-selected={selection === c} data-linked={!!owner}>
            <input type="radio" name="chrome" value={c.directory} disabled={busy || !!owner}
              checked={selection === c} onChange={() => select(c)}/>
            <span><strong><bdi>{c.name}</bdi></strong><small><bdi>{[c.email, c.directory].filter(Boolean).join(' · ')}</bdi></small></span>
            {owner && <small>{t(owner.id === profile.id ? 'Current' : 'Already linked')}</small>}
          </label>
        })}
        {busy && <p role="status">{t('Checking…')}</p>}
        {!choices.length && !busy && !error && <p>{t('No Chrome profiles found. Add a profile in Chrome and refresh.')}</p>}
      </div>
      {(profile.directory || selection) && <small>{t('After a change, pair the Planaria extension again and confirm the Claude account.')}</small>}
      {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
      <div className="browser-buttons">
        <button className="ghost" disabled={busy} onClick={() => load()}><Icon name="updates"/>{t('Refresh')}</button>
        {(!choices.length || error) && <button className="ghost" disabled={busy} onClick={() => load(true)}>{app('Choose Chrome folder…')}</button>}
        <button className="ghost push" disabled={busy} onClick={close}>{t('Cancel')}</button>
        <button className="primary" data-action="save-chrome" disabled={busy || !selection} onClick={link}>{t('Link and open')}<Icon name="arrow"/></button>
      </div>
    </article>
  </dialog>
}

const problems: Record<Exclude<ClaudeAuthState, 'ready'>, string> = {
  missing: 'Claude Code not found',
  'signed-out': 'Sign in to Claude Code in this profile.',
  unsupported: 'Use a Claude subscription login. API keys and setup tokens do not support the official extension.',
  'wrong-directory': 'Claude Code is using another configuration folder. Check the CLI settings before continuing.',
  unknown: 'Cannot confirm the CLI account and organization. Check /status and update Claude Code if needed.'
}

interface Props {
  profile: SessionProfile
  sessions: SessionInfo[]
  activate(id: string): void
  login(id: string): void
  workspace(): void
  updates?: () => void
}

export function BrowserCenter({ profile, sessions, activate, login, workspace, updates }: Props) {
  const t = useText(browserMessages)
  const u = useText(updateMessages)
  const api = window.planaria.claudeBrowser
  const chrome = window.planaria.profiles
  const [status, setStatus] = useState<BrowserIdentity>()
  const [official, setOfficial] = useState(true)
  const [busy, setBusy] = useState<'loading' | 'action' | 'launch' | undefined>('loading')
  const [error, setError] = useState('')
  const request = useRef(0)
  const checkOnReturn = useRef(false)
  const mine = sessions.filter(s => s.profileId === profile.id && !s.endedAt)
  const signing = mine.find(s => s.panel?.assistantLogin === 'claude')
  const live = mine.find(s => s.chromeCheck)
  const refresh = useCallback(async (notice = '') => {
    const n = ++request.current
    checkOnReturn.current = false
    setBusy('loading')
    setError(notice)
    try {
      const info = await api.inspect()
      if (n === request.current) setStatus(info)
    } catch (e) {
      if (n === request.current) { setError(String(e)); setStatus(undefined) }
    } finally { if (n === request.current) setBusy(undefined) }
  }, [api])
  useEffect(() => {
    void refresh()
    return () => { request.current++ }
  }, [refresh, signing?.id, live?.id, live?.chromeCheck])
  useEffect(() => {
    const returned = () => {
      if (!busy && !signing && !live && official && (checkOnReturn.current ||
          (status?.chrome === 'linked' && status.extension.state !== 'installed'))) void refresh()
    }
    window.addEventListener('focus', returned)
    return () => window.removeEventListener('focus', returned)
  }, [busy, signing, live, official, status, refresh])
  const run = async (action: () => Promise<void>, operation?: 'launch') => {
    if (busy) return
    const n = ++request.current
    setBusy(operation === 'launch' ? 'launch' : 'action')
    setError('')
    try { await action() }
    catch (e) {
      if (n === request.current) {
        if (operation) await refresh(String(e))
        else setError(String(e))
      }
    } finally { if (n === request.current) setBusy(undefined) }
  }
  const linked = status?.chrome === 'linked'
  const bound = status?.binding === 'matched'
  const ready = status?.claude.state === 'ready'
  const review = status?.review
  const extension = linked ? status?.extension : undefined
  const installed = extension?.state === 'installed'
  const enabled = !busy && !signing && !live && installed && ready && !!review
  const extensionAction = extension?.state === 'missing' ? 'Install Claude extension'
    : extension?.state === 'outdated' ? 'Update extension' : 'Extension settings'
  const openExtension = () => run(async () => {
    checkOnReturn.current = true
    await chrome.store(extension?.state === 'missing' || extension?.state === 'outdated' ? 'claude' : 'claude-settings')
  })
  const mismatch = status?.binding === 'different'
  const loginAction = () => run(async () => {
    login(signing?.id ?? (await window.planaria.agents.signIn('claude')).id)
  })
  const start = () => run(async () => {
    if (!enabled) return
    const session = await api.launch(review, mismatch)
    if (session) activate(session.id)
  }, 'launch')
  return <div className="browser-center">
    <div className="browser-page">
      <div className="local-head">
        <div><h1>{t('AI & browser')}</h1><bdi>{profile.name}</bdi></div>
        <button data-action="refresh-browser" className="ghost" disabled={!!busy} onClick={() => refresh()}>
          <Icon name="updates"/>{t(busy === 'loading' ? 'Checking…' : 'Check again')}</button>
      </div>
      {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
      <section className="browser-accounts" aria-busy={busy === 'loading'}>
        <div className="browser-row" data-chrome={status?.chrome}>
          <span className="browser-globe"><Icon name="globe" size={21}/></span>
          <div>
            <h2>Google Chrome</h2>
            {profile.directory && <bdi>{[profile.email, profile.directory].filter(Boolean).join(' · ')}</bdi>}
            <p data-tone={linked ? 'good' : status?.chrome === 'unavailable' ? 'warn' : undefined}>
              {t(linked ? 'Profile available' : status?.chrome === 'unavailable' ? 'Chrome profile changed or unavailable. Refresh the link.' :
                profile.directory ? 'Checking…' : 'Use a separate Chrome profile for each set of accounts.')}</p>
          </div>
          <div className="browser-buttons">
            {linked && <button data-action="open-chrome" disabled={!!busy} onClick={() => run(() => chrome.open())}>
              {t('Open Chrome')}<Icon name="external" size={14}/></button>}
            <button className={linked ? 'ghost' : 'primary'} data-action="manage-chrome" disabled={!!busy}
              onClick={() => run(() => chrome.manage())}>
              <Icon name="link"/>{t(profile.directory ? 'Change Chrome profile' : 'Link Chrome')}</button>
          </div>
        </div>
        <div className="browser-row" data-claude={status?.claude.state} data-binding={status?.binding}>
          <ServiceIcon id="claude" size={31}/>
          <div>
            <h2>Claude Code</h2>
            {ready && <bdi>{status.claude.email} · {status.claude.organization}</bdi>}
            {status && <p data-tone={bound ? 'good' : mismatch ? 'warn' : undefined}>
              {t(status.claude.state !== 'ready' ? problems[status.claude.state] : mismatch ?
                'This is a different account or organization. Switch back or explicitly replace the saved match.' :
                bound ? 'Matches this profile’s saved account and organization' : 'Signed in · not confirmed')}</p>}
          </div>
          <div className="browser-buttons">
            {status && (['missing', 'wrong-directory', 'unknown'].includes(status.claude.state)
              ? <button disabled={!updates || !!busy} onClick={updates}><Icon name="updates"/>{u('Update center')}</button>
              : <button data-action="claude-login" className={ready ? 'ghost' : linked ? 'primary' : ''}
                  disabled={!!busy || !!live || (!linked && !signing)} onClick={loginAction}>
                  {t(signing ? 'Show sign-in' : ready ? 'Switch sign-in' : 'Sign in')}<Icon name="terminal" size={15}/></button>)}
          </div>
        </div>
      </section>
      <section className="browser-access">
        <div className="browser-heading">
          <h2>{t('Browser access')}</h2>
          <div className="segmented" role="group" aria-label={t('Browser access')}>
            <button data-action="official-mode" aria-pressed={official} disabled={!!busy} onClick={() => setOfficial(true)}>{t('Official extension')}</button>
            <button data-action="managed-mode" aria-pressed={!official} disabled={!!busy} onClick={() => setOfficial(false)}>{t('Planaria controls')}</button>
          </div>
        </div>
        {official ? <>
          <div className="browser-explain" data-claude-extension={extension?.state}>
            <div role="status">
              <strong data-tone={!extension ? undefined : installed ? 'good' : 'warn'}>
                {extension?.state === 'installed' ? t('Claude in Chrome installed · v{version}', { version: extension.version })
                  : extension?.state === 'outdated' ? t('Claude in Chrome v{version} needs an update.', { version: extension.version })
                  : extension?.state === 'disabled' ? t('Claude in Chrome is disabled or blocked.')
                  : extension?.state === 'missing' ? t('Claude in Chrome is missing from this Chrome profile.')
                  : extension ? t('Could not verify Claude in Chrome.')
                  : t(busy === 'loading' ? 'Checking…' : 'Link Chrome to check the Claude extension.')}
              </strong>
              {extension && <p>{t(installed
                ? 'In the linked Chrome profile, sign in to Claude in Chrome with the Claude Code account and organization shown above.'
                : extension.state === 'outdated' ? 'Update to version 1.0.36 or later to send Chrome tasks.'
                : extension.state === 'missing' ? 'Install it here to send Chrome tasks. Planaria checks again when you return.'
                : 'Check that the official extension is installed and enabled in this profile. Chrome tasks are paused.')}</p>}
            </div>
            {extension && <button className={installed ? 'ghost' : 'primary'} data-action="claude-extension"
              disabled={!!busy} onClick={openExtension}>
              {t(extensionAction)}<Icon name="external" size={14}/></button>}
          </div>
          {live?.chromeCheck ? <div className="browser-buttons">
            <span role="status" data-chrome-check={live.chromeCheck}>{t(chromeChecks[live.chromeCheck])}</span>
            <button className="primary push" onClick={() => activate(live.id)}>{t('Open running session')}<Icon name="arrow"/></button>
          </div> : <>
            <div className="browser-buttons">
              <button data-action="launch-claude-browser" data-replace={mismatch || undefined} className="primary" disabled={!enabled} onClick={start}>
                <Icon name={bound ? 'claude' : 'link'}/>{t(busy === 'launch' ? 'Opening the linked Chrome window…' : bound ? 'Start and check window' :
                  mismatch ? 'Check and replace the saved account' : 'Check and link this account')}</button>
            </div>
            {installed && <small>{t('One request to Claude will open a local check page and may use your plan. The session stops if the window differs or the check times out in ten minutes.')}</small>}
          </>}
          {installed && <>
            <small>{t('The extension connects only to a Claude Code with the same account and organization. A matching window confirms both at startup, and Planaria then saves the match.')}</small>
            <small>{t('Use /status to confirm the organization and /chrome to choose a connected browser. Check the site account before acting.')}</small>
          </>}
        </> : <>
          <strong data-tone={status?.paired ? 'good' : undefined}>{t(status?.paired ? 'Planaria extension paired' : 'Planaria extension not paired')}</strong>
          <p>{t('Authorize one signed-in tab in the account workspace or in a product task. Only that tab is shared. Claude’s official extension stays off for managed tasks.')}</p>
          <div className="browser-buttons">
            <button className="primary" data-action="managed-workspace" onClick={workspace}>{t('Open account workspace')}<Icon name="arrow"/></button>
            <button className="ghost" onClick={() => run(() => chrome.extension())} disabled={!!busy}><Icon name="folder"/>{t('Extension folder')}</button>
          </div>
        </>}
      </section>
    </div>
  </div>
}

import { useEffect, useRef, useState } from 'react'
import type { LinkGroup, LinkItem, LinkKind, LinkState } from '../../main/domain/profile-links'
import { linkMessages } from '../../main/domain/locales/profile-links'
import { useText } from './i18n'
import { ErrorText } from './ErrorText'
import { DialogControls } from './WindowControls'
import { Icon, ProfileGlyph, type IconName } from './Icon'
import './profile-links.css'

const icons: Record<LinkKind, IconName> = {
  window: 'panel', chrome: 'globe', page: 'external', lane: 'globe', agent: 'agent', program: 'code', terminal: 'terminal', external: 'terminal'
}
const names: Partial<Record<LinkKind, string>> = {
  window: 'Main window', chrome: 'Google Chrome', page: 'Page in this window', lane: 'Task browser', terminal: 'Terminal', external: 'External terminal'
}
const states: Record<LinkState, string> = {
  linked: 'Belongs to this profile', checking: 'Checking the account', missing: 'Not linked',
  changed: 'The sign-in or Chrome link changed after it started. Restart it to use the current account.'
}

/** Like linked windows on a trading desk: one colour per profile, and every window and process carries it. */
export function ProfileLinks({ groups, close, open, openChrome }: {
  groups: LinkGroup[]
  close(): void
  open(group: LinkGroup, session?: string): void
  openChrome(): void
}) {
  const t = useText(linkMessages)
  const ref = useRef<HTMLDialogElement>(null)
  const [follow, setFollow] = useState<boolean>()
  const [error, setError] = useState('')
  const change = (enabled?: boolean) => window.planaria.desktop.follow(enabled).then(setFollow, e => setError(String(e)))
  useEffect(() => { void change() }, [])
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const row = (group: LinkGroup, item: LinkItem) => {
    const session = item.session
    const action = session ? () => open(group, session) : item.kind === 'chrome' && item.state === 'linked' && group.current ? openChrome : undefined
    return <li key={item.id} data-link={item.kind} data-state={item.state}>
      <Icon name={icons[item.kind]}/>
      <span><b>{item.name && item.kind !== 'page' && item.kind !== 'lane' ? item.name : t(names[item.kind] ?? 'Terminal')}</b>
        {(item.kind === 'page' || item.kind === 'lane') && item.name && <small>{item.name}</small>}
        {item.since && <small>{new Date(item.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>}</span>
      <small className="link-state">{t(item.kind === 'chrome' && item.state === 'linked' ? 'Linked' : states[item.state])}</small>
      {action && <button className="ghost" data-action="open-link" onClick={action}>{t('Open')}<Icon name="arrow" size={13}/></button>}
    </li>
  }
  return <dialog className="setup profile-links" ref={ref} aria-label={t('Windows & processes')}
    onCancel={e => { e.preventDefault(); close() }}>
    <header><strong>{t('Windows & processes')}</strong>
      <DialogControls name="links">
        <button className="icon" data-window="close" aria-label={t('Close')} onClick={close}><Icon name="close"/></button>
      </DialogControls>
    </header>
    <article>
      <p>{t('Every window and process belongs to one profile. Switch the profile and this window follows. Running processes keep the accounts they started with.')}</p>
      <label className="link-follow">
        <input type="checkbox" data-action="follow-chrome" checked={!!follow} disabled={follow === undefined}
          onChange={e => void change(e.currentTarget.checked)}/>
        <span><b>{t('Chrome follows the profile')}</b>
          <small>{t('When you switch profiles, the linked Chrome window comes to the front behind Planaria. One marked tab stays open in each Chrome.')}</small></span>
      </label>
      {error && <p role="alert"><ErrorText message={error}/></p>}
      {groups.map(group => <section key={group.slot ?? 'local'} data-link-group={group.slot ?? 'local'} data-current={group.current || undefined}>
        <h2>{group.slot === undefined ? <Icon name="laptop" size={20}/> : <ProfileGlyph slot={group.slot} initials={group.initials}/>}
          <bdi>{group.slot === undefined ? t('Local') : group.label}</bdi>
          {group.current ? <small>{t('Current')}</small>
            : <button className="ghost" data-action="switch-link" onClick={() => open(group)}>{t('Switch')}</button>}</h2>
        <ul>{group.items.map(item => row(group, item))}</ul>
        {!group.running && <small>{t('Nothing is running in this profile.')}</small>}
      </section>)}
    </article>
  </dialog>
}

import { Button } from './ui'
import { useCallback, useEffect, useState } from 'react'
import { prepareMessages } from '../../main/domain/locales/prepare'
import { sites, type GrantState, type PrepareView, type SiteId, type SiteRow } from '../../main/domain/prepare'
import type { ResourceId } from '../../main/domain/resources'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { ServiceIcon } from './ServiceIcon'
import { useLanguage, useText } from './i18n'
import './prepare.css'

export const grantTexts: Record<GrantState, string> = {
  browser: 'Used in Chrome only', none: 'Not allowed yet', saved: 'Allowed, not checked now', checked: 'Checked', problem: 'Needs attention'
}
const marks: Record<SiteId, Parameters<typeof ServiceIcon>[0]['id'] | undefined> = {
  google: undefined, gtm: undefined, github: 'github', gcp: 'gcp', ga4: 'ga4', cloudflare: 'cloudflare', claude: 'claude', firebase: 'firebase', posthog: 'posthog'
}

/** Everything this profile's Chrome and tools need, before any work starts. */
export function Prepare({ allow }: { allow(id: ResourceId): void }) {
  const t = useText(prepareMessages)
  const language = useLanguage()
  const api = window.planaria.prepare
  const [view, setView] = useState<PrepareView>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const read = useCallback(() => { void api.view().then(setView, e => setError(String(e))) }, [api])
  useEffect(() => {
    read()
    window.addEventListener('focus', read)
    const stop = window.planaria.infrastructure.subscribe(read)
    return () => { window.removeEventListener('focus', read); stop() }
  }, [read])
  const run = (work: () => Promise<PrepareView>) => {
    if (busy) return
    setBusy(true)
    setError('')
    void work().then(setView, e => { setError(String(e)); read() }).finally(() => setBusy(false))
  }
  if (!view) return null
  const off = busy || !view.linked
  const line = (row: SiteRow) => {
    const site = sites[row.id], icon = marks[row.id]
    const grant = 'grant' in site ? site.grant : undefined
    return <li key={row.id} data-site={row.id} data-web={row.web} data-grant={row.grant} data-ready={row.ready}>
      {icon ? <ServiceIcon id={icon} size={26}/> : <span className="prepare-letter" aria-hidden="true">{row.id === 'gtm' ? 'T' : 'G'}</span>}
      <strong>{site.name}</strong>
      <div><small>{t('Chrome')}</small><span data-tone={row.web === 'confirmed' ? 'good' : row.web === 'opened' ? 'warn' : undefined}>
        {row.web === 'confirmed' ? t('You confirmed · {date}', { date: new Date(row.at!).toLocaleDateString(language) })
          : t(row.web === 'opened' ? 'Waiting for you' : 'Not confirmed')}</span></div>
      <div><small>{t('Tools')}</small><span title={row.account} data-tone={row.grant === 'checked' ? 'good' : row.grant === 'problem' ? 'warn' : undefined}>{t(grantTexts[row.grant])}</span></div>
      <div className="browser-buttons">
        <Button data-do="open" variant="ghost" disabled={off} onClick={() => run(() => api.open(row.id))}>{t('Open')}<Icon name="external" size={13}/></Button>
        {row.web === 'confirmed'
          ? <Button data-do="undo" variant="ghost" disabled={off} onClick={() => run(() => api.confirm(row.id, false))}>{t('Not signed in')}</Button>
          : <Button data-do="confirm" variant={row.web === 'opened' ? 'primary' : undefined} disabled={off} onClick={() => run(() => api.confirm(row.id, true))}>{t('I am signed in')}</Button>}
        {grant && <Button data-do="allow" disabled={off} onClick={() => allow(grant)}>{t(row.grant === 'none' ? 'Allow' : 'Details')}</Button>}
        <Button data-do="skip" variant="ghost" disabled={busy} onClick={() => run(() => api.need(row.id, false))}>{t('Skip')}</Button>
      </div>
    </li>
  }
  const extra = view.rows.filter(row => !row.needed)
  return <section className="browser-access prepare" data-ready={view.ready} data-needed={view.needed}>
    <div className="browser-heading">
      <h2>{t('Get this profile ready')} <span role="status" data-tone={view.ready === view.needed ? 'good' : undefined}>{t('{ready} of {needed} ready', { ready: view.ready, needed: view.needed })}</span></h2>
      <div className="browser-buttons">
        <Button variant="ghost" data-action="prepare-check" disabled={off || !view.rows.some(row => row.account)} onClick={() => run(() => api.check())}><Icon name="updates"/>{t('Check permissions')}</Button>
        <Button variant="primary" data-action="prepare-open" disabled={off || !view.rows.some(row => row.needed && row.web !== 'confirmed')} onClick={() => run(() => api.openRest())}>
          {t('Open all that are left')}<Icon name="external" size={14}/></Button>
      </div>
    </div>
    <p>{t('Sign in to every site in the linked Chrome first, then allow each tool once. After that the AI can start work without stopping for a sign-in.')}</p>
    {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
    <ul>{view.rows.filter(row => row.needed).map(line)}</ul>
    {!!extra.length && <div className="prepare-extra"><small>{t('Optional')}</small>
      {extra.map(row => <Button key={row.id} data-add={row.id} variant="ghost" disabled={busy} aria-label={t('Add') + ' ' + sites[row.id].name}
        onClick={() => run(() => api.need(row.id, true))}><Icon name="add" size={13}/>{sites[row.id].name}</Button>)}</div>}
    <small>{t('Planaria cannot see whether a site is signed in, so you confirm it. Check the account in the top corner of the page first. Another linked Chrome starts this list again.')}</small>
  </section>
}

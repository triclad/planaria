import { Button, Dialog } from './ui'
import { useEffect, useState } from 'react'
import { openingKind, openingMail, openings, type OpeningState, type OpeningsView } from '../../main/domain/openings'
import { openingMessages } from '../../main/domain/locales/openings'
import { toolsMessages } from '../../main/domain/locales/tools'
import { providers, resourceIds, type ResourceId } from '../../main/domain/resources'
import { AccountBrowser, useProfile } from './AccountBrowser'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { ServiceIcon } from './ServiceIcon'
import { DialogControls } from './WindowControls'
import { useText } from './i18n'
import './openings.css'

const groups = [...new Set(resourceIds.map(id => providers[id].group))]
export const openingStates: Record<OpeningState, string> = {
  none: 'Not linked yet', opened: 'Signup opened', review: 'In review', linked: 'Linked', verified: 'Verified'
}

interface Props {
  name: string
  initial?: ResourceId
  close(): void
  /** The guided plan that also signs in and checks: GitHub, Google and Cloudflare. */
  assist(id: ResourceId): void
  /** Google's own check for Firebase and Analytics. */
  connect(id: ResourceId): void
  /** Key, MCP or tab access of a linked account. */
  access(id: ResourceId): void
}

/** What to do next for one service. Every step that commits the owner to something happens on the provider's page. */
export function OpeningSteps({ id, view, busy, run, choose, assist, connect, access }: {
  id: ResourceId; view: OpeningsView; busy: boolean
  run(work: () => Promise<OpeningsView | void>): void
  choose(id: ResourceId): void
} & Pick<Props, 'assist' | 'connect' | 'access'>) {
  const t = useText(openingMessages)
  const [account, setAccount] = useState('')
  const api = window.planaria.openings
  const spec = openings[id]
  const kind = openingKind(id)
  const row = view.rows.find(item => item.id === id)!
  const google = view.rows.find(item => item.id === 'gcp')!
  const connected = row.state === 'linked' || row.state === 'verified'
  if (connected) return <div className="opening-next">
    <p><Icon name={row.state === 'verified' ? 'check' : 'user'}/>{t('This profile already has an account: {account}', { account: row.account ?? '' })}</p>
    <Button variant="primary" data-do="access" onClick={() => kind === 'manual' ? access(id) : connect(id)}>{t(kind === 'manual' ? 'Set up access' : 'Connect and check')}<Icon name="arrow" size={14}/></Button>
  </div>
  const signup = <div className="opening-actions">
    {spec.pages.map((page, index) => <Button key={page.url} variant={row.state === 'none' ? 'primary' : undefined} data-do="open" disabled={busy || !view.linked}
      onClick={() => run(() => api.open(id, index))}>
      {page.label ? t('Open signup page · {region}', { region: t(page.label) }) : t(row.state === 'none' ? 'Open signup page' : 'Open signup page again')}
      <Icon name="external" size={14}/></Button>)}
    {row.state !== 'none' && view.email && openingMail(id) && <Button data-do="mail" disabled={busy} onClick={() => run(() => api.mail(id))}>
      <Icon name="search" size={14}/>{t('Find verification email')}</Button>}
    {row.state === 'opened' && spec.review && <Button data-do="review" disabled={busy} onClick={() => run(() => api.review(id))}>{t('Applied, waiting for review')}</Button>}
    {row.state !== 'none' && <Button variant="ghost" data-do="reset" disabled={busy} onClick={() => run(() => api.reset(id))}>{t('Start over')}</Button>}
  </div>
  return <>
    <section><h3>{t('Cost')}</h3><p data-paid={spec.paid}>{t(spec.cost)}</p></section>
    <section><h3>{t('Have ready')}</h3><ul>{spec.prepare.map(line => <li key={line}>{t(line)}</li>)}</ul></section>
    {id === 'gcp' && view.email && <p className="opening-hint">{t('The linked Chrome already uses a Google account. Sign in with it unless you want a separate one.')}</p>}
    {kind === 'assisted' ? <div className="opening-next">
      <p>{t('Planaria opens signup, then signs in with the provider’s own tool and checks the account. Your AI plan may be used once.')}</p>
      <Button variant="primary" data-do="assist" onClick={() => assist(id)}><Icon name="agent"/>{t('Register and verify')}</Button>
    </div> : kind === 'google' && !google.account ? <div className="opening-next">
      <p>{t('Connect Google Cloud first. This service uses the same Google account.')}</p>
      <Button variant="primary" data-do="google" onClick={() => choose('gcp')}>{t('Go to Google Cloud')}<Icon name="arrow" size={14}/></Button>
    </div> : <div className="opening-next">
      <p>{t('You sign up, confirm and pay on the provider’s page. Planaria does not fill in forms or accept terms. The page has the current price.')}</p>
      {signup}
      {row.state === 'review' && <p role="status">{t('The provider is reviewing your application. Come back when it is approved.')}</p>}
      {row.state !== 'none' && view.email && openingMail(id) &&
        <small>{t('No email? Clear the search in Gmail and look in Spam. Planaria does not read your mailbox.')}</small>}
    </div>}
    {kind === 'google' && google.account && row.state !== 'none' && <div className="opening-next">
      <p>{t('When it is set up, connect it. Planaria then checks it with Google’s own tool.')}</p>
      <Button data-do="connect" onClick={() => connect(id)}>{t('Connect and check')}<Icon name="arrow" size={14}/></Button>
    </div>}
    {kind === 'manual' && row.state !== 'none' && <form className="opening-next" onSubmit={event => {
      event.preventDefault()
      run(() => api.finish(id, account))
    }}>
      <h3>{t('Signed up? Link it to this profile')}</h3>
      <div className="opening-link">
        <input name="account" aria-label={t('Public username or email')} placeholder={t('Public username or email')} maxLength={254}
          autoComplete="off" spellCheck={false} value={account} onChange={e => setAccount(e.target.value)}/>
        <Button type="submit" data-do="finish" disabled={busy || !account.trim() || /\s/.test(account.trim())}>{t('Link account')}</Button>
      </div>
      <small>{t('Planaria cannot check this service by itself, so it stays unverified. Never enter a password or a key here.')}</small>
    </form>}
  </>
}

/** One place to open an account at any service of the catalogue. */
export function Openings({ name, initial, close, assist, connect, access }: Props) {
  const t = useText(openingMessages)
  const tool = useText(toolsMessages)
  const [id, choose] = useState<ResourceId>(initial ?? 'github')
  const [view, setView] = useState<OpeningsView>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const profile = useProfile()
  useEffect(() => { if (initial) choose(initial) }, [initial])
  useEffect(() => {
    // An account may be linked elsewhere while the owner is on the provider's page.
    const read = () => { void window.planaria.openings.view().then(setView, e => setError(String(e))) }
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [])
  const run = (work: () => Promise<OpeningsView | void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    void work().then(next => { if (next) setView(next) }, e => setError(String(e))).finally(() => setBusy(false))
  }
  const pick = (next: ResourceId) => { choose(next); setError('') }
  const state = (key: ResourceId) => view?.rows.find(row => row.id === key)?.state ?? 'none'
  return <Dialog className="setup openings" aria-label={t('Open new accounts')} onDismiss={close}>
    <header><strong><Icon name="user"/>{t('Open new accounts')}</strong><bdi>{name}</bdi>
      <DialogControls name="openings" closeLabel={t('Close')}/>
    </header>
    <div className="openings-body">
      <nav aria-label={t('All services')}>{groups.map(group => <section key={group}><h2>{tool(group)}</h2>
        {resourceIds.filter(key => providers[key].group === group).map(key => <Button key={key} data-opening={key} data-state={state(key)}
          aria-pressed={key === id} onClick={() => pick(key)}>
          <ServiceIcon id={key} size={24}/><span>{providers[key].name}<small>{t(openingStates[state(key)])}</small></span>
        </Button>)}
      </section>)}</nav>
      <article>
        <div className="opening-title"><ServiceIcon id={id} size={34}/><h1>{providers[id].name}</h1>
          <span data-state={state(id)} role="status">{t(openingStates[state(id)])}</span></div>
        {view && <OpeningSteps key={id} id={id} view={view} busy={busy} run={run} choose={pick} assist={assist} connect={connect} access={access}/>}
        {error && <p role="alert" className="error"><ErrorText message={error}/></p>}
        {view && <AccountBrowser profile={profile}/>}
      </article>
    </div>
  </Dialog>
}

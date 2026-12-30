import { Button } from './ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLanguage, useText } from './i18n'
import { ownDomainMessages } from '../../main/domain/locales/own-domain'
import { connectSteps, connectTitles, domainHelps, domainStarted, isOpen, keyRows, money, type DomainHelp, type DomainLink, type DomainView, type OfferState } from '../../main/domain/own-domain'
import { AccountBrowser, useProfile } from './AccountBrowser'
import { linkChromeFirst } from '../../main/domain/account-browser'
import { Icon } from './Icon'
import './own-domain.css'

const says: Record<OfferState, string> = {
  free: 'Free', mine: 'Already yours', taken: 'Taken', premium: 'Premium price, not sold here', dashboard: 'Only on Cloudflare’s own page',
  unsupported: 'Cloudflare does not sell this ending', frozen: 'This ending takes no new names now'
}
const openLabels: Record<DomainLink, string> = {
  token: 'Open the key page', tokens: 'Open your keys', payment: 'Open payment methods', contact: 'Open contact details', agreement: 'Read the agreement', manage: 'Open your domains on Cloudflare'
}
const errorMessage = (error: unknown) => String(error).replace(/^.*Error: /, '')

/** The owner's own address for a site that is live: search, look at the price, buy, connect. */
export function OwnDomain({ product, workspace }: { product: string; workspace: string }) {
  const t = useText(ownDomainMessages)
  const lang = useLanguage()
  const api = window.planaria.domains
  const [view, setView] = useState<DomainView>()
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [key, setKey] = useState('')
  const [renew, setRenew] = useState<boolean>()
  const [agreed, setAgreed] = useState(false)
  const profile = useProfile()
  const scope = { product, ...(workspace ? { workspace } : {}) }

  const asked = useRef(0)
  const refresh = useCallback(async () => {
    const turn = ++asked.current
    try {
      const next = await api.view({ product, ...(workspace ? { workspace } : {}) })
      if (turn === asked.current) setView(next)
    } catch (e) { if (turn === asked.current) setError(errorMessage(e)) }
  }, [product, workspace])
  useEffect(() => { setView(undefined); setError(''); void refresh() }, [refresh])
  useEffect(() => api.subscribe(() => void refresh()), [refresh])
  // Each quote is a new decision: the choice about renewal and the agreement are asked again.
  useEffect(() => { setRenew(undefined); setAgreed(false) }, [view?.quote?.id])
  const note = useRef<HTMLDivElement>(null)
  const said = view?.busy ? undefined : view?.stop?.code
  useEffect(() => { if (said) note.current?.scrollIntoView({ block: 'nearest' }) }, [said, view?.quote?.id])
  const act = async (task: () => Promise<unknown>) => {
    setError('')
    try { await task() } catch (e) { setError(errorMessage(e)) }
    await refresh()
  }

  if (!view?.site) return error ? <div role="alert" className="error">{t(error)}</div> : null
  const { quote, purchase, connection, stop, busy } = view
  const help: DomainHelp | undefined = stop && domainHelps[stop.code]
  const works = connection?.state === 'works'
  const open = isOpen(purchase)
  const link = (id: DomainLink) => <Button key={id} data-link={id} onClick={() => act(() => api.link(scope, id))}><Icon name="external"/>{t(openLabels[id])}</Button>
  const askKey = !works && (!view.key || stop?.code === 'key')

  const started = domainStarted(view)
  const plan = (value: 'wanted' | 'skipped') => act(() => api.plan(scope, value))
  const title = <h2>{t('Your own domain')}{!started && <span className="optional" data-optional>{t('Optional')}</span>}</h2>
  if (!started && view.plan !== 'wanted') return <section className="own-domain" data-domain-plan={view.plan ?? 'open'}>
    {title}
    {error && <div role="alert" className="error">{t(error)}</div>}
    <p>{t(view.plan ? 'Skipped. Your site keeps its free address.' : 'Your site is already online at its free address, and nothing more is needed. A name such as paperkite.app is a paid extra from Cloudflare.')}</p>
    <div className="actions">
      <Button data-action="domain-want" onClick={() => plan('wanted')}>{t(view.plan ? 'Set up a domain after all' : 'Set up my own domain')}</Button>
      {!view.plan && <Button variant="ghost" data-action="domain-skip" onClick={() => plan('skipped')}>{t('Skip this step')}</Button>}
    </div>
  </section>

  return <section className="own-domain" data-domain-plan={started ? 'started' : 'wanted'} aria-busy={!!busy}>
    <header>{title}{!started && <Button variant="ghost" data-action="domain-skip" disabled={!!busy} onClick={() => plan('skipped')}>{t('Skip this step')}</Button>}</header>
    {error && error !== linkChromeFirst && <div role="alert" className="error">{t(error)}</div>}

    {works && <div className="publish-card good" data-domain="works" role="status">
      <h2>{t('Your site is at {domain}', { domain: connection.domain })}</h2>
      <p className="path">https://{connection.domain}</p>
      <small>{t('The old address keeps working too: {url}', { url: view.site.url })}</small>
      {connection.changed && <small>{t('Cloudflare serves {count} files slightly changed there, for example to hide email addresses from robots.', { count: connection.changed })}</small>}
      {!view.key && <small>{t('Planaria has forgotten the Cloudflare key. Delete it at Cloudflare too.')}</small>}
      <div className="actions">{!view.key && link('tokens')}{link('manage')}</div>
    </div>}

    {!works && !busy && !open && !connection && <p>{t('Buy a name such as paperkite.app, and Planaria shows your site there. The free address keeps working. You can stop at any time before you buy.')}</p>}

    {!works && !profile?.directory && <AccountBrowser profile={profile}/>}

    {askKey && (!profile || profile.directory) && profile !== null && <div className="publish-card you" data-domain="key">
      <small>{t('Your turn')}</small>
      <h2>{t('Let Planaria look up and order domains at Cloudflare')}</h2>
      <ol>
        <li>{t('Set a default payment method. Cloudflare charges it when you buy.')} {link('payment')}</li>
        <li>{t('Fill in your contact details and accept the Domain Registration Agreement. Every domain needs an owner; Cloudflare hides the details from the public where the ending allows it.')} {link('contact')}</li>
        <li>{t('Make a key with exactly these four rows, and let it expire after 7 days. Some rows are filled in already; add the others with Add policy.')} {link('token')}
          <table><thead><tr><th>{t('Where')}</th><th>{t('Permission')}</th><th>{t('Level')}</th><th>{t('Why')}</th></tr></thead>
            <tbody>{keyRows.map(row => <tr key={row.id}><td>{row.scope}</td><td>{row.name}</td><td>{row.level}</td><td>{t(row.why)}</td></tr>)}</tbody></table></li>
        <li>{t('Paste the key here. It stays in this computer’s keychain, no AI sees it, and Planaria forgets it when your domain works.')}</li>
      </ol>
      <div className="actions">
        <input type="password" name="domainKey" autoComplete="off" aria-label={t('Cloudflare key')} placeholder="cfat_…" value={key} disabled={!!busy} onChange={e => setKey(e.target.value)}/>
        <Button variant="primary" data-action="domain-key" disabled={!key.trim() || !!busy} onClick={() => act(async () => { await api.key(scope, key); setKey('') })}>{t('Save key')}</Button>
      </div>
    </div>}

    {busy && <div className="actions publish-main"><small role="status">{t(busy === 'buy' ? 'Ordering… Do not buy this name anywhere else.' : busy === 'search' ? 'Asking the registries…' : 'Checking…')}</small>
      <Button data-action="domain-stop" onClick={() => act(() => api.stop(scope))}><Icon name="stop"/>{t('Stop waiting')}</Button></div>}

    {view.key && !open && !works && <form className="publish-address" onSubmit={e => { e.preventDefault(); void act(() => api.search(scope, text)) }}>
      <input name="domain" value={text} maxLength={253} spellCheck={false} disabled={!!busy} aria-label={t('Name or domain')} placeholder="paper-kite" onChange={e => setText(e.target.value)}/>
      <Button type="submit" data-action="domain-search" disabled={!text.trim() || !!busy}><Icon name="search"/>{t('Search')}</Button>
      <Button variant="ghost" disabled={!!busy} onClick={() => act(() => api.key(scope, null))}>{t('Forget the key')}</Button>
    </form>}

    {view.offers && !open && !works && <ul className="domain-offers">{view.offers.map(o => <li key={o.domain} data-offer={o.domain} data-state={o.state}>
      <b>{o.domain}</b>
      <span>{o.price ? t('{first} {currency} the first year, then {renewal} {currency} a year', { first: o.price.first, renewal: o.price.renewal, currency: o.price.currency }) : t(says[o.state])}</span>
      {o.state === 'free' && <Button disabled={!!busy} onClick={() => act(() => api.choose(scope, o.domain))}>{t('See the full price')}</Button>}
      {o.state === 'mine' && <Button disabled={!!busy} onClick={() => act(() => api.use(scope, o.domain))}>{t('Connect')}</Button>}
      {o.state === 'dashboard' && link('manage')}
    </li>)}</ul>}

    {/* Next to the price it speaks about: above a long list it would be out of sight. */}
    {stop && help && <div className={'publish-card ' + (help.kind === 'problem' ? 'bad' : 'you')} data-domain-stop={stop.code} role="status" ref={note}>
      <h2>{t(help.title, stop.params)}</h2>
      <ol>{help.steps.map(step => <li key={step}>{t(step, stop.params)}</li>)}</ol>
      <div className="actions">
        {help.again && <Button variant="primary" data-action="domain-check" disabled={!!busy || !view.key} onClick={() => act(() => api.check(scope))}>{t('Check again')}</Button>}
        {help.open?.map(link)}
      </div>
    </div>}

    {quote && !open && !busy && <form className="publish-card domain-quote" data-quote={quote.domain} onSubmit={e => { e.preventDefault(); if (renew !== undefined) void act(() => api.buy(scope, { quote: quote.id, renew, agreed })) }}>
      <h2>{t('Buy {domain}', { domain: quote.domain })}</h2>
      <dl>
        <dt>{t('Term')}</dt><dd>{t('{years} year(s)', { years: quote.price.years })}</dd>
        <dt>{t('Charged now')}</dt><dd><strong data-total={money(quote.price)}>{money(quote.price)}</strong></dd>
        <dt>{t('Each later year')}</dt><dd>{quote.price.renewal} {quote.price.currency}</dd>
        <dt>{t('Paid by')}</dt><dd>{t('the default payment method of the Cloudflare account {name}', { name: view.site.account })}</dd>
        <dt>{t('Refund')}</dt><dd>{t('None. A registered domain cannot be returned.')}</dd>
      </dl>
      <small>{t('Price read from Cloudflare at {time}. Tax may be added. Planaria reads it again before ordering and stops if it changed.', { time: new Date(quote.at).toLocaleTimeString(lang) })}</small>
      <fieldset><legend>{t('When the term ends')}</legend>
        <label><input type="radio" name="renew" value="off" checked={renew === false} onChange={() => setRenew(false)}/>{t('Let it end. Cloudflare charges nothing more, and you lose the name unless you renew it yourself.')}</label>
        <label><input type="radio" name="renew" value="on" checked={renew === true} onChange={() => setRenew(true)}/>{t('Renew by itself. Cloudflare charges the price of that time about 30 days before the end, every year until you turn it off.')}</label>
      </fieldset>
      <label className="publish-check"><input type="checkbox" name="agreed" checked={agreed} onChange={e => setAgreed(e.target.checked)}/>{t('I have read Cloudflare’s Domain Registration Agreement and accept it.')}</label>
      <div className="actions">
        <Button type="submit" variant="primary" data-action="domain-buy" disabled={renew === undefined || !agreed}>{t('Buy for {total}', { total: money(quote.price) })}</Button>
        {link('agreement')}
      </div>
    </form>}

    {purchase?.state === 'bought' && <p data-domain="bought" role="status">{t('{domain} is yours until {date}. Price you confirmed: {total}.', { domain: purchase.domain, date: purchase.expires ? new Date(purchase.expires).toLocaleDateString(lang) : '…', total: money(purchase.price) })} {
      purchase.renews !== undefined && t(purchase.renews ? 'It renews by itself.' : 'It does not renew by itself.')} {t('Cloudflare may email you to confirm your address. Do that soon, or the domain can be paused.')}</p>}

    {connection && !works && <ol className="publish-steps">{connectSteps.map(id => {
      const done = connection.done.includes(id)
      const now = !done && !!busy && connectSteps.find(s => !connection.done.includes(s)) === id
      return <li key={id} data-connect={id} className={done ? 'done' : now ? 'running' : 'waiting'}><span className="publish-mark" aria-label={t(done ? 'Done' : now ? 'Checking…' : 'Waiting')}>{done ? '✓' : now ? '…' : ''}</span>
        <span><b>{t(connectTitles[id])}</b></span></li>
    })}</ol>}
  </section>
}

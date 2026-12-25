import { DialogControls } from './WindowControls'
import { useEffect, useRef, useState } from 'react'
import { useLanguage, useText } from './i18n'
import { directionsMessages } from '../../main/domain/locales/directions'
import { blankDirection, lastStudySettings, type Direction, type DirectionDraft, type DirectionReport } from '../../main/domain/directions'
import { platforms, type Platform } from '../../main/domain/journey'
import { isSample, marketSources, type MarketDataset } from '../../main/domain/market'
import type { SessionProfile } from '../../main/domain/model'
import { Icon } from './Icon'
import './directions.css'

interface Props {
  profile: SessionProfile | null
  initial?: string
  close(): void
  openIdea(id: string): void
  /** Only in a named profile, which has Profile setup. */
  openSetup?(): void
}
const platformLabels: Record<Platform, string> = { web: 'Web', android: 'Android', ios: 'iOS (planned)' }
const errorMessage = (error: unknown) => String(error).replace(/^.*Error: /, '')

export function DatasetBadge({ dataset }: { dataset: Pick<MarketDataset, 'source'> }) {
  const t = useText(directionsMessages)
  return <span className={'direction-badge ' + (isSample(dataset) ? 'sample' : 'data')}>{t(marketSources[dataset.source])}</span>
}

export function ReportView({ report, markdown }: { report: DirectionReport; markdown: string }) {
  const t = useText(directionsMessages)
  return <section className="direction-report">
    {report.sample && <div role="note" className="direction-sample">{t('SAMPLE DATA: some scores use fictional rows. They are not market data.')}</div>}
    <pre>{markdown}</pre>
  </section>
}

export function Directions({ profile, initial, close, openIdea, openSetup }: Props) {
  const t = useText(directionsMessages)
  const lang = useLanguage()
  const api = window.planaria.directions
  const dialog = useRef<HTMLDialogElement>(null)
  const article = useRef<HTMLElement>(null)
  const [rows, setRows] = useState<Direction[]>([])
  const [selected, setSelected] = useState<Direction>()
  const [draft, setDraft] = useState<DirectionDraft>(blankDirection)
  const [candidate, setCandidate] = useState({ title: '', note: '' })
  const [report, setReport] = useState<{ report: DirectionReport; markdown: string }>()
  const [chosenIdea, setChosenIdea] = useState<string>()
  const [servers, setServers] = useState<{ name: string; capped: boolean }[]>([])
  const [study, setStudy] = useState({ server: '', agent: 'claude', cap: 2, estimates: false, uncapped: false })
  const [key, setKey] = useState({ value: '', saved: false })
  const [signIn, setSignIn] = useState<'signed-in' | 'expired' | 'signed-out'>()
  // A sign-in waits in the browser for up to 5 minutes. The panel stays usable meanwhile; only research waits for it.
  const [signingIn, setSigningIn] = useState('')
  const refreshServer = async (name: string) => {
    setKey({ value: '', saved: await api.hasKey(name) })
    setSignIn(await api.signInStatus(name))
  }
  const current = servers.find(s => s.name === study.server)
  const [spending, setSpending] = useState<Record<string, Awaited<ReturnType<typeof api.spend>>>>({})
  // Start from the settings of this direction's last research, so a cap the owner lowered stays lowered.
  function recall(row: Direction | undefined, found = servers) {
    const last = lastStudySettings(row)
    if (!last) return
    const server = found.find(s => s.name === last.server)
    setStudy(s => ({ ...s, cap: last.capUsd, estimates: last.estimates, agent: last.agent,
      ...(server ? { server: server.name, uncapped: false } : {}) }))
  }
  const refusalText = (refusals: { reason: string; count: number }[] = []) => refusals.map(r => t(r.reason) + ' ×' + r.count).join(' ')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  function show(row?: Direction) {
    setSelected(row)
    setDraft(row ? row.draft : blankDirection)
    setReport(undefined); setChosenIdea(undefined); setSpending({})
    if (row) setRows(list => [row, ...list.filter(r => r.id !== row.id)])
    recall(row)
  }
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try { await task() } catch (e) {
      setError(errorMessage(e)); article.current?.scrollTo(0, 0)
      // A refused or expired sign-in is found while starting research: show it on the server's row at once.
      if (study.server) await refreshServer(study.server).catch(() => undefined)
    } finally { setBusy(false) }
  }
  async function signInTo(name: string) {
    setSigningIn(name); setError(''); setMessage('Finish signing in in the browser window that opened. Planaria waits up to 5 minutes.')
    try { setSignIn(await api.signIn(name)); setMessage('Signed in.') }
    catch (e) { setMessage(''); setError(errorMessage(e)); await refreshServer(name).catch(() => undefined) }
    finally { setSigningIn('') }
  }
  // Closing the panel while a sign-in waits cancels it, so nothing is left listening for the browser.
  const dirty = JSON.stringify(draft) !== JSON.stringify(selected?.draft ?? blankDirection) || !!(candidate.title.trim() || candidate.note.trim())
  const locked = busy || dirty
  function closePanel() {
    if (dirty) { setError('Save the direction or discard your edits before closing.'); article.current?.scrollTo(0, 0); return }
    if (signingIn) void api.cancelSignIn(signingIn)
    close()
  }
  const ref = () => selected && { id: selected.id, revision: selected.revision }
  const update = (row: Direction) => { setSelected(row); setRows(list => [row, ...list.filter(r => r.id !== row.id)]) }

  useEffect(() => {
    dialog.current?.showModal()
    void run(async () => {
      const list = await api.list()
      setRows(list)
      const found = await api.servers()
      setServers(found)
      const pick = found.find(s => s.name === 'aisa') ?? found.find(s => s.capped) ?? found[0]
      setStudy(s => ({ ...s, server: pick?.name ?? '' }))
      if (pick) await refreshServer(pick.name)
      const first = list.find(r => r.id === initial)
      if (first) { setSelected(first); setDraft(first.draft); recall(first, found) }
    })
  }, [])

  const addAisa = openSetup && !servers.some(s => s.name === 'aisa') && <button type="button" data-action="add-aisa" disabled={busy} onClick={() => run(async () => {
    const found = await api.addPreset('aisa')
    setServers(found)
    setStudy(s => ({ ...s, server: 'aisa', agent: 'claude' }))
    await refreshServer('aisa')
    setMessage('AIsa added to this profile.')
  })}><Icon name="add"/>{t('Add AIsa')}</button>
  const togglePlatform = (p: Platform, on: boolean) =>
    setDraft(d => ({ ...d, platforms: on ? platforms.filter(x => x === p || d.platforms.includes(x)) : d.platforms.filter(x => x !== p) }))
  const date = (at: number) => new Date(at).toLocaleDateString(lang)

  return <dialog ref={dialog} aria-label={t('Directions')} className="setup directions" onCancel={e => { e.preventDefault(); if (!busy) closePanel() }}>
    <header><Icon name="search" size={16}/><strong>{t('Directions')}</strong><span className="path">{profile?.name ?? t('Local')}</span>
      <DialogControls name="directions"><button data-window="close" aria-label={t('Close directions')} className="icon" disabled={busy} onClick={closePanel}><Icon name="close"/></button></DialogControls>
    </header>
    <div className="setup-body">
      <nav>
        <button aria-pressed={!selected} disabled={locked} onClick={() => show()}><Icon name="add"/>{t('New direction')}</button>
        {rows.length > 0 && <h2>{t('Saved directions')}</h2>}
        {rows.map(row => <button key={row.id} aria-pressed={row.id === selected?.id} disabled={locked} onClick={() => show(row)}>
          <span className="path">{row.draft.title}</span></button>)}
      </nav>
      <article ref={article} aria-busy={busy}>
        <div className="actions"><h1>{selected ? selected.draft.title : t('New direction')}</h1></div>
        {error && <div role="alert" className="error">{t(error)}</div>}
        {message && <small role="status">{t(message)}</small>}
        <p className="direction-policy">{t('Research each candidate with an MCP server from this profile, such as AIsa. You set a spending cap and approve before anything runs. The agent reaches the server only through Planaria, which gets a price quote for every paid call and refuses any call that would pass the cap. Revenue appears only when a tool returns it. An AppMagic export is optional: import one if you have it, and its rows stay on this computer.')}</p>
        <form className="direction-form" onSubmit={e => { e.preventDefault(); void run(async () => {
          const saved = await api.save(draft, ref())
          update(saved); setDraft(saved.draft); setMessage('Direction saved.')
        }) }}>
          <label>{t('Direction')}<input required maxLength={120} value={draft.title} placeholder={t('For example: tools for reptile keepers')}
            onChange={e => setDraft({ ...draft, title: e.target.value })}/></label>
          <label>{t('What you know so far')}<textarea maxLength={2000} value={draft.brief} placeholder={t('Who it is for, what they struggle with, what you have seen. No credentials.')}
            onChange={e => setDraft({ ...draft, brief: e.target.value })}/></label>
          <div className="direction-row">
            <fieldset><legend>{t('Platforms')}</legend>{platforms.map(p => <label key={p}>
              <input type="checkbox" checked={draft.platforms.includes(p)} onChange={e => togglePlatform(p, e.target.checked)}/>{t(platformLabels[p])}</label>)}
            </fieldset>
            <label>{t('Markets')}<input maxLength={200} value={draft.markets} placeholder={t('For example: US, UK')}
              onChange={e => setDraft({ ...draft, markets: e.target.value })}/></label>
            <label>{t('Paid-test budget per candidate (USD)')}<input type="number" min={0} max={1000000} value={draft.budget ?? ''}
              onChange={e => setDraft({ ...draft, budget: e.target.value === '' ? undefined : Number(e.target.value) })}/></label>
          </div>
          <div className="direction-row"><button type="submit" disabled={busy || !draft.platforms.length}>{t('Save direction')}</button>
            {dirty && <button type="button" className="ghost" data-action="discard" disabled={busy} onClick={() => { setDraft(selected?.draft ?? blankDirection); setCandidate({ title: '', note: '' }); setError('') }}>{t('Discard edits')}</button>}
            {!draft.platforms.length && <small role="status">{t('Choose at least one platform.')}</small>}</div>
        </form>

        {selected && <>
          <h2>{t('Candidates')} · {selected.candidates.length}</h2>
          <form className="direction-row" onSubmit={e => { e.preventDefault(); void run(async () => {
            update(await api.addCandidate(ref()!, candidate)); setCandidate({ title: '', note: '' })
          }) }}>
            <input required maxLength={120} aria-label={t('Candidate title')} placeholder={t('Candidate title')} value={candidate.title}
              onChange={e => setCandidate({ ...candidate, title: e.target.value })}/>
            <input maxLength={1000} aria-label={t('First version in one line')} placeholder={t('First version in one line')} value={candidate.note}
              onChange={e => setCandidate({ ...candidate, note: e.target.value })}/>
            <button type="submit" disabled={busy}><Icon name="add"/>{t('Add candidate')}</button>
          </form>
          <div className="direction-row direction-study">
            {servers.length ? <>
              <label>{t('MCP server')}<select value={study.server} onChange={e => {
                const name = e.target.value
                const capped = servers.find(s => s.name === name)?.capped
                setStudy({ ...study, server: name, uncapped: false, agent: capped ? 'claude' : study.agent })
                void refreshServer(name)
              }}>
                {servers.map(s => <option key={s.name} value={s.name}>{s.name}{s.capped ? '' : ' · ' + t('no guaranteed cap')}</option>)}</select></label>
              {addAisa}
              <label>{t('Agent')}<select value={study.agent} onChange={e => setStudy({ ...study, agent: e.target.value })}>
                <option value="claude">Claude Code</option>{!current?.capped && <option value="codex">Codex</option>}</select></label>
              <label>{t('Spending cap per research (USD)')}<input type="number" min={0.01} max={50} step={0.5} value={study.cap}
                onChange={e => setStudy({ ...study, cap: Number(e.target.value) })}/></label>
              {current && <div className={'direction-row direction-signin' + (key.saved || signIn === 'signed-in' ? '' : ' direction-warning')} role="status">
                <span>{key.saved ? t('Using the saved API key for {server}.', { server: current.name })
                  : signIn === 'signed-in' ? t('Signed in to {server}.', { server: current.name })
                  : signIn === 'expired' ? t('The sign-in to {server} has expired. Sign in again.', { server: current.name })
                  : t('Not signed in to {server}. Sign in before the first research.', { server: current.name })}</span>
                {!key.saved && signIn !== 'signed-in' && !signingIn && <button className="primary" disabled={busy} onClick={() => void signInTo(current.name)}>{t('Sign in…')}</button>}
                {signingIn === current.name && <>
                  <button onClick={() => void api.reopenSignIn(current.name)}>{t('Open the sign-in page again')}</button>
                  <button onClick={() => void api.cancelSignIn(current.name)}>{t('Cancel sign-in')}</button>
                </>}
                {signIn !== 'signed-out' && !signingIn && <button disabled={busy} onClick={() => run(async () => {
                  setSignIn(await api.signOut(current.name)); setMessage('Signed out. The sign-in is removed from this computer.')
                })}>{t('Sign out')}</button>}
              </div>}
              <form className="direction-row" onSubmit={e => { e.preventDefault(); void run(async () => {
                setKey({ value: '', saved: await api.setKey(study.server, key.value) }); setMessage('Key saved in the system keychain.')
              }) }}>
                <input type="password" autoComplete="off" aria-label={t('API key for {server}', { server: study.server })}
                  placeholder={key.saved ? t('Key saved. Paste a new one to replace it.') : t('Or paste an API key for {server}', { server: study.server })}
                  value={key.value} onChange={e => setKey({ ...key, value: e.target.value })}/>
                <button type="submit" disabled={busy || !key.value}>{t('Save key')}</button>
                {key.saved && <button type="button" disabled={busy} onClick={() => run(async () => setKey({ value: '', saved: await api.setKey(study.server, null) }))}>{t('Remove key')}</button>}
              </form>
              {current?.capped
                ? <label className="direction-check"><input type="checkbox" checked={study.estimates} onChange={e => setStudy({ ...study, estimates: e.target.checked })}/>
                    {t('Also run calls whose price is only an estimate (the bill can pass the cap)')}</label>
                : current && <label className="direction-check direction-warning"><input type="checkbox" checked={study.uncapped} onChange={e => setStudy({ ...study, uncapped: e.target.checked })}/>
                    {t('Planaria cannot hold a spending cap on {server}. Use it anyway, with no guaranteed cap', { server: current.name })}</label>}
            </> : <>
              <small>{t(openSetup ? 'No MCP server in this profile yet. Add AIsa here, or add another server in Profile setup → MCP servers. You can also import an AppMagic export.'
                : 'Paid market data needs a named profile, which keeps its own sign-in. Create or open one on the left. Here you can still import an AppMagic export or try the sample data.')}</small>
              {addAisa}
              {openSetup && <button disabled={busy} onClick={openSetup}><Icon name="setup"/>{t('Open Profile setup')}</button>}
            </>}
          </div>
          {selected.candidates.map(c => {
            const sets = selected.datasets.filter(d => d.candidate === c.id)
            const score = report?.report.candidates.find(r => r.id === c.id)?.score
            return <section key={c.id} className={'direction-candidate' + (selected.chosen === c.id ? ' chosen' : '')}>
              <div className="direction-row"><strong>{c.title}</strong>
                {score && <span className="direction-score">{score.total === null ? t('No score yet') : t('Score {total} / 5', { total: score.total })}</span>}
                {score && score.basis !== 'none' && score.revenue === null && <span className="direction-badge sample">{t('Revenue missing')}</span>}
                {selected.chosen === c.id && <span className="direction-badge data">{t('Chosen')}</span>}
              </div>
              {c.note && <small>{c.note}</small>}
              <ul>{sets.map(d => <li key={d.id}><DatasetBadge dataset={d}/> <span>{d.label}</span>
                <small>{t('{rows} rows', { rows: d.rows })} · {date(d.importedAt)}
                  {d.research && (d.research.cost.guard
                    ? <> · {t('Planaria counted ${spent} of ${cap}', { spent: d.research.cost.guard.committedUsd.toFixed(3), cap: d.research.cost.capUsd.toFixed(2) })}
                        {!d.research.cost.guard.capped && <> · {t('no guaranteed cap')}</>}
                        {d.research.cost.guard.refused > 0 && <span className="direction-refused"> · {t('Refused {count} paid calls: {reasons}', { count: d.research.cost.guard.refused, reasons: refusalText(d.research.cost.guard.refusals) })}</span>}</>
                    : <> · {t('agent reports ${spent} of ${cap} spent', { spent: d.research.cost.spentUsd.toFixed(2), cap: d.research.cost.capUsd.toFixed(2) })}</>)}
                  {d.research && d.research.cost.calls.some(call => call.kind === 'estimate') && <> · {t('some prices were estimates only')}</>}</small>
                <button className="icon" aria-label={t('Remove data set')} disabled={busy}
                  onClick={() => run(async () => update(await api.removeDataset(ref()!, d.id)))}><Icon name="close" size={13}/></button></li>)}
                {!sets.length && <li><small>{t('No market data yet.')}</small></li>}
              </ul>
              {spending[c.id] && <small role="status" className={spending[c.id]!.refused ? 'direction-refused' : undefined}>
                {spending[c.id]!.running ? t('Research running.') : t('Research ended. Load its result.')}{' '}
                {spending[c.id]!.committedUsd !== undefined && t('Planaria counted ${spent} of ${cap}', { spent: spending[c.id]!.committedUsd!.toFixed(3), cap: spending[c.id]!.capUsd.toFixed(2) })}
                {spending[c.id]!.refused ? <> · {t('Refused {count} paid calls: {reasons}', { count: spending[c.id]!.refused!, reasons: refusalText(spending[c.id]!.refusals) })}</> : null}
              </small>}
              <div className="direction-row">
                <button className="primary" disabled={busy || !!signingIn || !study.server || (!current?.capped && !study.uncapped)} onClick={() => run(async () => {
                  const next = await api.research(ref()!, c.id, study.server, study.agent, study.cap, { estimates: study.estimates, uncapped: study.uncapped })
                  if (next) { update(next); setMessage('Research started in a terminal. When it ends, load the result here.') }
                })}><Icon name="search"/>{t('Research with MCP…')}</button>
                <button disabled={busy || !(selected.studies ?? []).some(s => s.candidate === c.id && !s.dataset)} onClick={() => run(async () => {
                  const result = await api.loadResearch(ref()!, c.id)
                  update(result.direction)
                  setSpending(s => ({ ...s, [c.id]: undefined }))
                  setMessage(result.guard?.refused ? t('Loaded {rows} rows. Planaria refused {count} paid calls: {reasons}', { rows: result.rows, count: result.guard.refused, reasons: refusalText(result.guard.refusals) })
                    : result.guard?.frozen ? t('Loaded {rows} rows. The server charged more than its quote, so Planaria stopped paid calls. Check your server account.', { rows: result.rows })
                    : result.guard?.unverifiedUsd ? t('Loaded {rows} rows. ${amount} is from calls that failed or timed out and may have been charged. Check your server account.', { rows: result.rows, amount: result.guard.unverifiedUsd.toFixed(3) })
                    : result.overCap ? t('Loaded {rows} rows. The agent reports ${spent}, above the cap. Check your server account.', { rows: result.rows, spent: result.spentUsd.toFixed(2) })
                    : result.guard ? t('Loaded {rows} rows. Planaria counted ${spent} spent.', { rows: result.rows, spent: result.spentUsd.toFixed(3) })
                    : result.estimated.length ? t('Loaded {rows} rows. These calls had only an estimated price: {tools}.', { rows: result.rows, tools: result.estimated.join(', ') })
                    : t('Loaded {rows} rows.', { rows: result.rows }))
                })}>{t('Load research result')}</button>
                {(selected.studies ?? []).some(s => s.candidate === c.id && !s.dataset) && <button disabled={busy} onClick={() => run(async () => {
                  const now = await api.spend(ref()!, c.id)
                  setSpending(s => ({ ...s, [c.id]: now }))
                })}>{t('Check spending')}</button>}
                <button disabled={busy} onClick={() => run(async () => {
                  const result = await api.importFile(ref()!, c.id)
                  if (!result) return
                  update(result.direction)
                  setMessage(result.skipped ? t('Imported. {count} rows without an app name or number were skipped.', { count: result.skipped }) : 'Imported.')
                })}><Icon name="folder"/>{t('Import AppMagic export (optional)…')}</button>
                <button disabled={busy} onClick={() => run(async () => update(await api.addSample(ref()!, c.id)))}>{t('Add sample data')}</button>
                <button disabled={busy} onClick={() => run(async () => {
                  const result = await api.choose(ref()!, c.id)
                  update(result.direction); setChosenIdea(result.idea); setMessage('This candidate is now an idea in the product journey.')
                })}><Icon name="bulb"/>{t('Choose this candidate')}</button>
                <button disabled={busy} onClick={() => run(async () => update(await api.removeCandidate(ref()!, c.id)))}>{t('Remove')}</button>
              </div>
            </section>
          })}
          <div className="direction-row">
            <button className="primary" disabled={busy || !selected.candidates.length} onClick={() => run(async () => {
              const result = await api.report(ref()!)
              update(result.direction); setReport({ report: result.report, markdown: result.markdown })
            })}><Icon name="chart"/>{t('Build the report')}</button>
            {chosenIdea && <button disabled={busy} onClick={() => openIdea(chosenIdea)}><Icon name="arrow"/>{t('Open the idea')}</button>}
          </div>
          {report && <ReportView {...report}/>}
        </>}
      </article>
    </div>
  </dialog>
}

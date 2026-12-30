import { Button } from './ui'
import { useEffect, useState } from 'react'
import type { Board, QuickSource as Source } from '../../main/domain/dashboard'
import { dashboardMessages } from '../../main/domain/locales/dashboard'
import type { Change, Comparison, Ending, Goal, LoopView, Marker, Verdict } from '../../main/domain/loop'
import { AGENT_KINDS, AGENT_LABELS, type AgentKind } from '../../main/domain/model'
import { ErrorText } from './ErrorText'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'

const api = () => window.planaria.loop
const clean = (error: unknown) => String(error instanceof Error ? error.message : error).replace(/^.*Error: /, '')
export const verdicts: Record<Verdict, string> = {
  empty: 'There are no numbers yet. Check that visits are counted.',
  noBefore: 'There is nothing to compare with: full days with numbers start on {since}, and seven of them are needed before a version. A version that goes online from {ready} on can be compared.',
  early: 'Too early: {elapsed} of 7 full days have passed. Look again on {ready}.',
  few: 'Too few visitors to tell. This says nothing about the version, good or bad.',
  same: 'No clear change. The difference is within the usual ups and downs.',
  up: 'Clearly higher after this version.',
  down: 'Clearly lower after this version.'
}
const endingNames: Record<Ending, string> = { kept: 'Kept', undone: 'Undone', dropped: 'Dropped' }

export function ComparisonCard({ found, label }: { found: Comparison; label: string }) {
  const t = useText(dashboardMessages), lang = useLanguage()
  const { goal, before, after } = found
  const sides = before && after ? [before, after] : []
  const percent = (part: number, all: number) => (all ? part / all * 100 : 0).toLocaleString(lang, { maximumFractionDigits: 1 }) + '%'
  return <div className="loop-result" role="status" data-verdict={found.verdict}>
    <strong>{label} · {found.day}</strong>
    <p>{t(verdicts[found.verdict], { since: found.since ?? '', ready: found.ready ?? '', elapsed: String(found.elapsed) })}</p>
    {sides.length > 0 && <table><thead><tr><th/><th scope="col">{t('Before')}</th><th scope="col">{t('After')}</th></tr></thead><tbody>
      <tr><th scope="row">{t('Days')}</th>{sides.map(side => <td key={side.from}>{side.from} – {side.to}</td>)}</tr>
      <tr><th scope="row">{t('Visitors')}</th>{sides.map(side => <td key={side.from}>{side.visitors.toLocaleString(lang)}</td>)}</tr>
      {goal.kind === 'event' && <>
        <tr><th scope="row">{t('Visitors who did it')} · {goal.event}</th>{sides.map(side => <td key={side.from}>{(side.matched ?? 0).toLocaleString(lang)}</td>)}</tr>
        <tr><th scope="row">{t('Share')}</th>{sides.map(side => <td key={side.from}>{percent(side.matched ?? 0, side.visitors)}</td>)}</tr></>}
    </tbody></table>}
    {found.others > 0 && <small className="board-note">{t('Other versions that went online in these days: {count}. This one cannot be judged alone.', { count: String(found.others) })}</small>}
    {found.notes.includes('thresholded') && <small className="board-note">{t('Google hides small numbers for privacy, so some rows may be missing.')}</small>}
    {found.notes.includes('sampled') && <small className="board-note">{t('Google used a sample of the data.')}</small>}
    <small>{found.source === 'ga4' ? 'Google Analytics 4' : 'PostHog'} · {found.timeZone}</small>
  </div>
}

export function VersionList({ markers, busy, ready, compare, remove }: { markers: Marker[]; busy: boolean; ready: boolean; compare(marker: Marker): void; remove(marker: Marker): void }) {
  const t = useText(dashboardMessages), lang = useLanguage()
  if (!markers.length) return <p>{t('No versions yet. The launch guide adds its own. Add one that went online another way below.')}</p>
  return <ul className="loop-list">{markers.map(marker => <li key={marker.id}>
    <span><b>{marker.label}</b><small>{new Date(marker.at).toLocaleString(lang)} · {t(marker.from === 'guide' ? 'Published here' : 'Added by you')}{marker.restores && ' · ' + t('Restored')}</small></span>
    <Button data-do="compare" disabled={busy || !ready} onClick={() => compare(marker)}>{t('Compare before and after')}</Button>
    {marker.from === 'owner' && <Button variant="icon" aria-label={t('Remove {name}', { name: marker.label })} disabled={busy} onClick={() => remove(marker)}><Icon name="close" size={12}/></Button>}
  </li>)}</ul>
}

export function ChangeList({ changes, markers, busy, check, update }: { changes: Change[]; markers: Marker[]; busy: boolean; check(change: Change, marker: Marker): void; update(change: Change, input: { marker?: string | null; ending?: Ending | null }): void }) {
  const t = useText(dashboardMessages), lang = useLanguage()
  return <ul className="loop-list">{changes.map(change => {
    const online = markers.find(row => row.id === change.marker), later = markers.filter(row => row.at >= change.at)
    return <li key={change.id} data-change={change.id}>
      <span><b>{change.idea || t('The assistant proposes the change')}</b>
        <small>{change.goal.kind === 'event' ? t('Share of visitors with an event') + ' · ' + change.goal.event : t('Number of visitors')} · {change.branch} · {new Date(change.at).toLocaleDateString(lang)}</small></span>
      {change.ending ? <><small>{t(endingNames[change.ending])}</small><Button disabled={busy} onClick={() => update(change, { ending: null })}>{t('Decide again')}</Button></> : <>
        <select aria-label={t('Went online with')} disabled={busy} value={change.marker ?? ''} onChange={event => update(change, { marker: event.target.value || null })}>
          <option value="">{t('Not online yet')}</option>{later.map(row => <option key={row.id} value={row.id}>{row.label} · {new Date(row.at).toLocaleDateString(lang)}</option>)}</select>
        {online ? <><Button data-do="check" disabled={busy} onClick={() => check(change, online)}>{t('Check it')}</Button>
          <Button disabled={busy} onClick={() => update(change, { ending: 'kept' })}>{t('Keep')}</Button><Button disabled={busy} onClick={() => update(change, { ending: 'undone' })}>{t('Undone')}</Button></>
          : <Button disabled={busy} onClick={() => update(change, { ending: 'dropped' })}>{t('Drop')}</Button>}</>}
    </li> })}</ul>
}

interface Props { product: string; source: Source; ready: boolean; board?: Board; agents: Record<AgentKind, boolean>; activate(session: string): void; shown(markers: Marker[]): void }
export function Loop({ product, source, ready, board, agents, activate, shown }: Props) {
  const t = useText(dashboardMessages)
  const [view, setView] = useState<LoopView>()
  const [found, setFound] = useState<{ result: Comparison; label: string }>()
  const [kind, setKind] = useState<Goal['kind']>('visitors'), [event, setEvent] = useState('')
  const [label, setLabel] = useState(''), [at, setAt] = useState(''), [idea, setIdea] = useState('')
  const installed = AGENT_KINDS.filter(id => agents[id])
  const [picked, setAgent] = useState<AgentKind>()
  const agent = picked ?? installed[0]
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const show = (next: LoopView) => { setView(next); shown(next.markers) }
  useEffect(() => { let live = true; void api().view(product).then(next => { if (live) show(next) }, problem => { if (live) setError(clean(problem)) }); return () => { live = false } }, [product])
  const act = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setError('')
    try { await work() } catch (problem) { setError(clean(problem)) } finally { setBusy(false) }
  }
  const goal: Goal = kind === 'visitors' ? { kind } : { kind, event: event.trim() }
  const aimed = kind === 'visitors' || !!event.trim()
  const compare = (from: Source, aim: Goal, marker: Marker) => void act(async () => { setFound(undefined); setFound({ result: await api().compare(product, from, aim, marker.id), label: marker.label }) })
  if (!view) return error ? <div className="error" role="alert"><ErrorText message={error}/></div> : null
  return <section className="board-setup loop" aria-label={t('Versions and changes')} aria-busy={busy}>
    <h2>{t('Versions and changes')}</h2>
    <p>{t('See what the numbers did before and after a version, then ask for the next change. Other things that happened in those days are in the numbers too.')}</p>
    <div className="board-add"><select aria-label={t('What should get better')} value={kind} disabled={busy} onChange={e => setKind(e.target.value as Goal['kind'])}>
      <option value="visitors">{t('Number of visitors')}</option><option value="event">{t('Share of visitors with an event')}</option></select>
      {kind === 'event' && <><input aria-label={t('Event name')} placeholder={t('Event name')} list="loop-events" value={event} disabled={busy} onChange={e => setEvent(e.target.value)}/>
        <datalist id="loop-events">{board?.cards.find(card => card.id === 'events')?.rows.map(row => <option key={row.label} value={row.label}/>)}</datalist></>}</div>
    {error && <div className="error" role="alert">{Object.hasOwn(dashboardMessages, error) ? t(error) : <ErrorText message={error}/>}</div>}
    {found && <ComparisonCard found={found.result} label={found.label}/>}
    <VersionList markers={view.markers.slice(0, 10)} busy={busy} ready={ready && aimed} compare={marker => compare(source, goal, marker)} remove={marker => void act(async () => show(await api().unmark(product, marker.id)))}/>
    <details><summary>{t('Add a version that went online another way')}</summary>
      <form className="board-add" onSubmit={e => { e.preventDefault(); void act(async () => { show(await api().mark(product, { at: new Date(at).getTime(), label })); setLabel(''); setAt('') }) }}>
        <input aria-label={t('What changed, in a few words')} placeholder={t('What changed, in a few words')} maxLength={80} value={label} disabled={busy} onChange={e => setLabel(e.target.value)}/>
        <input type="datetime-local" aria-label={t('When it went online')} value={at} disabled={busy} onChange={e => setAt(e.target.value)}/>
        <Button type="submit" data-do="mark" disabled={busy || !label.trim() || !at}>{t('Add version')}</Button></form></details>
    <h2>{t('The next change')}</h2>
    <p>{t('An assistant reads the numbers and the product and proposes one change. It starts only after your yes in its window. You publish it.')}</p>
    {agent ? <div className="board-add">
      <input aria-label={t('Your own idea (optional)')} placeholder={t('Your own idea (optional)')} maxLength={300} value={idea} disabled={busy} onChange={e => setIdea(e.target.value)}/>
      <select aria-label={t('Assistant')} value={agent} disabled={busy} onChange={e => setAgent(e.target.value as AgentKind)}>{installed.map(id => <option key={id} value={id}>{AGENT_LABELS[id]}</option>)}</select>
      <Button variant="primary" data-do="propose" disabled={busy || !ready || !aimed} onClick={() => void act(async () => {
        const started = await api().propose(product, source, goal, agent, idea)
        show(started.view); setIdea(''); activate(started.session)
      })}>{t('Ask for one change')}</Button></div> : <small>{t('Install a coding assistant first.')}</small>}
    <ChangeList changes={view.changes} markers={view.markers} busy={busy} check={(change, marker) => compare(change.source, change.goal, marker)}
      update={(change, input) => void act(async () => show(await api().update(product, change.id, input)))}/>
  </section>
}

import { Button } from './ui'
import { useEffect, useState } from 'react'
import { skillsFor } from '../../main/domain/analytics-skills'
import { cards, liveEvery, questionLimit, type Answer, type BoardView, type Live, type QuickSource, type Source, type Warehouse } from '../../main/domain/dashboard'
import { findingText, type Finding } from '../../main/domain/insights'
import { dashboardMessages } from '../../main/domain/locales/dashboard'
import type { SkillEntry } from '../../main/domain/setup'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'

const useNumber = () => { const lang = useLanguage(); return (value: number) => value.toLocaleString(lang, { maximumFractionDigits: 2 }) }

export function LiveBoard({ live }: { live: Live }) {
  const t = useText(dashboardMessages), lang = useLanguage(), number = useNumber()
  const [at, setAt] = useState<number>()
  const top = Math.max(1, ...live.minutes), ago = (i: number) => t('{count} min ago', { count: String(live.minutes.length - 1 - i) })
  return <section className="board live" aria-label={t('Last 30 minutes')}>
    <div className="live-head"><div className="surface-card board-total"><small>{t('Visitors in the last 30 minutes')}</small><strong>{number(live.visitors)}</strong><small role="status">{t('Read {time}', { time: new Date(live.at).toLocaleTimeString(lang) })}</small></div>
      <div className="surface-card live-chart"><small>{at === undefined ? t('Visitors by minute') + ' · ' + t('Highest minute: {value}', { value: number(Math.max(...live.minutes)) }) : ago(at) + ' · ' + t('Visitors') + ' ' + number(live.minutes[at])}</small>
        <div className="live-bars" role="img" aria-label={t('Visitors by minute')} onPointerLeave={() => setAt(undefined)}>{live.minutes.map((value, i) => <span key={i} data-on={at === i || undefined} onPointerEnter={() => setAt(i)}><i style={{ height: value / top * 100 + '%' }}/></span>)}</div>
        <div className="board-axis"><small>{ago(0)}</small><small>{t('now')}</small></div></div></div>
    <div className="board-cards">{live.lists.map(({ id, rows }) => <article className="surface-card" key={id}><h2>{t(cards[id].title)}</h2>{rows.length ? <ul className="board-bars live-list">{rows.map((row, i) =>
      <li key={i} title={row.label}><span>{row.label || t('(not set)')}</span><b>{number(row.value)}</b><i style={{ width: row.value / Math.max(1, rows[0].value) * 100 + '%' }}/></li>)}</ul> : <p>{t('Nobody in the last 30 minutes.')}</p>}</article>)}</div>
    <details><summary>{t('Show as a table')}</summary><div className="board-scroll"><table><thead><tr><th scope="col">{t('Minute')}</th><th scope="col">{t('Visitors')}</th></tr></thead><tbody>{live.minutes.map((value, i) => <tr key={i}><th scope="row">{ago(i)}</th><td>{number(value)}</td></tr>)}</tbody></table></div></details>
  </section>
}

/** Refreshes only while it is on the page. Leaving ends the permission. */
export function LiveView({ product, source, ready, fail }: { product: string; source: QuickSource; ready: boolean; fail(error: unknown): void }) {
  const t = useText(dashboardMessages), api = window.planaria.dashboard
  const [live, setLive] = useState<Live>(), [on, setOn] = useState(false), [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!on) return
    let gone = false
    const timer = setInterval(() => { if (document.hidden) return
      void api.refresh(product, source).then(next => { if (gone) return; if (next) setLive(next); else setOn(false) }, error => { if (!gone) { setOn(false); fail(error) } }) }, liveEvery)
    return () => { gone = true; clearInterval(timer); void api.unwatch(product, source) }
  }, [on, product, source])
  const start = async () => { setBusy(true); try { setLive(await api.watch(product, source)); setOn(true) } catch (error) { fail(error) } finally { setBusy(false) } }
  return <><div className="board-controls"><Button data-do="live" disabled={!on && (!ready || busy)} onClick={() => on ? setOn(false) : void start()}>{t(busy ? 'Reading…' : on ? 'Stop watching' : 'Watch live')}</Button>
    {live && <small>{t(on ? 'Reads again every minute while this page is open.' : 'Stopped. These numbers no longer change.')}</small>}</div>{live && <LiveBoard live={live}/>}</>
}

export function Findings({ found, listed, busy, take, copy, save }: { found: Finding[]; listed: string[]; busy: boolean; take(finding: Finding): void; copy(): void; save(): void }) {
  const t = useText(dashboardMessages), number = useNumber()
  return <section className="board-setup findings" aria-label={t('What stands out')}><h2>{t('What stands out')}</h2>
    {found.length ? <ul className="loop-list">{found.map(row => { const [title, basis, next] = findingText[row.kind], facts = Object.fromEntries(Object.entries(row.facts).map(([key, value]) => [key, typeof value === 'number' ? number(value) : value]))
      return <li key={row.key} data-finding={row.kind} data-weight={row.weight}><span><b><em>{t(row.weight === 'act' ? 'Act' : row.weight === 'good' ? 'Good news' : 'Watch')}</em> {t(title)}</b><small>{t(basis, facts)} {t(next)}</small></span>
        {listed.includes(row.key) ? <small>{t('On the task list')}</small> : <Button data-do="take" disabled={busy} onClick={() => take(row)}>{t('Add to tasks')}</Button>}</li> })}</ul>
      : <p>{t('Nothing stands out by the fixed rules.')}</p>}
    <div className="board-controls"><Button data-do="copy-report" disabled={busy} onClick={copy}>{t('Copy the report')}</Button><Button data-do="save-report" disabled={busy} onClick={save}>{t('Save the report…')}</Button>
      <small>{t('Fixed rules, no AI. The report holds the numbers, so mind who gets it.')}</small></div></section>
}

export function WarehouseForm({ view, busy, save, resources }: { view: BoardView; busy: boolean; save(warehouse: Warehouse): void; resources(): void }) {
  const t = useText(dashboardMessages), known = view.settings.warehouse
  const [project, setProject] = useState(known?.project ?? view.google?.project ?? ''), [dataset, setDataset] = useState(known?.dataset ?? view.google?.dataset ?? '')
  if (!view.google) return <div className="ga4-property"><Icon name="link" size={17}/><div><strong>{t('No Google account connected')}</strong><small>{t('Connect Google Cloud in Resources first.')}</small></div><Button disabled={busy} onClick={resources}>{t('Resources')}<Icon name="arrow" size={13}/></Button></div>
  return <details className="board-place" open={!known}><summary>{known ? 'BigQuery · ' + known.project + '.' + known.dataset : t('Connect BigQuery')}</summary>
    <div className="board-add"><input aria-label={t('Google Cloud project ID')} placeholder={t('Google Cloud project ID')} value={project} disabled={busy} onChange={e => setProject(e.target.value.trim())}/>
      <input aria-label={t('Dataset')} placeholder="analytics_123456789" value={dataset} disabled={busy} onChange={e => setDataset(e.target.value.trim())}/>
      <Button data-do="warehouse" disabled={busy || !project || !dataset || (known?.project === project && known.dataset === dataset)} onClick={() => save({ project, dataset })}>{t('Save project')}</Button></div>
    <small>{t('Google Analytics fills this dataset once BigQuery is linked in its admin page. It is asked with {account}, which needs the roles BigQuery Job User and Data Viewer.', { account: view.google.account })}</small></details>
}

export function AnswerCard({ answer }: { answer: Answer }) {
  const t = useText(dashboardMessages), number = useNumber(), { columns, rows } = answer
  const bars = columns.length > 1 && !columns[0].number && columns[1].number ? Math.max(1, ...rows.map(row => Number(row[1]) || 0)) : 0
  return <article className="surface-card loop-result" data-answer={answer.id}><strong>{answer.name}</strong>
    {!rows.length ? <p>{t('No rows.')}</p> : <div className="board-scroll"><table><thead><tr>{columns.map((column, i) => <th key={i} scope="col">{column.name}</th>)}</tr></thead><tbody>{rows.map((row, n) => <tr key={n}>{row.map((cell, i) =>
      <td key={i} data-text={!columns[i].number || undefined}>{cell === null ? '–' : typeof cell === 'number' ? number(cell) : cell}{bars > 0 && i === 1 && typeof cell === 'number' && cell > 0 && <i className="answer-bar" style={{ width: cell / bars * 100 + '%' }}/>}</td>)}</tr>)}</tbody></table></div>}
    {answer.more && <small>{t('Only the first rows are shown.')}</small>}</article>
}
export function Questions({ view, busy, ready, answers, add, remove, ask }: { view: BoardView; busy: boolean; ready: boolean; answers: Record<string, Answer>; add(question: { name: string; sql: string }): Promise<boolean>; remove(id: string): void; ask(id: string): void }) {
  const t = useText(dashboardMessages), [name, setName] = useState(''), [sql, setSql] = useState(''), list = view.settings.questions ?? []
  return <section className="board-setup"><h2>{t('Your own questions')}</h2><p>{t('Any table this account can read: revenue, ad spend, subscriptions. One SELECT each. Before it runs you see how much it reads.')}</p>
    <ul className="loop-list">{list.map(row => <li key={row.id} data-question={row.id}><span><b>{row.name}</b><small className="mono">{row.sql.replace(/\s+/g, ' ').slice(0, 120)}</small></span>
      <Button data-do="ask" disabled={busy || !ready} onClick={() => ask(row.id)}>{t('Ask')}</Button><Button variant="icon" aria-label={t('Remove {name}', { name: row.name })} disabled={busy} onClick={() => remove(row.id)}><Icon name="close" size={12}/></Button>
      {answers[row.id] && <AnswerCard answer={answers[row.id]}/>}</li>)}</ul>
    {list.length < questionLimit && <details><summary>{t('Add a question')}</summary><form className="question-form" onSubmit={e => { e.preventDefault(); void add({ name, sql }).then(done => { if (done) { setName(''); setSql('') } }) }}>
      <input aria-label={t('Name')} placeholder={t('Name')} maxLength={80} value={name} disabled={busy} onChange={e => setName(e.target.value)}/><textarea aria-label="SQL" rows={5} spellCheck={false} placeholder="SELECT country, SUM(revenue) AS revenue FROM `project.dataset.table` GROUP BY country ORDER BY revenue DESC LIMIT 20" value={sql} disabled={busy} onChange={e => setSql(e.target.value)}/>
      <Button type="submit" data-do="question" disabled={busy || !name.trim() || !sql.trim()}>{t('Save question')}</Button></form></details>}</section>
}

/** The skills that belong to the source on the page. Installed ones load in the next session of an assistant. */
export function SourceSkills({ source, busy, fail }: { source: Source; busy: boolean; fail(error: unknown): void }) {
  const t = useText(dashboardMessages), [entries, setEntries] = useState<SkillEntry[]>(), [working, setWorking] = useState(false)
  const load = () => window.planaria.setup.skills('industry').then(setEntries)
  useEffect(() => { void load().catch(() => {}) }, [])
  const mine = skillsFor(source).flatMap(name => entries?.find(row => row.name === name) ?? []), missing = mine.filter(row => !row.installed)
  if (!mine.length) return null
  const install = async () => { setWorking(true); try { for (const row of missing) await window.planaria.setup.install(row.id) } catch (error) { fail(error) } finally { await load().catch(() => {}); setWorking(false) } }
  return <div className="source-skills"><Icon name="skills" size={15}/><small>{t('Skills for this source')} · {mine.map(row => row.name + (row.installed ? ' ✓' : '')).join(' · ')}</small>
    {missing.length > 0 ? <Button data-do="skills" disabled={busy || working} onClick={() => void install()}>{t('Install for Claude Code and Codex')}</Button> : <small>{t('Ready in new sessions')}</small>}</div>
}

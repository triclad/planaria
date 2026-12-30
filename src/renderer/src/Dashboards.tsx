import { Button } from './ui'
import { useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { posthogRegions, type PosthogRegion } from '../../main/domain/analytics'
import { boardDays, boardNotes, cardIds, cards, change, changeKey, everyDay, hasChange, metricNames, parseChange, sameplace, sources,
  type Answer, type Board, type BoardSettings, type BoardView, type Card, type CardId, type Ga4Catalog, type Ga4Change, type Ga4Setup, type OwnResult, type Source, type Total } from '../../main/domain/dashboard'
import { dashboardMessages } from '../../main/domain/locales/dashboard'
import { sourceNames, type Finding } from '../../main/domain/insights'
import { dayIn, type Marker } from '../../main/domain/loop'
import type { AgentKind } from '../../main/domain/model'
import { ErrorText } from './ErrorText'
import { Ga4Reports } from './Ga4Reports'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'
import { Findings, LiveView, Questions, SourceSkills, WarehouseForm } from './Insights'
import { Loop } from './Loop'
import { OwnReports } from './OwnReports'
import './dashboards.css'

const api = () => window.planaria.dashboard
const clean = (error: unknown) => String(error instanceof Error ? error.message : error).replace(/^.*Error: /, '')
const useNumber = () => { const lang = useLanguage(); return (value: number) => value.toLocaleString(lang, { maximumFractionDigits: 1 }) }

function Problem({ text }: { text: string }) {
  const t = useText(dashboardMessages)
  return <div className="error" role="alert">{Object.hasOwn(dashboardMessages, text) ? t(text) : <ErrorText message={text}/>}</div>
}

export function TotalTile({ total }: { total: Total }) {
  const t = useText(dashboardMessages), number = useNumber()
  const moved = change(total)
  return <div className="surface-card board-total">
    <small>{t(metricNames[total.metric])}</small>
    <strong>{number(total.value)}</strong>
    {moved === undefined ? <small>{t('No earlier data')}</small>
      : <><small>{(moved > 0 ? '▲ +' : moved < 0 ? '▼ ' : '') + moved + '%'}</small><small>{t('before: {value}', { value: number(total.before) })}</small></>}
  </div>
}

function Table({ card, rows, own }: { card: Card; rows: Card['rows']; own?: { by: string; names: string[]; format(value: number, at: number): string } }) {
  const t = useText(dashboardMessages), number = useNumber()
  return <table><thead><tr><th scope="col">{own?.by ?? t(cards[card.id].by)}</th>{card.metrics.map((metric, i) => <th key={metric} scope="col">{own?.names[i] ?? t(metricNames[metric])}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label || t('(not set)')}</th>{row.values.map((value, i) => <td key={i}>{own ? own.format(value, i) : number(value)}</td>)}</tr>)}</tbody></table>
}

const width = 600, height = 170, pad = { left: 6, right: 6, top: 10, bottom: 4 }
/** `versions` holds, for each day, what went online on it. A report of the owner brings its names and draws its first number only: the others can have another scale. */
export function Trend({ card, versions = {}, own }: { card: Card; versions?: Record<string, string>; own?: { title: string; by: string; names: string[]; format(value: number, at: number): string } }) {
  const t = useText(dashboardMessages), number = useNumber()
  const drawn = own ? card.metrics.slice(0, 1) : card.metrics
  const name = (i: number) => own ? own.names[i] : t(metricNames[card.metrics[i]]), say = (value: number, i: number) => own ? own.format(value, i) : number(value)
  const [at, setAt] = useState<number>()
  const rows = everyDay(card.rows)
  const peak = Math.max(0, ...rows.flatMap(row => row.values.slice(0, drawn.length))), max = own ? peak || 1 : Math.max(1, peak)
  const x = (i: number) => pad.left + (rows.length < 2 ? .5 : i / (rows.length - 1)) * (width - pad.left - pad.right)
  const y = (value: number) => height - pad.bottom - Math.max(0, value) / max * (height - pad.top - pad.bottom)
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setAt(Math.min(rows.length - 1, Math.max(0, Math.round(((event.clientX - box.left) / box.width * width - pad.left) / (width - pad.left - pad.right) * (rows.length - 1)))))
  }
  const key = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step) { event.preventDefault(); setAt(now => Math.min(rows.length - 1, Math.max(0, (now ?? (step > 0 ? -1 : rows.length)) + step))) }
  }
  const shown = at === undefined ? undefined : rows[at]
  return <>
    <div className="board-legend">{card.metrics.map((metric, i) => <span key={metric}>{i < drawn.length && <i data-series={i + 1}/>}{name(i)}{shown && <b> {say(shown.values[i], i)}</b>}</span>)}
      <small>{shown ? shown.label + (versions[shown.label] ? ' · ' + t('Version · {version}', { version: versions[shown.label] }) : '') : t('Highest day: {value}', { value: say(own ? peak : max, 0) })}</small></div>
    <svg className="board-trend" viewBox={'0 0 ' + width + ' ' + height} preserveAspectRatio="none" role="img" tabIndex={0} aria-label={t('{title}. Use the arrow keys to read single days.', { title: own?.title ?? t(cards.trend.title) })}
      onPointerMove={point} onPointerLeave={() => setAt(undefined)} onKeyDown={key} onBlur={() => setAt(undefined)}>
      {[0, .5, 1].map(part => <line key={part} className="grid" x1={0} x2={width} y1={y(max * part)} y2={y(max * part)}/>)}
      {rows.map((row, i) => versions[row.label] && <line key={row.label} className="version" x1={x(i)} x2={x(i)} y1={0} y2={height}><title>{t('Version · {version}', { version: versions[row.label] })}</title></line>)}
      {shown && <line className="cross" x1={x(at!)} x2={x(at!)} y1={0} y2={height}/>}
      {drawn.map((metric, i) => <polyline key={metric} data-series={i + 1} points={(rows.length === 1 ? [0, 1].map(side => side * width + ',' + y(rows[0].values[i])) : rows.map((row, n) => x(n) + ',' + y(row.values[i]))).join(' ')}/>)}
    </svg>
    <div className="board-axis"><small>{rows[0].label}</small>{rows.length > 1 && <small>{rows[rows.length - 1].label}</small>}</div>
    <details><summary>{t('Show as a table')}</summary><div className="board-scroll"><Table card={card} rows={rows} own={own}/></div></details>
  </>
}

function Bars({ card }: { card: Card }) {
  const t = useText(dashboardMessages), number = useNumber()
  const max = Math.max(1, ...card.rows.map(row => row.values[0]))
  return <ul className="board-bars" aria-label={t(cards[card.id].title)}>
    <li className="board-heads" aria-hidden="true"><small>{t(cards[card.id].by)}</small>{card.metrics.map(metric => <small key={metric}>{t(metricNames[metric])}</small>)}</li>
    {card.rows.map((row, n) => { const label = row.label || t('(not set)')
      return <li key={n} title={label + ' · ' + card.metrics.map((metric, i) => t(metricNames[metric]) + ' ' + number(row.values[i])).join(' · ')}>
        <span>{label}</span>{row.values.map((value, i) => <b key={i}>{number(value)}</b>)}
        <i style={{ width: row.values[0] / max * 100 + '%' }}/></li> })}
  </ul>
}

export function BoardResults({ board, markers = [] }: { board: Board; markers?: Marker[] }) {
  const t = useText(dashboardMessages), lang = useLanguage()
  const versions: Record<string, string> = {}, empty = board.totals.every(total => !total.value) && board.cards.every(card => !card.rows.length)
  if (board.timeZone) for (const { at, label } of [...markers].reverse()) { const date = dayIn(at, board.timeZone); versions[date] = versions[date] ? versions[date] + ', ' + label : label }
  return <section className="board" aria-label={t('Dashboard')} data-source={board.source}>
    <small role="status">{t('Last {days} full days, compared with the {days} days before', { days: board.days })} · {t('Read {time}', { time: new Date(board.at).toLocaleString(lang) })}
      {board.timeZone && ' · ' + board.timeZone}{board.until && ' · ' + t('Numbers up to {day}', { day: board.until })}</small>
    {board.notes.map(note => <small key={note} className="board-note">{t(boardNotes[note])}</small>)}
    {empty && <small className="board-note">{t('Connected. No full day has data yet; today’s visits are counted here from tomorrow.')}</small>}
    <div className="board-totals">{board.totals.map(total => <TotalTile key={total.metric} total={total}/>)}</div>
    {!empty && <div className="board-cards">{board.cards.map(card => <article className="surface-card" key={card.id} data-card={card.id}>
      <h2>{t(cards[card.id].title)}</h2>
      {!card.rows.length ? <p>{t('No data for these days.')}</p> : card.id === 'trend' ? <Trend card={card} versions={versions}/> : <Bars card={card}/>}
      {card.more && <small>{t('Top 10')}</small>}
    </article>)}</div>}
  </section>
}

interface SettingsProps { source: Source; settings: BoardSettings; busy: boolean; save(settings: BoardSettings): void }
export function BoardControls({ source, settings, busy, save, children }: SettingsProps & { children: ReactNode }) {
  const t = useText(dashboardMessages)
  const chosen = settings[source]
  const pick = (ids: CardId[]) => save({ ...settings, [source]: ids })
  const move = (id: CardId, by: number) => {
    const next = [...chosen], i = next.indexOf(id)
    next.splice(i, 1); next.splice(i + by, 0, id); pick(next)
  }
  return <>
    <div className="board-controls">
      <select aria-label={t('Period')} disabled={busy} value={settings.days} onChange={event => save({ ...settings, days: Number(event.target.value) as BoardSettings['days'] })}>
        {boardDays.map(days => <option key={days} value={days}>{t('Last {days} days', { days })}</option>)}</select>
      {children}
    </div>
    <details className="board-choose"><summary>{t('Choose and order the cards')} · {chosen.length}/{cardIds.length}</summary>
      <ul>{[...chosen, ...cardIds.filter(id => !chosen.includes(id))].map(id => { const on = chosen.includes(id), i = chosen.indexOf(id), name = t(cards[id].title)
        return <li key={id}><label><input type="checkbox" data-pick={id} checked={on} disabled={busy} onChange={() => pick(on ? chosen.filter(row => row !== id) : [...chosen, id])}/>{name}</label>
          {on && <><Button variant="icon" aria-label={t('Move {name} up', { name })} disabled={busy || i === 0} onClick={() => move(id, -1)}>↑</Button>
            <Button variant="icon" aria-label={t('Move {name} down', { name })} disabled={busy || i === chosen.length - 1} onClick={() => move(id, 1)}>↓</Button></>}</li> })}</ul>
    </details>
  </>
}

export const starterChanges: Ga4Change[] = [
  { kind: 'keyEvent', event: 'sign_up', counting: 'ONCE_PER_EVENT' }, { kind: 'keyEvent', event: 'generate_lead', counting: 'ONCE_PER_EVENT' },
  { kind: 'dimension', parameter: 'method', name: 'Sign-up method', scope: 'EVENT' }
]
export function describeChange(entry: Ga4Change, t: (key: string, params?: Record<string, string>) => string) {
  return entry.kind === 'keyEvent' ? t('Key event · {event}', { event: entry.event }) + ' · ' + t(entry.counting === 'ONCE_PER_EVENT' ? 'Every time' : 'Once per session')
    : t('Custom dimension · {name}', { name: entry.name }) + ' · ' + entry.parameter + ' · ' + t(entry.scope === 'EVENT' ? 'Event' : 'User')
}
export function Ga4SetupPanel({ setup, busy, serviceAccount, read, apply, allow, open }: { setup?: Ga4Setup; busy: boolean; serviceAccount: boolean
  read(): void; apply(changes: Ga4Change[]): void; allow(): void; open(): void }) {
  const t = useText(dashboardMessages)
  const [plan, setPlan] = useState<Ga4Change[]>([])
  const [kind, setKind] = useState<Ga4Change['kind']>('keyEvent')
  const [code, setCode] = useState(''), [name, setName] = useState(''), [option, setOption] = useState('ONCE_PER_EVENT'), [problem, setProblem] = useState('')
  const waiting = plan.filter(entry => !setup || !hasChange(setup, entry))
  const add = (input: unknown) => {
    try {
      const entry = parseChange(input)
      setPlan(now => now.some(row => changeKey(row) === changeKey(entry)) ? now : [...now, entry]); setCode(''); setName(''); setProblem('')
    } catch (error) { setProblem(clean(error)) }
  }
  return <section className="board-setup">
    <h2>{t('GA4 settings')}</h2>
    <p>{t('Key events mark what counts as a result. Custom dimensions let reports split by your own event details. Google has no interface for building reports on its site, so the dashboard lives here.')}</p>
    <div className="board-controls"><Button data-do="setup" disabled={busy} onClick={read}>{t(setup ? 'Read settings again' : 'Read current settings')}</Button>
      <Button disabled={busy} onClick={open}>{t('Open Google Analytics')}<Icon name="external" size={13}/></Button></div>
    {setup && <>
      <div className="surface-card board-now"><div><strong>{t('Key events')} · {setup.keyEvents.length}</strong>{setup.keyEvents.map(row => <small key={row.event}>{row.event}</small>)}</div>
        <div><strong>{t('Custom dimensions')} · {setup.dimensions.length}</strong>{setup.dimensions.map(row => <small key={row.scope + row.parameter}>{row.name} · {row.parameter}</small>)}</div></div>
      <div className="board-suggest"><small>{t('Suggestions')}</small>{starterChanges.filter(entry => !hasChange(setup, entry) && !plan.some(row => changeKey(row) === changeKey(entry)))
        .map(entry => <Button key={changeKey(entry)} disabled={busy} onClick={() => add(entry)}>+ {describeChange(entry, t)}</Button>)}</div>
      <form className="board-add" onSubmit={event => { event.preventDefault(); add(kind === 'keyEvent' ? { kind, event: code.trim(), counting: option } : { kind, parameter: code.trim(), name, scope: option }) }}>
        <select aria-label={t('Kind of setting')} value={kind} disabled={busy} onChange={event => { const next = event.target.value as Ga4Change['kind']; setKind(next); setOption(next === 'keyEvent' ? 'ONCE_PER_EVENT' : 'EVENT') }}>
          <option value="keyEvent">{t('Key event')}</option><option value="dimension">{t('Custom dimension')}</option></select>
        <input aria-label={t(kind === 'keyEvent' ? 'Event name' : 'Event parameter')} placeholder={kind === 'keyEvent' ? 'purchase' : 'plan_type'} value={code} disabled={busy} onChange={event => setCode(event.target.value)}/>
        {kind === 'dimension' && <input aria-label={t('Name in reports')} placeholder={t('Name in reports')} value={name} disabled={busy} onChange={event => setName(event.target.value)}/>}
        <select aria-label={t('Counting')} value={option} disabled={busy} onChange={event => setOption(event.target.value)}>{kind === 'keyEvent'
          ? <><option value="ONCE_PER_EVENT">{t('Every time')}</option><option value="ONCE_PER_SESSION">{t('Once per session')}</option></>
          : <><option value="EVENT">{t('Event')}</option><option value="USER">{t('User')}</option></>}</select>
        <Button type="submit" disabled={busy || !code.trim()}>{t('Add to plan')}</Button>
      </form>
      {problem && <Problem text={problem}/>}
      {waiting.length > 0 && <div className="surface-card board-plan"><strong>{t('Not sent yet')}</strong>
        <ul>{waiting.map(entry => <li key={changeKey(entry)}>{describeChange(entry, t)}<Button variant="icon" disabled={busy} aria-label={t('Remove {name}', { name: describeChange(entry, t) })}
          onClick={() => setPlan(plan.filter(row => row !== entry))}><Icon name="close" size={12}/></Button></li>)}</ul>
        <div className="board-controls"><Button variant="primary" data-do="apply" disabled={busy} onClick={() => apply(waiting)}>{t('Review and apply')}</Button>
          {!serviceAccount && <Button data-do="allow" disabled={busy} onClick={allow}>{t('Allow changes first (once)')}</Button>}</div>
        <small>{t('Reading needs the Viewer role. Changing needs the Editor role on the property and Google’s consent for changes.')}</small></div>}
    </>}
  </section>
}

export function PosthogPlaceForm({ view, busy, save, setKey, open }: { view: BoardView; busy: boolean; save(settings: BoardSettings): void; setKey(value: string | null): void
  open(page: 'key' | 'project', region: PosthogRegion): void }) {
  const t = useText(dashboardMessages)
  const { place } = view.settings
  const [region, setRegion] = useState<PosthogRegion>(place?.region ?? view.suggested?.region ?? 'us')
  const [project, setProject] = useState(place?.project ?? view.suggested?.project ?? '')
  const [key, setText] = useState('')
  const same = sameplace(place, { region, project })
  return <details className="board-place" open={!place || !view.key}><summary>{place && view.key ? 'PostHog ' + place.region.toUpperCase() + ' · ' + t('Project {id}', { id: place.project }) : t('Connect PostHog')}</summary>
    <div className="board-add"><select aria-label={t('PostHog region')} value={region} disabled={busy} onChange={event => setRegion(event.target.value as PosthogRegion)}>
      {posthogRegions.map(id => <option key={id} value={id}>{t(id === 'us' ? 'United States' : 'European Union')}</option>)}</select>
      <input aria-label={t('Project ID')} inputMode="numeric" placeholder={t('Project ID')} value={project} disabled={busy} onChange={event => setProject(event.target.value.trim())}/>
      <Button data-do="place" disabled={busy || !project || same} onClick={() => save({ ...view.settings, place: { region, project } })}>{t(same ? 'Saved' : 'Save project')}</Button>
      <Button disabled={busy} onClick={() => open('project', region)}>{t('Find the project ID')}<Icon name="external" size={13}/></Button></div>
    <div className="board-add"><input type="password" autoComplete="off" aria-label={t('PostHog personal API key')} placeholder={view.key ? t('Saved') : 'phx_…'} value={key} disabled={busy} onChange={event => setText(event.target.value)}/>
      <Button data-do="key" disabled={busy || !key} onClick={() => { setKey(key); setText('') }}>{t('Save key')}</Button>
      {view.key && <Button disabled={busy} onClick={() => setKey(null)}>{t('Remove key')}</Button>}
      <Button disabled={busy || !place} onClick={() => open('key', region)}>{t('Create a key')}<Icon name="external" size={13}/></Button></div>
    <small>{t('Give the key these scopes: query:read to show numbers here; dashboard:read, dashboard:write and insight:write only if Planaria should build a dashboard in PostHog. The key stays in the system keychain and is shared by the products of this profile.')}</small>
  </details>
}

interface Props { product: string; resources(): void; agents: Record<AgentKind, boolean>; activate(session: string): void }
export function Dashboards(props: Props) { return <ProductDashboards key={props.product} {...props}/> }

function ProductDashboards({ product, resources, agents, activate }: Props) {
  const t = useText(dashboardMessages)
  const [source, setSource] = useState<Source>('ga4')
  const [view, setView] = useState<BoardView>()
  const [boards, setBoards] = useState<Partial<Record<Source, Board>>>({})
  const [setup, setSetup] = useState<Ga4Setup>()
  const [own, setOwn] = useState<Record<string, OwnResult>>({}), [catalog, setCatalog] = useState<Ga4Catalog>()
  const [markers, setMarkers] = useState<Marker[]>([])
  const [found, setFound] = useState<Partial<Record<Source, Finding[]>>>({}), [listed, setListed] = useState<string[]>([]), [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [done, setDone] = useState('')
  useEffect(() => { let live = true; void api().view(product).then(next => { if (live) setView(next) }, problem => { if (live) setError(clean(problem)) }); return () => { live = false } }, [product])
  const act = async (name: string, work: () => Promise<unknown>, said = '') => {
    if (busy) return
    setBusy(name); setError(''); setDone('')
    try { await work(); setDone(said) } catch (problem) { setError(clean(problem)) } finally { setBusy('') }
  }
  // Numbers read with other settings would sit under the wrong heading.
  const save = (next: BoardSettings) => void act('save', async () => {
    const { online: _online, questions: _questions, reports: _reports, ...settings } = next
    setView(await api().save(product, settings)); setBoards({}); setFound({})
  })
  const read = () => void act('read', async () => { const board = await api().read(product, source); setBoards(now => ({ ...now, [source]: board }))
    if (board.own) setOwn(Object.fromEntries(board.own.map(row => [row.report.id, row])))
    const report = await api().report(product, source); setFound(now => ({ ...now, [source]: report.findings })); await marked() })
  const marked = async () => { const { tasks } = await window.planaria.tracker.view(product); setListed(tasks.flatMap(row => row.key && !row.outcome ? [row.key] : [])) }
  const board = boards[source], online = view?.settings.online
  const ready = source === 'bigquery' ? !!view?.google && !!view.settings.warehouse : source === 'ga4' ? !!view?.binding : !!view?.settings.place && view.key
  return <div className="boards" aria-busy={!!busy}>
    <div className="board-sources" role="group" aria-label={t('Source of the numbers')}>
      {sources.map(id => <Button key={id} data-source={id} aria-pressed={source === id} disabled={!!busy} onClick={() => { setSource(id); setError(''); setDone('') }}>{sourceNames[id]}</Button>)}
    </div>
    <SourceSkills source={source} busy={!!busy} fail={error => setError(clean(error))}/>
    {view && <>
      {source === 'bigquery' ? <WarehouseForm key={JSON.stringify(view.settings.warehouse)} view={view} busy={!!busy} resources={resources} save={warehouse => save({ ...view.settings, warehouse })}/> : source === 'ga4' ? <div className="ga4-property"><Icon name="link" size={17}/><div>{view.binding
        ? <><strong>{t('Property {id}', { id: view.binding.propertyId })}</strong><small>{view.binding.serviceAccount ?? view.binding.account}</small></>
        : <><strong>{t('No GA4 property connected')}</strong><small>{t('Connect one in Resources with the GA4 Data API.')}</small></>}</div>
        <Button disabled={!!busy} onClick={resources}>{t('Resources')}<Icon name="arrow" size={13}/></Button></div>
        : <PosthogPlaceForm key={JSON.stringify(view.settings.place)} view={view} busy={!!busy} save={save} open={(page, region) => void act('open', () => api().open(product, page, region))}
          setKey={value => void act('key', async () => { await window.planaria.publish.posthogKey(value); setView(await api().view(product)) })}/>}
      <BoardControls source={source} settings={view.settings} busy={!!busy} save={save}>
        <Button variant="primary" data-do="read" disabled={!!busy || !ready} onClick={read}>{t(busy === 'read' ? 'Reading…' : board ? 'Read again' : 'Read the numbers')}</Button>
      </BoardControls>
    </>}
    {error && <Problem text={error}/>}
    {done && <small role="status">{t(done)}</small>}
    {source !== 'bigquery' && view && <LiveView key={source} product={product} source={source} ready={!busy && ready} fail={error => setError(clean(error))}/>}
    {board && <BoardResults board={board} markers={markers}/>}
    {view && source === 'ga4' && <OwnReports reports={view.settings.reports ?? []} days={view.settings.days} results={own} catalog={catalog?.propertyId === view.binding?.propertyId ? catalog : undefined} busy={!!busy} ready={ready}
      save={async reports => { let done = false; await act('reports', async () => { setView(await api().reports(product, reports)); done = true }); return done }}
      run={id => void act('run-own', async () => { const result = await api().runReport(product, id); setOwn(now => ({ ...now, [id]: result })) })}
      load={() => void act('fields', async () => setCatalog(await api().fields(product)), 'All fields of the property are listed.')}/>}
    {board && found[source] && <Findings found={found[source]!} listed={listed} busy={!!busy} take={row => void act('take', async () => { await window.planaria.tracker.take(product, source, row.key); await marked() }, 'It is on the task list.')}
      copy={() => void act('copy', async () => navigator.clipboard.writeText((await api().report(product, source)).text), 'Copied.')} save={() => void act('save-report', () => api().saveReport(product, source))}/>}
    {view && source === 'bigquery' && <Questions view={view} busy={!!busy} ready={ready} answers={answers} remove={id => void act('question', async () => setView(await api().unquestion(product, id)))}
      add={async question => { let done = false; await act('question', async () => { setView(await api().question(product, question)); done = true }); return done }}
      ask={id => void act('ask', async () => { const answer = await api().ask(product, id); setAnswers(now => ({ ...now, [id]: answer })) })}/>}
    {view && source === 'bigquery' && <small>{t('Versions are compared under Google Analytics 4 or PostHog, which say in which time zone they count a day.')}</small>}
    {view && source !== 'bigquery' && <Loop product={product} source={source} ready={!busy && !!ready} board={board} agents={agents} activate={activate} shown={setMarkers}/>}
    {view && source === 'posthog' && <section className="board-setup"><h2>{t('Dashboard in PostHog')}</h2>
      <p>{t(online ? 'Planaria made a dashboard with {count} charts in your project.' : 'Optional. Planaria can build a dashboard with the same cards in your PostHog project, for people who work there.', { count: String(Object.keys(online?.charts ?? {}).length) })}</p>
      <div className="board-controls"><Button data-do="build" disabled={!!busy || !ready || !view.settings.posthog.length} onClick={() => void act('build', async () => setView(await api().build(product)), 'The PostHog dashboard is ready.')}>
        {t(busy === 'build' ? 'Working…' : online ? 'Add missing charts' : 'Create the dashboard')}</Button>
        {online && <Button data-do="open-online" disabled={!!busy} onClick={() => void act('open', () => api().open(product, 'dashboard'))}>{t('Open in PostHog')}<Icon name="external" size={13}/></Button>}</div></section>}
    {view?.binding && source === 'ga4' && <Ga4SetupPanel setup={setup} busy={!!busy} serviceAccount={!!view.binding.serviceAccount}
      read={() => void act('setup', async () => setSetup(await api().setup(product)))}
      apply={changes => void act('apply', async () => { setSetup(await api().apply(product, changes)); setCatalog(undefined) }, 'Google Analytics lists every change.')}
      allow={() => void act('allow', () => api().allowChanges(product), 'Google accepted the sign-in for changes.')}
      open={() => void act('open', () => api().open(product, 'analytics'))}/>}
    {source === 'ga4' && <details className="board-single"><summary>{t('Run a single GA4 report')}</summary><Ga4Reports product={product} resources={resources}/></details>}
  </div>
}

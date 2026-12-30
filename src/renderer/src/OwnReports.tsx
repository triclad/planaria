import { Button } from './ui'
import { useState } from 'react'
import { boardDays, commonFields, describeReport, fieldLabel, filterMatches, matchNames, reportCharts, reportLimit, reportMetrics,
  type BoardDays, type FilterMatch, type Ga4Catalog, type Ga4CatalogField, type NumberKind, type OwnReport, type OwnResult, type ReportChart } from '../../main/domain/dashboard'
import { dashboardMessages } from '../../main/domain/locales/dashboard'
import { Trend } from './Dashboards'
import { ErrorText } from './ErrorText'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'

export type Draft = Omit<OwnReport, 'id'> & { id?: string }
const chartNames: Record<ReportChart, string> = { line: 'Line by day', bars: 'Bars', table: 'Table' }
const noteTexts = { thresholded: 'Google hides small numbers for privacy, so some rows may be missing.', sampled: 'Google used a sample of the data.', otherRow: 'Google combined some rows into “(other)”.' }

function useFormat(currency?: string) {
  const lang = useLanguage(), t = useText(dashboardMessages)
  return (value: number, kind: NumberKind = 'number') => kind === 'percent' ? value.toLocaleString(lang, { style: 'percent', maximumFractionDigits: 1 })
    : kind === 'money' && currency ? value.toLocaleString(lang, { style: 'currency', currency })
    : kind === 'seconds' ? t('{count} s', { count: value.toLocaleString(lang, { maximumFractionDigits: 1 }) }) : value.toLocaleString(lang, { maximumFractionDigits: 2 })
}

export function OwnResultView({ result }: { result: OwnResult }) {
  const t = useText(dashboardMessages), lang = useLanguage(), format = useFormat(result.currency)
  const { report, rows, kinds } = result, names = report.metrics.map(row => fieldLabel(row, t)), by = fieldLabel(report.dimension, t)
  if (result.error) return <div className="error" role="alert">{Object.hasOwn(dashboardMessages, result.error) ? t(result.error) : <ErrorText message={result.error}/>}</div>
  const max = Math.max(0, ...rows.map(row => row.values[0]))
  return <>
    <small role="status">{t('Read {time}', { time: new Date(result.at).toLocaleString(lang) })}{result.timeZone && ' · ' + result.timeZone}</small>
    {result.notes.map(note => <small key={note} className="board-note">{t(noteTexts[note])}</small>)}
    {!rows.length ? <p>{t('No data for these days.')}</p>
      : report.chart === 'line' ? <Trend card={{ id: 'trend', metrics: report.metrics.map(row => row.id), rows, more: false }} own={{ title: report.name, by, names, format: (value, i) => format(value, kinds[i]) }}/>
      : <div className="board-scroll own-table"><table><thead><tr><th scope="col">{by}</th>{names.map((name, i) => <th key={i} scope="col">{name}</th>)}</tr></thead>
        <tbody>{rows.map((row, n) => <tr key={n}><th scope="row">{row.label || t('(not set)')}{report.chart === 'bars' && max > 0 && row.values[0] > 0 && <i style={{ width: row.values[0] / max * 100 + '%' }}/>}</th>
          {row.values.map((value, i) => <td key={i}>{format(value, kinds[i])}</td>)}</tr>)}</tbody></table></div>}
    {result.more && <small>{t('Only the first rows are shown.')}</small>}
  </>
}

/** Fields of one list by Google's own groups. A field that is chosen but not listed stays selectable. */
function Choice({ label, fields, value, empty, taken = [], busy, pick }: { label: string; fields: Ga4CatalogField[]; value?: { id: string; name: string }; empty?: string; taken?: string[]; busy: boolean; pick(field?: { id: string; name: string }): void }) {
  const t = useText(dashboardMessages)
  const groups = new Map<string, Ga4CatalogField[]>()
  for (const row of fields) if (!taken.includes(row.id)) { const group = row.custom ? 'Your own fields' : row.group; groups.set(group, [...groups.get(group) ?? [], row]) }
  const order = [...groups].sort(([a], [b]) => Number(b === 'Your own fields') - Number(a === 'Your own fields'))
  return <select aria-label={label} disabled={busy} value={value?.id ?? ''} onChange={event => { const row = fields.find(entry => entry.id === event.target.value); pick(row && { id: row.id, name: row.name }) }}>
    {(empty || !value) && <option value="">{empty ?? t('Choose')}</option>}
    {value && !fields.some(row => row.id === value.id) && <option value={value.id}>{fieldLabel(value, t)}</option>}
    {order.map(([group, rows]) => <optgroup key={group} label={Object.hasOwn(dashboardMessages, group) ? t(group) : group}>{rows.map(row => <option key={row.id} value={row.id}>{fieldLabel(row, t)}</option>)}</optgroup>)}
  </select>
}

export function ReportForm({ start, catalog, busy, ready, load, save, cancel }: { start?: OwnReport; catalog?: Ga4Catalog; busy: boolean; ready: boolean; load(): void; save(draft: Draft): void; cancel(): void }) {
  const t = useText(dashboardMessages)
  const [name, setName] = useState(start?.name ?? ''), [chart, setChart] = useState<ReportChart>(start?.chart ?? 'bars')
  const [dimension, setDimension] = useState(start?.dimension), [metrics, setMetrics] = useState(start?.metrics ?? [])
  const [field, setField] = useState(start?.filter?.field), [match, setMatch] = useState<FilterMatch>(start?.filter?.match ?? 'contains'), [value, setValue] = useState(start?.filter?.value ?? '')
  const [days, setDays] = useState<BoardDays | undefined>(start?.days)
  // Common fields come first, then everything else the property has.
  const all = (kind: 'dimensions' | 'metrics') => [...commonFields[kind], ...(catalog?.[kind] ?? []).filter(row => !commonFields[kind].some(known => known.id === row.id))]
  const metric = (at: number, next?: { id: string; name: string }) => setMetrics(next ? [...metrics.slice(0, at), next, ...metrics.slice(at + 1)] : metrics.filter((_, i) => i !== at))
  const line = dimension?.id === 'date', shown = chart === 'line' && !line ? 'bars' : chart
  const complete = name.trim() && dimension && metrics.length && (!field || value.trim())
  return <form className="question-form own-form" aria-label={t(start ? 'Edit the report' : 'New report')} onSubmit={event => { event.preventDefault()
    if (complete) save({ ...(start ? { id: start.id } : {}), name, chart: shown, dimension, metrics, ...(field ? { filter: { field, match, value } } : {}), ...(days ? { days } : {}) }) }}>
    <label>{t('Name')}<input aria-label={t('Name')} maxLength={80} value={name} disabled={busy} placeholder={t('Sign-ups by campaign')} onChange={event => setName(event.target.value)}/></label>
    <label>{t('Split by')}<Choice label={t('Split by')} fields={all('dimensions')} value={dimension} busy={busy} pick={next => { setDimension(next); if (next?.id === 'date') setChart('line') }}/></label>
    <div className="own-field"><span>{t('Numbers')}</span>{Array.from({ length: Math.min(reportMetrics, metrics.length + 1) }, (_, at) =>
      <Choice key={at} label={t('Number {count}', { count: at + 1 })} fields={all('metrics')} value={metrics[at]} empty={at ? t(metrics[at] ? 'Leave out' : 'Add another number') : undefined} taken={metrics.filter((_, i) => i !== at).map(row => row.id)} busy={busy} pick={next => metric(at, next)}/>)}</div>
    <div className="own-field"><span>{t('Only rows where')}</span><Choice label={t('Filter field')} fields={all('dimensions')} value={field} empty={t('No filter')} busy={busy} pick={setField}/>
      {field && <><select aria-label={t('Filter rule')} value={match} disabled={busy} onChange={event => setMatch(event.target.value as FilterMatch)}>{filterMatches.map(id => <option key={id} value={id}>{t(matchNames[id])}</option>)}</select>
        <input aria-label={t('Filter text')} maxLength={200} value={value} disabled={busy} onChange={event => setValue(event.target.value)}/></>}</div>
    <div className="own-field"><span>{t('Show as')}</span><select aria-label={t('Show as')} value={shown} disabled={busy} onChange={event => setChart(event.target.value as ReportChart)}>{reportCharts.filter(id => id !== 'line' || line).map(id => <option key={id} value={id}>{t(chartNames[id])}</option>)}</select>
      <select aria-label={t('Period of the report')} value={days ?? ''} disabled={busy} onChange={event => setDays(boardDays.find(count => String(count) === event.target.value))}><option value="">{t('Same period as the dashboard')}</option>{boardDays.map(count => <option key={count} value={count}>{t('Last {days} days', { days: count })}</option>)}</select></div>
    <div className="board-controls"><Button type="submit" variant="primary" data-do="save-own" disabled={busy || !complete}>{t(start ? 'Save changes' : 'Save as a card')}</Button><Button disabled={busy} onClick={cancel}>{t('Cancel')}</Button>
      <Button data-do="fields" disabled={busy || !ready} onClick={load}>{t(catalog ? 'Read the fields again' : 'Load all fields of this property')}</Button></div>
    <small>{t(catalog ? '{count} fields are listed, with your custom dimensions and metrics. A new custom dimension can take a day or two to show values.' : 'Common fields are listed. Load all fields to use your custom dimensions and metrics.', { count: catalog ? catalog.dimensions.length + catalog.metrics.length : 0 })}</small>
  </form>
}

interface Props { reports: OwnReport[]; days: BoardDays; results: Record<string, OwnResult>; catalog?: Ga4Catalog; busy: boolean; ready: boolean
  /** Resolves to whether it was saved, so a refused form keeps what was typed. */
  save(reports: Draft[]): Promise<boolean>; run(id: string): void; load(): void }
export function OwnReports({ reports, days, results, catalog, busy, ready, save, run, load }: Props) {
  const t = useText(dashboardMessages)
  const [editing, setEditing] = useState<string>()
  const form = (start?: OwnReport) => <ReportForm key={start?.id ?? 'new'} start={start} catalog={catalog} busy={busy} ready={ready} load={load} cancel={() => setEditing(undefined)}
    save={draft => void save(start ? reports.map(row => row.id === start.id ? draft : row) : [...reports, draft]).then(done => { if (done) setEditing(undefined) })}/>
  const move = (at: number, by: number) => { const next = [...reports]; next.splice(at + by, 0, ...next.splice(at, 1)); void save(next) }
  return <section className="board-setup own-reports" aria-label={t('Your reports')}>
    <h2>{t('Your reports')} · {reports.length}/{reportLimit}</h2>
    <p>{t('Put a report together from the fields of your GA4 property. It is saved as a card of this product. Reading asks you first; nothing changes in Google Analytics.')}</p>
    {reports.map((report, at) => { const result = results[report.id]
      // A result of other settings would sit under the wrong heading.
      const current = result && JSON.stringify(result.report) === JSON.stringify(report) && result.days === (report.days ?? days)
      return editing === report.id ? <div key={report.id}>{form(report)}</div> : <article key={report.id} className="surface-card loop-result" data-own={report.id}>
        <div className="own-head"><span><strong>{report.name}</strong><small>{describeReport(report, days, t)}</small></span>
          <Button data-do="run-own" disabled={busy || !ready} onClick={() => run(report.id)}>{t(current ? 'Read again' : 'Read')}</Button>
          <Button data-do="edit-own" disabled={busy} onClick={() => setEditing(report.id)}>{t('Edit')}</Button>
          <Button variant="icon" aria-label={t('Move {name} up', { name: report.name })} disabled={busy || at === 0} onClick={() => move(at, -1)}>↑</Button>
          <Button variant="icon" aria-label={t('Move {name} down', { name: report.name })} disabled={busy || at === reports.length - 1} onClick={() => move(at, 1)}>↓</Button>
          <Button variant="icon" data-do="remove-own" aria-label={t('Remove {name}', { name: report.name })} disabled={busy} onClick={() => void save(reports.filter(row => row.id !== report.id))}><Icon name="close" size={12}/></Button></div>
        {current && <OwnResultView result={result}/>}
      </article> })}
    {editing === 'new' ? form() : reports.length < reportLimit && <div className="board-controls"><Button data-do="new-own" disabled={busy} onClick={() => setEditing('new')}>{t('New report')}</Button></div>}
  </section>
}

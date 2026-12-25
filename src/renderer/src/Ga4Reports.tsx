import { ErrorText } from './ErrorText'
import { useEffect, useState } from 'react'
import { ga4Days, ga4Templates, type Ga4Binding, type Ga4Config, type Ga4Report } from '../../main/domain/ga4'
import { ga4Field, toolsMessages } from '../../main/domain/locales/tools'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'
import './ga4.css'

// GA4 date dimensions are calendar dates in the property's time zone, not UTC instants.
function dimension(field: string, value: string, language: string) {
  return field === 'date' ? value.replace(/^(\d{4})(\d{2})(\d{2})$/, language === 'en' ? '$1-$2-$3' : '$1年$2月$3日') : value
}

export function matchesSelection(result: Ga4Report, binding: Ga4Binding, config: Ga4Config) {
  return result.propertyId === binding.propertyId && result.config.template === config.template && result.config.days === config.days
}

export function Ga4Results({ report }: { report: Ga4Report }) {
  const t = useText(toolsMessages)
  const lang = useLanguage()
  const label = (field: string) => ga4Field(lang, field)
  const [metric, setMetric] = useState(1)
  const { rows, rowCount, headers } = report
  // A user may occur in more than one row. Compare individual values without summing users.
  const max = Math.max(0, ...rows.map(row => Number(row[metric])))
  return <section className="ga4-results" aria-label={t('GA4 results')}>
    <div className="ga4-summary">
      <strong role="status">{rows.length < rowCount ? t('Showing {count} of {total} rows', { count: rows.length, total: rowCount }) :
        rows.length === 1 ? t('1 row') : t('{count} rows', { count: rows.length })}</strong>
      <small>{t('Fetched {time} · local time', { time: new Date(report.at).toLocaleString(lang) })}</small>
    </div>
    {report.timeZone && <small>{t('Property time zone · {zone}', { zone: report.timeZone })}</small>}
    {report.thresholded && <small className="ga4-note">{t('GA4 may hide low-volume rows for privacy.')}</small>}
    {report.sampled && <small className="ga4-note">{t('GA4 used sampled data.')}</small>}
    {report.otherRow && <small className="ga4-note">{t('GA4 grouped some values into the “(other)” row.')}</small>}
    {!rows.length ? <p>{t('No data for this range. Try a longer range or check the property in Resources.')}</p> : <>
      <small>{t('Select a metric heading to compare values with the largest value shown.')}</small>
      <div className="ga4-scroll" role="region" aria-label={t('Report data')} tabIndex={0}>
        <table aria-label={t('{template} · {days} full days', { template: t(ga4Templates[report.config.template].title), days: report.config.days })}>
          <thead><tr>
            <th scope="col">{label(headers[0])}</th>
            {headers.slice(1).map((field, i) => <th key={field} scope="col">
              <button type="button" aria-pressed={metric === i + 1} onClick={() => setMetric(i + 1)}>{label(field)}</button>
            </th>)}
          </tr></thead>
          <tbody>{rows.map((row, i) => <tr key={i}>
            <th scope="row"><bdi>{dimension(headers[0], row[0], lang)}</bdi></th>
            {row.slice(1).map((value, j) => <td key={headers[j + 1]}>
              {j + 1 === metric && max > 0 && <span className="ga4-bar" aria-hidden="true"
                style={{ width: (100 * Number(value) / max) + '%' }}/>}
              <span>{value}</span>
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>
}

interface FormProps {
  binding?: Ga4Binding
  config: Ga4Config
  busy?: 'save' | 'run'
  resources(): void
  change(config: Ga4Config): void
  save(): void
  run(): void
}

export function Ga4Form({ binding, config, busy, resources, change, save, run }: FormProps) {
  const t = useText(toolsMessages)
  const lang = useLanguage()
  const label = (field: string) => ga4Field(lang, field)
  const selected = ga4Templates[config.template]
  return <>
    <div className="ga4-property">
      <Icon name="link" size={17}/>
      <div>{binding ? <>
        <strong>{t('Property {id}', { id: binding.propertyId })}</strong>
        <small>{t('Google account')} · {binding.account}</small>
        {binding.serviceAccount && <small>{t('Service account')} · {binding.serviceAccount}</small>}
        {binding.quotaProject && <small>{t('Quota project')} · {binding.quotaProject}</small>}
      </> : <>
        <strong>{t('Choose a GA4 property')}</strong>
        <small>{t('Bind a property in Resources to run a report. You can save settings now.')}</small>
      </>}</div>
      <button type="button" disabled={!!busy} onClick={resources}>{t('Resources')}<Icon name="arrow" size={13}/></button>
    </div>
    <div className="ga4-fields">
      <label>{t('Report template')}
        <select aria-label={t('Report template')} disabled={!!busy} value={config.template}
          onChange={e => change({ ...config, template: e.target.value as Ga4Config['template'] })}>
          {Object.entries(ga4Templates).map(([id, template]) => <option key={id} value={id}>{t(template.title)}</option>)}
        </select>
      </label>
      <label>{t('Date range')}
        <select aria-label={t('Date range')} disabled={!!busy} value={config.days}
          onChange={e => change({ ...config, days: Number(e.target.value) as Ga4Config['days'] })}>
          {ga4Days.map(days => <option key={days} value={days}>{t('Last {days} full days', { days })}</option>)}
        </select>
      </label>
    </div>
    <div className="ga4-columns"><strong>{label(selected.dimension)}</strong>
      <small>{selected.metrics.map(label).join(' · ')}</small></div>
    <small>{t('Through yesterday in the property’s time zone. Planaria saves only the settings locally for this product. Running a report uses GA4 Data API quota.')}</small>
    <div className="ga4-actions">
      <button type="button" disabled={!!busy} onClick={save}>{t(busy === 'save' ? 'Saving…' : 'Save report')}</button>
      <button type="button" className="primary" disabled={!!busy || !binding} onClick={run}>
        {t(busy === 'run' ? 'Running…' : 'Run report')}<Icon name="arrow" size={14}/>
      </button>
    </div>
  </>
}

interface Props { product: string; resources(): void }

// The product key discards both the saved form snapshot and any in-memory results on switch.
export function Ga4Reports(props: Props) {
  return <ProductReports key={props.product} {...props}/>
}

const message = (error: unknown) => error instanceof Error
  ? error.message.replace(/^.*Error: /, '') : 'Could not load the report. Check this product’s GA4 binding.'

function ProductReports({ product, resources }: Props) {
  const t = useText(toolsMessages)
  const [view, setView] = useState<{binding?: Ga4Binding; config: Ga4Config}>()
  const [busy, setBusy] = useState<FormProps['busy']>()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [report, setReport] = useState<Ga4Report>()
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let current = true
    setError('')
    void window.planaria.ga4.view(product).then(data => {
      if (current) setView(data)
    }, error => { if (current) setError(message(error)) })
    return () => { current = false }
  }, [product, retry])

  async function act(op: 'save' | 'run') {
    if (!view || busy) return
    const { config, binding } = view
    setBusy(op)
    setError('')
    setSaved(false)
    try {
      if (op === 'save') {
        const stored = await window.planaria.ga4.save(product, config)
        setView({ ...view, config: stored })
        setSaved(true)
      } else if (binding) {
        setReport(undefined)
        const result = await window.planaria.ga4.run(product, config, binding)
        if (!matchesSelection(result, binding, config)) {
          throw new Error('The result does not match the selected property and report. Check Resources before retrying.')
        }
        setReport(result)
      }
    } catch (e) { setError(message(e)) }
    finally { setBusy(undefined) }
  }

  return <div className="ga4-reports" aria-busy={!!busy}>
    {view ? <Ga4Form {...view} busy={busy} resources={resources}
      change={config => { setView({ ...view, config }); setReport(undefined); setError(''); setSaved(false) }}
      save={() => void act('save')} run={() => void act('run')}/> :
      !error && <small role="status">{t('Loading report settings…')}</small>}
    {error && <div className="error" role="alert"><ErrorText message={error}/>
      {!view && <button onClick={() => setRetry(i => i + 1)}>{t('Try again')}</button>}
    </div>}
    {saved && <small role="status">{t('Report settings saved for this product in this profile.')}</small>}
    {report && <Ga4Results report={report}/>}
  </div>
}

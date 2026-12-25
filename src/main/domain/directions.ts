import { platforms, type Platform } from './journey'
import { estimatedCalls, isSample, researchSpent, marketSources, summarize, type MarketDataset, type MarketRow, type MarketSummary } from './market'

// A direction is the owner's one-line bet ("tools for reptile keepers"). It holds a few candidates, each with its own
// market data. Planaria scores candidates the same way from that data and writes a structured report; the owner picks
// one, and it becomes an idea that continues through the product journey.

export interface DirectionDraft {
  title: string
  brief: string
  platforms: Platform[]
  /** Free text: countries or regions the owner targets. */
  markets: string
  /** Paid-test budget per candidate, in USD. */
  budget?: number
}
export interface Candidate {
  id: string
  title: string
  note: string
  /** The idea this candidate became, once chosen or linked. */
  idea?: string
}
export interface DirectionRef { id: string; revision: number }
/** An MCP research run for one candidate. The session runs in a terminal; its result is loaded when it ends. */
export interface MarketStudy {
  candidate: string
  job: string
  session: string
  server: string
  agent: string
  capUsd: number
  /** False when the owner allowed research on a server whose prices Planaria cannot check. */
  capped?: boolean
  /** The owner let estimate-only quotes run. */
  estimates?: boolean
  at: number
  /** Set once its market.json became a data set. */
  dataset?: string
}
export interface Direction extends DirectionRef {
  draft: DirectionDraft
  candidates: Candidate[]
  datasets: MarketDataset[]
  studies?: MarketStudy[]
  chosen?: string
  reportAt?: number
  updatedAt: number
}

/** The settings of the last research on this direction, to start the next one from. */
export function lastStudySettings(direction: Pick<Direction, 'studies'> | undefined) {
  const last = [...(direction?.studies ?? [])].sort((a, b) => b.at - a.at)[0]
  return last && { server: last.server, agent: last.agent, capUsd: last.capUsd, estimates: last.estimates === true }
}

export const blankDirection: DirectionDraft = { title: '', brief: '', platforms: ['web', 'android'], markets: '', budget: 200 }

const text = (value: unknown, limit: number, field: string) => {
  if (typeof value !== 'string' || value.length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    throw new Error('Use plain text within the field limits: ' + field + '.')
  return value.trim()
}
export function parseDirection(value: unknown): DirectionDraft {
  const v = value as Partial<DirectionDraft> | null
  if (!v || typeof v !== 'object') throw new Error('Describe the direction.')
  const title = text(v.title, 120, 'title')
  if (!title || /[\r\n]/.test(title)) throw new Error('Give the direction a short title.')
  const chosen = Array.isArray(v.platforms) ? platforms.filter(p => v.platforms!.includes(p)) : []
  if (!chosen.length || chosen.length !== v.platforms!.length) throw new Error('Choose at least one supported platform.')
  const budget = v.budget === undefined || v.budget === null ? undefined : v.budget
  if (budget !== undefined && (typeof budget !== 'number' || !Number.isFinite(budget) || budget < 0 || budget > 1e6))
    throw new Error('Set the test budget as a number of US dollars.')
  return { title, brief: text(v.brief, 2000, 'brief'), platforms: chosen, markets: text(v.markets, 200, 'markets'), ...(budget !== undefined ? { budget } : {}) }
}
export function parseCandidate(value: unknown): Pick<Candidate, 'title' | 'note'> {
  const v = value as Partial<Candidate> | null
  const title = text(v?.title, 120, 'title')
  if (!title || /[\r\n]/.test(title)) throw new Error('Give the candidate a short title.')
  return { title, note: text(v?.note ?? '', 1000, 'note') }
}

/**
 * Scores run 0–5. They compare candidates within one direction; they are not forecasts. A part is null when no source
 * returned the numbers it needs: missing revenue is shown as missing, never scored as 0 and never estimated.
 */
export interface CandidateScore {
  demand: number | null
  revenue: number | null
  openness: number | null
  /** Weighted over the parts that have data; null when none has. */
  total: number | null
  /** No data, or only fictional sample data. */
  basis: 'none' | 'sample' | 'data'
  summary?: MarketSummary
  reasons: string[]
  params: Record<string, string | number>[]
}

const scale = (value: number, low: number, high: number) =>
  value <= 0 ? 0 : Math.max(0, Math.min(5, ((Math.log10(value) - low) / (high - low)) * 5))
const round = (n: number) => Math.round(n * 10) / 10
const weights = { demand: 0.35, revenue: 0.4, openness: 0.25 }

export function scoreCandidate(datasets: MarketDataset[], rows: MarketRow[]): CandidateScore {
  if (!datasets.length || !rows.length)
    return { demand: null, revenue: null, openness: null, total: null, basis: 'none', reasons: ['No market data yet.'], params: [{}] }
  const summary = summarize(rows)
  const reasons: string[] = ['{apps} apps from {publishers} publishers.']
  const params: Record<string, string | number>[] = [{ apps: summary.apps, publishers: summary.publishers }]
  const say = (reason: string, values: Record<string, string | number> = {}) => { reasons.push(reason); params.push(values) }
  // Period magnitudes: 1k downloads → 0, 10M → 5. Lifetime store installs: 10k → 0, 100M → 5. $1k revenue → 0, $10M → 5.
  let demand: number | null = null
  if (summary.downloads !== undefined) demand = round(scale(summary.downloads, 3, 7))
  else if (summary.installs !== undefined) {
    demand = round(scale(summary.installs, 4, 8))
    say('Demand uses public store install counts (lifetime lower bounds), not downloads.')
  }
  const revenue = summary.revenue !== undefined ? round(scale(summary.revenue, 3, 7)) : null
  if (revenue === null) say('Revenue: no source returned revenue for these apps. It is left out of the score, not counted as 0.')
  // A market where the top three hold everything is hard to enter.
  const openness = summary.top3Share !== undefined ? round(5 * (1 - summary.top3Share)) : null
  if (summary.top3Share !== undefined) say('The top three hold {share}% of the market.', { share: Math.round(summary.top3Share * 100) })
  if (summary.revenuePerDownload !== undefined) say('About ${value} revenue per download.', { value: summary.revenuePerDownload.toFixed(2) })
  const g = summary.signals
  if (g.priced) say('Indirect signal, not revenue: {paid} of {priced} apps charge up front.', { paid: g.paid, priced: g.priced })
  if (g.iapKnown) say('Indirect signal, not revenue: {iap} of {known} apps sell in-app purchases.', { iap: g.iap, known: g.iapKnown })
  if (g.advertised) say('Indirect signal, not revenue: {count} apps run ads; the longest has run {days} days.', { count: g.advertised, days: g.longestAdDays ?? 0 })
  if (g.rating !== undefined) say('Indirect signal: average rating {rating} from {reviews} reviews.', { rating: g.rating, reviews: g.reviews ?? 0 })
  const parts = ([['demand', demand], ['revenue', revenue], ['openness', openness]] as const).filter(([, v]) => v !== null)
  const weight = parts.reduce((s, [k]) => s + weights[k], 0)
  const total = parts.length ? round(parts.reduce((s, [k, v]) => s + weights[k] * v!, 0) / weight) : null
  return { demand, revenue, openness, total, basis: datasets.every(isSample) ? 'sample' : 'data', summary, reasons, params }
}

/** The structured report. Planaria writes it locally; an agent-written one must pass parseReport. */
export interface DirectionReport {
  version: 1
  direction: string
  generatedAt: number
  /** True when any score rests on fictional sample data. */
  sample: boolean
  budget?: number
  candidates: {
    id: string
    title: string
    score: Omit<CandidateScore, 'summary' | 'params' | 'reasons'> & { reasons: string[] }
    top: { app: string; publisher?: string; downloads?: number; revenue?: number; installs?: number }[]
    sources: { label: string; source: MarketDataset['source']; importedAt: number; rows: number; digest?: string; spentUsd?: number; estimated?: number; guarded?: boolean; refused?: number }[]
    unknowns?: string[]
  }[]
  recommendation?: { candidate: string; reason: string }
  stop: string
}

export function buildReport(direction: Direction, rows: (dataset: MarketDataset) => MarketRow[], now: number,
  t: (key: string, params?: Record<string, string | number>) => string = key => key): DirectionReport {
  const scored = direction.candidates.map(candidate => {
    // Fictional rows never mix with imported ones: once a candidate has real data, its samples are ignored.
    const all = direction.datasets.filter(d => d.candidate === candidate.id)
    const real = all.filter(d => !isSample(d))
    const sets = real.length ? real : all
    const score = scoreCandidate(sets, sets.flatMap(rows))
    return {
      id: candidate.id, title: candidate.title,
      score: { demand: score.demand, revenue: score.revenue, openness: score.openness, total: score.total, basis: score.basis,
        reasons: score.reasons.map((r, i) => t(r, score.params[i])) },
      top: score.summary?.top.slice(0, 3) ?? [],
      sources: sets.map(d => ({ label: d.label, source: d.source, importedAt: d.importedAt, rows: d.rows, ...(d.digest ? { digest: d.digest } : {}),
        ...(d.research ? { spentUsd: researchSpent(d.research.cost), estimated: estimatedCalls(d.research.cost).length,
          ...(d.research.cost.guard ? { guarded: true, ...(d.research.cost.guard.refused ? { refused: d.research.cost.guard.refused } : {}) } : {}) } : {}) })),
      ...(sets.some(d => d.research?.unknowns.length) ? { unknowns: sets.flatMap(d => d.research?.unknowns ?? []).slice(0, 20) } : {})
    }
  })
  const ranked = scored.filter(c => c.score.basis !== 'none' && c.score.total !== null).sort((a, b) => b.score.total! - a.score.total!)
  const best = ranked[0]
  const budget = direction.draft.budget
  return {
    version: 1, direction: direction.draft.title, generatedAt: now,
    sample: scored.some(c => c.score.basis === 'sample'),
    ...(budget !== undefined ? { budget } : {}),
    candidates: scored,
    ...(best ? { recommendation: { candidate: best.id, reason: best.score.basis === 'sample'
      ? t('Highest score, but only on fictional sample data. Import real data before deciding.')
      : best.score.revenue === null
        ? t('Highest score on the data available. Revenue is missing, so confirm it with a paid test before building.')
        : t('Highest combined score of demand, revenue and room to enter.') } } : {}),
    stop: budget
      ? t('Run a paid test with up to ${budget}. Stop if the cost per install is above the revenue per download you measured.', { budget })
      : t('Set a paid-test budget and a cost-per-install ceiling before building.')
  }
}

const isNum = (n: unknown, max = 1e13) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max
const isPart = (n: unknown) => n === null || isNum(n, 5)
const optNum = (n: unknown) => n === undefined || isNum(n)
const isStr = (s: unknown, max: number) => typeof s === 'string' && s.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s)

/** Validate a report that came from a file or an agent. Unknown fields are dropped; a bad field rejects the report. */
export function parseReport(value: unknown): DirectionReport {
  const v = value as DirectionReport
  const fail = () => { throw new Error('The report does not match the report format (version 1).') }
  if (!v || typeof v !== 'object' || v.version !== 1 || !isStr(v.direction, 120) || !isNum(v.generatedAt) ||
    typeof v.sample !== 'boolean' || !isStr(v.stop, 600) || !Array.isArray(v.candidates) || v.candidates.length > 12) fail()
  if (v.budget !== undefined && !isNum(v.budget, 1e6)) fail()
  const candidates = v.candidates.map(c => {
    const s = c?.score
    if (!c || !isStr(c.id, 64) || !isStr(c.title, 120) || !s || !['none', 'sample', 'data'].includes(s.basis) ||
      ![s.demand, s.revenue, s.openness, s.total].every(isPart) ||
      (c.unknowns !== undefined && (!Array.isArray(c.unknowns) || c.unknowns.length > 20 || !c.unknowns.every(u => isStr(u, 300)))) || !Array.isArray(s.reasons) ||
      s.reasons.length > 8 || !s.reasons.every(r => isStr(r, 300)) || !Array.isArray(c.top) || c.top.length > 5 ||
      !Array.isArray(c.sources) || c.sources.length > 10) fail()
    const top = c.top.map(t => {
      if (!t || !isStr(t.app, 160) || (t.publisher !== undefined && !isStr(t.publisher, 160)) || !optNum(t.downloads) || !optNum(t.revenue) || !optNum(t.installs)) fail()
      return { app: t.app, ...(t.publisher !== undefined ? { publisher: t.publisher } : {}),
        ...(t.downloads !== undefined ? { downloads: t.downloads } : {}), ...(t.revenue !== undefined ? { revenue: t.revenue } : {}),
        ...(t.installs !== undefined ? { installs: t.installs } : {}) }
    })
    const sources = c.sources.map(src => {
      if (!src || !isStr(src.label, 160) || !Object.hasOwn(marketSources, src.source) ||
        !isNum(src.importedAt) || !isNum(src.rows, 1e6) || (src.digest !== undefined && !/^[a-f0-9]{64}$/.test(src.digest)) ||
        !optNum(src.spentUsd) || !optNum(src.estimated) || !optNum(src.refused) || (src.guarded !== undefined && src.guarded !== true)) fail()
      return { label: src.label, source: src.source, importedAt: src.importedAt, rows: src.rows, ...(src.digest ? { digest: src.digest } : {}),
        ...(src.spentUsd !== undefined ? { spentUsd: src.spentUsd } : {}), ...(src.estimated !== undefined ? { estimated: src.estimated } : {}),
        ...(src.guarded ? { guarded: true } : {}), ...(src.refused ? { refused: src.refused } : {}) }
    })
    // A candidate scored only on samples must say so; real data cannot be claimed without a real source.
    if (s.basis === 'data' && !sources.some(src => src.source !== 'sample')) fail()
    if (s.basis === 'sample' && sources.some(src => src.source !== 'sample')) fail()
    return { id: c.id, title: c.title, score: { demand: s.demand, revenue: s.revenue, openness: s.openness, total: s.total, basis: s.basis, reasons: [...s.reasons] }, top, sources,
      ...(c.unknowns ? { unknowns: [...c.unknowns] } : {}) }
  })
  if (candidates.some(c => c.score.basis === 'sample') !== v.sample) fail()
  const rec = v.recommendation
  if (rec !== undefined && (!rec || !candidates.some(c => c.id === rec.candidate) || !isStr(rec.reason, 600))) fail()
  return {
    version: 1, direction: v.direction, generatedAt: v.generatedAt, sample: v.sample,
    ...(v.budget !== undefined ? { budget: v.budget } : {}), candidates,
    ...(rec ? { recommendation: { candidate: rec.candidate, reason: rec.reason } } : {}), stop: v.stop
  }
}

const money = (n: number) => '$' + (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : Math.round(n))
const count = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n))
const inert = (s: string) => s.replace(/([\\`*_[\]<>|#])/g, '\\$1')

export function reportMarkdown(report: DirectionReport, t: (key: string, params?: Record<string, string | number>) => string = k => k) {
  const lines = ['# ' + inert(report.direction), t('Direction report · {date}', { date: new Date(report.generatedAt).toISOString().slice(0, 10) })]
  if (report.sample) lines.push('> **' + t('SAMPLE DATA: some scores use fictional rows. They are not market data.') + '**')
  lines.push('', '| ' + [t('Candidate'), t('Total'), t('Demand'), t('Revenue'), t('Room to enter'), t('Basis')].join(' | ') + ' |', '| --- | --- | --- | --- | --- | --- |')
  const part = (n: number | null) => n === null ? t('Missing') : String(n)
  for (const c of [...report.candidates].sort((a, b) => (b.score.total ?? -1) - (a.score.total ?? -1))) {
    const basis = { none: t('No data'), sample: t('Sample'), data: t('Real data') }[c.score.basis]
    lines.push('| ' + [inert(c.title), part(c.score.total), part(c.score.demand), part(c.score.revenue), part(c.score.openness), basis].join(' | ') + ' |')
  }
  for (const c of report.candidates) {
    lines.push('', '## ' + inert(c.title), ...c.score.reasons.map(r => '- ' + inert(r)))
    if (c.top.length) lines.push('', t('Largest apps:'), ...c.top.map(a => '- ' + inert(a.app) + (a.publisher ? ' · ' + inert(a.publisher) : '') +
      (a.downloads !== undefined ? ' · ' + count(a.downloads) + ' ' + t('downloads') : '') +
      (a.installs !== undefined ? ' · ' + count(a.installs) + '+ ' + t('store installs') : '') +
      ' · ' + (a.revenue !== undefined ? money(a.revenue) : t('revenue missing'))))
    if (c.sources.length) lines.push('', t('Sources:'), ...c.sources.map(s => '- ' + inert(s.label) + ' · ' + t(marketSources[s.source]) +
      ' · ' + new Date(s.importedAt).toISOString().slice(0, 10) + ' · ' + t('{rows} rows', { rows: s.rows }) + (s.digest ? ' · sha256 ' + s.digest.slice(0, 12) : '') +
      (s.spentUsd !== undefined ? ' · ' + t(s.guarded ? 'Planaria counted ${spent} spent' : 'agent reports ${spent} spent', { spent: s.spentUsd.toFixed(s.spentUsd < 1 ? 3 : 2) }) : '') +
      (s.estimated ? ' · ' + t('{count} calls had only an estimated price', { count: s.estimated }) : '') +
      (s.refused ? ' · ' + t('Planaria refused {count} calls', { count: s.refused }) : '')))
    if (c.unknowns?.length) lines.push('', t('Not found:'), ...c.unknowns.map(u => '- ' + inert(u)))
  }
  const rec = report.recommendation && report.candidates.find(c => c.id === report.recommendation!.candidate)
  lines.push('', '## ' + t('Recommendation'), rec ? inert(rec.title) + ': ' + inert(report.recommendation!.reason) : t('No candidate has data yet.'))
  lines.push('', '## ' + t('Stop condition'), inert(report.stop))
  return lines.join('\n') + '\n'
}

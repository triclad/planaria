// Market data for choosing a direction. Planaria never scrapes a market-intelligence site. Rows come from research an
// agent ran with one MCP server the owner set up in this profile (the default; AIsa is the first example), from a file
// the owner exported from their own account (optional, for example an AppMagic table export), from that vendor's API
// once the owner's plan includes it, or from clearly labelled fictional sample rows used to try the workflow.

export const marketSources = {
  mcp: 'MCP research',
  'appmagic-file': 'AppMagic export file',
  'appmagic-api': 'AppMagic API',
  sample: 'Sample data (fictional)'
} as const
export type MarketSource = keyof typeof marketSources

export interface MarketRow {
  app: string
  publisher?: string
  store?: string
  country?: string
  period?: string
  appId?: string
  downloads?: number
  /** Revenue in the file's currency, usually USD. Left out when no source returned it: never estimated. */
  revenue?: number
  /** Public store install count, the lower bound of the range the store shows. Lifetime, not per period. */
  installs?: number
  // Indirect signals. They hint at how an app earns; they are never turned into revenue.
  /** Up-front price in USD; 0 for free. */
  price?: number
  /** The store lists in-app purchases. */
  iap?: boolean
  rating?: number
  reviews?: number
  /** Days the app's longest-running ad has been active in an ad library. */
  adDays?: number
}

/** What a paid MCP call was quoted at. "capped" quotes have a guaranteed maximum; "estimate" quotes do not. */
export interface ResearchCost {
  capUsd: number
  /** What the agent reports it was charged. Check the provider's own account for the real figure. */
  spentUsd: number
  calls: { tool: string; quoteUsd: number; kind: 'capped' | 'estimate' | 'free' }[]
  /** Planaria's own ledger from the spend guard. When present it is the figure to trust, not spentUsd. */
  guard?: { capped: boolean; committedUsd: number; chargedUsd: number; unverifiedUsd: number; refused: number
    /** Refused calls by reason (the guard's fixed sentences), most frequent first. */
    refusals?: { reason: string; count: number }[]
    frozen?: string }
}

export interface MarketDataset {
  id: string
  candidate: string
  source: MarketSource
  /** File name for imports; a fixed label for samples. Never a path. */
  label: string
  importedAt: number
  rows: number
  /** SHA-256 of the imported bytes, to show which export a report used. */
  digest?: string
  /** Columns that were recognised, by field. */
  columns: Partial<Record<keyof MarketRow, string>>
  /** MCP research only: the server, the job's spending and what the agent could not find. */
  research?: { server: string; cost: ResearchCost; unknowns: string[] }
}

export const isSample = (dataset: Pick<MarketDataset, 'source'>) => dataset.source === 'sample'

export const maxMarketBytes = 2 * 1024 * 1024
export const maxMarketRows = 5000

// Header names seen in market-intelligence exports, in English and Chinese. Matching ignores case, spaces and punctuation.
type FileField = 'app' | 'publisher' | 'store' | 'country' | 'period' | 'appId' | 'downloads' | 'revenue'
const aliases: Record<FileField, string[]> = {
  app: ['app', 'appname', 'application', 'name', 'title', 'game', '应用', '应用名称', '應用', '應用名稱', '名称', '名稱', '产品', '產品'],
  publisher: ['publisher', 'developer', 'company', 'publishername', '发行商', '發行商', '开发者', '開發者', '公司'],
  store: ['store', 'platform', 'os', 'market', '商店', '平台'],
  country: ['country', 'region', 'countrycode', 'geo', '国家', '國家', '地区', '地區'],
  period: ['period', 'date', 'month', 'week', 'day', '日期', '时间', '時間', '月份'],
  appId: ['appid', 'id', 'bundleid', 'packagename', 'package', 'storeid', '应用id', '應用id', '包名'],
  downloads: ['downloads', 'installs', 'download', 'units', 'downloadsabsolute', '下载量', '下載量', '下载', '下載', '安装量', '安裝量'],
  revenue: ['revenue', 'grossrevenue', 'netrevenue', 'revenueusd', 'iaprevenue', 'sales', '收入', '收益', '流水', '营收', '營收']
}
const fields = Object.keys(aliases) as FileField[]
const normalise = (header: string) => header.toLowerCase().replace(/[\s_\-.()（）$¥€£/]+/g, '').replace(/^\uFEFF/, '')

/** Split CSV or TSV text into rows. Handles quoted fields, doubled quotes and CRLF. */
export function splitCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '')
  const first = body.slice(0, body.search(/\r?\n|$/))
  const delimiter = [',', ';', '\t'].map(d => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === delimiter) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (quoted) throw new Error('The file has an unclosed quote. Export it again as CSV.')
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(r => r.some(value => value.trim() !== ''))
}

/** Parse 1,234 · 1.2K · $3.4M · 12 345 · ¥1,000 · 5% → numbers. Empty or "-" is missing. */
export function parseNumber(value: string): number | undefined {
  const text = value.trim().replace(/[$€£¥\s,]/g, '').replace(/^[<>~≈]+/, '')
  if (!text || text === '-' || text === '—' || /^n\/?a$/i.test(text)) return
  const match = /^(-?\d+(?:\.\d+)?)([kmb万亿]?)$/i.exec(text)
  if (!match) return
  const scale = { '': 1, k: 1e3, m: 1e6, b: 1e9, '万': 1e4, '亿': 1e8 }[match[2].toLowerCase() as '' | 'k' | 'm' | 'b' | '万' | '亿']
  const result = Number(match[1]) * scale
  return Number.isFinite(result) && result >= 0 ? result : undefined
}

// Keep text cells inert: no control characters, no spreadsheet formulas, bounded length.
function cleanText(value: string, limit = 160) {
  const text = value.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, limit)
  return /^[=+\-@]/.test(text) ? "'" + text : text
}

export interface ParsedMarket { rows: MarketRow[]; columns: MarketDataset['columns']; skipped: number }

export function parseMarketFile(text: string): ParsedMarket {
  if (text.length > maxMarketBytes) throw new Error('The market file is larger than 2 MB. Export fewer rows.')
  const table = splitCsv(text)
  if (table.length < 2) throw new Error('The market file needs a header row and at least one data row.')
  const header = table[0].map(normalise)
  const columns: MarketDataset['columns'] = {}
  const index: Partial<Record<FileField, number>> = {}
  for (const field of fields) {
    const at = header.findIndex((h, i) => aliases[field].includes(h) && !Object.values(index).includes(i))
    if (at >= 0) { index[field] = at; columns[field] = table[0][at].replace(/^\uFEFF/, '').trim().slice(0, 60) }
  }
  if (index.app === undefined) throw new Error('Could not find an app name column. Keep the header row from the export.')
  if (index.downloads === undefined && index.revenue === undefined)
    throw new Error('Could not find a downloads or revenue column. Keep the header row from the export.')
  if (table.length - 1 > maxMarketRows) throw new Error('The market file has more than 5000 rows. Export fewer rows.')
  const rows: MarketRow[] = []
  let skipped = 0
  for (const cells of table.slice(1)) {
    const get = (field: FileField) => index[field] === undefined ? '' : cells[index[field]!] ?? ''
    const app = cleanText(get('app'))
    const downloads = parseNumber(get('downloads'))
    const revenue = parseNumber(get('revenue'))
    if (!app || (downloads === undefined && revenue === undefined)) { skipped++; continue }
    const row: MarketRow = { app }
    for (const field of ['publisher', 'store', 'country', 'period', 'appId'] as const) {
      const value = cleanText(get(field), 120)
      if (value) row[field] = value
    }
    if (downloads !== undefined) row.downloads = downloads
    if (revenue !== undefined) row.revenue = revenue
    rows.push(row)
  }
  if (!rows.length) throw new Error('No row had an app name and a number. Check the export.')
  return { rows, columns, skipped }
}

/** Fictional rows for trying the workflow. Names say they are samples so they cannot pass for market data. */
export function sampleRows(seed: string): MarketRow[] {
  let state = [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  const next = () => (state = (state * 1103515245 + 12345) >>> 0) / 2 ** 32
  return Array.from({ length: 8 }, (_, i) => {
    const downloads = Math.round(2000 * Math.pow(10, 2.5 * next()) / (i + 1))
    return {
      app: 'SAMPLE app ' + String.fromCharCode(65 + i), publisher: 'SAMPLE publisher ' + (1 + (i % 4)),
      store: i % 2 ? 'android' : 'ios', country: 'SAMPLE', period: 'SAMPLE',
      downloads, revenue: Math.round(downloads * (0.05 + next() * 0.6))
    }
  })
}

export interface MarketSignals {
  /** Apps with an up-front price above 0, out of apps with a known price. */
  paid: number; priced: number
  /** Apps that list in-app purchases, out of apps where that is known. */
  iap: number; iapKnown: number
  advertised: number
  longestAdDays?: number
  rating?: number
  reviews?: number
}

export interface MarketSummary {
  apps: number
  publishers: number
  /** Undefined when no row had the number. Missing is not zero. */
  downloads?: number
  revenue?: number
  installs?: number
  /** Share of revenue (else downloads, else installs) held by the three largest apps, 0–1. */
  top3Share?: number
  shareBy?: 'revenue' | 'downloads' | 'installs'
  revenuePerDownload?: number
  signals: MarketSignals
  top: { app: string; publisher?: string; downloads?: number; revenue?: number; installs?: number }[]
}

type AppTotal = MarketSummary['top'][number] & { price?: number; iap?: boolean; rating?: number; reviews?: number; adDays?: number }
const add = (a: number | undefined, b: number | undefined) => b === undefined ? a : (a ?? 0) + b
const max = (a: number | undefined, b: number | undefined) => b === undefined ? a : Math.max(a ?? 0, b)

/** Sum rows per app (exports often have a row per country or month) and describe the competition. */
export function summarize(rows: MarketRow[]): MarketSummary {
  const apps = new Map<string, AppTotal>()
  for (const row of rows) {
    const key = (row.appId || row.app).toLowerCase()
    const e: AppTotal = apps.get(key) ?? { app: row.app, ...(row.publisher ? { publisher: row.publisher } : {}) }
    e.downloads = add(e.downloads, row.downloads)
    e.revenue = add(e.revenue, row.revenue)
    // Install counts are lifetime totals per store listing, so the largest one stands for the app.
    e.installs = max(e.installs, row.installs)
    if (row.price !== undefined) e.price = max(e.price, row.price)
    if (row.iap !== undefined) e.iap = e.iap || row.iap
    if (row.rating !== undefined) e.rating = row.rating
    e.reviews = max(e.reviews, row.reviews)
    e.adDays = max(e.adDays, row.adDays)
    apps.set(key, e)
  }
  const list = [...apps.values()]
  const total = (field: 'downloads' | 'revenue' | 'installs') =>
    list.some(a => a[field] !== undefined) ? list.reduce((s, a) => s + (a[field] ?? 0), 0) : undefined
  const downloads = total('downloads'), revenue = total('revenue'), installs = total('installs')
  const by = revenue ? 'revenue' : downloads ? 'downloads' : installs ? 'installs' : undefined
  const sorted = list.sort((a, b) => (by ? (b[by] ?? 0) - (a[by] ?? 0) : 0) || a.app.localeCompare(b.app))
  const base = by === 'revenue' ? revenue : by === 'downloads' ? downloads : installs
  const priced = list.filter(a => a.price !== undefined), iapKnown = list.filter(a => a.iap !== undefined)
  const rated = list.filter(a => a.rating !== undefined), advertised = list.filter(a => a.adDays)
  const signals: MarketSignals = {
    paid: priced.filter(a => a.price! > 0).length, priced: priced.length,
    iap: iapKnown.filter(a => a.iap).length, iapKnown: iapKnown.length,
    advertised: advertised.length,
    ...(advertised.length ? { longestAdDays: Math.max(...advertised.map(a => a.adDays!)) } : {}),
    ...(rated.length ? { rating: Math.round(rated.reduce((s, a) => s + a.rating!, 0) / rated.length * 10) / 10 } : {}),
    ...(list.some(a => a.reviews !== undefined) ? { reviews: list.reduce((s, a) => s + (a.reviews ?? 0), 0) } : {})
  }
  return {
    apps: list.length,
    publishers: new Set(list.map(a => (a.publisher ?? a.app).toLowerCase())).size,
    ...(downloads !== undefined ? { downloads } : {}),
    ...(revenue !== undefined ? { revenue } : {}),
    ...(installs !== undefined ? { installs } : {}),
    ...(by && base ? { top3Share: sorted.slice(0, 3).reduce((s, a) => s + (a[by] ?? 0), 0) / base, shareBy: by } : {}),
    ...(downloads && revenue ? { revenuePerDownload: revenue / downloads } : {}),
    signals,
    top: sorted.slice(0, 5).map(({ app, publisher, downloads, revenue, installs }) =>
      ({ app, ...(publisher ? { publisher } : {}), ...(downloads !== undefined ? { downloads } : {}),
        ...(revenue !== undefined ? { revenue } : {}), ...(installs !== undefined ? { installs } : {}) }))
  }
}

export const maxResearchBytes = 200_000
export const maxResearchCapUsd = 50

const num = (n: unknown, top: number) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= top
const toolName = /^[A-Za-z0-9_.:/\-]{1,120}$/

export interface McpMarket { rows: MarketRow[]; cost: ResearchCost; unknowns: string[]; columns: MarketDataset['columns'] }

/**
 * Validate market.json written by an MCP research agent. Every number must point at the call that returned it, and a
 * row without any number or signal is dropped. Unknown fields are ignored; a malformed field rejects the file.
 */
export function parseMcpMarket(value: unknown, capUsd: number): McpMarket {
  const v = value as Record<string, unknown> | null
  // One fixed message so it can be translated; the field name only helps a developer reading the code.
  const fail = (_field: string): never => { throw new Error('market.json does not match the research format.') }
  if (!v || typeof v !== 'object' || v.version !== 1) fail('version')
  if (!num(v!.spentUsd, 10_000)) fail('spentUsd')
  if (!Array.isArray(v!.calls) || v!.calls.length > 60) fail('calls')
  const calls = (v!.calls as unknown[]).map(c => {
    const call = c as { tool?: unknown; quoteUsd?: unknown; kind?: unknown }
    if (!call || typeof call.tool !== 'string' || !toolName.test(call.tool) || !num(call.quoteUsd, 10_000) ||
      !['capped', 'estimate', 'free'].includes(call.kind as string)) fail('calls')
    return { tool: call.tool as string, quoteUsd: call.quoteUsd as number, kind: call.kind as ResearchCost['calls'][number]['kind'] }
  })
  if (!Array.isArray(v!.rows) || v!.rows.length > 300) fail('rows')
  if (v!.unknowns !== undefined && (!Array.isArray(v!.unknowns) || v!.unknowns.length > 20)) fail('unknowns')
  const unknowns = ((v!.unknowns ?? []) as unknown[]).map(u => typeof u === 'string' ? cleanText(u, 300) : fail('unknowns')).filter(Boolean)
  const columns: MarketDataset['columns'] = { app: 'app' }
  const rows: MarketRow[] = []
  for (const r of v!.rows as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object' || typeof r.app !== 'string') fail('rows')
    const sources = Array.isArray(r.source) ? r.source : [r.source]
    if (!sources.length || !sources.every(i => Number.isInteger(i) && (i as number) >= 0 && (i as number) < calls.length)) fail('row source')
    const app = cleanText(r.app as string)
    if (!app) continue
    const row: MarketRow = { app }
    for (const field of ['publisher', 'country', 'period', 'appId'] as const) {
      if (r[field] === undefined) continue
      if (typeof r[field] !== 'string') fail(field)
      const text = cleanText(r[field] as string, 120)
      if (text) row[field] = text
    }
    if (r.store !== undefined) {
      if (!['ios', 'android', 'web'].includes(r.store as string)) fail('store')
      row.store = r.store as string
    }
    const limits = { downloads: 1e11, revenue: 1e12, installs: 1e11, price: 10_000, rating: 5, reviews: 1e10, adDays: 3650 } as const
    for (const field of Object.keys(limits) as (keyof typeof limits)[]) {
      if (r[field] === undefined) continue
      if (!num(r[field], limits[field])) fail(field)
      row[field] = r[field] as number
      columns[field] = field
    }
    if (r.iap !== undefined) {
      if (typeof r.iap !== 'boolean') fail('iap')
      row.iap = r.iap as boolean; columns.iap = 'iap'
    }
    if (Object.keys(row).some(k => !['app', 'publisher', 'store', 'country', 'period', 'appId'].includes(k))) rows.push(row)
  }
  if (!rows.length) fail('no row has a number or signal')
  for (const field of ['publisher', 'store', 'country', 'period', 'appId'] as const) if (rows.some(r => r[field])) columns[field] = field
  return { rows, unknowns, columns, cost: { capUsd, spentUsd: v!.spentUsd as number, calls } }
}

/** Calls whose quote had no guaranteed maximum. The owner sees them named, because the bill may be higher. */
export const estimatedCalls = (cost: ResearchCost) => cost.calls.filter(c => c.kind === 'estimate')

/** What the research cost: the guard's ledger when there is one, else what the agent reported. */
export const researchSpent = (cost: ResearchCost) => cost.guard?.committedUsd ?? cost.spentUsd

import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  buildReport, parseCandidate, parseDirection, reportMarkdown,
  type Direction, type DirectionDraft, type DirectionRef, type DirectionReport
} from '../domain/directions'
import type { IdeaDraft } from '../domain/ideas'
import { estimatedCalls, maxMarketBytes, researchSpent, parseMarketFile, sampleRows, type MarketDataset, type MarketRow } from '../domain/market'
import { boundedFile } from '../release/manifest'
import { checkSecrets } from './bootstrap'
import type { Language } from '../domain/language'
import { isBrowserAgent, type BrowserAgent } from '../domain/model'
import { refusalCounts, usd, type LedgerView } from '../domain/spend'
import { checkCap, prepareMarketResearch, readMarketResearch, serverName, type MarketJob } from './market-research'

export interface McpServer { name: string; url: string }

interface Host {
  /** MCP servers set up in this profile. Research may use exactly one of them. */
  servers?(): McpServer[]
  approve?(message: string, detail: string): Promise<boolean>
  /** Whether the spend guard can hold a cap on this server (it knows how the server quotes prices). */
  capped?(server: McpServer): boolean
  /**
   * Start the spend guard for `server` and an agent session that can reach only the guard. Returns the session id.
   * `uncapped` lets every call through (the owner accepted no guaranteed cap); `estimates` lets estimate-only quotes run.
   */
  research?(agent: BrowserAgent, job: MarketJob, server: McpServer, guard: { capUsd: number; estimates: boolean; uncapped: boolean }): Promise<string>
  /** The guard's ledger for a job, once it has one. */
  ledger?(job: string): LedgerView | undefined
  /** Throws when the server cannot be reached or the owner has to sign in first, so they are not asked to approve in vain. */
  reachable?(server: McpServer): Promise<void>
  /** False when the agent still needs its first-run setup in this profile, so research would stall on it. */
  agentReady?(agent: BrowserAgent): boolean
  running?(session: string): boolean
  language?(): Language | undefined
  /** Save a new idea and return its id. */
  saveIdea(draft: IdeaDraft): string
  /** Ideas that still exist, so a deleted idea is not offered as a link. */
  ideaIds(): string[]
  text?(key: string, params?: Record<string, string | number>): string
  now?(): number
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const maxCandidates = 8
const maxDatasets = 24

// Directions live in <profile>/directions/<id>.json; normalised market rows in <profile>/directions/<id>/<dataset>.json.
// Imported files are read once; Planaria keeps the rows it understood and the file's digest, never the original path.
export class DirectionBook {
  private dir: string
  constructor(private root: string, private host: Host) {
    this.dir = join(root, 'directions')
  }
  private now() { return this.host.now?.() ?? Date.now() }

  private file(id: unknown) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Choose a saved direction.')
    return join(this.dir, id + '.json')
  }
  private dataDir(id: string) { return join(this.dir, id) }

  private read(id: unknown): Direction {
    const path = this.file(id)
    try {
      const raw: Direction = JSON.parse(boundedFile(path, 131072))
      if (raw.id !== id || !Number.isSafeInteger(raw.revision) || !Array.isArray(raw.candidates) || !Array.isArray(raw.datasets)) throw new Error()
      return { ...raw, draft: parseDirection(raw.draft) }
    } catch { throw new Error('Cannot read this direction. Check the local directions folder.') }
  }

  private current(ref: DirectionRef) {
    const row = this.read(ref?.id)
    if (row.revision !== ref.revision) throw new Error('This direction changed. Reopen it before continuing.')
    return row
  }

  private write(row: Direction): Direction {
    if (existsSync(this.dir) && !lstatSync(this.dir).isDirectory()) throw new Error('Check the local directions folder.')
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const next = { ...row, revision: row.revision + 1, updatedAt: this.now() }
    const temp = join(this.dir, randomUUID() + '.tmp')
    writeFileSync(temp, JSON.stringify(next), { flag: 'wx', mode: 0o600 })
    renameSync(temp, this.file(row.id))
    return next
  }

  list(): Direction[] {
    if (!existsSync(this.dir)) return []
    return readdirSync(this.dir).filter(f => f.endsWith('.json') && uuid.test(f.slice(0, -5)))
      .flatMap(f => { try { return [this.read(f.slice(0, -5))] } catch { return [] } })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  get(id: unknown) { return this.read(id) }

  save(input: unknown, ref?: DirectionRef) {
    const draft = parseDirection(input)
    for (const value of [draft.title, draft.brief, draft.markets]) checkSecrets(value)
    const row: Direction = ref === undefined
      ? { id: randomUUID(), revision: 0, updatedAt: 0, draft, candidates: [], datasets: [] }
      : { ...this.current(ref), draft }
    return this.write(row)
  }

  addCandidate(ref: DirectionRef, input: unknown) {
    const row = this.current(ref)
    if (row.candidates.length >= maxCandidates) throw new Error('A direction can hold up to 8 candidates.')
    const { title, note } = parseCandidate(input)
    checkSecrets(title); checkSecrets(note)
    return this.write({ ...row, candidates: [...row.candidates, { id: randomUUID(), title, note }] })
  }

  removeCandidate(ref: DirectionRef, candidate: unknown) {
    const row = this.current(ref)
    if (!row.candidates.some(c => c.id === candidate)) throw new Error('Choose a candidate in this direction.')
    for (const d of row.datasets.filter(d => d.candidate === candidate)) this.dropRows(row.id, d.id)
    return this.write({
      ...row, candidates: row.candidates.filter(c => c.id !== candidate), datasets: row.datasets.filter(d => d.candidate !== candidate),
      ...(row.chosen === candidate ? { chosen: undefined } : {}),
      studies: (row.studies ?? []).filter(s => s.candidate !== candidate)
    })
  }

  private addDataset(row: Direction, candidate: unknown, dataset: Omit<MarketDataset, 'id' | 'candidate' | 'rows' | 'importedAt'>, rows: MarketRow[]) {
    if (!row.candidates.some(c => c.id === candidate)) throw new Error('Choose a candidate in this direction.')
    if (row.datasets.length >= maxDatasets) throw new Error('Remove an older data set before importing another.')
    const id = randomUUID()
    const folder = this.dataDir(row.id)
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    writeFileSync(join(folder, id + '.json'), JSON.stringify(rows), { flag: 'wx', mode: 0o600 })
    const entry: MarketDataset = { ...dataset, id, candidate: candidate as string, rows: rows.length, importedAt: this.now() }
    return this.write({ ...row, datasets: [...row.datasets, entry] })
  }

  /** Import a CSV or TSV the owner exported from AppMagic. The path comes from the native file dialog only. */
  importFile(ref: DirectionRef, candidate: unknown, path: string) {
    const row = this.current(ref)
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.size > maxMarketBytes) throw new Error('Choose a regular CSV or TSV file under 2 MB.')
    const bytes = readFileSync(path)
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { throw new Error('Save the export as UTF-8 CSV and try again.') }
    const parsed = parseMarketFile(text)
    return {
      direction: this.addDataset(row, candidate, {
        source: 'appmagic-file', label: basename(path).slice(0, 120), columns: parsed.columns,
        digest: createHash('sha256').update(bytes).digest('hex')
      }, parsed.rows),
      skipped: parsed.skipped
    }
  }

  /** Servers the owner can pick for research (plain names only, the fixed prompt accepts no others), and whether Planaria can hold a cap on each. */
  servers(): { name: string; capped: boolean }[] {
    return (this.host.servers?.() ?? []).filter(s => serverName.test(s.name)).map(s => ({ name: s.name, capped: !!this.host.capped?.(s) }))
  }

  /**
   * Research a candidate with one MCP server (the default market source). The owner approves the server, the cap and
   * what the agent sees; the agent quotes paid calls, stays under the cap and writes market.json for loadResearch.
   */
  async research(ref: DirectionRef, candidate: unknown, server: unknown, agent: unknown, cap: unknown, options: unknown = {}) {
    const opts = (options && typeof options === 'object' ? options : {}) as { estimates?: unknown; uncapped?: unknown }
    const estimates = opts.estimates === true, uncapped = opts.uncapped === true
    if (!isBrowserAgent(agent as BrowserAgent) || !this.host.research || !this.host.approve)
      throw new Error('Select Codex or Claude Code in a named profile.')
    const row = this.current(ref)
    const picked = row.candidates.find(c => c.id === candidate)
    if (!picked) throw new Error('Choose a candidate in this direction.')
    const target = (this.host.servers?.() ?? []).find(s => s.name === server && serverName.test(s.name))
    if (!target) throw new Error('Choose an MCP server set up in this profile.')
    const capUsd = checkCap(cap)
    const open = (row.studies ?? []).find(s => s.candidate === picked.id && !s.dataset && this.host.running?.(s.session))
    if (open) throw new Error('Finish the research session for this candidate first.')
    const capped = !!this.host.capped?.(target)
    // Codex also loads MCP servers from its own config file, so it could reach the paid server around the guard.
    if (capped && agent === 'codex')
      throw new Error('Use Claude Code for capped research. Codex also loads MCP servers from its own settings, so Planaria cannot keep it behind the spending cap.')
    if (!capped && !uncapped)
      throw new Error('Planaria cannot hold a spending cap on this server because it does not know how the server quotes prices. Choose another server, or allow research without a guaranteed cap.')
    if (this.host.agentReady?.(agent as BrowserAgent) === false)
      throw new Error('Claude Code is not set up in this profile yet. Open a terminal here, run claude once to finish its first-run setup and sign in, then start the research again.')
    await this.host.reachable?.(target)
    const t = this.host.text ?? (k => k)
    if (!await this.host.approve(t('Research {candidate} with {server}?', { candidate: picked.title, server: target.name }), [
      t('The agent reaches {server} ({host}) only through Planaria. It never gets the server address or key.', { server: target.name, host: new URL(target.url).host }),
      capped
        ? t('Spending cap for this research: ${cap}. Planaria gets a price quote for each paid call and refuses any call that would pass the cap.', { cap: capUsd.toFixed(2) })
        : t('No guaranteed cap: Planaria cannot get price quotes from {server}, so every call goes through and may charge.', { server: target.name }),
      capped && (estimates
        ? t('Estimate-only quotes are allowed. They are held at their estimate, so the bill can pass the cap by what they really cost above it.')
        : t('Calls whose quote is only an estimate are refused.')),
      t('A paid call that fails or times out counts as spent until you check the account.'),
      t('The model provider and {server} receive the direction, the candidate and the search terms. No credentials are included.', { server: target.name }),
      t('Revenue is recorded only if a tool returns it. Missing revenue stays missing.')
    ].filter(Boolean).join('\n'))) return
    const fresh = this.current(ref)
    const job = prepareMarketResearch(this.root, fresh, picked, target.name, capUsd, this.host.language?.())
    const session = await this.host.research(agent as BrowserAgent, job, target, { capUsd, estimates: capped && estimates, uncapped: !capped })
    const study = { candidate: picked.id, job: job.job, session, server: target.name, agent: agent as string, capUsd, at: this.now(), capped,
      ...(capped && estimates ? { estimates: true } : {}) }
    return this.write({ ...fresh, studies: [...(fresh.studies ?? []).filter(s => s.candidate !== picked.id || s.dataset), study].slice(-24) })
  }

  /** Turn the finished research's market.json into a data set. */
  loadResearch(ref: DirectionRef, candidate: unknown) {
    const row = this.current(ref)
    const study = [...(row.studies ?? [])].reverse().find(s => s.candidate === candidate && !s.dataset)
    if (!study) throw new Error('Start MCP research for this candidate first.')
    if (this.host.running?.(study.session)) throw new Error('Finish the research session before loading its result.')
    const result = readMarketResearch(this.root, study.job, study.capUsd)
    const view = this.host.ledger?.(study.job)
    const cost = view ? { ...result.cost, guard: this.guardSummary(view, study.capped !== false) } : result.cost
    const next = this.addDataset(row, candidate, {
      source: 'mcp', label: study.server, columns: result.columns,
      digest: createHash('sha256').update(result.bytes).digest('hex'),
      research: { server: study.server, cost, unknowns: result.unknowns }
    }, result.rows)
    const dataset = next.datasets[next.datasets.length - 1].id
    const direction = this.write({ ...next,
      studies: (next.studies ?? []).map(s => s.job === study.job ? { ...s, dataset } : s) })
    return {
      direction, rows: result.rows.length,
      overCap: researchSpent(cost) > study.capUsd,
      estimated: estimatedCalls(cost).map(c => c.tool),
      spentUsd: researchSpent(cost),
      ...(cost.guard ? { guard: cost.guard } : {})
    }
  }

  private guardSummary(view: LedgerView, capped: boolean) {
    const refusals = refusalCounts(view)
    return {
      capped, committedUsd: usd(view.committedMicros), chargedUsd: usd(view.chargedMicros), unverifiedUsd: usd(view.unverifiedMicros),
      refused: refusals.reduce((s, r) => s + r.count, 0), ...(refusals.length ? { refusals } : {}),
      ...(view.frozen ? { frozen: view.frozen } : {})
    }
  }

  /** How the latest research for a candidate is spending, while it runs or before its result is loaded. */
  spend(ref: DirectionRef, candidate: unknown) {
    const row = this.read(ref?.id)
    const study = [...(row.studies ?? [])].reverse().find(s => s.candidate === candidate)
    if (!study) return
    const view = this.host.ledger?.(study.job)
    return {
      running: !!this.host.running?.(study.session), loaded: !!study.dataset, capUsd: study.capUsd,
      ...(view ? this.guardSummary(view, study.capped !== false) : {})
    }
  }

  /** Fictional rows so the owner can try the flow before having data. Always labelled as samples. */
  addSample(ref: DirectionRef, candidate: unknown) {
    const row = this.current(ref)
    return this.addDataset(row, candidate, {
      source: 'sample', label: 'SAMPLE', columns: { app: 'app', publisher: 'publisher', downloads: 'downloads', revenue: 'revenue' }
    }, sampleRows(String(candidate)))
  }

  private dropRows(direction: string, dataset: string) {
    if (!uuid.test(dataset)) return
    rmSync(join(this.dataDir(direction), dataset + '.json'), { force: true })
  }

  removeDataset(ref: DirectionRef, dataset: unknown) {
    const row = this.current(ref)
    if (!row.datasets.some(d => d.id === dataset)) throw new Error('Choose a data set in this direction.')
    this.dropRows(row.id, dataset as string)
    return this.write({ ...row, datasets: row.datasets.filter(d => d.id !== dataset) })
  }

  rows(direction: string, dataset: MarketDataset): MarketRow[] {
    if (!uuid.test(dataset.id)) return []
    try {
      const rows = JSON.parse(boundedFile(join(this.dataDir(direction), dataset.id + '.json'), 4 * maxMarketBytes))
      return Array.isArray(rows) ? rows.filter(r => r && typeof r.app === 'string') : []
    } catch { return [] }
  }

  report(ref: DirectionRef): { direction: Direction; report: DirectionReport; markdown: string } {
    const row = this.current(ref)
    const t = this.host.text ?? (k => k)
    const report = buildReport(row, d => this.rows(row.id, d), this.now(), t)
    const direction = this.write({ ...row, reportAt: report.generatedAt })
    return { direction, report, markdown: reportMarkdown(report, t) }
  }

  /** The owner picks a candidate. It becomes an idea (or keeps the idea it already has) for the product journey. */
  choose(ref: DirectionRef, candidate: unknown) {
    const row = this.current(ref)
    const picked = row.candidates.find(c => c.id === candidate)
    if (!picked) throw new Error('Choose a candidate in this direction.')
    const existing = picked.idea && this.host.ideaIds().includes(picked.idea) ? picked.idea : undefined
    const idea = existing ?? this.host.saveIdea({
      title: picked.title, audience: '', problem: row.draft.brief.slice(0, 1000), solution: picked.note,
      // The paid-test budget stays in the direction and its report. It is not a condition to proceed or stop.
      alternatives: '', validation: '', evidence: '', business: '',
      template: 'webapp', decision: 'test'
    })
    const direction = this.write({ ...row, chosen: picked.id, candidates: row.candidates.map(c => c.id === picked.id ? { ...c, idea } : c) })
    return { direction, idea }
  }

  /** What the product journey needs to know about the direction behind an idea. */
  forIdea(idea: string): { real: number; sample: number; report: boolean } | undefined {
    const row = this.list().find(d => d.candidates.some(c => c.idea === idea))
    if (!row) return
    const candidate = row.candidates.find(c => c.idea === idea)!
    const sets = row.datasets.filter(d => d.candidate === candidate.id)
    return { real: sets.filter(d => d.source !== 'sample').length, sample: sets.filter(d => d.source === 'sample').length, report: !!row.reportAt }
  }
}

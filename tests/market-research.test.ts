import { mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BrowserAgent } from '../src/main/domain/model'
import type { LedgerView } from '../src/main/domain/spend'
import { translate } from '../src/main/domain/language'
import { directionsMessages } from '../src/main/domain/locales/directions'
import { DirectionBook, type McpServer } from '../src/main/products/directions'
import { checkCap, claudeOnboarded, prepareMarketResearch, readMarketResearch, serverPresets, type MarketJob } from '../src/main/products/market-research'
import { lastStudySettings } from '../src/main/domain/directions'
import { mkdirSync } from 'node:fs'

const result = (over: object = {}) => JSON.stringify({
  version: 1, spentUsd: 0.3, calls: [{ tool: 'store.search', quoteUsd: 0.015, kind: 'capped' }, { tool: 'listings', quoteUsd: 0.15, kind: 'estimate' }],
  rows: [{ app: 'Herp log', installs: 100000, source: 1 }, { app: 'Scale', installs: 5000, iap: true, source: [0, 1] }], unknowns: ['Revenue'], ...over
})

function setup(approve = true, ready = true, reachable?: (server: McpServer) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'market-'))
  const started: { agent: BrowserAgent; job: MarketJob; server: McpServer; guard: { capUsd: number; estimates: boolean; uncapped: boolean } }[] = []
  const running = new Set<string>()
  const prompts: string[] = []
  const ledgers = new Map<string, LedgerView>()
  const book = new DirectionBook(root, {
    saveIdea: () => 'idea', ideaIds: () => [], text: (k, p) => translate('en', directionsMessages, k, p),
    servers: () => [{ name: 'aisa', url: 'https://mcp.example.test/mcp' }, { name: 'other', url: 'https://other.example.test/mcp' }, { name: 'bad name', url: 'https://x.test' }],
    approve: async (message, detail) => { prompts.push(message + '\n' + detail); return approve },
    capped: server => server.name === 'aisa',
    agentReady: () => ready,
    reachable,
    research: async (agent, job, server, guard) => { started.push({ agent, job, server, guard }); const id = 's' + started.length; running.add(id); return id },
    ledger: job => ledgers.get(job),
    running: id => running.has(id)
  })
  let d = book.save({ title: 'Reptile tools', brief: 'Keepers forget feedings', platforms: ['android'], markets: 'US' })
  d = book.addCandidate(d, { title: 'Feeding log', note: 'Reminders' })
  return { root, book, d, c: d.candidates[0].id, started, running, prompts, ledgers }
}

describe('MCP market research', () => {
  it('keeps the brief out of the prompt and puts only the server name and cap in it', () => {
    const { root, d } = setup()
    const job = prepareMarketResearch(root, d, d.candidates[0], 'aisa', 2, 'zh-CN')
    expect(job.prompt).toContain('MCP server named "aisa"')
    expect(job.prompt).toContain('2.00 US dollars')
    expect(job.prompt).not.toContain('Feeding log')
    expect(job.prompt).not.toContain('Keepers')
    const brief = JSON.parse(readFileSync(join(job.cwd, 'brief.json'), 'utf8'))
    expect(brief).toMatchObject({ candidate: 'Feeding log', brief: 'Keepers forget feedings', platforms: ['android'] })
    if (process.platform !== 'win32') expect(statSync(job.cwd).mode & 0o777).toBe(0o700)
    expect(() => prepareMarketResearch(root, d, d.candidates[0], 'a"; rm -rf', 2)).toThrow('plain name')
    for (const bad of [0, -1, 51, NaN, '2']) expect(() => checkCap(bad)).toThrow('spending cap')
  })

  it('asks before starting, starts one session with only the chosen server, and loads the result once it ends', async () => {
    const { root, book, d, c, started, running, prompts, ledgers } = setup()
    expect(book.servers()).toEqual([{ name: 'aisa', capped: true }, { name: 'other', capped: false }])
    await expect(book.research(d, c, 'bad name', 'claude', 2)).rejects.toThrow('MCP server set up')
    await expect(book.research(d, c, 'aisa', 'shell', 2)).rejects.toThrow('Codex or Claude Code')
    await expect(book.research(d, c, 'aisa', 'claude', 500)).rejects.toThrow('spending cap')
    // Codex reads its own MCP settings too, so it is not trusted behind the guard.
    await expect(book.research(d, c, 'aisa', 'codex', 2)).rejects.toThrow('Use Claude Code')
    const after = await book.research(d, c, 'aisa', 'claude', 2)
    expect(after?.studies?.[0]).toMatchObject({ candidate: c, server: 'aisa', capUsd: 2, session: 's1' })
    expect(started[0].server.name).toBe('aisa')
    expect(started[0].guard).toEqual({ capUsd: 2, estimates: false, uncapped: false })
    expect(prompts[0]).toContain('$2.00')
    expect(prompts[0]).toContain('refuses any call that would pass the cap')
    expect(prompts[0]).toContain('only an estimate are refused')
    expect(prompts[0]).toContain('mcp.example.test')
    await expect(book.research(after!, c, 'aisa', 'claude', 2)).rejects.toThrow('Finish the research')
    expect(() => book.loadResearch(after!, c)).toThrow('Finish the research session')
    running.clear()
    expect(() => book.loadResearch(after!, c)).toThrow('market.json')
    writeFileSync(join(started[0].job.cwd, 'market.json'), result())
    // The guard's ledger, not the agent's own figure, is what the owner sees.
    ledgers.set(started[0].job.job, { capMicros: 2e6, committedMicros: 45_000, chargedMicros: 30_000, unverifiedMicros: 15_000, entries: [
      { id: 'x', tool: 'store.search', kind: 'capped', reservedMicros: 15_000, chargedMicros: 15_000, state: 'charged', at: 1 },
      { id: 'y', tool: 'pricey', kind: 'capped', reservedMicros: 16_580_000, state: 'refused', reason: 'cap', at: 2 }] })
    expect(book.spend(after!, c)).toMatchObject({ running: false, loaded: false, capUsd: 2, committedUsd: 0.045, refused: 1,
      refusals: [{ reason: 'cap', count: 1 }] })
    const loaded = book.loadResearch(after!, c)
    expect(loaded).toMatchObject({ rows: 2, overCap: false, estimated: ['listings'], spentUsd: 0.045,
      guard: { capped: true, committedUsd: 0.045, chargedUsd: 0.03, unverifiedUsd: 0.015, refused: 1, refusals: [{ reason: 'cap', count: 1 }] } })
    expect(book.spend(loaded.direction, c)).toMatchObject({ loaded: true })
    const set = loaded.direction.datasets[0]
    expect(set).toMatchObject({ source: 'mcp', label: 'aisa', rows: 2, research: { server: 'aisa', unknowns: ['Revenue'] } })
    expect(loaded.direction.studies?.[0].dataset).toBe(set.id)
    expect(book.forIdea('none')).toBeUndefined()
    const { report, direction, markdown } = book.report(loaded.direction)
    expect(report.candidates[0].score).toMatchObject({ basis: 'data', revenue: null })
    expect(report.candidates[0].sources[0]).toMatchObject({ guarded: true, refused: 1, spentUsd: 0.045 })
    expect(markdown).toContain('Planaria refused 1 calls')
    expect(markdown).toContain('Planaria counted $0.045 spent')
    expect(() => book.loadResearch(direction, c)).toThrow('Start MCP research')
    expect(root).toBeTruthy()
  })

  it('stops before a session that would stall on Claude Code first-run setup, and remembers the last settings', async () => {
    const fresh = setup(true, false)
    await expect(fresh.book.research(fresh.d, fresh.c, 'aisa', 'claude', 2)).rejects.toThrow('not set up in this profile')
    expect(fresh.started).toEqual([])
    const { book, d, c } = setup()
    expect(lastStudySettings(d)).toBeUndefined()
    const after = await book.research(d, c, 'aisa', 'claude', 0.5, { estimates: true })
    expect(lastStudySettings(after)).toEqual({ server: 'aisa', agent: 'claude', capUsd: 0.5, estimates: true })
    const dir = mkdtempSync(join(tmpdir(), 'claude-'))
    expect(claudeOnboarded(dir)).toBe(false)
    writeFileSync(join(dir, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true }))
    expect(claudeOnboarded(dir)).toBe(true)
    writeFileSync(join(dir, '.claude.json'), '{not json')
    expect(claudeOnboarded(dir)).toBe(false)
    mkdirSync(join(dir, 'x'))
    expect(claudeOnboarded(undefined)).toBe(false)
    expect(claudeOnboarded('relative')).toBe(false)
    expect(new URL(serverPresets.aisa.url).hostname.endsWith('.aisa.one')).toBe(true)
  })

  it('asks the owner to sign in before asking them to approve the spending', async () => {
    const { book, d, c, started, prompts } = setup(true, true, async () => { throw new Error('Sign in to this MCP server first. Use Sign in next to the server in Directions.') })
    await expect(book.research(d, c, 'aisa', 'claude', 2)).rejects.toThrow('Sign in to this MCP server first')
    expect(prompts).toEqual([])
    expect(started).toEqual([])
  })

  it('refuses a server it cannot price unless the owner accepts no guaranteed cap', async () => {
    const { book, d, c, started, prompts } = setup()
    await expect(book.research(d, c, 'other', 'claude', 2)).rejects.toThrow('cannot hold a spending cap')
    expect(started).toEqual([])
    const after = await book.research(d, c, 'other', 'claude', 2, { uncapped: true, estimates: true })
    expect(started[0].guard).toEqual({ capUsd: 2, estimates: false, uncapped: true })
    expect(prompts[0]).toContain('No guaranteed cap')
    expect(after?.studies?.[0].capped).toBe(false)
  })

  it('does nothing when the owner cancels and refuses a linked result file', async () => {
    const cancelled = setup(false)
    expect(await cancelled.book.research(cancelled.d, cancelled.c, 'aisa', 'claude', 1)).toBeUndefined()
    expect(cancelled.started).toEqual([])

    const { book, d, c, started, running } = setup()
    const after = (await book.research(d, c, 'aisa', 'claude', 1))!
    running.clear()
    const target = join(started[0].job.cwd, 'market.json')
    const elsewhere = join(started[0].job.cwd, 'elsewhere.json')
    writeFileSync(elsewhere, result())
    if (process.platform === 'win32') return
    symlinkSync(elsewhere, target)
    expect(() => book.loadResearch(after, c)).toThrow('market.json')
  })

  it('reports spending above the cap and rejects files with secrets', async () => {
    const { root, book, d, c, started, running } = setup()
    const after = (await book.research(d, c, 'aisa', 'claude', 1))!
    running.clear()
    writeFileSync(join(started[0].job.cwd, 'market.json'), result({ spentUsd: 3 }))
    expect(book.loadResearch(after, c).overCap).toBe(true)
    const job = prepareMarketResearch(root, d, d.candidates[0], 'aisa', 1)
    writeFileSync(join(job.cwd, 'market.json'), result({ unknowns: ['key sk-ant-api03-' + 'a'.repeat(90)] }))
    expect(() => readMarketResearch(root, job.job, 1)).toThrow()
  })
})

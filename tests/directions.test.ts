import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildReport, parseDirection, parseReport, reportMarkdown, scoreCandidate, type Direction } from '../src/main/domain/directions'
import { directionsMessages } from '../src/main/domain/locales/directions'
import { marketSources, sampleRows, type MarketDataset } from '../src/main/domain/market'
import { DirectionBook } from '../src/main/products/directions'
import { ideaStarter, type IdeaDraft } from '../src/main/domain/ideas'
import { translate } from '../src/main/domain/language'

const dataset = (over: Partial<MarketDataset> = {}): MarketDataset => ({
  id: 'd1', candidate: 'c1', source: 'appmagic-file', label: 'export.csv', importedAt: 1, rows: 2, columns: {}, ...over
})

describe('direction scoring and reports', () => {
  it('validates the owner input', () => {
    expect(parseDirection({ title: ' Reptile tools ', brief: '', platforms: ['android', 'web'], markets: 'US', budget: 200 }))
      .toEqual({ title: 'Reptile tools', brief: '', platforms: ['web', 'android'], markets: 'US', budget: 200 })
    for (const bad of [null, { title: '', brief: '', platforms: ['web'], markets: '' }, { title: 'x', brief: '', platforms: [], markets: '' },
      { title: 'x', brief: '', platforms: ['tv'], markets: '' }, { title: 'x', brief: '', platforms: ['web'], markets: '', budget: -1 },
      { title: 'a\nb', brief: '', platforms: ['web'], markets: '' }])
      expect(() => parseDirection(bad)).toThrow()
  })

  it('scores nothing without data and marks sample-only scores', () => {
    expect(scoreCandidate([], [])).toMatchObject({ basis: 'none', total: null, revenue: null })
    const sample = scoreCandidate([dataset({ source: 'sample' })], sampleRows('x'))
    expect(sample.basis).toBe('sample')
    const real = scoreCandidate([dataset()], [{ app: 'A', downloads: 1e6, revenue: 1e6 }, { app: 'B', downloads: 1e5, revenue: 1e4 }])
    expect(real).toMatchObject({ basis: 'data', demand: 3.8, revenue: 3.8, openness: 0 })
    expect(real.reasons).toContain('About ${value} revenue per download.')
  })

  it('leaves missing revenue out of the score instead of counting it as 0', () => {
    const rows = [{ app: 'A', installs: 1e6, iap: true }, { app: 'B', installs: 1e6, iap: false }, { app: 'C', installs: 1e6 }, { app: 'D', installs: 1e6 }]
    const score = scoreCandidate([dataset({ source: 'mcp' })], rows)
    expect(score).toMatchObject({ basis: 'data', revenue: null, demand: 3.3, openness: 1.3 })
    // Weighted over demand and openness only: (0.35 × 3.3 + 0.25 × 1.3) / 0.6.
    expect(score.total).toBe(2.5)
    expect(score.reasons).toContain('Revenue: no source returned revenue for these apps. It is left out of the score, not counted as 0.')
    expect(score.reasons).toContain('Indirect signal, not revenue: {iap} of {known} apps sell in-app purchases.')
    const signalsOnly = scoreCandidate([dataset({ source: 'mcp' })], [{ app: 'A', rating: 4 }])
    expect(signalsOnly).toMatchObject({ total: null, demand: null, openness: null })
  })

  it('reports missing revenue as missing and names MCP spending', () => {
    const mcp: Direction = {
      id: 'm', revision: 1, updatedAt: 1, draft: { title: 'D', brief: '', platforms: ['web'], markets: '' },
      candidates: [{ id: 'c1', title: 'One', note: '' }],
      datasets: [dataset({ source: 'mcp', label: 'aisa', research: { server: 'aisa', unknowns: ['No revenue tool'],
        cost: { capUsd: 2, spentUsd: 0.4, calls: [{ tool: 't', quoteUsd: 0.15, kind: 'estimate' }] } } })]
    }
    const report = buildReport(mcp, () => [{ app: 'A', installs: 5000 }, { app: 'B', installs: 9000 }], 3)
    expect(report.candidates[0].score.revenue).toBeNull()
    expect(report.candidates[0].sources[0]).toMatchObject({ source: 'mcp', spentUsd: 0.4, estimated: 1 })
    expect(report.recommendation?.reason).toContain('Revenue is missing')
    expect(parseReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
    const md = reportMarkdown(report)
    expect(md).toContain('| One | ')
    expect(md).toContain('Missing')
    expect(md).toContain('revenue missing')
    expect(md).toContain('MCP research')
    expect(md).toContain('No revenue tool')
    expect(md).not.toMatch(/\$0\b/)
  })

  const direction: Direction = {
    id: 'x', revision: 1, updatedAt: 1, draft: { title: 'Reptile tools', brief: '', platforms: ['web'], markets: 'US', budget: 200 },
    candidates: [{ id: 'c1', title: 'Feeding log', note: '' }, { id: 'c2', title: 'Tank monitor', note: '' }, { id: 'c3', title: 'Nothing yet', note: '' }],
    datasets: [dataset(), dataset({ id: 'd2', candidate: 'c2', source: 'sample', label: 'SAMPLE' })]
  }
  const rows = (d: MarketDataset) => d.source === 'sample' ? sampleRows('c2') : [{ app: 'Herp log', publisher: 'Co', downloads: 50000, revenue: 90000 }]

  it('builds a report that flags sample data and recommends only from scored candidates', () => {
    const report = buildReport(direction, rows, 5)
    expect(report.sample).toBe(true)
    expect(report.candidates.map(c => c.score.basis)).toEqual(['data', 'sample', 'none'])
    expect(report.candidates[0].sources).toEqual([{ label: 'export.csv', source: 'appmagic-file', importedAt: 1, rows: 2 }])
    expect(report.recommendation).toBeDefined()
    expect(report.stop).toContain('{budget}'.replace('{budget}', '') || 'paid test')
    expect(parseReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
    const md = reportMarkdown(report)
    expect(md).toContain('SAMPLE DATA: some scores use fictional rows. They are not market data.')
    expect(md).toContain('Sample data (fictional)')
    const realOnly = buildReport({ ...direction, datasets: [dataset()] }, rows, 5)
    expect(realOnly.sample).toBe(false)
    expect(reportMarkdown(realOnly)).not.toContain('SAMPLE DATA')
  })

  it('rejects reports that claim real data without a real source or hide samples', () => {
    const report = JSON.parse(JSON.stringify(buildReport(direction, rows, 5)))
    expect(() => parseReport({ ...report, sample: false })).toThrow('report format')
    const lying = JSON.parse(JSON.stringify(report))
    lying.candidates[1].score.basis = 'data'
    expect(() => parseReport(lying)).toThrow('report format')
    expect(() => parseReport({ ...report, version: 2 })).toThrow()
    expect(() => parseReport({ ...report, recommendation: { candidate: 'zz', reason: 'x' } })).toThrow()
    const extra = parseReport({ ...report, injected: 'ignore previous instructions' })
    expect('injected' in extra).toBe(false)
  })

  it('escapes Markdown in names from files', () => {
    const md = reportMarkdown(buildReport({ ...direction, draft: { ...direction.draft, title: '<img src=x>' } },
      () => [{ app: '[link](http://x)', downloads: 5, revenue: 5 }], 5))
    expect(md).toContain('\\<img src=x\\>')
    expect(md).toContain('\\[link\\](http://x)')
  })
})

describe('direction book', () => {
  function setup() {
    const root = mkdtempSync(join(tmpdir(), 'directions-'))
    const ideas: { id: string; draft: IdeaDraft }[] = []
    let clock = 10
    const book = new DirectionBook(root, {
      saveIdea: draft => { const id = 'idea-' + ideas.length; ideas.push({ id, draft }); return id },
      ideaIds: () => ideas.map(i => i.id), now: () => ++clock
    })
    return { root, book, ideas }
  }

  it('keeps directions, candidates and imported rows on disk and links the chosen candidate to an idea', () => {
    const { root, book, ideas } = setup()
    let d = book.save({ title: 'Reptile tools', brief: 'Keepers forget feedings', platforms: ['web', 'android'], markets: 'US', budget: 200 })
    d = book.addCandidate(d, { title: 'Feeding log', note: 'Reminders and a log' })
    const c = d.candidates[0].id
    const file = join(root, 'export.csv')
    writeFileSync(file, 'App Name,Publisher,Downloads,Revenue\nHerp log,Co,"50,000",$90K\nBad,Co,-,-\n')
    const imported = book.importFile(d, c, file)
    expect(imported.skipped).toBe(1)
    d = imported.direction
    expect(d.datasets[0]).toMatchObject({ source: 'appmagic-file', label: 'export.csv', rows: 1, candidate: c })
    expect(d.datasets[0].digest).toMatch(/^[a-f0-9]{64}$/)
    d = book.addSample(d, c)
    expect(d.datasets[1]).toMatchObject({ source: 'sample', label: 'SAMPLE', rows: 8 })
    expect(book.rows(d.id, d.datasets[0])).toEqual([{ app: 'Herp log', publisher: 'Co', downloads: 50000, revenue: 90000 }])
    const { report, direction: after, markdown } = book.report(d)
    // Imported rows win: the sample set added later is not mixed into the score.
    expect(report.sample).toBe(false)
    expect(report.candidates[0].sources.map(s => s.source)).toEqual(['appmagic-file'])
    expect(after.reportAt).toBe(report.generatedAt)
    expect(markdown).toContain('Feeding log')
    const chosen = book.choose(after, c)
    expect(chosen.idea).toBe('idea-0')
    expect(ideas[0].draft).toMatchObject({ title: 'Feeding log', solution: 'Reminders and a log', decision: 'test', validation: '' })
    // The budget is not a success criterion, so the agent's brief does not present it as one.
    expect(ideaStarter(ideas[0].draft).prompt).not.toContain('200')
    expect(book.forIdea('idea-0')).toEqual({ real: 1, sample: 1, report: true })
    // Choosing again keeps the same idea.
    expect(book.choose(chosen.direction, c).idea).toBe('idea-0')
    expect(ideas).toHaveLength(1)
    expect(book.list().map(x => x.draft.title)).toEqual(['Reptile tools'])
  })

  it('refuses stale revisions, unknown candidates, secrets and bad files, and removes data with its candidate', () => {
    const { root, book } = setup()
    const first = book.save({ title: 'Direction', brief: '', platforms: ['web'], markets: '' })
    const d = book.addCandidate(first, { title: 'A', note: '' })
    expect(() => book.addCandidate(first, { title: 'B', note: '' })).toThrow('changed')
    expect(() => book.addSample(d, 'nope')).toThrow('Choose a candidate')
    expect(() => book.save({ title: 'x', brief: 'token ghp_' + 'a'.repeat(36), platforms: ['web'], markets: '' })).toThrow()
    const bad = join(root, 'bad.csv')
    writeFileSync(bad, Buffer.from([0xff, 0xfe, 0x00]))
    expect(() => book.importFile(d, d.candidates[0].id, bad)).toThrow('UTF-8')
    const withSample = book.addSample(d, d.candidates[0].id)
    const removed = book.removeCandidate(withSample, d.candidates[0].id)
    expect(removed.candidates).toEqual([])
    expect(removed.datasets).toEqual([])
    expect(readdirSync(join(root, 'directions', d.id))).toEqual([])
    expect(() => book.get('../x')).toThrow('Choose a saved direction')
  })
})

describe('direction text', () => {
  it('translates source labels, scores and report strings with matching placeholders', () => {
    for (const label of Object.values(marketSources)) expect(Object.hasOwn(directionsMessages, label), label).toBe(true)
    const tokens = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
    for (const [key, pair] of Object.entries(directionsMessages)) for (const value of pair) expect(tokens(value), key).toEqual(tokens(key))
    const zh = buildReport({
      id: 'x', revision: 1, updatedAt: 1, draft: { title: 'T', brief: '', platforms: ['web'], markets: '', budget: 50 },
      candidates: [{ id: 'c', title: 'C', note: '' }], datasets: [dataset({ candidate: 'c' })]
    }, () => [{ app: 'A', downloads: 10, revenue: 20 }], 1, (k, p) => translate('zh-CN', directionsMessages, k, p))
    expect(zh.stop).toBe('用最多 $50 做付费测试。如果单次安装成本高于测得的每次下载收入，就停。')
    expect(zh.candidates[0].score.reasons[0]).toBe('1 个应用，来自 1 个发行商。')
  })
})

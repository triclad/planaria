import { describe, expect, it } from 'vitest'
import { estimatedCalls, parseMarketFile, parseMcpMarket, parseNumber, sampleRows, splitCsv, summarize, maxMarketRows } from '../src/main/domain/market'

describe('market files', () => {
  it('splits CSV, TSV and semicolon files with quotes, CRLF and a BOM', () => {
    expect(splitCsv('\uFEFFApp,Revenue\r\n"Kite, the app","1,200"\r\n"Say ""hi""",3\n\n')).toEqual([['App', 'Revenue'], ['Kite, the app', '1,200'], ['Say "hi"', '3']])
    expect(splitCsv('App\tDownloads\nA\t5')).toEqual([['App', 'Downloads'], ['A', '5']])
    expect(splitCsv('App;Downloads\nA;5')).toEqual([['App', 'Downloads'], ['A', '5']])
    expect(() => splitCsv('App,Revenue\n"broken,1')).toThrow('unclosed quote')
  })

  it('reads numbers as exports write them and rejects the rest', () => {
    expect(parseNumber('1,234')).toBe(1234)
    expect(parseNumber('$3.4M')).toBe(3_400_000)
    expect(parseNumber('1.2k')).toBe(1200)
    expect(parseNumber('12 345')).toBe(12345)
    expect(parseNumber('¥1万')).toBe(10000)
    expect(parseNumber('<5K')).toBe(5000)
    for (const missing of ['', '-', 'n/a', 'N/A', '—', 'abc', '-5', '1e999']) expect(parseNumber(missing), missing).toBeUndefined()
  })

  it('maps English and Chinese headers, sums later, skips rows without numbers and neutralises formulas', () => {
    const text = ['应用名称,发行商,国家,下载量,收入（$）', 'Kite,Paper Co,US,"1,000",$500', '=HYPERLINK("x"),Evil,US,10,1', 'Empty,Co,US,-,-'].join('\n')
    const parsed = parseMarketFile(text)
    expect(parsed.columns).toEqual({ app: '应用名称', publisher: '发行商', country: '国家', downloads: '下载量', revenue: '收入（$）' })
    expect(parsed.rows).toEqual([
      { app: 'Kite', publisher: 'Paper Co', country: 'US', downloads: 1000, revenue: 500 },
      { app: "'=HYPERLINK(\"x\")", publisher: 'Evil', country: 'US', downloads: 10, revenue: 1 }
    ])
    expect(parsed.skipped).toBe(1)
  })

  it('refuses files it cannot trust', () => {
    expect(() => parseMarketFile('App,Revenue')).toThrow('header row and at least one data row')
    expect(() => parseMarketFile('Publisher,Revenue\nA,1')).toThrow('app name column')
    expect(() => parseMarketFile('App,Country\nA,US')).toThrow('downloads or revenue column')
    expect(() => parseMarketFile('App,Revenue\nA,-')).toThrow('No row had')
    expect(() => parseMarketFile('App,Revenue\n' + 'A,1\n'.repeat(maxMarketRows + 1))).toThrow('more than 5000 rows')
    expect(() => parseMarketFile('x'.repeat(2 * 1024 * 1024 + 1))).toThrow('larger than 2 MB')
  })

  it('labels every sample row as a sample and repeats for the same seed', () => {
    const rows = sampleRows('seed')
    expect(rows).toHaveLength(8)
    expect(rows.every(r => r.app.startsWith('SAMPLE') && r.publisher!.startsWith('SAMPLE') && r.country === 'SAMPLE')).toBe(true)
    expect(sampleRows('seed')).toEqual(rows)
    expect(sampleRows('other')).not.toEqual(rows)
  })

  it('sums rows per app and measures how concentrated the market is', () => {
    const summary = summarize([
      { app: 'A', publisher: 'P', downloads: 100, revenue: 600 }, { app: 'A', publisher: 'P', downloads: 100, revenue: 200 },
      { app: 'B', publisher: 'Q', downloads: 300, revenue: 100 }, { app: 'C', downloads: 10, revenue: 50 }, { app: 'D', downloads: 5, revenue: 50 }
    ])
    expect(summary).toMatchObject({ apps: 4, publishers: 4, downloads: 515, revenue: 1000, top3Share: 0.95 })
    expect(summary.top.map(a => a.app)).toEqual(['A', 'B', 'C', 'D'])
    expect(summary.revenuePerDownload).toBeCloseTo(1000 / 515)
    // No revenue column means revenue is unknown, not zero.
    const noRevenue = summarize([{ app: 'X', downloads: 10 }, { app: 'Y', downloads: 30 }])
    expect(noRevenue).toMatchObject({ top3Share: 1, shareBy: 'downloads' })
    expect(noRevenue.revenue).toBeUndefined()
    expect(noRevenue.top[0].revenue).toBeUndefined()
    expect(summarize([]).top3Share).toBeUndefined()
  })
})

describe('MCP research results', () => {
  const good = {
    version: 1, spentUsd: 0.25,
    calls: [{ tool: 'serpapi.google-play-search-apps', quoteUsd: 0.015, kind: 'capped' },
      { tool: 'post_dataforseo_app_google_app_listings_search_live', quoteUsd: 0.15, kind: 'estimate' }],
    rows: [
      { app: 'Herp log', publisher: 'Co', store: 'android', installs: 100000, rating: 4.5, reviews: 900, iap: true, price: 0, source: [0, 1] },
      { app: '=HYPERLINK("x")', installs: 5000, source: 1 },
      { app: 'Only a name', source: 0 }
    ],
    unknowns: ['Revenue: no tool returned it']
  }
  it('keeps numbers tools returned, drops rows without any and neutralises formulas', () => {
    const parsed = parseMcpMarket(good, 2)
    expect(parsed.rows.map(r => r.app)).toEqual(['Herp log', "'=HYPERLINK(\"x\")"])
    expect(parsed.rows[0]).toMatchObject({ installs: 100000, iap: true, price: 0 })
    expect(parsed.rows[0].revenue).toBeUndefined()
    expect(parsed.cost).toMatchObject({ capUsd: 2, spentUsd: 0.25 })
    expect(estimatedCalls(parsed.cost).map(c => c.tool)).toEqual(['post_dataforseo_app_google_app_listings_search_live'])
    expect(parsed.unknowns).toEqual(['Revenue: no tool returned it'])
  })
  it('rejects malformed files and numbers that point at no call', () => {
    for (const bad of [null, { ...good, version: 2 }, { ...good, spentUsd: -1 }, { ...good, calls: [{ tool: 'a b;rm', quoteUsd: 1, kind: 'capped' }] },
      { ...good, calls: [{ tool: 't', quoteUsd: 1, kind: 'maybe' }] }, { ...good, rows: [{ app: 'A', installs: 5, source: 9 }] },
      { ...good, rows: [{ app: 'A', revenue: 'lots', source: 0 }] }, { ...good, rows: [{ app: 'A', rating: 7, source: 0 }] },
      { ...good, rows: [{ app: 'A', source: 0 }] }])
      expect(() => parseMcpMarket(bad, 2), JSON.stringify(bad)).toThrow('research format')
  })
  it('counts indirect signals separately from revenue', () => {
    const s = summarize(parseMcpMarket(good, 2).rows)
    expect(s.revenue).toBeUndefined()
    expect(s.installs).toBe(105000)
    expect(s.signals).toMatchObject({ paid: 0, priced: 1, iap: 1, iapKnown: 1, rating: 4.5, reviews: 900, advertised: 0 })
  })
})

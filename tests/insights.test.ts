import { expect, it } from 'vitest'
import { cards, metricNames, type Board } from '../src/main/domain/dashboard'
import { daily, findings, findingText, reportText, sourceNames, type FindingKind } from '../src/main/domain/insights'
import { translate } from '../src/main/domain/language'
import { dashboardMessages } from '../src/main/domain/locales/dashboard'

const date = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)
/** One value for each day. Days with nobody are left out, as the services do. */
function reading(values: number[], more: Partial<Board> & { visitors?: number; keyEvents?: number; channels?: [string, number][] } = {}): Board {
  const { visitors = values.reduce((sum, value) => sum + value, 0), keyEvents, channels = [], ...rest } = more
  return { source: 'ga4', target: '1', days: 28, at: Date.UTC(2026, 0, values.length + 1, 4), timeZone: 'UTC', notes: [],
    totals: [{ metric: 'activeUsers', value: visitors, before: 0 }, ...(keyEvents === undefined ? [] : [{ metric: 'keyEvents', value: keyEvents, before: 0 }])],
    cards: [{ id: 'trend', metrics: ['activeUsers', 'screenPageViews'], more: false, rows: values.flatMap((value, i) => value ? [{ label: date(i), values: [value, value * 2] }] : []) },
      { id: 'channels', metrics: ['activeUsers', 'sessions'], more: false, rows: channels.map(([label, value]) => ({ label, values: [value, value] })) }], ...rest }
}
const flat = (n: number, value: number) => Array.from({ length: n }, (_, i) => value + i % 3)
const kinds = (board: Board, others: Board[] = []) => findings(board, others).map(row => row.kind)

it('says when there is nothing or too little to conclude from', () => {
  expect(kinds(reading([]))).toEqual(['empty'])
  expect(kinds(reading([1, 0, 2, 1, 0, 1, 1]))).toEqual(['few'])
  expect(kinds(reading(flat(28, 40)))).toEqual([])
})
it('sees a counter that stopped, also when the last days are missing from the answer', () => {
  const board = reading([...flat(24, 40), 0, 0, 0, 0])
  expect(daily(board)).toHaveLength(28)
  const found = findings(board)
  expect(found.map(row => row.kind)).toEqual(['stopped'])
  expect(found[0]).toMatchObject({ weight: 'act', key: 'stopped:ga4', facts: { since: date(24) } })
  // The export of BigQuery ends earlier. That is not a counter that stopped.
  expect(kinds(reading(flat(24, 40), { source: 'bigquery', until: date(23), at: Date.UTC(2026, 0, 29), timeZone: undefined }))).toEqual([])
})
it('compares the last two weeks and leaves noise alone', () => {
  expect(kinds(reading([...flat(21, 60), ...flat(7, 20)]))).toEqual(['down'])
  expect(findings(reading([...flat(21, 20), ...flat(7, 60)]))[0]).toMatchObject({ kind: 'up', weight: 'good' })
  expect(kinds(reading([...flat(21, 40), ...flat(7, 42)]))).toEqual([])
})
it('names a burst by its day, a missing result, one source and a disagreement', () => {
  const burst = findings(reading([...flat(10, 5), 300, ...flat(17, 5)])).find(row => row.kind === 'burst')
  expect(burst).toMatchObject({ key: 'burst:ga4:' + date(10), weight: 'watch', facts: { value: 300, day: date(10) } })
  expect(kinds(reading(flat(28, 40), { keyEvents: 0 }))).toEqual(['noResult'])
  expect(kinds(reading(flat(28, 40), { keyEvents: 3 }))).toEqual([])
  expect(findings(reading(flat(28, 40), { channels: [['Direct', 900], ['Email', 50]] }))[0]).toMatchObject({ kind: 'oneSource', facts: { label: 'Direct', share: 95 } })
  const other = reading(flat(28, 10), { source: 'posthog' })
  expect(kinds(reading(flat(28, 40)), [other])).toEqual(['disagree'])
  expect(kinds(reading(flat(28, 40)), [{ ...other, days: 7 }])).toEqual([])
})
it('writes a report whose labels cannot act, in three languages with every figure', () => {
  const board = reading(flat(28, 40), { channels: [['[x](https://evil.example)|<b>@all', 900], ['Email', 50]] })
  const text = reportText('Kite *list*', board, findings(board), (key, params) => translate('en', dashboardMessages, key, params))
  expect(text).toContain('# Kite \\*list\\* · Report')
  expect(text).toContain('95% come from')
  expect(text).not.toMatch(/(?<!\\)\[x\]|(?<!\\)<b>|(?<!\\)@all/)
  expect(text).not.toMatch(/\{\w+\}/)
  const tokens = (value: string) => (value.match(/\{\w+\}/g) ?? []).sort()
  for (const kind of Object.keys(findingText) as FindingKind[]) for (const key of findingText[kind]) {
    expect(dashboardMessages[key], key).toHaveLength(2)
    for (const value of dashboardMessages[key]) expect(tokens(value), key).toEqual(tokens(key))
  }
  const chinese = reportText('Kite', board, findings(board), (key, params) => translate('zh-CN', dashboardMessages, key, params))
  expect(chinese).toContain('几乎所有访客来自同一个来源')
  for (const word of ['Report', 'Totals', 'Number', 'Now', 'Before', 'Change', 'What stands out', ...Object.values(metricNames), ...Object.values(cards).map(card => card.title)]) expect(dashboardMessages[word], word).toHaveLength(2)
  expect(sourceNames.bigquery).toBe('BigQuery')
})

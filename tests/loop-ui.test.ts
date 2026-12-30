import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Board } from '../src/main/domain/dashboard'
import { dashboardMessages } from '../src/main/domain/locales/dashboard'
import type { Change, Comparison, Marker } from '../src/main/domain/loop'
import { BoardResults } from '../src/renderer/src/Dashboards'

vi.stubGlobal('window', { planaria: {} })
const { ChangeList, ComparisonCard, VersionList, verdicts } = await import('../src/renderer/src/Loop')

const markers: Marker[] = [{ id: 'b', at: Date.UTC(2026, 0, 9), label: '<b>Other host</b>', from: 'owner' }, { id: 'a', at: Date.UTC(2026, 0, 3, 20), label: 'abc1234', from: 'guide' }]
const found: Comparison = { marker: 'a', source: 'posthog', goal: { kind: 'event', event: 'install_copy' }, day: '2026-01-03', timeZone: 'UTC', verdict: 'same', elapsed: 9, others: 2, notes: [],
  before: { from: '2025-12-27', to: '2026-01-02', visitors: 200, matched: 10 }, after: { from: '2026-01-04', to: '2026-01-10', visitors: 400, matched: 30 } }

it('shows both sides, says when nothing can be concluded, and names other versions', () => {
  const html = renderToStaticMarkup(createElement(ComparisonCard, { found, label: 'abc1234' }))
  for (const text of ['No clear change', '5%', '7.5%', 'in these days: 2.']) expect(html).toContain(text)
  const { before: _before, after: _after, ...bare } = found
  const early = renderToStaticMarkup(createElement(ComparisonCard, { found: { ...bare, verdict: 'early', elapsed: 3, ready: '2026-01-11', others: 0 }, label: 'abc1234' }))
  expect(early).toContain('Too early: 3 of 7 full days have passed. Look again on 2026-01-11.')
  expect(early).not.toContain('<table')
})
it('lists versions, and removes only those the owner added', () => {
  const html = renderToStaticMarkup(createElement(VersionList, { markers, busy: false, ready: false, compare: vi.fn(), remove: vi.fn() }))
  expect(html).toContain('&lt;b&gt;Other host')
  expect(html.match(/aria-label="Remove/g)).toHaveLength(1)
  expect(html.match(/data-do="compare" disabled/g)).toHaveLength(2)
})
it('offers a decision only for a change that is online', () => {
  const change: Change = { id: 'c', at: Date.UTC(2026, 0, 5), source: 'ga4', goal: { kind: 'visitors' }, idea: '', workspace: 'w', branch: 'studio/next-change' }
  const list = (row: Change) => renderToStaticMarkup(createElement(ChangeList, { changes: [row], markers, busy: false, check: vi.fn(), update: vi.fn() }))
  expect(list(change)).toContain('>Drop<')
  expect(list(change)).not.toContain('>Keep<')
  expect(list(change)).not.toContain('abc1234')
  expect(list({ ...change, marker: 'b' })).toContain('data-do="check"')
  expect(list({ ...change, marker: 'b', ending: 'kept' })).toContain('Decide again')
})
it('draws a version on its day in the time zone of the numbers', () => {
  const board: Board = { source: 'ga4', target: '1', days: 7, at: 1, timeZone: 'Asia/Singapore', totals: [], notes: [], cards: [{ id: 'trend', metrics: ['activeUsers'], more: false,
    rows: ['2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'].map(label => ({ label, values: [3] })) }] }
  const lines = renderToStaticMarkup(createElement(BoardResults, { board, markers })).match(/<line class="version"[^>]*>/g)
  expect(lines).toHaveLength(1)
  // 20:00 UTC on 3 January is 4 January in Singapore, the third of four days.
  expect(lines![0]).toContain('x1="398')
})
it('has every text in both Chinese scripts', () => {
  const texts = [...readFileSync('src/renderer/src/Loop.tsx', 'utf8').matchAll(/\bt\('([^']+)'/g)].map(row => row[1])
  expect(texts.length).toBeGreaterThan(25)
  for (const text of [...texts, ...Object.values(verdicts)]) expect(dashboardMessages[text], text).toHaveLength(2)
})

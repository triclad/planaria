import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { defaultBoard, type Board, type OwnReport, type OwnResult } from '../src/main/domain/dashboard'
import { BoardControls, BoardResults, Ga4SetupPanel, PosthogPlaceForm } from '../src/renderer/src/Dashboards'
import { OwnReports, OwnResultView, ReportForm } from '../src/renderer/src/OwnReports'

const board: Board = { source: 'posthog', target: '4100', days: 7, at: Date.UTC(2026, 0, 9), notes: ['sampled'],
  totals: [{ metric: 'visitors', value: 1200, before: 1000 }, { metric: 'sessions', value: 5, before: 0 }],
  cards: [{ id: 'trend', metrics: ['visitors', 'pageviews'], more: false, rows: [{ label: '2026-01-02', values: [3, 9] }, { label: '2026-01-04', values: [4, 8] }] },
    { id: 'pages', metrics: ['pageviews', 'visitors'], more: true, rows: [{ label: '<b>/pricing</b>', values: [9, 3] }, { label: '', values: [2, 1] }] },
    { id: 'devices', metrics: ['visitors', 'pageviews'], more: false, rows: [] }] }

it('shows totals, a readable chart, a table for it and escaped labels', () => {
  const html = renderToStaticMarkup(createElement(BoardResults, { board }))
  expect(html).toContain('▲ +20%')
  expect(html).toContain('before: 1,000')
  expect(html).toContain('No earlier data')
  expect(html.match(/<polyline/g)).toHaveLength(2)
  expect(html).toContain('2026-01-03')
  expect(html).toContain('&lt;b&gt;/pricing&lt;/b&gt;')
  expect(html).toContain('(not set)')
  expect(html).toContain('Top 10')
  expect(html).toContain('No data for these days.')
  expect(html).toContain('used a sample')
})
it('offers unused cards after the chosen ones and locks them while busy', () => {
  const html = renderToStaticMarkup(createElement(BoardControls, { source: 'ga4', settings: { ...defaultBoard, ga4: ['pages', 'trend'] }, busy: true, save: vi.fn(), children: null }))
  expect([...html.matchAll(/data-pick="(\w+)"/g)].map(row => row[1])).toEqual(['pages', 'trend', 'channels', 'events', 'devices', 'countries'])
  expect(html.match(/checked=""/g)).toHaveLength(2)
  expect(html).not.toMatch(/<select(?![^>]*disabled)/)
})
it('suggests only settings the property lacks', () => {
  const act = { read: vi.fn(), apply: vi.fn(), allow: vi.fn(), open: vi.fn() }
  const html = renderToStaticMarkup(createElement(Ga4SetupPanel, { ...act, busy: false, serviceAccount: false, setup: { propertyId: '1', keyEvents: [{ event: 'sign_up', counting: 'ONCE_PER_EVENT' }], dimensions: [] } }))
  expect(html).not.toContain('+ Key event · sign_up')
  expect(html).toContain('+ Key event · generate_lead')
  expect(html).not.toContain('Review and apply')
})
it('fills in the known project and never shows a saved key', () => {
  const html = renderToStaticMarkup(createElement(PosthogPlaceForm, { view: { settings: defaultBoard, key: true, suggested: { project: '4100' } }, busy: false, save: vi.fn(), setKey: vi.fn(), open: vi.fn() }))
  expect(html).toContain('value="4100"')
  expect(html).toMatch(/type="password"[^>]*value=""/)
  expect(html).toContain('query:read')
})

const report: OwnReport = { id: 'a', name: '<b>Plans</b>', chart: 'bars', dimension: { id: 'customEvent:plan_type', name: 'Plan type' }, metrics: [{ id: 'totalRevenue', name: 'Total revenue' }, { id: 'engagementRate', name: 'Engagement rate' }] }
const result: OwnResult = { report, days: 28, at: 1, currency: 'SGD', notes: [], kinds: ['money', 'percent'], rows: [{ label: 'pro', values: [12.5, .615] }, { label: '', values: [0, 0] }], more: true }
it('shows an own report with its units, and hides numbers read with other settings', () => {
  const act = { busy: false, ready: true, save: vi.fn(), run: vi.fn(), load: vi.fn() }
  const show = (days: 7 | 28) => renderToStaticMarkup(createElement(OwnReports, { ...act, reports: [report], days, results: { a: result } }))
  for (const part of ['&lt;b&gt;Plans&lt;/b&gt;', 'by Plan type', 'SGD', '12.50', '61.5%', '(not set)', 'Only the first rows']) expect(show(28)).toContain(part)
  expect(show(7)).not.toContain('61.5%')
  expect(renderToStaticMarkup(createElement(OwnResultView, { result: { ...result, error: 'Google cannot combine these fields, or one of them no longer exists. Change the fields and try again.' } }))).toContain('role="alert"')
  const line = { ...report, chart: 'line' as const, dimension: { id: 'date', name: 'Date' } }
  expect(renderToStaticMarkup(createElement(OwnResultView, { result: { ...result, report: line, rows: [{ label: '2026-01-02', values: [3, .2] }, { label: '2026-01-04', values: [4, .4] }] } })).match(/<polyline/g)).toHaveLength(1)
})
it('offers custom fields first, and a line only by date', () => {
  const act = { busy: false, ready: true, load: vi.fn(), save: vi.fn(), cancel: vi.fn() }
  const custom = { id: 'customEvent:plan_type', name: 'Plan type', group: 'Custom', custom: true as const }
  const html = renderToStaticMarkup(createElement(ReportForm, { ...act, start: report, catalog: { propertyId: '1', dimensions: [custom], metrics: [] } }))
  expect(html.indexOf('label="Your own fields"')).toBeLessThan(html.indexOf('label="Common"'))
  expect(html).not.toContain('Line by day')
  expect(renderToStaticMarkup(createElement(ReportForm, { ...act, start: { ...report, dimension: { id: 'date', name: 'Date' } } }))).toContain('Line by day')
  expect(renderToStaticMarkup(createElement(ReportForm, act))).toMatch(/data-do="save-own" disabled/)
})

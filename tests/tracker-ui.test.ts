import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { defaultBoard, type Live } from '../src/main/domain/dashboard'
import type { Marker } from '../src/main/domain/loop'
import type { Row } from '../src/main/domain/tracker'
import { AnswerCard, Findings, LiveBoard, WarehouseForm } from '../src/renderer/src/Insights'
import { matches, inOrder, RepoForm, TaskCard } from '../src/renderer/src/Tracker'

const row = (id: string, more: Partial<Row> = {}): Row => ({ id, at: 1, title: 'Task ' + id, detail: '', origin: 'owner', stage: 'todo', ...more })
it('puts follow-ups under the task they come from, even around in a circle', () => {
  expect(inOrder([row('c', { parent: 'b' }), row('b', { parent: 'a' }), row('a'), row('d', { parent: 'gone' })]).map(({ row, depth }) => row.id + depth)).toEqual(['a0', 'b1', 'c2', 'd0'])
  expect(inOrder([row('a', { parent: 'b' }), row('b', { parent: 'a' })]).map(({ row }) => row.id).sort()).toEqual(['a', 'b'])
})
it('shows issue, branch, pull request and later versions of a task', () => {
  const act = { start: vi.fn(), issue: vi.fn(), open: vi.fn(), update: vi.fn(), follow: vi.fn() }
  const markers: Marker[] = [{ id: 'v1', at: 5, label: 'Newer', from: 'owner' }, { id: 'v0', at: 0, label: 'Older', from: 'owner' }]
  const html = renderToStaticMarkup(createElement(TaskCard, { act, markers, busy: false, depth: 1, repo: 'garden/site', agent: 'claude', row: row('a', { title: '<b>x</b>', stage: 'review', issue: { repo: 'garden/site', number: 12, state: 'open' }, pull: { number: 7, state: 'open' }, worktree: { id: 'w', branch: 'studio/x' }, trace: { exists: true, ahead: 2, changed: 1 } }) }))
  for (const part of ['&lt;b&gt;x&lt;/b&gt;', '#12', 'PR #7', 'studio/x', '2 commits, 1 files', 'Newer', 'To review']) expect(html).toContain(part)
  expect(html).not.toContain('Older')
  expect(html).not.toContain('data-do="issue"')
  const plain = renderToStaticMarkup(createElement(TaskCard, { act, markers, busy: false, depth: 0, row: row('a') }))
  expect(plain).toMatch(/data-do="start" disabled=""/)
  expect(plain).not.toContain('data-do="issue"')
})
it('fills in the known repository but switches nothing on', () => {
  const html = renderToStaticMarkup(createElement(RepoForm, { busy: false, save: vi.fn(), view: { tasks: [], auto: false, loose: [], suggested: 'garden/site' } }))
  expect(html).toContain('value="garden/site"')
  expect(html).not.toContain('checked')
})
it('draws thirty minutes with a table for them', () => {
  const live: Live = { source: 'ga4', target: '1', at: 0, visitors: 9, minutes: Array.from({ length: 30 }, (_, i) => i % 5), lists: [{ id: 'pages', rows: [{ label: '<i>Home</i>', value: 4 }] }, { id: 'events', rows: [] }] }
  const html = renderToStaticMarkup(createElement(LiveBoard, { live }))
  expect(html.match(/<i style="height/g)).toHaveLength(30)
  expect(html).toContain('29 min ago')
  expect(html).toContain('&lt;i&gt;Home')
  expect(html).toContain('Nobody in the last 30 minutes.')
})
it('offers a finding once and shows its figures', () => {
  const found = [{ kind: 'down', key: 'down:ga4', weight: 'act', source: 'ga4', facts: { before: 61.2, after: 23 } }] as const
  const say = (listed: string[]) => renderToStaticMarkup(createElement(Findings, { found: [...found], listed, busy: false, take: vi.fn(), copy: vi.fn(), save: vi.fn() }))
  expect(say([])).toContain('23 a day in the last 7 days, 61.2 a day')
  expect(say([])).toContain('data-do="take"')
  expect(say(['down:ga4'])).not.toContain('data-do="take"')
})
it('names the account that BigQuery is asked with, and shows an answer as a table', () => {
  const form = (google?: { account: string; project?: string; dataset?: string }) => renderToStaticMarkup(createElement(WarehouseForm, { view: { settings: defaultBoard, key: false, google }, busy: false, save: vi.fn(), resources: vi.fn() }))
  expect(form()).toContain('No Google account connected')
  const html = form({ account: 'owner@example.invalid', project: 'sample-project', dataset: 'analytics_5' })
  for (const part of ['owner@example.invalid', 'value="sample-project"', 'value="analytics_5"']) expect(html).toContain(part)
  const answer = renderToStaticMarkup(createElement(AnswerCard, { answer: { id: 'q', name: 'Revenue', at: 0, scanned: 1, more: true, columns: [{ name: 'country', number: false }, { name: 'revenue', number: true }], rows: [['Japan', 1200.5], [null, null]] } }))
  for (const part of ['1,200.5', 'answer-bar', '–', 'Only the first rows']) expect(answer).toContain(part)
})

it('finds actionable tasks and searches branch, issue, PR, title and detail independently of status', () => {
  const review = row('a', { stage: 'review', detail: 'Retest', issue: { repo: 'paper/kite', state: 'open', number: 9 },
    pull: { number: 73, state: 'open' }, worktree: { id: 'w', branch: 'studio/filter' } })
  for (const query of ['TASK a', 'Retest', '#9', 'PR #73', 'filter']) expect(matches(review, 'Needs me', query)).toBe(true)
  expect(matches(review, 'Open', 'missing')).toBe(false)
  expect(matches(row('b'), 'Needs me', '')).toBe(false)
  expect(matches(row('c', { stage: 'waiting' }), 'Needs me', '')).toBe(true)
  expect(matches(row('d', { stage: 'done', outcome: 'done' }), 'Closed', '')).toBe(true)
})

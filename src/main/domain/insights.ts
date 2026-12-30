// What a reading says, by fixed rules. No model takes part: the same numbers always give the same findings, each with the
// figures it rests on, and too few visitors is said instead of guessed around.
import { cards, change, everyDay, metricNames, type Board, type Source } from './dashboard'
import { dayAfter, dayIn, judgeVisitors } from './loop'

export type FindingKind = 'empty' | 'few' | 'stopped' | 'down' | 'up' | 'burst' | 'noResult' | 'oneSource' | 'disagree'
export type Weight = 'act' | 'watch' | 'good'
export interface Finding {
  kind: FindingKind
  /** The same trouble keeps the same key, so it is not listed twice. */
  key: string
  weight: Weight
  source: Source
  facts: Record<string, string | number>
}
export const sourceNames: Record<Source, string> = { ga4: 'Google Analytics 4', posthog: 'PostHog', bigquery: 'BigQuery' }

/** Title, what it rests on, and what to do. The facts fill the placeholders. */
export const findingText: Record<FindingKind, [title: string, basis: string, next: string]> = {
  empty: ['No visits were counted', '{source} has no numbers for these {days} days.', 'Open the site, accept counting and see whether the visit arrives.'],
  few: ['Too few visitors to conclude anything', '{visitors} visitors in {days} days.', 'Bring in visitors before changing the product because of these numbers.'],
  stopped: ['Counting may have stopped', 'No visitors since {since}. The week before had {usual} a day.', 'Check first that the site opens, then the consent bar and the counting tag.'],
  down: ['Clearly fewer visitors than the week before', '{after} a day in the last 7 days, {before} a day in the 7 days before.', 'Look at which source and which page lost visitors, and what went online in these days.'],
  up: ['Clearly more visitors than the week before', '{after} a day in the last 7 days, {before} a day in the 7 days before.', 'Find the source that brought them and do more of it.'],
  burst: ['One day stands out', '{value} visitors on {day}, against {usual} on a middle day.', 'Find out where they came from. If they were machines, leave that day out of comparisons.'],
  noResult: ['Visitors come, but nothing counts as a result', '{visitors} visitors and no key event in {days} days.', 'Choose the one action that matters, such as a sign-up or purchase, and mark it as a key event.'],
  oneSource: ['Almost all visitors come from one source', '{share}% come from “{label}”.', 'Test a second source, so that one change elsewhere cannot stop your traffic.'],
  disagree: ['Two sources count very different numbers', '{source}: {visitors} visitors. {other}: {against}. Both for the same number of days.', 'Check that both are loaded on the same pages and under the same consent.']
}
const heavy: FindingKind[] = ['empty', 'stopped', 'down', 'noResult', 'disagree']

const visitorsOf = (board: Board) => board.totals.find(row => ['activeUsers', 'visitors'].includes(row.metric))?.value ?? 0
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1)
const short = (value: number) => Math.round(value * 10) / 10

/** Every full day of the reading. Quiet days at the end count too: they are how a broken counter looks. */
export function daily(board: Board): { day: string; visitors: number }[] {
  const trend = board.cards.find(card => card.id === 'trend')
  if (!trend?.rows.length) return []
  const last = board.until ?? dayAfter(dayIn(board.at, board.timeZone ?? 'UTC'), -1)
  const rows = trend.rows[trend.rows.length - 1].label < last ? [...trend.rows, { label: last, values: trend.metrics.map(() => 0) }] : trend.rows
  return everyDay(rows).map(row => ({ day: row.label, visitors: row.values[0] }))
}

export function findings(board: Board, others: Board[] = []): Finding[] {
  const out: Finding[] = [], { source, days } = board, total = visitorsOf(board)
  const add = (kind: FindingKind, facts: Finding['facts'] = {}, weight: Weight = kind === 'up' ? 'good' : heavy.includes(kind) ? 'act' : 'watch', more = '') =>
    out.push({ kind, key: [kind, source, more].filter(Boolean).join(':'), weight, source, facts })
  if (!total) { add('empty', { source: sourceNames[source], days }); return out }
  const each = daily(board), values = each.map(row => row.visitors)
  // The last days with nobody at all, after days on which somebody always came.
  let quiet = 0
  while (quiet < values.length && !values[values.length - 1 - quiet]) quiet++
  const usual = mean(values.slice(0, values.length - quiet).slice(-7))
  const stopped = quiet >= 2 && usual >= 5
  if (stopped) add('stopped', { since: each[each.length - quiet].day, usual: short(usual) })
  if (total < 30) add('few', { visitors: total, days })
  if (!stopped && values.length >= 14) {
    const before = values.slice(-14, -7), after = values.slice(-7), verdict = judgeVisitors(before, after)
    if (verdict === 'up' || verdict === 'down') add(verdict, { before: short(mean(before)), after: short(mean(after)) })
  }
  const top = Math.max(0, ...values), normal = middle(values)
  if (values.length >= 7 && top >= 30 && top > 4 * Math.max(1, normal)) add('burst', { value: top, day: each[values.indexOf(top)].day, usual: normal }, 'watch', each[values.indexOf(top)].day)
  const results = board.totals.find(row => row.metric === 'keyEvents')
  if (results && !results.value && total >= 100) add('noResult', { visitors: total, days })
  // Visitors of single rows can overlap, so the share is of the rows and not of the total.
  const channels = board.cards.find(card => card.id === 'channels'), all = channels?.rows.reduce((sum, row) => sum + row.values[0], 0) ?? 0
  const first = channels?.rows[0]
  if (first?.label && all >= 100 && first.values[0] / all >= .8) add('oneSource', { label: first.label, share: Math.round(first.values[0] / all * 100) }, 'watch', first.label)
  for (const other of others) {
    const against = visitorsOf(other)
    if (other.source !== source && other.days === days && Math.min(total, against) > 0 && Math.max(total, against) >= 100 && Math.max(total, against) / Math.min(total, against) > 1.5)
      add('disagree', { source: sourceNames[source], other: sourceNames[other.source], visitors: total, against }, 'act', other.source)
  }
  return out
}

type Say = (key: string, params?: Record<string, string | number>) => string
/** A report to pass on. Labels were written by strangers, so they cannot start a link, a table cell or a heading. */
export function reportText(name: string, board: Board, found: Finding[], t: Say): string {
  const plain = (text: string) => text.replace(/[\\`*_[\]<>|#@]/g, '\\$&')
  const row = (cells: (string | number)[]) => '| ' + cells.join(' | ') + ' |'
  return ['# ' + plain(name) + ' · ' + t('Report'), '',
    sourceNames[board.source] + ' · ' + t('Last {days} full days, compared with the {days} days before', { days: board.days }) + (board.until ? ' · ' + t('Numbers up to {day}', { day: board.until }) : '') + ' · ' + new Date(board.at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC', '',
    '## ' + t('What stands out'), '',
    ...(found.length ? found.map(({ kind, facts }) => { const [title, basis, next] = findingText[kind], safe = Object.fromEntries(Object.entries(facts).map(([key, value]) => [key, typeof value === 'string' ? plain(value) : value]))
      return '- **' + t(title) + '** ' + t(basis, safe) + ' ' + t(next) }) : [t('Nothing stands out by the fixed rules.')]), '',
    '## ' + t('Totals'), '', row([t('Number'), t('Now'), t('Before'), t('Change')]), row(['---', '---:', '---:', '---:']),
    ...board.totals.map(total => { const moved = change(total); return row([t(metricNames[total.metric]), total.value, total.before, moved === undefined ? '–' : (moved > 0 ? '+' : '') + moved + '%']) }),
    ...board.cards.flatMap(card => ['', '## ' + t(cards[card.id].title), '', ...(card.rows.length ? [row([t(cards[card.id].by), ...card.metrics.map(metric => t(metricNames[metric]))]), row(['---', ...card.metrics.map(() => '---:')]),
      ...card.rows.map(line => row([plain(line.label || t('(not set)')), ...line.values]))] : [t('No data for these days.')])]), ''].join('\n')
}

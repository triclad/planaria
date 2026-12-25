import { expect, it, vi } from 'vitest'
import { searchSignals, signalQuery } from '../src/main/integrations/signals'
import { ReleaseError } from '../src/main/release/manifest'

const issue = {
  title: '  Export\trows\nwith \u202e filters  ', state: 'open', comments: 19,
  html_url: 'https://github.com/fictional-labs/sample-repo/issues/42', created_at: '2025-08-02T13:17:04Z',
  body: 'discard the discussion body', user: { login: 'discard-the-author' }
}
const ask = {
  title: 'Ask HN: How do you export rows?', objectID: '12345', created_at: '2026-01-01T09:30:01.000Z',
  _tags: ['story', 'ask_hn'], num_comments: 6, url: 'https://untrusted.invalid/', author: 'unknown'
}

function mockSearch(data: unknown) {
  return vi.fn<typeof fetch>(async () => Response.json(data))
}

it('sends only the reviewed public phrase to unauthenticated GitHub issue search', async () => {
  const request = mockSearch({ items: [issue] })
  const results = await searchSignals('github', '  C++  导出 ', request)
  expect(request).toHaveBeenCalledTimes(1)
  const [target, init] = request.mock.calls[0]
  const url = new URL(String(target))
  expect(url.origin + url.pathname).toBe('https://api.github.com/search/issues')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: '"C++ 导出" is:issue is:open is:public in:title,body', sort: 'interactions', order: 'desc', per_page: '8'
  })
  expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' })
  expect(init?.signal).toBeInstanceOf(AbortSignal)
  expect(init?.headers).toEqual({
    Accept: 'application/vnd.github+json', 'User-Agent': 'Planaria', 'X-GitHub-Api-Version': '2026-03-10'
  })
  expect(init?.body).toBeUndefined()
  expect(results).toEqual([{
    source: 'github', title: 'Export rows with filters', url: issue.html_url, at: '2025-08-02T13:17:04.000Z', comments: 19
  }])
})

it('links only to the Ask HN conversation, excluding third-party links and malformed matches', async () => {
  const request = mockSearch({ hits: [
    ask, { ...ask, objectID: '456', _tags: ['show_hn'] }, { ...ask, objectID: '987&other=1' },
    { ...ask, objectID: '001' }, { ...ask, objectID: '89', num_comments: -2 }, { ...ask, objectID: '90', title: null }
  ] })
  const results = await searchSignals('hn', 'C# templates', request)
  expect(results).toEqual([{
    source: 'hn', title: ask.title, url: 'https://news.ycombinator.com/item?id=12345',
    at: ask.created_at, comments: ask.num_comments
  }])
  const [target, init] = request.mock.calls[0]
  const url = new URL(String(target))
  expect(url.origin + url.pathname).toBe('https://hn.algolia.com/api/v1/search')
  expect(Object.fromEntries(url.searchParams)).toEqual({ query: 'C# templates', tags: 'ask_hn', hitsPerPage: '8' })
  expect(init?.headers).toEqual({ 'User-Agent': 'Planaria', Accept: 'application/json' })
  expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', method: 'GET' })
})

it('validates public keywords before any request and never reflects the input', async () => {
  expect(signalQuery('  数据　导出  ')).toBe('数据 导出')
  expect(signalQuery('invoice and e-mail reminders')).toBe('invoice and e-mail reminders')
  expect(signalQuery('例'.repeat(80))).toHaveLength(80)
  const request = mockSearch({ hits: [] })
  for (const phrase of [
    '', 'a', '例'.repeat(81), 'x\nsample', 'x\u202etest', 'repo:example/tools', 'user：example', 'is:private', '-label',
    'open OR all', 'foo -bar', '"google"', 'x&tags=story', '@example', 'person@example.invalid', 'https://test.invalid/path',
    'x=123', 'ghp_fakevalue', 'sk-123456789', 'Bearer exampleValue', 'test api key testValue',
    'A'.repeat(32), 'contact 123-456-7890'
  ]) {
    await expect(searchSignals('hn', phrase, request)).rejects.toThrow(/^Use 2–80 characters of public keywords\./)
  }
  await expect(searchSignals('other' as never, 'fake idea', request)).rejects.toThrow(ReleaseError)
  expect(request).not.toHaveBeenCalled()
})

it('allows only canonical public issue paths and drops PRs, closed rows and duplicates', async () => {
  const unsafe = [
    issue.html_url + '?access=private', issue.html_url + '#link', issue.html_url.replace('github.com', 'github.com@other.invalid'),
    issue.html_url.replace('github.com', 'other.invalid'), issue.html_url.replace('sample-repo', '..'),
    issue.html_url.replace('sample-repo', '%2e%2e'), issue.html_url.replace('https:', 'http:'), 'javascript:alert(1)'
  ]
  for (const html_url of unsafe) {
    const request = mockSearch({ items: [
      issue, { ...issue, html_url }, { ...issue, html_url: issue.html_url + '2', state: 'closed' },
      { ...issue, html_url: issue.html_url + '3', pull_request: {} }, { ...issue, title: 'duplicate' },
      { ...issue, html_url: issue.html_url + '4', created_at: '2026-02-31T00:00:00Z' },
      { ...issue, html_url: issue.html_url + '5', repository: { private: true } },
      { ...issue, html_url: issue.html_url + '6', repository: { visibility: 'internal' } }
    ] })
    const results = await searchSignals('github', 'rows', request)
    expect(results.map(row => row.url)).toEqual([issue.html_url])
  }
})

it('caps result count, response size and title length, preserving Unicode', async () => {
  const hits = Array.from({ length: 10 }, (_, i) => ({
    ...ask, objectID: String(100 + i), title: 'a'.repeat(118) + '🧪 test'
  }))
  const results = await searchSignals('hn', 'labs', mockSearch({ hits }))
  expect(results).toHaveLength(8)
  expect(results[0].title).toBe('a'.repeat(118) + '…')
  const oversized = mockSearch({ hits, other: 'x'.repeat(1024 * 1024) })
  await expect(searchSignals('hn', 'labs', oversized)).rejects.toThrow('too large')
})

it('separates no matches from incomplete, failed and malformed searches, without exposing raw errors', async () => {
  await expect(searchSignals('github', 'export', mockSearch({ items: [] }))).resolves.toEqual([])
  await expect(searchSignals('github', 'export', mockSearch({ items: [], incomplete_results: true })))
    .rejects.toThrow('narrower')
  for (const data of [{}, { items: [null] }, { items: [{ ...issue, comments: 'untrusted' }] }]) {
    await expect(searchSignals('github', 'export', mockSearch(data))).rejects.toThrow('unexpected response')
  }
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('private-value', { status: 429 }))
    .mockResolvedValueOnce(new Response('private-value', { status: 500 }))
    .mockResolvedValueOnce(new Response('private-value'))
    .mockRejectedValueOnce(new Error('private-value'))
  for (const reason of ['limited', 'unavailable', 'unexpected response', 'timed out']) {
    await expect(searchSignals('hn', 'export', request)).rejects.toThrow(reason)
  }
  expect(request).toHaveBeenCalledTimes(4)
})


// Deliberately opt-in. No profile, project details, private query or signed-in client.
if (process.env.PLANARIA_PUBLIC_SEARCH === '1') {
  it.each(['github','hn'] as const)('checks the live public %s response contract', async source => {
    const rows = await searchSignals(source, 'export')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(8)
    for (const row of rows) expect(row.source).toBe(source)
    console.info(source, rows.length, 'public discussions')
  }, 15000)
}

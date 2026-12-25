import { discussionSource, type Signal, type SignalSource } from '../domain/ideas'
import { ReleaseError, requireRelease } from '../release/manifest'

const maxResults = 8
const maxBytes = 1024 * 1024
const queryHint = 'Use 2–80 characters of public keywords. Leave out links, accounts, credentials and search filters.'
const invalid = 'The public search returned an unexpected response. Try a different search or source.'

// Both providers receive only this phrase, never a brief, profile or credentials.
export function signalQuery(input: unknown): string {
  requireRelease(typeof input === 'string' && input.length <= 160 && !/[\p{C}]/u.test(input), queryHint)
  const value = input.normalize('NFKC').trim().replace(/ +/g, ' ')
  requireRelease(value.length >= 2 && value.length <= 80 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} +#-]*$/u.test(value) &&
    /\p{L}/u.test(value) && !/ (?:-|\+|#)|(?:^| )(?:AND|OR|NOT)(?: |$)/.test(value) &&
    !/\b(?:sk-|glpat-|xox[baprs]-|AKIA|ASIA|AIza)[a-z0-9-]{6,}/i.test(value) &&
    !/\b(?:bearer|api[ -]?key|client[ -]?secret|private[ -]?key|token|password|passphrase|secret) [a-z0-9+-]{6,}/i.test(value) &&
    !/[a-z0-9+-]{24}|(?:[0-9][ -]?){8}/i.test(value), queryHint)
  return value
}

function endpoint(source: SignalSource, phrase: string) {
  if (source === 'github') {
    const url = new URL('https://api.github.com/search/issues')
    url.search = new URLSearchParams({
      q: '"' + phrase + '" is:issue is:open is:public in:title,body',
      sort: 'interactions', order: 'desc', per_page: String(maxResults)
    }).toString()
    return url.href
  }
  requireRelease(source === 'hn', 'Choose GitHub or Ask HN.')
  const url = new URL('https://hn.algolia.com/api/v1/search')
  url.search = new URLSearchParams({ query: phrase, tags: 'ask_hn', hitsPerPage: String(maxResults) }).toString()
  return url.href
}

async function readResults(response: Response, source: SignalSource): Promise<unknown[]> {
  const reader = response.body?.getReader()
  requireRelease(reader, invalid)
  const chunks: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > maxBytes) {
      await reader.cancel()
      throw new ReleaseError('The search response was too large. Try a narrower phrase.')
    }
    chunks.push(value)
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const rows = source === 'github' ? data?.items : data?.hits
  requireRelease(Array.isArray(rows), invalid)
  if (source === 'github' && data.incomplete_results && !rows.length) {
    throw new ReleaseError('GitHub could not complete this search. Try a narrower phrase.')
  }
  return rows.slice(0, maxResults)
}

function parseSignal(source: SignalSource, row: unknown): Signal | undefined {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return
  const item = row as Record<string, unknown>
  const { title, created_at: date, comments, num_comments, html_url, objectID } = item
  const count = source === 'github' ? comments : num_comments
  if (typeof title !== 'string' || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 ||
      typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(date)) return
  const created = new Date(date)
  if (!Number.isFinite(created.getTime()) || !created.toISOString().startsWith(date.slice(0, 19))) return
  const clean = title.replace(/[\p{C}\s]+/gu, ' ').trim()
  if (!clean) return
  let url: string
  if (source === 'github') {
    if (item.state !== 'open' || 'pull_request' in item || typeof html_url !== 'string' || discussionSource(html_url) !== 'github') return
    const repo = item.repository
    if (repo && typeof repo === 'object' &&
        (('private' in repo && repo.private !== false) || ('visibility' in repo && repo.visibility !== 'public'))) return
    url = html_url
  } else {
    // Algolia's url is the submitted link. Always point to the HN discussion instead.
    if (typeof objectID !== 'string' || !/^[1-9]\d{0,15}$/.test(objectID) ||
      (item._tags !== undefined && (!Array.isArray(item._tags) || !item._tags.includes('ask_hn')))) return
    url = 'https://news.ycombinator.com/item?id=' + objectID
  }
  return {
    source, url, comments: count, at: created.toISOString(),
    title: clean.length > 120 ? clean.slice(0, 119).replace(/[\uD800-\uDBFF]$/, '') + '…' : clean
  }
}

export async function searchSignals(source: SignalSource, query: string, request: typeof fetch = fetch): Promise<Signal[]> {
  const url = endpoint(source, signalQuery(query))
  const headers: Record<string, string> = { 'User-Agent': 'Planaria', Accept: 'application/json' }
  if (source === 'github') {
    headers.Accept = 'application/vnd.github+json'
    headers['X-GitHub-Api-Version'] = '2026-03-10'
  }
  let response: Response
  try {
    response = await request(url, {
      method: 'GET', headers, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error', signal: AbortSignal.timeout(12_000)
    })
  } catch {
    throw new ReleaseError('Public search failed or timed out. Check connectivity and try again.')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if (response.status === 429 || response.status === 403) {
      throw new ReleaseError('Public search is limited right now. Wait a minute or try the other source.')
    }
    throw new ReleaseError('Public search unavailable. Try different keywords or switch sources.')
  }
  try {
    const results = await readResults(response, source)
    const unique = new Map<string, Signal>()
    for (const result of results) {
      const signal = parseSignal(source, result)
      if (signal && !unique.has(signal.url)) unique.set(signal.url, signal)
    }
    requireRelease(!results.length || unique.size, invalid)
    return [...unique.values()]
  } catch (err) {
    if (err instanceof ReleaseError) throw err
    throw new ReleaseError(invalid)
  }
}

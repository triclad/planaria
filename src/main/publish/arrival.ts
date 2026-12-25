// Looking for Planaria's test visit in the counting service itself. Both readers only read: GA4's realtime report
// with the analytics.readonly sign-in, and PostHog's query API with a personal key the owner saved.
import type { PosthogTag } from '../domain/analytics'
import { testEvent } from '../domain/analytics'

export interface ArrivalWatch { check(nonce: string): Promise<boolean> }

/** GA4 cannot filter the realtime report by our nonce, so count the test events before the visit and look for more. */
export async function ga4Watch(count: () => Promise<number>): Promise<ArrivalWatch> {
  const before = await count()
  return { check: async () => (await count()) > before }
}

/** Two services on one site: the visit has arrived when both have shown it, in whatever order. */
export function everyWatch(watches: ArrivalWatch[]): ArrivalWatch {
  let waiting = watches
  return { async check(nonce) {
    const seen = await Promise.all(waiting.map(watch => watch.check(nonce)))
    waiting = waiting.filter((_, i) => !seen[i])
    return !waiting.length
  } }
}

/** PostHog can find the exact event. The project ID and the personal key are both needed; the key never leaves this process. */
export function posthogWatch(request: typeof fetch, choice: PosthogTag, key: string): ArrivalWatch | undefined {
  if (!choice.projectId || !/^ph[xc]_[A-Za-z0-9]{20,80}$/.test(key)) return
  const url = 'https://' + choice.region + '.posthog.com/api/projects/' + choice.projectId + '/query/'
  return {
    async check(nonce) {
      if (!/^[a-f0-9]{8,32}$/.test(nonce)) return false
      const response = await request(url, {
        method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20_000),
        headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
        body: JSON.stringify({ query: { kind: 'HogQLQuery',
          query: `select count() from events where event = '${testEvent}' and properties.nonce = '${nonce}' and timestamp > now() - interval 1 hour` } })
      })
      if (response.status === 401 || response.status === 403) throw new Error('PostHog refused the personal key. Check that it can read queries for this project.')
      if (!response.ok) throw new Error('PostHog answered ' + response.status + '.')
      const body = await response.json() as { results?: unknown }
      const value = Array.isArray(body.results) && Array.isArray(body.results[0]) ? Number(body.results[0][0]) : 0
      return Number.isFinite(value) && value > 0
    }
  }
}

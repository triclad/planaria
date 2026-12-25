import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { blankIdea, ideaStarter, type Signal } from '../src/main/domain/ideas'
import type { SessionProfile } from '../src/main/domain/model'
import { Discover, DiscoveryResults, hypotheses, ideaFromSignal } from '../src/renderer/src/Discover'

const profile = { id: 'sample', name: 'Sample workspace', directory: 'Profile 7' }
const signal: Signal = {
  source: 'github', title: '<img src=x> Retry failure after checkout',
  url: 'https://issues.example.invalid/demo/issues/25', at: '2026-02-03T18:55:53Z', comments: 1
}
function resultList(active: SessionProfile | null, results: Signal[] = [signal]) {
  return renderToStaticMarkup(createElement(DiscoveryResults, {
    results, source: results[0]?.source ?? 'github', query: 'checkout retry', profile: active, capture: vi.fn()
  }))
}

describe('Idea discovery', () => {
  it('starts with local hypotheses and an empty, opt-in search across two public sources', () => {
    const capture = vi.fn()
    const html = renderToStaticMarkup(createElement(Discover, { profile, capture }))
    expect(html).toContain('GitHub open issues')
    expect(html).toContain('Ask HN')
    expect(html).toContain('only your keywords')
    expect(html).toContain('leave out private details')
    expect(html).toMatch(/type="submit"[^>]+disabled=""/)
    expect(html).toContain('Starter hypotheses')
    expect(html).toContain('Available offline')
    expect(html.match(/class="discover-hypothesis"/g)).toHaveLength(hypotheses.length)
    expect(html).not.toContain('discover-result')
    expect(capture).not.toHaveBeenCalled()
  })

  it('provides independent, testable hypotheses without inventing evidence', () => {
    expect(new Set(hypotheses.map(row => row.seed.audience)).size).toBeGreaterThanOrEqual(3)
    for (const { seed, topic } of hypotheses) {
      expect(topic.length).toBeLessThanOrEqual(80)
      expect(seed.decision).toBe('explore')
      expect(seed).not.toHaveProperty('evidence')
      for (const field of [seed.problem, seed.solution, seed.alternatives, seed.business, seed.validation]) {
        expect(field.length).toBeGreaterThan(20)
        expect(field.length).toBeLessThanOrEqual(1000)
      }
    }
  })

  it('escapes source titles and opens results within Planaria regardless of Chrome pairing', () => {
    const html = resultList(profile)
    expect(html).toContain('Sources open in Planaria. · Sample workspace')
    expect(html).toContain('&lt;img src=x&gt;')
    expect(html).not.toContain('<img')
    expect(html).toContain('1 comment')
    expect(html).toContain('2026-02-03')
    expect(html).not.toContain('href=')
    expect(html).toContain('<button type="button">Open source')
    for (const active of [null, { ...profile, directory: undefined }]) {
      const unlinked = resultList(active)
      expect(unlinked).toContain('Sources open in Planaria.')
      expect(unlinked).toContain('<button type="button">Open source')
      expect(unlinked).toContain('<button type="button">Capture idea')
    }
  })

  it('keeps the external title and source out of the working title and development prompt', () => {
    const seed = ideaFromSignal('  checkout retry ', signal)
    expect(seed.title).toBe('checkout retry')
    expect(seed.decision).toBe('explore')
    expect(seed.evidence).toBe(['GitHub open issues · 2026-02-03', signal.title, signal.url].join('\n'))
    const starter = ideaStarter({ ...blankIdea, ...seed })
    expect(starter.prompt).not.toContain(signal.title)
    expect(starter.prompt).not.toContain(signal.url)
  })

  it('distinguishes relevance from discussion count and supports empty results', () => {
    const hn = { ...signal, source: 'hn', title: 'Ask about checkout', comments: 12 } as const
    const html = resultList(profile, [hn])
    expect(html).toContain('by relevance')
    expect(html).toContain('12 comments')
    expect(ideaFromSignal('checkout', hn).evidence).toContain('Ask HN')
    expect(resultList(profile, [])).toContain('No matches')
  })
})

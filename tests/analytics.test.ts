import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  analyticsHosts, findTags, judgeVisit, loaderPath, loaderScript, parseAnalytics, planTag, testEvent, withLoader, type AnalyticsChoice, type Visit
} from '../src/main/domain/analytics'
import { StepStop } from '../src/main/domain/publish'
import { tagSite } from '../src/main/publish/analytics'
import { everyWatch, posthogWatch, ga4Watch } from '../src/main/publish/arrival'
import { hash } from '../src/main/publish/site-build'

const ga4: AnalyticsChoice = { provider: 'ga4', measurementId: 'G-KITE1234' }
const gtm: AnalyticsChoice = { provider: 'gtm', containerId: 'GTM-KITE12', measurementId: 'G-KITE1234' }
const posthog: AnalyticsChoice = { provider: 'posthog', projectKey: 'phc_' + 'a'.repeat(40), region: 'eu', projectId: '1234' }

describe('visit counting · choices and tags', () => {
  it('accepts only the public IDs each service shows, and nothing else', () => {
    expect(parseAnalytics({ provider: 'ga4', measurementId: 'G-KITE1234', propertyId: '' })).toEqual(ga4)
    expect(parseAnalytics({ provider: 'posthog', projectKey: posthog.provider === 'posthog' ? posthog.projectKey : '', region: 'eu', projectId: '1234' })).toEqual(posthog)
    expect(parseAnalytics({ provider: 'none' })).toEqual({ provider: 'none' })
    for (const bad of [{ provider: 'ga4', measurementId: 'UA-1234-1' }, { provider: 'gtm', containerId: 'GTM-1"><script>' }, { provider: 'ga4', measurementId: 'G-KITE1234', extra: 1 },
      { provider: 'posthog', projectKey: 'phx_' + 'a'.repeat(40), region: 'us' }, { provider: 'posthog', projectKey: 'phc_' + 'a'.repeat(40), region: 'asia' }, { provider: 'mixpanel' }, null])
      expect(() => parseAnalytics(bad), JSON.stringify(bad)).toThrow('Check the analytics IDs.')
  })

  it('finds tags already in the product and refuses a second tag for the same stream', () => {
    const gtag = '<script async src="https://www.googletagmanager.com/gtag/js?id=G-KITE1234"></script><script>gtag("config", "G-KITE1234")</script>'
    const container = "<script>(function(w,d,s,l,i){})(window,document,'script','dataLayer','GTM-KITE12');</script>"
    expect(findTags(gtag)).toEqual({ ga4: ['G-KITE1234'], gtm: [], posthog: false })
    expect(findTags('<p>BIG-DEAL and LOG-1234 are not tags</p>')).toEqual({ ga4: [], gtm: [], posthog: false })
    expect(planTag(ga4, findTags(gtag))).toEqual({ add: false, reason: 'already' })
    expect(planTag(ga4, findTags('<p>plain</p>'))).toEqual({ add: true })
    // GTM that sends to G-KITE1234 next to a direct gtag for G-KITE1234 counts every visit twice.
    expect(planTag(gtm, findTags(gtag))).toEqual({ double: 'G-KITE1234' })
    expect(planTag(ga4, findTags(container))).toEqual({ double: 'GTM-KITE12' })
    expect(planTag(gtm, findTags(container))).toEqual({ add: false, reason: 'already' })
    expect(planTag(posthog, findTags("posthog.init('phc_x', {})"))).toEqual({ add: false, reason: 'already' })
  })

  it('puts the loader in every page once and updates the file list', () => {
    expect(withLoader('<html><head><title>x</title></head><body></body></html>')).toBe('<html><head><title>x</title><script src="/planaria-analytics.js" defer></script></head><body></body></html>')
    expect(withLoader('<body class="a"><p>x</p></body>')).toBe('<body class="a"><script src="/planaria-analytics.js" defer></script><p>x</p></body>')
    const once = withLoader('<head></head>')
    expect(withLoader(once)).toBe(once)

    const out = mkdtempSync(join(tmpdir(), 'tag-'))
    mkdirSync(join(out, 'about'))
    const files = { '/index.html': '<html><head></head><body>Home</body></html>', '/about/index.html': '<html><head></head><body>About</body></html>', '/app.js': 'console.log(1)' }
    for (const [path, body] of Object.entries(files)) writeFileSync(join(out, path.slice(1)), body)
    const site = { title: 'x', files: Object.entries(files).map(([path, body]) => ({ path, hash: hash(body), bytes: body.length })) }
    expect(tagSite(out, site, { provider: 'none' })).toEqual({ site, pages: 0, already: false })
    const tagged = tagSite(out, site, ga4)
    expect(tagged.pages).toBe(2)
    for (const file of tagged.site.files) expect(hash(readFileSync(join(out, file.path.slice(1)))), file.path).toBe(file.hash)
    expect(readFileSync(join(out, 'about', 'index.html'), 'utf8')).toContain(loaderPath)
    expect(readFileSync(join(out, 'app.js'), 'utf8')).toBe('console.log(1)')
    expect(tagged.site.files.map(f => f.path)).toContain(loaderPath)
    // A product that already loads Tag Manager stops the launch instead of counting twice.
    writeFileSync(join(out, 'app.js'), "const id = 'GTM-KITE12'")
    expect(() => tagSite(out, site, ga4)).toThrow(StepStop)
    try { tagSite(out, site, ga4) } catch (error) { expect(error).toMatchObject({ code: 'double-tag', params: { id: 'GTM-KITE12' } }) }
  })
})

// A small stand-in for a browser page: enough DOM for the loader, and a record of what it asks the network for.
function page(language = 'en-US', stored: Record<string, string> = {}) {
  const scripts: string[] = []
  const elements = new Map<string, Record<string, unknown>>()
  const element = (tag: string) => {
    const node: Record<string, unknown> = { tag, style: {}, children: [] as unknown[], setAttribute() {}, appendChild(child: Record<string, unknown>) { (node.children as unknown[]).push(child) },
      remove() { elements.delete(node.id as string) } }
    return node
  }
  const document = {
    readyState: 'complete', head: { appendChild: (node: Record<string, unknown>) => { scripts.push(node.src as string) } },
    body: { appendChild: (node: Record<string, unknown>) => { elements.set(node.id as string, node) } },
    createElement: element, getElementById: (id: string) => elements.get(id) ?? null, addEventListener() {}
  }
  const window: Record<string, unknown> = {}
  const context = { window, document, navigator: { language }, localStorage: { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => { stored[k] = v } },
    location: { reload() {} }, setTimeout: () => 0, Date }
  window.document = document
  return { context, window, scripts, elements, stored, run: (code: string) => runInNewContext(code, Object.assign(context, window)) }
}

describe('visit counting · the loader', () => {
  it('asks first, loads nothing before Accept, then loads the chosen service and sends the test event', () => {
    for (const choice of [ga4, gtm, posthog] as const) {
      const visitor = page('zh-CN')
      visitor.run(loaderScript(choice))
      const bar = visitor.elements.get('planaria-consent') as { children: { textContent: string }[] }
      expect(bar, choice.provider).toBeTruthy()
      expect(bar.children[0].textContent).toContain('统计访问量')
      expect(visitor.scripts).toEqual([])
      const api = (visitor.window as unknown as { planariaAnalytics: { accept(): void; test(n: string): boolean } }).planariaAnalytics
      expect(api.test('abc')).toBe(false)
      api.accept()
      expect(visitor.stored['planaria-consent']).toBe('yes')
      expect(visitor.elements.has('planaria-consent')).toBe(false)
      expect(visitor.elements.has('planaria-consent-settings')).toBe(true)
      expect(visitor.scripts).toEqual([analyticsHosts(choice)!.script])
      expect(api.test('abc')).toBe(true)
      const layer = (visitor.window as unknown as { dataLayer?: unknown[] }).dataLayer
      if (choice.provider === 'ga4') expect(JSON.stringify(layer)).toContain(testEvent)
      if (choice.provider === 'gtm') expect(layer).toContainEqual({ event: testEvent, planaria_nonce: 'abc' })
    }
  })

  it('remembers a refusal and loads nothing on the next page', () => {
    const visitor = page('en-GB', { 'planaria-consent': 'no' })
    visitor.run(loaderScript(ga4))
    expect(visitor.elements.has('planaria-consent')).toBe(false)
    expect(visitor.elements.has('planaria-consent-settings')).toBe(true)
    expect(visitor.scripts).toEqual([])
    const again = page('en-GB', { 'planaria-consent': 'yes' })
    again.run(loaderScript(ga4))
    expect(again.scripts).toEqual([analyticsHosts(ga4)!.script])
  })

  it('speaks the page’s language before the visitor’s', () => {
    const visitor = page('en-US')
    ;(visitor.context.document as unknown as { documentElement: { lang: string } }).documentElement = { lang: 'zh-TW' }
    visitor.run(loaderScript(ga4))
    expect((visitor.elements.get('planaria-consent') as { children: { textContent: string }[] }).children[0].textContent).toContain('統計造訪量')
  })
})

describe('visit counting · Google and PostHog together', () => {
  const { provider: _, ...project } = posthog as Extract<AnalyticsChoice, { provider: 'posthog' }>
  const both = { ...gtm, posthog: project } as Exclude<AnalyticsChoice, { provider: 'none' }>

  it('takes PostHog beside a Google service and nothing else beside it', () => {
    expect(parseAnalytics(both)).toEqual(both)
    expect(parseAnalytics({ ...ga4, posthog: project })).toEqual({ ...ga4, posthog: project })
    for (const bad of [{ ...both, posthog: { ...project, projectKey: 'phx_' + 'a'.repeat(40) } }, { ...both, posthog: null }, { ...both, posthog: ga4 },
      { ...both, posthog: { ...project, posthog: project } }, { ...posthog, posthog: project }]) expect(() => parseAnalytics(bad)).toThrow()
  })

  it('asks once and loads both only after Accept', () => {
    const visitor = page('en')
    visitor.run(loaderScript(both))
    expect(visitor.scripts).toEqual([])
    const api = (visitor.window as unknown as { planariaAnalytics: { accept(): void; test(n: string): boolean } }).planariaAnalytics
    api.accept()
    expect(visitor.scripts).toEqual([analyticsHosts(gtm)!.script, analyticsHosts(posthog)!.script])
    expect(api.test('abc')).toBe(true)
    expect((visitor.window as unknown as { dataLayer: unknown[] }).dataLayer).toContainEqual({ event: testEvent, planaria_nonce: 'abc' })
    expect(JSON.stringify(visitor.window.posthog)).toContain(testEvent)
  })

  it('stops when the site already loads either of them', () => {
    expect(planTag(both, findTags(''))).toEqual({ add: true })
    expect(planTag(both, findTags("posthog.init('phc_x', {})"))).toEqual({ double: 'PostHog' })
    expect(planTag(both, { ga4: [], gtm: ['GTM-KITE12'], posthog: false })).toEqual({ double: 'GTM-KITE12' })
    expect(planTag(both, { ga4: ['G-KITE1234'], gtm: [], posthog: false })).toEqual({ double: 'G-KITE1234' })
  })

  it('passes a visit only when both services got it', async () => {
    const hit = (en: string) => ({ url: 'https://region1.google-analytics.com/g/collect?v=2&tid=G-KITE1234&en=' + en })
    const google = [{ url: analyticsHosts(gtm)!.script }, hit('page_view'), hit(testEvent)]
    const other = [{ url: analyticsHosts(posthog)!.script }, { url: 'https://eu.i.posthog.com/e/', body: JSON.stringify({ event: testEvent }) }]
    const visit = (after: Visit['after']): Visit => ({ banner: true, before: [], after, tested: true })
    expect(judgeVisit(both, visit([...google, ...other]), true)).toMatchObject({ ok: true, sent: true, pageViews: 1 })
    expect(judgeVisit(both, visit(google), true)).toEqual({ ok: false, problem: 'no-tag' })
    expect(judgeVisit(both, visit([...google, other[0]]), true)).toEqual({ ok: false, problem: 'not-sent' })
    expect(judgeVisit(both, visit(other), true)).toEqual({ ok: false, problem: 'no-tag' })
    let round = 0
    const watch = everyWatch([{ check: async () => ++round === 1 }, { check: async () => round > 1 || (round++, false) }])
    expect(await watch.check('n')).toBe(false)
    expect(await watch.check('n')).toBe(true)
  })
})

describe('visit counting · the test visit', () => {
  const script = (choice: AnalyticsChoice) => ({ url: analyticsHosts(choice)!.script })
  const hit = (tid: string, en: string) => ({ url: 'https://region1.google-analytics.com/g/collect?v=2&tid=' + tid + '&en=' + en })
  const visit = (over: Partial<Visit>): Visit => ({ banner: true, before: [], after: [], tested: true, ...over })

  it('judges a rehearsal by order alone: the bar, nothing before Accept, then the script', () => {
    expect(judgeVisit(ga4, visit({ after: [script(ga4)] }), false)).toEqual({ ok: true, script: true, sent: false, pageViews: 0 })
    expect(judgeVisit(ga4, visit({ banner: false }), false)).toEqual({ ok: false, problem: 'no-banner' })
    expect(judgeVisit(ga4, visit({ before: ['https://www.googletagmanager.com/gtag/js?id=G-OTHER1'] }), false)).toEqual({ ok: false, problem: 'before-consent', detail: 'www.googletagmanager.com' })
    expect(judgeVisit(ga4, visit({}), false)).toEqual({ ok: false, problem: 'no-tag' })
  })

  it('on the live site needs one page view and the test event, and finds double counting', () => {
    expect(judgeVisit(ga4, visit({ after: [script(ga4), hit('G-KITE1234', 'page_view'), hit('G-KITE1234', testEvent)] }), true)).toMatchObject({ ok: true, sent: true, pageViews: 1 })
    // gtag batches events: one request, one event per line of the body.
    const batch = { url: 'https://region1.google-analytics.com/g/collect?v=2&tid=G-KITE1234', body: 'en=page_view&_et=1\nen=' + testEvent + '&ep.planaria_nonce=x' }
    expect(judgeVisit(ga4, visit({ after: [script(ga4), batch] }), true)).toMatchObject({ ok: true, sent: true, pageViews: 1 })
    expect(judgeVisit(gtm, visit({ after: [script(gtm), hit('G-KITE1234', 'page_view'), hit('G-KITE1234', 'page_view'), hit('G-KITE1234', testEvent)] }), true))
      .toEqual({ ok: false, problem: 'double-count', detail: '2' })
    expect(judgeVisit(ga4, visit({ after: [script(ga4), hit('G-KITE1234', 'page_view')] }), true)).toEqual({ ok: false, problem: 'not-sent' })
    // A container without a known GA4 stream may send elsewhere; the script loading is all Planaria can see.
    expect(judgeVisit({ provider: 'gtm', containerId: 'GTM-KITE12' }, visit({ after: [script(gtm)] }), true)).toMatchObject({ ok: true, sent: false })
    const sent = { url: 'https://eu.i.posthog.com/e/?ip=1', body: JSON.stringify([{ event: '$pageview' }, { event: testEvent, properties: { nonce: 'x' } }]) }
    expect(judgeVisit(posthog, visit({ after: [script(posthog), sent] }), true)).toMatchObject({ ok: true, sent: true })
    expect(judgeVisit(posthog, visit({ after: [script(posthog)] }), true)).toEqual({ ok: false, problem: 'not-sent' })
  })

  it('looks for the visit in the service only by reading it', async () => {
    let count = 3
    const watch = await ga4Watch(async () => count)
    expect(await watch.check('n')).toBe(false)
    count = 4
    expect(await watch.check('n')).toBe(true)

    const asked: { url: string; init: RequestInit }[] = []
    const request = (async (url: string, init: RequestInit) => { asked.push({ url, init }); return new Response(JSON.stringify({ results: [[1]] })) }) as unknown as typeof fetch
    const key = 'phx_' + 'b'.repeat(40)
    expect(posthogWatch(request, { ...posthog, projectId: undefined } as Extract<AnalyticsChoice, { provider: 'posthog' }>, key)).toBeUndefined()
    const reader = posthogWatch(request, posthog as Extract<AnalyticsChoice, { provider: 'posthog' }>, key)!
    expect(await reader.check('0123456789ab')).toBe(true)
    expect(await reader.check("x' or 1=1 --")).toBe(false)
    expect(asked).toHaveLength(1)
    expect(asked[0].url).toBe('https://eu.posthog.com/api/projects/1234/query/')
    expect(asked[0].init.method).toBe('POST')
    expect(String(asked[0].init.body)).toContain("properties.nonce = '0123456789ab'")
  })
})

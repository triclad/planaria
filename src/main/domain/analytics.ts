// Counting visits on a published site. The owner picks one service and pastes the public ID it shows them; Planaria
// adds a small loader to every page. The loader asks the visitor first and loads the service only after Accept, so
// nothing is sent before consent. One test visit then shows that the tag works and, where Planaria can read the
// service, that the visit really arrived.
//
// Everything here is plain data and text, so the renderer can use the same checks and the tests need no browser.

export const analyticsProviders = ['ga4', 'gtm', 'posthog', 'none'] as const
export type AnalyticsProvider = typeof analyticsProviders[number]
export const posthogRegions = ['us', 'eu'] as const
export type PosthogRegion = typeof posthogRegions[number]

export interface PosthogTag { projectKey: string; region: PosthogRegion; projectId?: string }
/** Google's side and PostHog answer different questions, so a site may load one of the first two together with PostHog. */
export type AnalyticsChoice =
  | { provider: 'ga4'; measurementId: string; propertyId?: string; posthog?: PosthogTag }
  /** `measurementId` is the GA4 stream the container sends to, when the owner knows it: it is how Planaria finds
   *  double counting and where it looks for the test visit. */
  | { provider: 'gtm'; containerId: string; measurementId?: string; propertyId?: string; posthog?: PosthogTag }
  | { provider: 'posthog' } & PosthogTag
  | { provider: 'none' }

export const measurementPattern = /^G-[A-Z0-9]{4,12}$/
export const containerPattern = /^GTM-[A-Z0-9]{4,10}$/
/** PostHog's project API key is public: it is written into every page that uses PostHog. */
export const projectKeyPattern = /^phc_[A-Za-z0-9]{20,64}$/
const numeric = /^[1-9]\d{0,19}$/

export function parseAnalytics(input: unknown): AnalyticsChoice {
  const fail = (): never => { throw new Error('Check the analytics IDs.') }
  if (!input || typeof input !== 'object') fail()
  const value = input as Record<string, unknown>
  const optional = (key: string, pattern: RegExp) => value[key] === undefined || value[key] === '' ? undefined
    : typeof value[key] === 'string' && pattern.test(value[key] as string) ? value[key] as string : fail()
  const keys = (allowed: string[]) => Object.keys(value).every(k => allowed.includes(k)) || fail()
  const tag = (): PosthogTag => {
    const projectKey = optional('projectKey', projectKeyPattern) ?? fail()
    const region = posthogRegions.find(r => r === value.region) ?? fail()
    const projectId = optional('projectId', numeric)
    return { projectKey, region, ...(projectId ? { projectId } : {}) }
  }
  const beside = () => {
    if (value.posthog === undefined) return {}
    if (!value.posthog || typeof value.posthog !== 'object' || 'provider' in value.posthog) fail()
    const { provider: _, ...posthog } = parseAnalytics({ ...value.posthog as object, provider: 'posthog' }) as { provider: 'posthog' } & PosthogTag
    return { posthog }
  }
  switch (value.provider) {
    case 'none': keys(['provider']); return { provider: 'none' }
    case 'ga4': {
      keys(['provider', 'measurementId', 'propertyId', 'posthog'])
      const measurementId = optional('measurementId', measurementPattern) ?? fail()
      const propertyId = optional('propertyId', numeric)
      return { provider: 'ga4', measurementId, ...(propertyId ? { propertyId } : {}), ...beside() }
    }
    case 'gtm': {
      keys(['provider', 'containerId', 'measurementId', 'propertyId', 'posthog'])
      const containerId = optional('containerId', containerPattern) ?? fail()
      const measurementId = optional('measurementId', measurementPattern), propertyId = optional('propertyId', numeric)
      return { provider: 'gtm', containerId, ...(measurementId ? { measurementId } : {}), ...(propertyId ? { propertyId } : {}), ...beside() }
    }
    case 'posthog': keys(['provider', 'projectKey', 'region', 'projectId']); return { provider: 'posthog', ...tag() }
  }
  return fail()
}

/** Where each service's script and data go. The loader never builds another address. */
export function analyticsHosts(choice: AnalyticsChoice) {
  switch (choice.provider) {
    case 'ga4': return { script: 'https://www.googletagmanager.com/gtag/js?id=' + choice.measurementId, collect: /(^|\.)google-analytics\.com$|^www\.googletagmanager\.com$/ }
    case 'gtm': return { script: 'https://www.googletagmanager.com/gtm.js?id=' + choice.containerId, collect: /(^|\.)google-analytics\.com$|^www\.googletagmanager\.com$/ }
    case 'posthog': return { script: 'https://' + choice.region + '-assets.i.posthog.com/static/array.js', api: 'https://' + choice.region + '.i.posthog.com', collect: new RegExp('^' + choice.region + '(-assets)?\\.i\\.posthog\\.com$') }
    case 'none': return undefined
  }
}
/** The PostHog part of a choice, alone or beside Google's. */
export function posthogOf(choice: AnalyticsChoice): { provider: 'posthog' } & PosthogTag | undefined {
  if (choice.provider === 'posthog') return choice
  return choice.provider !== 'none' && choice.posthog ? { provider: 'posthog', ...choice.posthog } : undefined
}
/** Hosts that belong to any counting service, so a visit can tell whether something was sent before consent. */
export const trackerHost = /(^|\.)(google-analytics\.com|googletagmanager\.com|doubleclick\.net|posthog\.com)$/

// ── Tags that are already in the product ────────────────────────────────────────────────────────────────────────
export interface FoundTags { ga4: string[]; gtm: string[]; posthog: boolean }
export function findTags(text: string): FoundTags {
  const unique = (pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map(m => m[1]))]
  return {
    // gtag.js?id=G-…, gtag('config', 'G-…') and a measurement ID in a GTM snippet all count.
    ga4: unique(/['"=\s(]((?:G)-[A-Z0-9]{4,12})\b/g),
    gtm: unique(/\b(GTM-[A-Z0-9]{4,10})\b/g),
    posthog: /posthog\.init\s*\(|i\.posthog\.com|app\.posthog\.com/.test(text)
  }
}

export type TagPlan =
  | { add: true }
  /** The product already loads exactly this; adding Planaria's loader would count every visit twice. */
  | { add: false; reason: 'already' }
  | { double: string }
/**
 * Decide whether to add the loader. A product that already loads a different tag for the same GA4 stream would be
 * counted twice: a gtag for G-X next to a GTM container that sends to G-X, or the other way round.
 */
export function planTag(choice: AnalyticsChoice, found: FoundTags): TagPlan {
  if (choice.provider !== 'none' && choice.provider !== 'posthog' && choice.posthog) {
    // One loader carries both, so neither may be in the site already.
    const tag = found.gtm[0] ?? (choice.provider === 'ga4' || found.ga4.includes(choice.measurementId ?? '') ? found.ga4[0] : undefined) ?? (found.posthog ? 'PostHog' : undefined)
    return tag ? { double: tag } : { add: true }
  }
  switch (choice.provider) {
    case 'none': return { add: false, reason: 'already' }
    case 'ga4':
      if (found.ga4.includes(choice.measurementId) && !found.gtm.length) return { add: false, reason: 'already' }
      if (found.gtm.length) return { double: found.gtm[0] }
      return { add: true }
    case 'gtm':
      if (found.gtm.includes(choice.containerId)) return { add: false, reason: 'already' }
      if (choice.measurementId && found.ga4.includes(choice.measurementId)) return { double: choice.measurementId }
      if (found.gtm.length) return { double: found.gtm[0] }
      return { add: true }
    case 'posthog': return found.posthog ? { add: false, reason: 'already' } : { add: true }
  }
}

// ── The loader ──────────────────────────────────────────────────────────────────────────────────────────────────
export const loaderPath = '/planaria-analytics.js'
export const testEvent = 'planaria_test'
export const consentKey = 'planaria-consent'

/** One script for every page: a consent bar, the service after Accept, and a hook for Planaria's test visit. */
export function loaderScript(choice: Exclude<AnalyticsChoice, { provider: 'none' }>): string {
  const ph = posthogOf(choice), hosts = analyticsHosts(choice)!
  const settings = JSON.stringify({ ...(choice.provider === 'ga4' ? { google: 'ga4', id: choice.measurementId, script: hosts.script } : choice.provider === 'gtm' ? { google: 'gtm', script: hosts.script } : {}),
    ...(ph ? { posthog: { key: ph.projectKey, script: analyticsHosts(ph)!.script, api: analyticsHosts(ph)!.api } } : {}) })
  const names = [choice.provider === 'gtm' ? 'Google Tag Manager' : choice.provider === 'ga4' ? 'Google Analytics' : '', ph ? 'PostHog' : ''].filter(Boolean).join(' and ')
  // Kept small and dependency free. Chinese text on a Chinese page, English otherwise.
  return `/* Added by Planaria. Loads ${names} only after the visitor accepts. */
(function () {
  var s = ${settings}, key = ${JSON.stringify(consentKey)}, loaded = false, d = document, w = window;
  // The page's own language first, so the bar reads like the site; the visitor's language when the page names none.
  var lang = (d.documentElement && d.documentElement.lang) || navigator.language || '';
  var zh = /^zh/i.test(lang), tw = /^zh-(tw|hk|mo|hant)/i.test(lang);
  var text = zh ? (tw ? ['這個網站用 Cookie 統計造訪量，幫助改進網站。', '接受', '拒絕', 'Cookie 設定'] : ['这个网站用 Cookie 统计访问量，帮助改进网站。', '接受', '拒绝', 'Cookie 设置'])
    : ['This site uses cookies to count visits and improve the site.', 'Accept', 'Decline', 'Cookie settings'];
  function stored() { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function remember(v) { try { localStorage.setItem(key, v); } catch (e) {} }
  function script(src) { var e = d.createElement('script'); e.async = true; e.src = src; d.head.appendChild(e); }
  function load() {
    if (loaded) return; loaded = true;
    if (s.google === 'ga4') {
      w.dataLayer = w.dataLayer || []; w.gtag = function () { w.dataLayer.push(arguments); };
      w.gtag('js', new Date()); w.gtag('config', s.id); script(s.script);
    } else if (s.google === 'gtm') {
      w.dataLayer = w.dataLayer || []; w.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' }); script(s.script);
    }
    if (s.posthog) {
      // The same stub as PostHog's own snippet: array.js reads _i and replays the calls queued on the array.
      var ph = w.posthog = w.posthog && w.posthog.__SV ? w.posthog : [];
      ph._i = ph._i || []; ph.__SV = 1;
      ['capture', 'identify', 'register'].forEach(function (m) { if (!ph[m]) ph[m] = function () { ph.push([m].concat([].slice.call(arguments))); }; });
      ph._i.push([s.posthog.key, { api_host: s.posthog.api, disable_compression: true, persistence: 'localStorage+cookie' }, undefined]);
      script(s.posthog.script);
    }
  }
  function bar() {
    if (d.getElementById('planaria-consent')) return;
    var b = d.createElement('div'); b.id = 'planaria-consent'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', text[3]);
    b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;max-width:560px;margin:0 auto;padding:12px 14px;border-radius:10px;background:#1d1d1f;color:#fff;font:14px/1.4 system-ui,sans-serif;display:flex;gap:10px;align-items:center;flex-wrap:wrap;box-shadow:0 4px 20px rgba(0,0,0,.25)';
    var p = d.createElement('span'); p.textContent = text[0]; p.style.flex = '1 1 220px'; b.appendChild(p);
    [[text[2], 'no'], [text[1], 'yes']].forEach(function (pair) {
      var k = d.createElement('button'); k.type = 'button'; k.textContent = pair[0]; k.setAttribute('data-choice', pair[1]);
      k.style.cssText = 'font:inherit;padding:6px 14px;border-radius:6px;border:1px solid #fff;cursor:pointer;' + (pair[1] === 'yes' ? 'background:#fff;color:#1d1d1f' : 'background:transparent;color:#fff');
      k.onclick = function () { decide(pair[1]); }; b.appendChild(k);
    });
    d.body.appendChild(b);
  }
  function corner() {
    if (d.getElementById('planaria-consent-settings')) return;
    var c = d.createElement('button'); c.id = 'planaria-consent-settings'; c.type = 'button'; c.textContent = text[3];
    c.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483646;font:12px system-ui,sans-serif;padding:3px 8px;border-radius:5px;border:1px solid #bbb;background:#fff;color:#333;opacity:.75;cursor:pointer';
    c.onclick = function () { c.remove(); bar(); }; d.body.appendChild(c);
  }
  function decide(v) {
    var was = stored(); remember(v);
    var b = d.getElementById('planaria-consent'); if (b) b.remove(); corner();
    if (v === 'yes') load(); else if (was === 'yes') location.reload();
  }
  w.planariaAnalytics = {
    accept: function () { decide('yes'); }, decline: function () { decide('no'); },
    /* Planaria's own test visit: one event, only after consent. */
    test: function (nonce) {
      if (stored() !== 'yes') return false;
      if (s.posthog) w.posthog.capture(${JSON.stringify(testEvent)}, { nonce: String(nonce) });
      if (s.google === 'ga4') w.gtag('event', ${JSON.stringify(testEvent)}, { planaria_nonce: String(nonce) });
      if (s.google === 'gtm') w.dataLayer.push({ event: ${JSON.stringify(testEvent)}, planaria_nonce: String(nonce) });
      return true;
    }
  };
  function start() { var v = stored(); if (v === 'yes') { load(); corner(); } else if (v === 'no') corner(); else bar(); }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})();
`
}

/** Put the loader at the end of <head>, or at the start of the page when it has none. */
export function withLoader(html: string): string {
  if (html.includes(loaderPath)) return html
  const tag = '<script src="' + loaderPath + '" defer></script>'
  const head = html.search(/<\/head\s*>/i)
  if (head >= 0) return html.slice(0, head) + tag + html.slice(head)
  const body = html.search(/<body[^>]*>/i)
  return body >= 0 ? html.replace(/<body[^>]*>/i, match => match + tag) : tag + html
}

// ── The test visit ──────────────────────────────────────────────────────────────────────────────────────────────
/** What Planaria saw in a hidden browser window while it visited the site once. */
export interface Visit {
  /** The consent bar was on the page before anything was chosen. */
  banner: boolean
  /** Requests to counting services before Accept. There must be none. */
  before: string[]
  /** Requests after Accept, with the body of each POST where the service sends events that way. */
  after: { url: string; body?: string }[]
  /** The page's own answer to Planaria's test call. */
  tested: boolean
}
export type VisitVerdict =
  | { ok: true; script: boolean; sent: boolean; pageViews: number }
  | { ok: false; problem: 'no-banner' | 'before-consent' | 'no-tag' | 'double-count' | 'not-sent'; detail?: string }

const host = (url: string) => { try { return new URL(url).hostname } catch { return '' } }
const path = (url: string) => { try { return new URL(url).pathname } catch { return '' } }

/**
 * Judge one visit. `sending` is false in a rehearsal, where Planaria stops every request to the service, so only the
 * order of things can be seen: the bar first, nothing before Accept, then the right script.
 */
export function judgeVisit(choice: Exclude<AnalyticsChoice, { provider: 'none' }>, visit: Visit, sending: boolean): VisitVerdict {
  if (choice.provider !== 'posthog' && choice.posthog) {
    // Both have to work. What is wrong with either is the answer.
    const { posthog, ...google } = choice
    const first = judgeVisit(google, visit, sending)
    const second = first.ok ? judgeVisit({ provider: 'posthog', ...posthog }, visit, sending) : first
    return second.ok ? first : second
  }
  const hosts = analyticsHosts(choice)!
  if (!visit.banner) return { ok: false, problem: 'no-banner' }
  if (visit.before.length) return { ok: false, problem: 'before-consent', detail: host(visit.before[0]) }
  const script = visit.after.some(r => r.url === hosts.script || (choice.provider === 'posthog' && r.url.startsWith(hosts.script)))
  if (!script) return { ok: false, problem: 'no-tag' }
  if (!sending) return { ok: true, script, sent: false, pageViews: 0 }
  // GA4 hits, sent by gtag.js or by a GA4 tag inside the container. Batched hits carry one event per line.
  const hits = visit.after.filter(r => path(r.url).endsWith('/g/collect') && /(^|\.)google-analytics\.com$|^www\.googletagmanager\.com$/.test(host(r.url)))
  const events = hits.flatMap(r => {
    const shared = new URL(r.url).searchParams
    const lines = (r.body ?? '').split('\n').filter(Boolean).map(line => new URLSearchParams(line))
    return (lines.length ? lines : [new URLSearchParams()]).map(own => ({ tid: own.get('tid') ?? shared.get('tid'), en: own.get('en') ?? shared.get('en') }))
  })
  const stream = choice.provider === 'ga4' ? choice.measurementId : choice.provider === 'gtm' ? choice.measurementId : undefined
  const pageViews = events.filter(e => e.en === 'page_view' && (!stream || e.tid === stream)).length
  if (pageViews > 1) return { ok: false, problem: 'double-count', detail: String(pageViews) }
  let sent: boolean
  if (choice.provider === 'posthog') sent = visit.after.some(r => hosts.collect.test(host(r.url)) && /^\/(e|i\/v0\/e|batch|capture)\/?$/.test(path(r.url)) && (r.body ?? '').includes(testEvent))
  else sent = events.some(e => e.en === testEvent && (!stream || e.tid === stream))
  // A container that sends nothing to GA4 can still be right: Planaria cannot see where else it sends.
  if (!sent && !(choice.provider === 'gtm' && !choice.measurementId)) return { ok: false, problem: 'not-sent' }
  return { ok: true, script, sent, pageViews }
}

/** Where the owner can look at live visits when Planaria cannot read the service itself. */
export const realtimePages = {
  ga4: 'https://analytics.google.com/analytics/web/#/realtime',
  posthog: { us: 'https://us.posthog.com/activity/explore', eu: 'https://eu.posthog.com/activity/explore' }
} as const

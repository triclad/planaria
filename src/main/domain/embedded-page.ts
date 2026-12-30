import { sessionUrl } from '../browser/site-url'
import { pages } from './infrastructure'

export type EmbeddedAction = 'back' | 'forward' | 'reload' | 'close' | 'show' | 'hide' | 'compact' | 'maximize'
export const duetPage = 'https://claude.ai/duet'
export type PagePurpose = 'duet' | 'signup' | 'login' | 'help' | 'site'
export interface EmbeddedState {
  key: number
  purpose: PagePurpose
  origin: string
  code?: string
  loading: boolean
  back: boolean
  forward: boolean
  trouble?: 'blocked' | 'google' | 'offline' | 'download'
}

// Never send a Google OAuth request through an app-controlled browser, including SSO redirects.
export function googleOAuth(url: URL) {
  if (!/^accounts\.google\.(?:com|cn)\.?$/i.test(url.hostname)) return false
  let page = url.pathname + url.search + url.hash
  for (let depth = 0; depth < 3; depth++) {
    if (/oauth|client_id|redirect_uri|^\/(?:o\/|device(?:[/?#]|$)|signin\/v2\/consent)/i.test(page)) return true
    if (!page.includes('%')) return false
    try { page = decodeURIComponent(page) } catch { return true }
  }
  return true
}

const domains = [
  ['github.com', 'www.github.com', 'cli.github.com', 'docs.github.com'],
  ['accounts.google.com', 'myaccount.google.com', 'support.google.com', 'policies.google.com', 'accounts.google.cn',
    'cloud.google.com', 'docs.cloud.google.com', 'console.cloud.google.com', 'console.firebase.google.com', 'analytics.google.com'],
  ['dash.cloudflare.com', 'login.cloudflare.com', 'www.cloudflare.com', 'developers.cloudflare.com']
]
const loopback = (url: URL) => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
const local = (url: URL) => loopback(url) || /^(?:127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)/.test(url.hostname)

/** Rules for one opening. The callback comes from the native provider tool, never from a page or the renderer. */
export function pageRules(input: string, purpose: PagePurpose) {
  const first = new URL(sessionUrl(input))
  if (googleOAuth(first)) throw new Error('Complete Google authorization on another device.')
  if (purpose === 'duet' && first.href !== duetPage) throw new Error('Choose a secure provider URL.')
  if (purpose === 'signup' && ![pages.githubNew, pages.googleSignup, pages.cloudflareNew].some(site => site === first.href))
    throw new Error('Choose a supported registration page.')
  if (purpose !== 'site' && (first.protocol !== 'https:' || local(first))) throw new Error('Choose a secure provider URL.')
  const trusted = domains.find(group => group.includes(first.hostname)) ?? []
  const redirect = purpose === 'login' ? URL.parse(first.searchParams.get('redirect_uri') ?? '') : null
  const callback = redirect && loopback(redirect) && redirect.protocol === 'http:' && redirect.port &&
    !redirect.username && !redirect.password ? redirect : undefined
  function check(site: string, main = true): 'blocked' | 'google' | undefined {
    let url: URL
    try { url = new URL(sessionUrl(site)) } catch { return 'blocked' }
    if (googleOAuth(url)) return 'google'
    if (url.origin === first.origin) return
    if (callback && main && url.origin === callback.origin && url.pathname === callback.pathname) {
      const state = first.searchParams.get('state')
      if (!state || url.searchParams.get('state') === state) return
    }
    if (local(url) || url.protocol !== 'https:') return 'blocked'
    if (purpose === 'help' && !url.port && (trusted.includes('github.com') && url.hostname === 'release-assets.githubusercontent.com' ||
        trusted.includes('cloud.google.com') && url.hostname === 'dl.google.com')) return
    if (!main || (!url.port && trusted.includes(url.hostname))) return
    return 'blocked'
  }
  return { initial: first.href, origin: first.origin, check }
}

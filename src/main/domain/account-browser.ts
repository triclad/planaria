import { providers } from './resources'

/** What the owner reads when a sign-in, sign-up or payment page has no Chrome to open in. */
export const linkChromeFirst = 'Link Chrome to this profile first. Sign-in, sign-up and payment pages open only there.'

/** Consoles that share their address with public pages: only these paths ask for a sign-in. */
const consolePaths: Record<string, RegExp> = {
  'play.google.com': /^\/console(?:\/|$)/,
  'developers.facebook.com': /^\/(?:apps|async)(?:\/|$)/
}
/** Public pages for everybody, and more for somebody who is signed in. */
const shared: Record<string, RegExp> = {
  'github.com': /^\/(?:$|login|settings|signup|new|organizations|account)/,
  'gitlab.com': /^\/(?:$|users|-|dashboard|projects\/new)/,
  'vercel.com': /^\/(?:$|login|signup|dashboard|new|account)/
}
const consoles = new Set([...Object.values(providers).map(service => new URL(service.console).hostname)
  .filter(host => !Object.hasOwn(consolePaths, host) && !Object.hasOwn(shared, host)),
'accounts.google.com', 'myaccount.google.com', 'search.google.com', 'login.cloudflare.com', 'portal.aws.amazon.com', 'signin.aws.amazon.com',
'us.posthog.com', 'eu.posthog.com', 'business.facebook.com', 'www.facebook.com', 'appleid.apple.com', 'idmsa.apple.com'])

/**
 * Whether a page depends on who is signed in. 'account' pages open only in the linked Chrome. A 'shared' page goes
 * there when there is one, and is otherwise readable inside Planaria without a sign-in.
 */
export function accountSite(input: string): 'account' | 'shared' | undefined {
  const url = URL.parse(input)
  if (url?.protocol !== 'https:') return
  const host = url.hostname
  if (consoles.has(host) || /^[a-z0-9-]+\.console\.aws\.amazon\.com$/.test(host) || consolePaths[host]?.test(url.pathname)) return 'account'
  if (Object.hasOwn(shared, host)) return shared[host].test(url.pathname) ? 'account' : 'shared'
}

import type { ServiceId } from './infrastructure'

export const githubDevicePage = 'https://github.com/login/device'

/** Only provider tools can supply this URL. Do not promote links from an embedded page
 * or the renderer to a system browser, or put a device code into the URL. */
export function verificationPage(id: ServiceId, site: string): boolean {
  if (id === 'github') return site === githubDevicePage
  if (id === 'cloudflare') return site === 'https://dash.cloudflare.com/device'
  if (id !== 'gcp' && id !== 'ga4') return false
  if (site.length > 8192 || /[\s\\\p{C}#]/u.test(site) || !/^https:\/\/accounts\.google\.com\/o\/oauth2\/(?:v2\/)?auth\?/.test(site)) return false
  const url = URL.parse(site)
  if (!url || url.origin !== 'https://accounts.google.com' || url.username || url.password) return false
  const query = url.searchParams
  for (const field of ['response_type', 'client_id', 'state', 'redirect_uri']) {
    if (query.getAll(field).length !== 1 || !query.get(field)) return false
  }
  const callback = query.get('redirect_uri')!
  return query.get('response_type') === 'code' &&
    /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}\/$/.test(callback) &&
    Number(URL.parse(callback)?.port) >= 1024
}

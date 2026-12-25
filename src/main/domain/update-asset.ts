/** Shared release rules for the desktop and the website publisher. Only direct, first-party artifacts. */
export type Target = 'mac' | 'windows' | 'appimage' | 'deb'
export interface Integrity { sha512: string; size: number }
export interface Asset extends Integrity { version: string; url: string }

export function validIntegrity(value: unknown): value is Integrity {
  if (!value || typeof value !== 'object') return false
  const { sha512, size } = value as Integrity
  return typeof sha512 === 'string' && /^[A-Za-z0-9+/]{85}[AQgw]==$/.test(sha512) &&
    Number.isSafeInteger(size) && size > 0 && size <= 2_000_000_000
}

export function updateName(target: Target, version: string) {
  const suffix = { mac: '-arm64.zip', windows: '-x64.exe', deb: '-amd64.deb', appimage: '-x86_64.AppImage' }[target]
  return (target === 'windows' ? 'Planaria-Setup-' : 'Planaria-') + version + suffix
}

export function validAsset(value: unknown, target: Target, version: string): value is Asset {
  if (!validIntegrity(value) || Object.keys(value).length !== 4) return false
  const { url, version: build } = value as Asset
  const parsed = typeof url === 'string' && url.length < 1024 ? URL.parse(url) : null
  return build === version && !!parsed && parsed.href === url && parsed.protocol === 'https:' &&
    ['planaria.dev', 'downloads.planaria.dev', 'download.planaria.dev', 'dl.planaria.dev', 'cdn.planaria.dev'].includes(parsed.hostname) &&
    !parsed.username && !parsed.password && !parsed.port && !url.includes('#') && !url.includes('?') &&
    parsed.pathname.endsWith('/' + updateName(target, version)) && /^\/[a-zA-Z0-9._/-]+$/.test(parsed.pathname)
}

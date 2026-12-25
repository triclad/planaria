import { validAsset, type Asset, type Target } from '../domain/update-asset'
import { isReleaseVersion, newer, type AppUpdate } from '../domain/updates'

export const releaseUrl = 'https://planaria.dev/release.json'
export type { Target, Asset } from '../domain/update-asset'
export type Offer = { state: AppUpdate; asset?: Asset }

export function updateTarget(platform = process.platform, arch = process.arch, env = process.env): Target | undefined {
  if (platform === 'darwin' && arch === 'arm64') return 'mac'
  if (platform === 'win32' && arch === 'x64') return 'windows'
  if (platform === 'linux' && arch === 'x64' && !env.SNAP && !env.FLATPAK_ID) return env.APPIMAGE ? 'appimage' : 'deb'
}

/** Public metadata only. Never send install IDs, tool versions, cookies or profile details. */
export async function publicText(get: typeof fetch, url: string, signal: AbortSignal, limit = 65536) {
  const response = await get(url, { signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
    referrerPolicy: 'no-referrer', headers: { Accept: 'application/json, application/xml, text/plain' } })
  if (response.status !== 200 || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new Error('Update information unavailable.')
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > limit) throw new Error('Update information unavailable.')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks).toString('utf8')
}

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid update metadata.')
  return value as Record<string, unknown>
}

/** Match the platform, build, size and SHA-512 to one artifact. The renderer cannot supply an endpoint. */
export function offer(raw: unknown, version: string, target?: Target): Offer {
  if (!target) return { state: { stage: 'unsupported', version } }
  const file = record(raw)
  const platform = target === 'mac' ? file : record(target === 'windows' ? file.windows : file.linux)
  if (platform.updating === true || platform.url === '') return { state: { stage: 'paused', version } }
  const latest = platform.version
  if (!isReleaseVersion(latest) || !isReleaseVersion(version) || typeof platform.url !== 'string' ||
      (platform.updating !== undefined && platform.updating !== false)) throw new Error('Invalid update metadata.')
  if (!newer(latest, version) || (!version.includes('-') && latest.includes('-')))
    return { state: { stage: 'current', version } }
  const installer = target === 'appimage' ? record(platform.also) : platform
  if (installer.updating === true || installer.url === '' || !installer.update)
    return { state: { stage: 'manual', version, latest } }
  const asset = installer.update
  if (!validAsset(asset, target, latest) || (target !== 'mac' && asset.url !== installer.url))
    throw new Error('Invalid update metadata.')
  return { state: { stage: 'available', version, latest, size: asset.size }, asset }
}

export async function fetchOffer(get: typeof fetch, version: string, target?: Target): Promise<Offer> {
  if (!target) return offer({}, version)
  const data = await publicText(get, releaseUrl, AbortSignal.timeout(15_000))
  return offer(JSON.parse(data), version, target)
}

export const imageLimit = 16 * 1024 * 1024
export const videoLimit = 64 * 1024 * 1024
export const maxIntensity = 45
export const backgroundTypes = ['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm'] as const
export type BackgroundType = typeof backgroundTypes[number]
export interface Background { id: string; type: BackgroundType; animated: boolean; intensity: number; paused: boolean }

export function validIntensity(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= maxIntensity
}

export function parseBackground(value: unknown): Background | undefined {
  const item = value as Partial<Background>
  if (typeof item?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(item.id) || !item.type ||
    !backgroundTypes.includes(item.type) || !validIntensity(item.intensity) || typeof item.paused !== 'boolean') return
  return { id: item.id, type: item.type, animated: item.type.startsWith('video/') || item.animated === true, intensity: item.intensity, paused: item.paused }
}

/** Never rely on a file extension, a supplied path or a MIME type from the renderer. */
export function backgroundType(bytes: Uint8Array): BackgroundType {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12 || bytes.length > videoLimit) throw new Error('Unsupported background or file too large.')
  const head = String.fromCharCode(...bytes.subarray(0, 36))
  if (head.startsWith('\x1a\x45\xdf\xa3')) return 'video/webm'
  if (head.slice(4, 8) === 'ftyp' && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash)/.test(head.slice(8))) return 'video/mp4'
  if (bytes.length <= imageLimit) {
    if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp'
    if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
    if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  }
  throw new Error('Unsupported background or file too large.')
}

// WebP uses the VP8X animation flag. Animated PNG has an acTL chunk before
// image data. Do not offer playback controls for still images.
export function animatedBackground(type: BackgroundType, bytes: Uint8Array) {
  if (type === 'image/webp') return String.fromCharCode(...bytes.subarray(12, 16)) === 'VP8X' && !!(bytes[20] & 2)
  if (type === 'image/png') {
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    for (let i = 8; i + 12 <= bytes.length; i += data.getUint32(i) + 12) {
      const chunk = data.getUint32(i + 4)
      if (chunk === 0x6163544c) return true // acTL
      if (chunk === 0x49444154) break // IDAT
    }
  }
  return type.startsWith('video/')
}

/** The page of a local preview, shown inside Planaria. */
export interface PreviewState { id: string; loading: boolean; back: boolean; path: string; trouble?: 'outside' | 'offline' }
export type PreviewAction = 'reload' | 'back' | 'home'
export interface PreviewPlace { x: number; y: number; width: number; height: number }

/** The preview stays on its own server. Pages may use public files over HTTPS, but nothing else on this computer. */
export function previewRules(address: string) {
  const { origin, host, href } = new URL(address)
  return { href, allows(input: string, main = true): boolean {
    const url = URL.parse(input)
    if (!url) return false
    if (url.origin === origin) return true
    if (main) return false
    if (url.protocol === 'data:' || url.protocol === 'blob:' || url.protocol === 'ws:' && url.host === host) return true
    return url.protocol === 'https:' && !/^(?:localhost|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)|\.(?:local|localhost|internal)$/.test(url.hostname)
  } }
}

/** Where the page goes in the window, from a rectangle in CSS pixels. Undefined when nothing of it can be seen. */
export function previewBounds(input: unknown, zoom: number, [width, height]: number[]): PreviewPlace | undefined {
  const { x, y, width: w, height: h } = (input ?? {}) as PreviewPlace
  if (![x, y, w, h].every(Number.isFinite)) return
  const left = Math.max(0, Math.round(x * zoom)), top = Math.max(0, Math.round(y * zoom))
  const right = Math.min(width, Math.round((x + w) * zoom)), bottom = Math.min(height, Math.round((y + h) * zoom))
  return right - left < 40 || bottom - top < 40 ? undefined : { x: left, y: top, width: right - left, height: bottom - top }
}

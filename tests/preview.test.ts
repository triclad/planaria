import { expect, it } from 'vitest'
import { previewMessages } from '../src/main/domain/locales/preview'
import { previewBounds, previewRules } from '../src/main/domain/preview'

it('keeps a preview on its own server and away from the rest of this computer', () => {
  const rules = previewRules('http://127.0.0.1:4310')
  for (const url of ['http://127.0.0.1:4310/en.html', 'http://127.0.0.1:4310/#top']) expect(rules.allows(url), url).toBe(true)
  for (const url of ['http://127.0.0.1:4311/', 'http://localhost:4310/', 'https://example.com/', 'file:///etc/hosts', 'not a url', 'javascript:0'])
    expect(rules.allows(url), url).toBe(false)
  for (const url of ['https://fonts.example.com/a.woff2', 'data:image/png;base64,AA', 'blob:http://127.0.0.1:4310/x', 'ws://127.0.0.1:4310/live']) expect(rules.allows(url, false), url).toBe(true)
  for (const url of ['http://127.0.0.1:9222/json', 'https://127.0.0.1/', 'https://192.168.1.1/', 'https://nas.local/', 'https://[::1]/', 'http://example.com/a.js', 'ws://127.0.0.1:9222/'])
    expect(rules.allows(url, false), url).toBe(false)
})
it('places the page inside the window at any zoom, or hides it', () => {
  expect(previewBounds({ x: 100, y: 50, width: 600, height: 400 }, 1.5, [1200, 600])).toEqual({ x: 150, y: 75, width: 900, height: 525 })
  for (const place of [null, {}, { x: 0, y: 0, width: 0, height: 0 }, { x: NaN, y: 0, width: 600, height: 400 }, { x: 5000, y: 0, width: 600, height: 400 }])
    expect(previewBounds(place, 1, [1200, 600])).toBeUndefined()
})
it('keeps the placeholders of its texts', () => {
  const tokens = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const [key, pair] of Object.entries(previewMessages)) for (const text of pair) expect(tokens(text), key).toEqual(tokens(key))
})

import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolveLanguage, translate } from '../src/main/domain/language'
import { extensionMessages } from '../src/main/domain/locales/extension'
import manifest from '../src/extension/public/manifest.json'

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

// Simulate the popup and preview with a private fixture, without opening Chrome or a real tab.
async function popup(locale: string, live = false, review = false) {
  const controls = new Map<string, { textContent: string; value: string; onclick?(): Promise<void> }>()
  function control(selector: string) {
    if (!controls.has(selector)) controls.set(selector, { textContent: '', value: '' })
    return controls.get(selector)!
  }
  const documentElement = { lang: '' }
  const origin = 'https://example.invalid'
  const selection = 'Allow once'
  vi.stubGlobal('document', { documentElement, querySelector: control })
  vi.stubGlobal('window', { addEventListener: vi.fn() })
  vi.stubGlobal('location', { hash: '#7' })
  vi.stubGlobal('navigator', { languages: [locale] })
  vi.stubGlobal('chrome', {
    tabs: { get: async () => ({ url: origin }) },
    scripting: { executeScript: async () => [{ result: { origin, selection } }] }
  })
  const request = vi.fn(async () => Response.json({
    origin, live, review, profile: { name: 'Decline' }, account: 'Allow once', productId: 'Disconnect tab'
  }))
  vi.stubGlobal('fetch', request)
  await import('../src/extension/popup')
  expect(request).not.toHaveBeenCalled()
  control('input').value = '32001.' + 'a'.repeat(32)
  await control('#check').onclick!()
  expect(request).toHaveBeenCalledOnce()
  return { control, language: documentElement.lang }
}

it('uses browser language for the preview and keeps page, profile and account values verbatim', async () => {
  const { control, language } = await popup('zh-Hant-HK')
  expect(language).toBe('zh-TW')
  expect(control('#check').textContent).toBe('檢查任務並預覽')
  expect(control('#limits').textContent).toContain('切勿分享憑證或私鑰')
  expect(control('#share').textContent).toContain('分享所選文字')
  expect(control('pre').textContent).toBe('Allow once')
  for (const value of ['Allow once', 'Decline', 'Disconnect tab', 'https://example.invalid']) {
    expect(control('#target').textContent).toContain(value)
  }
})

it('explains duration and per-action consent in Simplified Chinese before connecting', async () => {
  const { control, language } = await popup('zh-SG', true)
  expect(language).toBe('zh-CN')
  expect(control('#share').textContent).toContain('连接此标签页')
  expect(control('#limits').textContent).toContain('15 分钟')
  expect(control('#limits').textContent).toContain('需要你在此批准')
  expect(control('#allow').textContent).toBe('仅允许一次')
  expect(control('#deny').textContent).toBe('拒绝')
  expect(control('#stop').textContent).toContain('断开')
})

it('distinguishes the access review from a tab task that permits approved typing', async () => {
  const { control } = await popup('zh-CN', true, true)
  expect(control('#limits').textContent).toContain('文字输入已禁用')
  expect(control('#limits').textContent).toContain('每次点击都需要你在此批准')
})

it('uses English as the fallback and keeps toolbar translations in sync with the popup', async () => {
  const { control, language } = await popup('es')
  expect(language).toBe('en')
  expect(control('#heading').textContent).toBe('Planaria · Connect tab')
  expect(manifest.default_locale).toBe('en')
  for (const locale of ['en', 'zh_CN', 'zh_TW']) {
    const lang = resolveLanguage('system', [locale])
    const file = new URL('../src/extension/public/_locales/' + locale + '/messages.json', import.meta.url)
    const strings = JSON.parse(readFileSync(file, 'utf8'))
    for (const key of [manifest.name, manifest.description, manifest.action.default_title]) {
      expect(strings[key.slice(6, -2)].message).toContain('Planaria')
    }
    expect(strings.extensionName.message).toBe(translate(lang, extensionMessages, 'Planaria · Connect tab'))
  }
})

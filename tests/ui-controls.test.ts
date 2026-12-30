import { createElement as h } from 'react'
import { renderToStaticMarkup as render } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AppSettings } from '../src/renderer/src/AppSettings'
import { LanguageContext, SettingContext } from '../src/renderer/src/i18n'
import { Button, ButtonPair, Segment, onEnter } from '../src/renderer/src/ui'
import { WindowControls } from '../src/renderer/src/WindowControls'

describe('desktop controls', () => {
  it('distinguishes automatic selection from a pinned language with the same visible text', () => {
    const settings = (setting: 'system' | 'zh-TW') => render(h(LanguageContext.Provider, { value: 'zh-TW' },
      h(SettingContext.Provider, { value: setting }, h(AppSettings, { theme: 'system', close: vi.fn() }))))
    expect(settings('system')).toContain('<option value="system" selected="">跟隨系統 · 繁體中文')
    const pinned = settings('zh-TW')
    expect(pinned).toContain('<option value="zh-TW" selected="">繁體中文')
    expect(pinned).toContain('value="en">English')
    expect(pinned).toContain('value="zh-CN">简体中文')
    expect(pinned).toContain('aria-label="關閉設定"')
    expect(pinned).toContain('id="settings-language"')
    expect(pinned).not.toContain('id="language"')
    expect(pinned).toContain('aria-label="卡片" aria-valuetext="22%"')
    expect(pinned).toContain('aria-label="對話框" aria-valuetext="10%"')
  })

  it('shares the same pair container and standard sizes with approval dialogs', () => {
    const pair = render(h(ButtonPair, { children: [h(Button, { key: 'a', size: 'compact' }, 'Cancel'),
      h(Button, { key: 'b', size: 'large', variant: 'primary' }, 'Approve once')] }))
    expect(pair).toContain('class="button-pair"')
    expect(pair).toContain('data-size="compact"')
    expect(pair).toContain('data-size="large"')
  })

  it('only submits by explicit request and labels icon actions', () => {
    const button = render(h(Button, { variant: 'icon', title: 'Back' }))
    expect(button).toContain('type="button"')
    expect(button).toContain('aria-label="Back"')
    expect(render(h(Button, { type: 'submit', variant: 'primary' }))).toContain('type="submit"')
    expect(render(h(Segment, { selected: false }))).toContain('tabindex="-1"')
    expect(render(h(Segment, { selected: true }))).toContain('tabindex="0"')
  })

  it('does not send a draft during composition, on repeat or on Shift+Enter', () => {
    const run = vi.fn()
    const press = (overrides: object) => onEnter({
      key: 'Enter', keyCode: 13, shiftKey: false, repeat: false, preventDefault: vi.fn(),
      nativeEvent: { isComposing: false }, ...overrides
    }, run)
    for (const event of [{ key: 'Tab' }, { nativeEvent: { isComposing: true } }, { keyCode: 229 }, { repeat: true }, { shiftKey: true }])
      press(event)
    expect(run).not.toHaveBeenCalled()
    press({})
    expect(run).toHaveBeenCalledTimes(1)
  })

  it.each([true, false])('orders the actual controls, including keyboard focus, for Mac %s', mac => {
    vi.stubGlobal('window', { planaria: { mac } })
    try {
      const html = render(h(WindowControls, { children: 'Close', maximized: false, minimize: vi.fn(), resize: vi.fn() }))
      const min = html.indexOf('data-window="minimize"'), max = html.indexOf('data-window="maximize"')
      expect(min).toBeGreaterThan(0)
      expect(min).toBeLessThan(max)
      expect(html.indexOf('Close')).toBeGreaterThan(0)
      expect(mac ? html.indexOf('Close') < min : html.indexOf('Close') > max).toBe(true)
    } finally { vi.unstubAllGlobals() }
  })
})

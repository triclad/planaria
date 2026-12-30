import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { defaultGa4Config, ga4Templates, type Ga4Report } from '../src/main/domain/ga4'
import type { Language } from '../src/main/domain/language'
import { toolError, toolsMessages } from '../src/main/domain/locales/tools'
import { providers, type ResourcesView } from '../src/main/domain/resources'
import { ResourceCenter } from '../src/main/integrations/resources'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { Ga4Form, Ga4Results } from '../src/renderer/src/Ga4Reports'
import { LanguageContext } from '../src/renderer/src/i18n'
import { ResourceEditor, ResourceList } from '../src/renderer/src/Resources'
import { Setup } from '../src/renderer/src/Setup'

const render = (language: Language, child: ReactElement) =>
  renderToStaticMarkup(createElement(LanguageContext.Provider, { value: language }, child))
const agents = { claude: false, codex: true, gemini: false, opencode: false }
const profile = { id: 'sample', name: 'Resources', email: 'person@example.invalid', directory: 'Profile 9' }
const google = { account: 'reader@example.invalid' }
const view: ResourcesView = {
  stale: [], servers: [], bindings: [{ id: 'ga4', target: '12345', via: 'native', google }]
}

it('preserves placeholders and includes every resource group, label, auth hint and GA4 template', () => {
  const slots = (text: string) => text.match(/\{\w+\}/g)?.sort() ?? []
  for (const [key, pair] of Object.entries(toolsMessages)) {
    for (const translated of pair) {
      expect(translated.trim().length, key).toBeGreaterThan(0)
      expect(slots(translated), key).toEqual(slots(key))
    }
  }
  for (const service of Object.values(providers)) {
    expect(toolsMessages[service.label]).toBeDefined()
    expect(toolsMessages[service.group]).toBeDefined()
    expect(toolsMessages[service.auth]).toBeDefined()
    const validation = 'Enter a public ' + service.label.toLowerCase() + ' for ' + service.name + '. Never enter credentials.'
    expect(toolError('zh-TW', validation)).toContain('請勿輸入憑證')
  }
  for (const template of Object.values(ga4Templates)) expect(toolsMessages[template.title]).toBeDefined()
})

it('finds translated resource groups and keeps saved identifiers and manifest values intact', () => {
  const list = (query: string) => render('zh-TW', createElement(ResourceList, { view, query, search: vi.fn(), choose: vi.fn(), setup: vi.fn() }))
  expect(list('分析與歸因')).toContain('Google Analytics 4')
  expect(list('分析與歸因')).not.toContain('GitHub')
  expect(list('analytics')).toContain('AppsFlyer')
  expect(list('12345')).toContain('aria-label="搜尋資源"')
  const editor = render('zh-CN', createElement(ResourceEditor, {
    view, id: 'ga4', profile, agents, scope: { product: 'paper' }, manifest: {
      name: 'Example', slug: 'paper', property: 'properties/54321', events: []
    },
    navigate: vi.fn(), activate: vi.fn(), update: vi.fn(), back: vi.fn()
  }))
  expect(editor).toContain('launch.yaml 中的 54321 与资源中绑定的 12345 不一致')
  expect(editor).toContain('aria-label="连接方式"')
  expect(editor).toContain('保存绑定')
  for (const text of ['Profile 9', google.account, profile.email, 'gcloud auth login', '--client-id-file=CLIENT_FILE',
    'https://www.googleapis.com/auth/analytics.readonly', 'value="native"']) expect(editor).toContain(text)
})

it('translates metric headings, time and data caveats while preserving external labels and numeric values', () => {
  const form = render('zh-TW', createElement(Ga4Form, {
    config: defaultGa4Config, binding: { ...google, propertyId: '12345' }, change: vi.fn(), run: vi.fn(), resources: vi.fn(), save: vi.fn()
  }))
  expect(form).toContain('aria-label="報表範本"')
  expect(form).toContain('value="overview" selected="">每日總覽')
  expect(form).toContain('最近 28 個完整日曆日')
  expect(form).toContain('執行報表')
  const report: Ga4Report = {
    config: { template: 'events', days: 7 }, propertyId: '12345', at: 1, timeZone: 'Asia/Singapore',
    headers: ['eventName', 'eventCount', 'totalUsers', 'keyEvents'], rows: [['Resources', '53', '40', '2.5']],
    rowCount: 124, thresholded: true, sampled: true, otherRow: true
  }
  const result = render('zh-CN', createElement(Ga4Results, { report }))
  for (const value of ['已显示 1 行，共 124 行', '抽样数据', '(other)', '隐私', '用户总数', 'Resources', '2.5', 'Asia/Singapore']) {
    expect(result).toContain(value)
  }
  const daily = { ...report, config: defaultGa4Config, headers: ['date', 'activeUsers'], rows: [['20260101', '42']] }
  expect(render('zh-TW', createElement(Ga4Results, { report: daily }))).toContain('2026年01月01日')
})

it('localizes setup defaults and accessibility text without changing terminal values, profile names or commands', () => {
  const setup = createElement(Setup, { name: profile.name, agents, update: vi.fn(), prompt: vi.fn(), close: vi.fn(),
    tools: {
      shells: ['zsh', 'fish'], terminals: ['Built-in', 'Ghostty'], plugins: ['fzf'],
      prefs: { shell: 'zsh', terminal: 'Built-in', plugins: true, servers: [] }
    }
  })
  const chinese = render('zh-TW', setup)
  for (const part of ['設定檔設定 · Resources', 'MCP 伺服器', 'aria-label="設定說明"', '檢查此設定檔的 Shell 整合',
    'value="Built-in" selected="">內建', 'planaria-codex', 'planaria-claude', 'Ghostty', 'zsh']) expect(chinese).toContain(part)
  expect(render('en', setup)).toContain('Check this profile’s shell integration')
  expect(toolError('zh-CN', 'Google quota exceeded. Try again later.')).toContain('Google 配额')
  expect(toolError('zh-TW', 'Public GitHub request failed (429)')).toContain('（429）')
  expect(toolError('zh-CN', 'Resources')).toBe('Resources')
})

it('uses the active UI language for native approvals and preserves the exact authority being requested', async () => {
  const root = mkdtempSync(join(tmpdir(), 'planaria-language-'))
  const runtime = profileRuntime(root, profile, { PATH: '/bin' })
  runtime.prefs.servers = [{ name: 'data', url: 'https://reader.example.invalid/mcp' }]
  const approve = vi.fn(async (_title: string, _details: string) => false)
  let language: Language = 'zh-CN'
  const request = vi.fn()
  const center = new ResourceCenter(runtime, {
    product: id => ({ id, name: id, addedAt: '1', repoPath: '/work/example' }),
    approve, language: () => language, open: vi.fn(), review: vi.fn(), busy: () => false, changed: vi.fn()
  }, request)
  center.save('paper', view.bindings[0])
  await expect(center.runReport('paper', defaultGa4Config, { propertyId: '12345', ...google })).rejects.toThrow('cancelled')
  const [title, details] = approve.mock.calls[0]
  expect(title).toBe('读取 GA4 · Resources')
  for (const text of ['媒体资源 · 12345', '每日概览', '28 个完整自然日', google.account, '活跃用户数 (activeUsers)', 'API 配额']) {
    expect(details).toContain(text)
  }
  expect(request).not.toHaveBeenCalled()
  language = 'zh-TW'
  await center.unlink('paper', 'ga4')
  expect(approve.mock.calls[1][0]).toContain('解除 Google Analytics 4 綁定')
  expect(approve.mock.calls[1][1]).toContain('雲端資源和存取權維持不變')
  center.save('paper', { id: 'gcp', target: 'paper-project', via: 'mcp', server: 'data' })
  await center.review({ product: 'paper', cwd: '/work/example', workspace: 'w' }, 'gcp', 'codex')
  expect(approve.mock.calls[2][1]).toContain('唯讀權限')
  expect(approve.mock.calls[2][1]).toContain('reader.example.invalid')
})

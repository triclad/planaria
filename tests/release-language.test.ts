import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { defaultChoices, presets, type CloudChoices } from '../src/main/domain/cloud'
import { translate, type Language, type Parameters } from '../src/main/domain/language'
import { cloudDetail, cloudMessage, releaseMessages } from '../src/main/domain/locales/release'
import { criteria, plugins, type ReleaseView } from '../src/main/domain/release'
import { cloudPlan } from '../src/main/release/cloud-plan'
import { CloudOptions } from '../src/renderer/src/CloudOptions'
import { CloudPlan } from '../src/renderer/src/CloudPlan'
import { LanguageContext } from '../src/renderer/src/i18n'

const text = (language: Language) => (key: string, params?: Parameters) => translate(language, releaseMessages, key, params)
const render = (language: Language, child: ReactElement) =>
  renderToStaticMarkup(createElement(LanguageContext.Provider, { value: language }, child))
const view: ReleaseView = {
  organization: {}, activity: [], servers: [], planned: false, previewed: false, terraform: 'ready' as const, cli: '/tools/launch',
  manifest: {
    name: 'Repository', slug: 'sample', repo: 'sample/preview', project: 'review', parent: 'folders/425',
    createProject: true, agent: 'owner@sample.iam.gserviceaccount.com', ops: 'sample-ops',
    property: 'properties/425', events: ['preview', 'create'], ios: 'org.example.ios', android: 'org.example.android'
  },
  targets: { vercel: 'example/test', cloudflare: 'f'.repeat(32) }
}
const choices: CloudChoices = {
  source: 'github-create', google: 'provision', hosting: 'vercel', analytics: true,
  mobile: 'both', ci: true, push: true, deploy: true
}

it('preserves interpolation keys and covers release actions and checks in both translations', () => {
  const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
  for (const [key, translations] of Object.entries(releaseMessages)) {
    for (const value of translations) expect(placeholders(value), key).toEqual(placeholders(key))
  }
  for (const name of [...criteria, ...Object.values(plugins).flatMap(p => [...p.commands])]) {
    expect(releaseMessages[name], name).toHaveLength(2)
  }
})

it('renders translated release navigation without translating product, profile or worktree names', async () => {
  vi.stubGlobal('window', { planaria: { release: {} } })
  try {
    const { Release } = await import('../src/renderer/src/Release')
    const page = createElement(Release, {
      initial: 'Readiness', product: { id: 'sample', name: 'Activity', addedAt: '1', repoPath: '/sample' },
      profile: { id: 'profile', name: 'Resources' }, close: vi.fn(), activate: vi.fn(),
      agents: { claude: false, codex: true, opencode: false, gemini: false },
      workspaces: [{ id: 'workspace', productId: 'sample', name: 'Release', branch: 'preview', path: '/workspace',
        baseRef: 'main', createdAt: '1' }]
    })
    for (const language of ['en', 'zh-CN', 'zh-TW'] as const) {
      const html = render(language, page)
      const t = text(language)
      expect(html).toContain('<strong>Activity</strong>')
      expect(html).toContain('>Resources</span>')
      expect(html).toContain('>Release · preview</option>')
      expect(html).toContain('<h1>' + t('Readiness') + '</h1>')
      expect(html).toContain('aria-label="' + t('Close release') + '"')
      expect(html).toContain('>' + t('Delivery') + '</button>')
      // Cloud pages belong to the resources of a product, not to its versions.
      expect(html).not.toContain('>' + t('Cloud setup') + '</button>')
      expect(html).toContain('>' + t('Activity') + '</button>')
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each(['zh-CN', 'zh-TW'] as const)('renders %s labels while preserving option IDs, status and account data', language => {
  const zh = language === 'zh-CN'
  const options = render(language, createElement(CloudOptions, { value: choices, change: vi.fn(), busy: false, save: vi.fn() }))
  expect(options).toContain(zh ? '审核计划' : '審核計畫')
  expect(options).toContain(zh ? '可能产生费用' : '可能產生費用')
  expect(options).toContain('value="github-create"')
  expect(options).toContain('value="provision"')
  expect(options).not.toContain('Review plan')
  const plan = render(language, createElement(CloudPlan, {
    view: { ...cloudPlan(choices, view, true), phase: 'draft', message: 'Review targets and permissions. No actions have run.', cursor: 0 },
    agents: { claude: true, codex: true, gemini: false, opencode: false }, email: 'owner@example.invalid',
    waiting: false, busy: false, edit: vi.fn(), send: vi.fn(), showSession: vi.fn(), readiness: vi.fn(), organization: vi.fn()
  }))
  for (const id of ['owner@example.invalid', 'sample/preview', 'example/test', 'review', 'folders/425', 'properties/425',
    'org.example.ios', 'org.example.android', 'data-phase="draft"', 'ios-testflight.yml']) expect(plan).toContain(id)
  expect(plan).toContain(zh ? '开始配置' : '開始設定')
  expect(plan).toContain(zh ? 'aria-label="配置进度"' : 'aria-label="設定進度"')
  expect(plan).not.toContain('Review targets')
})

it('localizes compiled plans, including compound blockers, with no changes to originals or identifiers', () => {
  const empty = { ...view, cli: undefined, terraform: undefined, manifest: undefined }
  const plans = [
    cloudPlan(choices, view, true),
    cloudPlan(choices, empty, false),
    cloudPlan({ ...choices, source: 'gitlab' }, empty, false),
    cloudPlan(choices, { ...view, manifest: { ...view.manifest!, createProject: false } }, true),
    cloudPlan(choices, { ...view, manifest: { ...view.manifest!, parent: undefined } }, true),
    ...presets.map(p => cloudPlan(p.choices, view, true))
  ]
  for (const step of plans.flatMap(p => p.steps)) {
    expect(cloudDetail(text('en'), step)).toBe(step.detail)
    if (step.blocker) expect(cloudMessage(text('en'), step.blocker)).toBe(step.blocker)
    for (const t of [text('zh-CN'), text('zh-TW')]) {
      expect(t(step.title), step.title).not.toBe(step.title)
      expect(cloudDetail(t, step), step.detail).not.toBe(step.detail)
      if (step.blocker) expect(cloudMessage(t, step.blocker)).not.toMatch(/\b(?:Set|Choose|Declare|Open|Install|Add|Bind) /)
    }
  }
  const blocked = cloudPlan({ ...defaultChoices, source: 'github' }, {
    ...view, targets: { github: 'sample/Review' }
  }, false).steps[1]
  const conflict = cloudMessage(text('zh-CN'), blocked.blocker!)
  expect(conflict).toContain('Chrome')
  expect(conflict).toContain('sample/preview')
  expect(conflict).toContain('sample/Review')
  expect(conflict).toContain('不一致')
  expect(cloudMessage(text('zh-TW'), 'Check push CI · failed. Check Activity before retrying.')).toContain('失敗')
  expect(cloudMessage(text('zh-TW'), 'Invalid launch.yaml field · google.agent')).toContain('欄位無效 · google.agent')
})

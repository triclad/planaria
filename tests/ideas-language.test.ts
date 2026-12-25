import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { templates } from '../src/main/domain/bootstrap'
import { blankIdea, ideaReport, ideaStarter, questions, type Idea } from '../src/main/domain/ideas'
import { translate, type Language } from '../src/main/domain/language'
import { ideasMessages } from '../src/main/domain/locales/ideas'
import { Discover, DiscoveryResults, hypotheses, ideaFromSignal, starterHypotheses } from '../src/renderer/src/Discover'
import { IdeaSummary, IdeaLibrary } from '../src/renderer/src/Ideas'
import { NewProduct } from '../src/renderer/src/NewProduct'
import { LanguageContext } from '../src/renderer/src/i18n'

const profile = { id: 'sample', name: 'New product', directory: 'Profile 7' }
const at = '2026-01-02T23:58:00Z'
const signal = { source: 'github', url: 'https://example.invalid/demo', title: 'Explore', comments: 3, at } as const
const idea: Idea = {
  id: 'sample', revision: 1, updatedAt: Date.parse(at),
  draft: {
    ...blankIdea, title: 'New product', audience: 'Target users', solution: 'Keep {name} and $&',
    validation: 'Build', evidence: '<img src=x>', business: 'Private notes'
  },
  study: { agent: 'codex', at: Date.parse(at), stale: true, session: 'sample', running: false, evidence: false }
}

function render(lang: Language, child: ReactElement) {
  return renderToStaticMarkup(createElement(LanguageContext.Provider, { value: lang }, child))
}

describe('Product idea languages', () => {
  it('keeps placeholders intact and includes every example and template in both Chinese catalogs', () => {
    const placeholders = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? []
    for (const [key, labels] of Object.entries(ideasMessages)) {
      for (const text of labels) {
        expect(text.trim(), key).not.toBe('')
        expect(placeholders(text), key).toEqual(placeholders(key))
      }
    }
    for (const { title, description, example } of templates) {
      for (const label of [title, description, example]) {
        expect(translate('zh-CN', ideasMessages, label)).toMatch(/\p{Script=Han}/u)
        expect(translate('zh-TW', ideasMessages, label)).toMatch(/\p{Script=Han}/u)
      }
    }
  })

  it('localizes starter hypotheses before capture and keeps stable template and decision identifiers', () => {
    expect(starterHypotheses('en')).toEqual(hypotheses)
    for (const lang of ['zh-CN', 'zh-TW'] as const) {
      for (const [i, { seed, topic }] of starterHypotheses(lang).entries()) {
        expect(seed.template).toBe(hypotheses[i].seed.template)
        expect(seed.decision).toBe('explore')
        for (const value of [topic, seed.title, seed.audience, seed.solution, seed.problem, seed.business, seed.alternatives, seed.validation]) {
          expect(value).toMatch(/\p{Script=Han}/u)
        }
      }
    }
  })

  it('shows translated search controls and dates while keeping the source and the user’s topic intact', () => {
    const props = { profile, capture: vi.fn() }
    const html = render('zh-CN', createElement(Discover, props))
    expect(html).toContain('aria-label="调研来源"')
    expect(html).toContain('核对发布目标')
    const results = render('zh-TW', createElement(DiscoveryResults, { ...props, source: 'github', query: 'Build', results: [signal] }))
    expect(results).toContain('2026年1月2日')
    expect(results).toContain('3 則留言')
    expect(results).toContain('開啟來源')
    expect(results).toContain('>Explore<')
    const draft = ideaFromSignal('Build', signal, 'zh-TW')
    expect(draft.title).toBe('Build')
    expect(draft.evidence).toContain('\nExplore\n' + signal.url)
    expect(draft.validation).toContain('本週')
    expect(props.capture).not.toHaveBeenCalled()
  })

  it('translates library decisions and report headings without changing user content', () => {
    const library = render('zh-TW', createElement(IdeaLibrary, { ideas: [idea], open: vi.fn() }))
    expect(library).toContain('依決策篩選')
    expect(library).toContain('驗證需求')
    expect(library).toContain('>New product<')
    const summary = render('zh-CN', createElement(IdeaSummary, { idea }))
    expect(summary).toContain('目标用户')
    expect(summary).toContain('>Target users<')
    expect(questions(blankIdea, 'zh-TW').every(q => /\p{Script=Han}/u.test(q))).toBe(true)
    const report = ideaReport(idea, 'Research report', 'zh-TW')
    expect(report).toContain('# New product\n')
    expect(report).toContain('研究摘要 · 2026年1月2日')
    expect(report).toContain('    <img src=x>')
    expect(report).toContain('    Research report')
    expect(report).toContain('代理程式研究 · codex')
    expect(ideaReport(idea)).toContain('Research brief · 2026-01-02')
  })

  it('localizes new product prompts and examples while omitting external evidence and preserving names', () => {
    const props = { profile, agents: { codex: true, claude: false, gemini: false, opencode: false }, close: vi.fn(), created: vi.fn() }
    const starter = ideaStarter(idea.draft, 'zh-CN')
    expect(starter.name).toBe('New product')
    expect(starter.prompt).toContain('原型仅在本地运行')
    expect(starter.prompt).toContain('Keep {name} and $&')
    expect(starter.prompt).not.toContain('Private notes')
    expect(starter.prompt).not.toContain('img src')
    const html = render('zh-TW', createElement(NewProduct, { ...props, idea }))
    expect(html).toContain('aria-label="新增產品"')
    expect(html).toContain('value="New product"')
    expect(html).toContain('value="webapp"')
    expect(html).toContain('只建立範本')
    const blank = render('zh-CN', createElement(NewProduct, props))
    expect(blank).toContain('为周末绘画课')
    expect(blank).toContain('value="landing-page"')
    expect(blank).toContain('创建并启动 Codex')
  })
})

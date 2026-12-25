import type { TemplateId } from './bootstrap'
import { translate, type Language } from './language'
import { ideasMessages } from './locales/ideas'
import type { BrowserAgent } from './model'

export type SignalSource = 'github' | 'hn'
const issueUrl = /^https:\/\/github\.com\/[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\/(?!\.{1,2}\/)[a-zA-Z0-9_.-]{1,100}\/issues\/[1-9]\d{0,15}$/
export function discussionSource(url: string): SignalSource | undefined {
  if (issueUrl.test(url)) return 'github'
  if (/^https:\/\/news\.ycombinator\.com\/item\?id=[1-9]\d{0,15}$/.test(url)) return 'hn'
}
export interface Signal {
  title: string
  url: string
  source: SignalSource
  at: string
  comments: number
}
export const decisions = {
  explore: 'Explore', test: 'Test demand', build: 'Build', park: 'Parked'
} as const
export interface IdeaDraft {
  title: string
  audience: string
  problem: string
  solution: string
  alternatives: string
  validation: string
  evidence: string
  business?: string
  template: TemplateId
  decision: keyof typeof decisions
}
export interface IdeaRef { id: string; revision: number }
export interface Idea extends IdeaRef {
  draft: IdeaDraft
  updatedAt: number
  study?: { agent: BrowserAgent; at: number; session: string; running: boolean; stale: boolean; evidence: boolean }
  product?: { id: string; name: string; addedAt: string }
}
export const blankIdea: IdeaDraft = {
  title: '', audience: '', problem: '', solution: '', alternatives: '', validation: '',
  evidence: '', business: '', template: 'webapp', decision: 'explore'
}

export function ideaRef({ id, revision }: IdeaRef): IdeaRef { return { id, revision } }

export function questions(d: IdeaDraft, lang: Language = 'en') {
  const gaps: string[] = []
  if (!d.audience) gaps.push('Choose one reachable group and identify who decides to pay.')
  if (!d.problem) gaps.push('Describe the last time this problem occurred. What did it cost in time or money?')
  if (!d.evidence) gaps.push('Record a dated example or interview. Look for a second, independent source and a counterexample.')
  if (!d.alternatives) gaps.push('Compare the current workaround and one paid alternative. What would make a user switch?')
  if (!d.solution) gaps.push('Choose the smallest workflow you can demonstrate without building the whole product.')
  if (!d.business) gaps.push('Pick a channel, a price hypothesis and a signal of willingness to pay.')
  if (!d.validation) gaps.push('Set a deadline and a measurable condition to proceed or stop.')
  return gaps.map(key => translate(lang, ideasMessages, key))
}

// Source and export dates use one UTC calendar day regardless of the viewing time zone.
export function ideaDate(value: string | number, lang: Language) {
  const date = new Date(value)
  return lang === 'en' ? date.toISOString().slice(0, 10) : date.toLocaleDateString(lang, { dateStyle: 'long', timeZone: 'UTC' })
}

export function ideaReport(idea: Idea, research?: string, lang: Language = 'en') {
  const t = (key: string) => translate(lang, ideasMessages, key)
  const d = idea.draft
  const gaps = questions(d, lang)
  const sections = [
    ['Target users', d.audience], ['Problem & frequency', d.problem],
    ['Observed signals & sources', d.evidence], ['Alternatives & switching costs', d.alternatives],
    ['Proposed first version', d.solution], ['Distribution & pricing hypothesis', d.business],
    ['Validation experiment & success criteria', d.validation]
  ] as const
  return [
    '# ' + d.title.replace(/([\\<>\[\]])/g, '\\$1'), t('Research brief') + ' · ' + ideaDate(idea.updatedAt, lang),
    t('Owner decision') + ' · ' + t(decisions[d.decision]) + (idea.product ? ' · ' + t('Created') + ' ' + idea.product.name : ''),
    t('These notes describe hypotheses. Check each source and counterexample before committing development time.'),
    ...sections.map(([label, body]) => '## ' + t(label) + '\n\n' + (body ? inertText(body) : t('Open question'))),
    '## ' + t('Next checks') + '\n\n' + (gaps.length ? gaps.map(q => '- ' + q).join('\n') :
      t('Run the experiment. Record the denominator, result and strongest reason to stop. Revisit the decision.')),
    ...(research && idea.study ? [
      '## ' + t('Agent research') + ' · ' + idea.study.agent + ' · ' + ideaDate(idea.study.at, lang),
      t('Unverified external material.') + (idea.study.stale ? ' ' + t('The idea has changed since this research started.') : ''), inertText(research)
    ] : [])
  ].join('\n\n') + '\n'
}

// Keep untrusted Markdown from loading external images or rendering active HTML.
function inertText(text: string) {
  return text.replace(/\r\n?/g, '\n').replace(/^/gm, '    ')
}

// Send only the owner's development requirements. Keep external quotations, URLs,
// private commercial notes and model-generated research out of a new codebase.
export function ideaStarter(d: IdeaDraft, lang: Language = 'en') {
  const t = (key: string, params?: Record<string, string>) => translate(lang, ideasMessages, key, params)
  const name = d.title.replace(/[^\p{L}\p{N} _.'()+&-]+/gu, ' ').trim().replace(/^TODO\(/, '')
    .replace(/^[-\s]+/, '').slice(0, 100).replace(/[\uD800-\uDBFF]$/, '').trim() || t('New product')
  const prompt = [
    t('Build a small first version of {name}.', { name }),
    d.audience && t('For: {audience}', { audience: d.audience }),
    d.problem && t('Problem: {problem}', { problem: d.problem }),
    d.solution && t('Core workflow: {solution}', { solution: d.solution }),
    d.validation && t('The owner will test it with people like this. Do not run that test; build what it needs: {validation}', { validation: d.validation }),
    t('Keep the prototype local. Use fictional data and cover the core workflow with tests. Do not contact users, collect live data or deploy.')
  ].filter(Boolean).join('\n\n')
  return { name, prompt, template: d.template }
}

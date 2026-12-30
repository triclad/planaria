import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { defaultChoices, presets } from '../src/main/domain/cloud'
import type { CloudView } from '../src/main/domain/cloud-run'
import { CloudOptions, changeSource } from '../src/renderer/src/CloudOptions'
import { CloudPlan } from '../src/renderer/src/CloudPlan'

const agents = { codex: true, claude: false, opencode: false, gemini: false }
const offline = { id: 'offline', action: 'offline', title: 'Check offline', detail: 'Local' } as const
const tab = { id: 'example', action: 'tab', title: 'Verify account', detail: 'Review', url: 'https://example.invalid/' } as const
const saved: CloudView = { phase: 'draft', cursor: 0, steps: [offline], choices: defaultChoices, message: 'Ready' }
const render = (data: Partial<CloudView>, email?: string) => renderToStaticMarkup(createElement(CloudPlan, {
  view: { ...saved, ...data }, email, agents, busy: false, waiting: false, edit: vi.fn(),
  send: vi.fn(), showSession: vi.fn(), readiness: vi.fn(), organization: vi.fn(), reveal: vi.fn()
}))

describe('cloud setup controls', () => {
  it('renders editable local presets with review as the only forward action', () => {
    const markup = renderToStaticMarkup(createElement(CloudOptions, {
      value: defaultChoices, change: vi.fn(), save: vi.fn(), busy: false
    }))
    for (const preset of presets) expect(markup).toContain(preset.title)
    expect(markup).toContain('Review plan')
    expect(markup).not.toContain('Start setup')
    expect(markup).not.toContain('checked=""')
  })

  it('clears incompatible and high-impact choices when switching away from GitHub', () => {
    const active = { ...defaultChoices, source: 'github', hosting: 'vercel', ci: true, push: true, deploy: true } as const
    expect(changeSource(active, 'none')).toEqual(defaultChoices)
    const gitlab = changeSource(active, 'gitlab')
    expect(gitlab).toEqual({ ...defaultChoices, source: 'gitlab', hosting: 'vercel' })
    expect(changeSource(gitlab, 'github').deploy).toBe(false)
  })

  it('requires a site identity only for browser steps and blocks execution with missing configuration', () => {
    expect(render({})).not.toContain('Expected site email')
    expect(render({})).toMatch(/<button type="button" class="primary">Start setup/)
    expect(render({ steps: [offline, tab] })).toMatch(/disabled="">Start setup/)
    const email = 'user@example.invalid'
    expect(render({ steps: [offline, tab] }, email)).toContain(email)
    const blocked = render({ steps: [offline, { ...tab, blocker: 'Set project' }] }, email)
    expect(blocked).toContain('Set project')
    expect(blocked).toContain('Review again')
    expect(blocked).toContain('Show launch.yaml')
    expect(blocked).toMatch(/disabled="">Start setup/)
  })

  it('offers local AI preparation only for blocked drafts with no active authorization', () => {
    const steps = [offline, { ...tab, blocker: 'Set project' }]
    const draft = render({ steps })
    expect(draft).toContain('Prepare with AI')
    expect(draft).toContain('Preparation agent')
    expect(draft).toContain('Codex')
    expect(draft).toContain('Claude Code · unavailable')
    expect(draft).toContain('only the local launch.yaml')
    expect(draft).toContain('may charge credits')
    expect(draft).not.toContain('Expected site email')
    expect(render({})).not.toContain('Prepare with AI')
    expect(render({ steps, authorized: true })).not.toContain('Preparation agent')
    const active = render({ steps, phase: 'terminal', preparing: true, session: 'test' })
    expect(active).toContain('View session')
    expect(active).toContain('After the agent exits')
    expect(active).not.toContain('Prepare with AI')
    expect(active).not.toContain('Start setup')
  })

  it('waits for active tab authorization, hides the code on connection and separates review from retry', () => {
    const pairing = { origin: 'https://example.invalid', code: 'temporary', account: 'user@example.invalid', live: true, productId: 'demo' }
    const data = { steps: [offline, tab], cursor: 1, phase: 'pairing', pairing } as const
    const pending = render({ ...data, steps: [...data.steps] })
    expect(pending).toContain('temporary')
    expect(pending).toMatch(/disabled="">Start agent on this tab/)
    const ready = render({ ...data, steps: [...data.steps], ready: true })
    expect(ready).not.toContain('temporary')
    expect(ready).toContain('Start agent on this tab')
    expect(ready).toContain('Stop setup')
    expect(render({ phase: 'terminal', session: 'test' })).toContain('View session')
    expect(render({ phase: 'review' })).toContain('Confirm &amp; continue')
    expect(render({ phase: 'review' })).toContain('Retry step')
    expect(render({ phase: 'paused' })).toContain('Continue')
    expect(render({ phase: 'complete', cursor: 1 })).toContain('View readiness')
  })

  it('keeps approved identities fixed across a pause and checks them again after stop', () => {
    const progress = { phase: 'paused', cursor: 1, steps: [tab, {
      id: 'checks', action: 'checks', title: 'Check push CI', detail: 'Verify matching runs'
    }] } satisfies Partial<CloudView>
    const locked = render({ ...progress, authorized: true })
    expect(locked).toContain('Stop setup')
    expect(locked).not.toContain('Expected site email')
    expect(locked).not.toContain('Expected GitHub login')
    const stopped = render({ ...progress, authorized: false })
    expect(stopped).toContain('Expected site email')
    expect(stopped).toContain('Expected GitHub login')
    expect(stopped).toMatch(/<button [^>]*disabled=""[^>]*>Check again/)
  })
})

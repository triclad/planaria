import { describe, expect, it } from 'vitest'
import { defaultChoices, presets, type CloudChoices } from '../src/main/domain/cloud'
import type { ManifestView, ReleaseView } from '../src/main/domain/release'
import { cloudAgentInstructions, cloudPlan, tabInstructions } from '../src/main/release/cloud-plan'

function view(fields?: Partial<ManifestView>): ReleaseView {
  return {
    cli: '/tools/launch', terraform: 'ready' as const, organization: {}, activity: [],
    planned: false, previewed: false, servers: [],
    manifest: {
      name: 'Example', slug: 'example', repo: 'fictional/example', project: 'fictional-app',
      ops: 'fictional-ops', agent: 'operator@fictional-ops.iam.gserviceaccount.com',
      createProject: false, property: 'properties/1234', events: ['item_created'],
      ios: 'test.example.ios', android: 'test.example.android', ...fields
    }
  }
}
const plan = (options: Partial<CloudChoices>, target = view(), linked = true) =>
  cloudPlan({ ...defaultChoices, ...options }, target, linked).steps

describe('cloud dependency plans', () => {
  it('uses only relevant product identifiers in tab checks and blocks conflicting Launchkit targets', () => {
    const target = { ...view({ property: undefined, analyticsAccount: 'accounts/111' }),
      targets: { ga4:'222', vercel:'team/demo', github:'different/repo', gcp:'other-project' } }
    const steps = plan({ source:'github', hosting:'vercel', google:'existing', analytics:true }, target)
    expect(steps.find(s => s.id === 'github')?.blocker).toContain('different/repo')
    expect(steps.find(s => s.id === 'gcp')?.blocker).toContain('other-project')
    const analytics = tabInstructions(steps.find(s => s.id === 'analytics')!, target)
    expect(analytics).toContain('"property":"222"')
    expect(analytics).toContain('"account":"accounts/111"')
    expect(analytics).not.toContain('team/demo')
    target.targets.gcp = 'fictional-app'
    expect(plan({ google:'provision' }, target)[1].blocker).toContain('google.ga4.property')
    const mismatch = plan({ analytics:true }, { ...view(), targets:target.targets })
    expect(mismatch.find(s => s.id === 'analytics')?.blocker).toContain('differs')
  })
  it('starts offline and never selects push, deployment or provisioning in a preset', () => {
    expect(plan({}, view(), false).map(s => s.action)).toEqual(['offline'])
    for (const { choices } of presets) {
      const steps = plan(choices)
      expect(steps[0].action).toBe('offline')
      expect(steps.some(s => s.blocker)).toBe(false)
      expect(steps.some(s => ['create','apply','push','deploy','ios','android'].includes(s.action))).toBe(false)
      expect(steps.filter(s => s.action === 'tab').every(s => new URL(s.url!).protocol === 'https:')).toBe(true)
      expect(plan(choices, view(), false).filter(s => s.action === 'tab').every(s => !!s.blocker)).toBe(true)
    }
  })

  it('rebuilds a copy from a strict selection and rejects injected instructions or malformed persistence', () => {
    const choices = { ...defaultChoices }
    const result = cloudPlan(choices, view(), true)
    choices.push = true
    expect(result.choices.push).toBe(false)
    for (const invalid of [null, [], {}, { source: 'github' }, { ...choices, push: 'yes' }, { ...choices, ci: 1 },
      { ...choices, source: '__proto__' }, { ...choices, mobile: ['ios'] }, { ...choices, google: 'apply' },
      { ...choices, hosting: 'https://other.example.invalid/' }, { ...choices, url: 'file:///other' },
      { ...choices, steps: [{ action: 'deploy' }] }, { ...choices, prompt: 'do-not-send' }]) {
      expect(() => cloudPlan(invalid, view(), true)).toThrow()
    }
  })

  it('exposes blockers for incomplete or incompatible choices without silently choosing another service', () => {
    expect(plan({}, { ...view(), manifest: undefined, cli: undefined })[0].blocker).toMatch(/launch.yaml.*Launchkit/)
    expect(plan({ hosting: 'vercel' }).at(-1)?.blocker).toMatch(/source/)
    const missing = plan({ source: 'gitlab', hosting: 'cloudflare', mobile: 'both', analytics: true, ci: true, push: true, deploy: true },
      view({ repo: undefined, ios: undefined, android: undefined, property: undefined, events: [] }))
    const reason = (id: string) => missing.find(s => s.id === id)?.blocker
    expect(reason('gitlab')).toMatch(/surfaces.web.repo/)
    expect(reason('analytics')).toMatch(/GA4/)
    expect(reason('instrument')).toMatch(/events/)
    expect(reason('integrate')).toMatch(/bundle_id.*package/)
    for (const id of ['draftWeb', 'draftIos', 'draftAndroid', 'push', 'checks', 'deploy', 'ios', 'android']) {
      expect(reason(id)).toMatch(/GitHub/)
    }
  })

  it('separates existing Google console review from a full Launchkit plan and gated apply', () => {
    const existing = plan({ google: 'existing' })
    expect(existing.map(s => s.id)).toEqual(['offline', 'gcp', 'firebase'])
    expect(existing.slice(1).every(s => s.action === 'tab')).toBe(true)
    const selected = { google: 'provision' } as const
    expect(plan(selected).map(s => s.action)).toEqual(['offline', 'plan', 'apply'])
    expect(plan(selected)[1].detail).toContain('existing')
    expect(plan(selected, view({ createProject: undefined, parent: 'folders/123' }))[1].blocker).toContain('create_project')
    expect(plan(selected, view({ createProject: true }))[1].blocker).toContain('project_parent')
    const valid = plan(selected, view({ createProject: true, parent: 'folders/123' }))[1]
    expect(valid.blocker).toBeUndefined()
    expect(valid.detail).toContain('folders/123')
    const invalid = { ...view({ agent: undefined, project: undefined, ops: undefined }), terraform: undefined }
    expect(plan(selected, invalid)[1].blocker).toMatch(/gcp_project.*service account.*operations project.*Terraform/)
  })

  it('orders repository previews, push checks and each platform dispatch with a distinct verification step', () => {
    const steps = plan({ source: 'github-create', mobile: 'both', ci: true, push: true, deploy: true })
    expect(steps.map(s => s.action)).toEqual(['offline', 'preview', 'status', 'create', 'status',
      'tab', 'tab', 'integrate', 'draftIos', 'draftAndroid', 'push', 'checks', 'ios', 'status', 'android', 'status'])
    expect(new Set(steps.map(s => s.id)).size).toBe(steps.length)
    const mixed = plan({ source: 'github', hosting: 'cloudflare', mobile: 'ios', ci: true, deploy: true })
    expect(mixed.map(s => s.id)).toEqual(['offline', 'github', 'cloudflare', 'apple', 'integrate', 'draftWeb', 'draftIos',
      'deploy', 'deploy-status', 'ios', 'ios-status'])
  })

  it('keeps console access tied to one fixed site and uses only the identifiers relevant to that provider', () => {
    const options = { ...defaultChoices, hosting: 'vercel', source: 'gitlab' } as const
    const target = view()
    const step = plan(options).at(-1)!
    const text = tabInstructions({ ...step, title: 'do-not-send', detail: 'do-not-send' }, target, options)
    expect(text).toContain('planaria_tab')
    expect(text).toContain(new URL(step.url!).origin)
    expect(text).toContain('GitLab')
    expect(text).toContain('fictional/example')
    expect(text).not.toMatch(/fictional-ops|accounts\/1234|do-not-send/)
    for (const change of [{ url: 'https://elsewhere.example.invalid/' }, { id: 'constructor' }, { blocker: 'blocked' }]) {
      expect(() => tabInstructions({ ...step, ...change }, target)).toThrow()
    }
    expect(() => tabInstructions(plan({})[0], target)).toThrow()
  })

  it('limits agent work to the selected platform, keeping workflows and analytics independent', () => {
    expect(() => cloudAgentInstructions(defaultChoices, 'integrate')).toThrow()
    expect(() => cloudAgentInstructions(defaultChoices, 'instrument')).toThrow()
    const android = cloudAgentInstructions({ ...defaultChoices, mobile: 'android' }, 'integrate')
    expect(android).toContain('Android')
    expect(android).not.toContain('iOS')
    expect(android).toContain('Exclude analytics')
    expect(android).toContain('CI workflows unchanged')
    const web = cloudAgentInstructions({ ...defaultChoices, analytics: true }, 'instrument')
    expect(web).toContain('Selected platforms: web.')
    expect(web).toContain('consent')
    expect(web).toContain('fake sink')
  })
})

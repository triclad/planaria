import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { resourceIds, type Binding, type ResourceId, type ResourcesView } from '../src/main/domain/resources'
import { bindingPayload, ResourceEditor, ResourceList, Resources } from '../src/renderer/src/Resources'

const profile = { id: 'sample', name: 'Sample team', directory: 'Profile 7', email: 'person@example.invalid' }
const shared = {
  scope: { product: 'fictional', workspace: 'sample-worktree' },
  profile, agents: { codex: true, claude: true, gemini: false, opencode: false },
  activate: vi.fn(), navigate: vi.fn()
}
const mcp: Binding = { id: 'aws', via: 'mcp', target: '000000000000', server: 'sample' }
const view: ResourcesView = {
  bindings: [mcp], stale: [], servers: [{ name: 'sample', host: 'reader.example.invalid' }]
}
const manifest = { name: 'Fictional', slug: 'fictional', events: [], property: 'properties/123456789', analyticsAccount: '987654321' }
function list(query = '', data = view) {
  return renderToStaticMarkup(createElement(ResourceList, { view: data, query, choose: vi.fn(), setup: vi.fn(), search: vi.fn() }))
}
function editor(id: ResourceId, props: Partial<ComponentProps<typeof ResourceEditor>> = {}) {
  return renderToStaticMarkup(createElement(ResourceEditor, { id, ...shared, view, back: vi.fn(), update: vi.fn(), ...props }))
}

describe('Resource bindings UI', () => {
  it('explains local scope before loading and starts without launching anything', () => {
    const html = renderToStaticMarkup(createElement(Resources, shared))
    expect(html).toContain('this product in Sample team across all worktrees')
    expect(html).toContain('does not verify access')
    expect(html).toContain('Loading resources')
    expect(shared.activate).not.toHaveBeenCalled()
    expect(shared.navigate).not.toHaveBeenCalled()
  })

  it('groups every known service and filters by shorthand, category and saved identifier', () => {
    const html = list()
    expect(html.match(/<h2>/g)).toHaveLength(6)
    for (const id of resourceIds) expect(html).toContain('data-resource="' + id + '"')
    expect(list(' gCp ')).toContain('Google Cloud')
    expect(list('analytics')).toContain('AppsFlyer')
    expect(list('analytics')).not.toContain('GitHub')
    expect(list('000000000000')).toContain('AWS')
    expect(list('unavailable')).toContain('No matches')
    expect(list('', { ...view, stale: ['aws'] })).toContain('Rebind')
  })

  it('offers the service console only with a linked Chrome profile', () => {
    const html = editor('vercel')
    expect(html).toContain('Chrome profile')
    expect(html).toContain('MCP server')
    expect(html).toContain('OAuth')
    expect(html).not.toContain('value="native"')
    expect(html).toContain(profile.directory)
    expect(html).toContain('Service console')
    expect(html).toContain('Opens the service home')
    expect(html).toContain('data-action="open-console">Open console')
    const unlinked = editor('vercel', { profile: { ...profile, directory: undefined } })
    expect(unlinked).toContain('data-action="open-console" disabled="">Open console')
    expect(unlinked).toContain('data-action="link-chrome"')
    for (const id of ['gcp','firebase','github'] as const) {
      const target = editor(id)
      expect(target).toContain('launch.yaml')
      expect(target).toContain(id === 'github' ? 'Repository' : 'Infrastructure')
    }
  })

  it('suggests the manifest property by opt-in, separately from the GA4 account', () => {
    const html = editor('ga4', { manifest })
    expect(html).toContain('value="native" selected="">GA4 Data API')
    expect(html).toContain('launch.yaml · 123456789')
    expect(html).toContain('Use from manifest')
    expect(html).not.toContain('value="123456789"')
    expect(html).not.toContain(manifest.analyticsAccount)
    expect(html).toContain('disabled="">Save binding')
    expect(html).toContain('GA4 reports')
    for (const text of ['gcloud auth login', 'replaces Application Default Credentials', 'desktop OAuth client',
      'openid', 'userinfo.email', 'cloud-platform', 'analytics.readonly']) expect(html).toContain(text)
  })

  it('shows the impersonated identity and catches a different manifest property', () => {
    const google = { account: profile.email, serviceAccount: 'reader@fictional.iam.gserviceaccount.com', quotaProject: 'fictional' }
    const binding: Binding = { id: 'ga4', via: 'native', target: '123456790', google }
    const html = editor('ga4', { manifest, view: { ...view, bindings: [binding] } })
    for (const field of Object.values(google)) expect(html).toContain(field)
    expect(html).toContain('123456789 in launch.yaml differs from 123456790')
    expect(html).toContain('Service Account Token Creator')
    expect(html).not.toContain('application-default login')
    expect(html).toContain('Saved · access unverified')
    expect(html).toContain('Unlink…')
  })

  it('presents MCP host and permissions, requiring a new server selection if the endpoint changed', () => {
    const html = editor('aws')
    expect(html).toContain('sample · reader.example.invalid')
    expect(html).toContain('CLI permissions')
    expect(html).toContain('agent quota')
    expect(html).toContain('value="sample" selected=""')
    expect(html).toContain('>Review with agent…')
    expect(html).not.toContain('disabled="">Review with agent…')
    const stale = editor('aws', { view: { ...view, stale: ['aws'] } })
    expect(stale).toContain('changed or is missing')
    expect(stale).not.toContain('value="sample" selected=""')
    expect(stale).toContain('disabled="">Review with agent…')
    expect(stale).toContain('disabled="">Save binding')
    const unavailable = editor('aws', { agents: { ...shared.agents, claude: false, codex: false } })
    expect(unavailable).toContain('disabled="">Review with agent…')
  })

  it('omits hidden Google and MCP fields on method changes and trims public identifiers', () => {
    const base = { id: 'ga4', target: '123456789' } as const
    const draft = { ...base, target: ' 123456789 ', server: 'sample', google: { account: ' person@example.invalid ', quotaProject: ' ' } }
    expect(bindingPayload({ ...draft, via: 'browser' })).toEqual({ ...base, via: 'browser' })
    expect(bindingPayload({ ...draft, via: 'native' })).toEqual({ ...base, via: 'native', google: { account: profile.email } })
    expect(bindingPayload({ ...draft, via: 'mcp' })).toEqual({ ...base, via: 'mcp', server: 'sample' })
  })
})

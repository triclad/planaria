import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { inventoryLifetimeMs, type ConnectionView } from '../src/main/domain/accounts'
import { resourceIds } from '../src/main/domain/resources'
import type { Language } from '../src/main/domain/language'
import { Accounts, AccountEditor, accountInput, currentAccount } from '../src/renderer/src/Accounts'
import { AccountChoice, canAdopt } from '../src/renderer/src/Resources'
import { LanguageContext } from '../src/renderer/src/i18n'

const profile = { id: 'sample', name: 'Demo Studio', directory: 'Profile 7', email: 'reader@example.invalid' }
const actions = { change: vi.fn(), run: vi.fn(), setup: vi.fn() }
const verified: ConnectionView = {
  id: 'github', account: 'sample-member', via: 'native', status: 'verified', revision: 'v1',
  checkedAt: Date.UTC(2026, 2, 1), inventory: {
    resources: [{ label: '<b>Sample</b>', target: 'sample-team/example' }], truncated: true
  }
}
function editor(props: Partial<ComponentProps<typeof AccountEditor>> = {}, lang: Language = 'en') {
  return renderToStaticMarkup(createElement(LanguageContext.Provider, { value: lang },
    createElement(AccountEditor, { id: 'github', profile, servers: [], ...actions, ...props })))
}

describe('Profile accounts', () => {
  it('groups all providers and leaves account and network actions opt-in', () => {
    const html = renderToStaticMarkup(createElement(Accounts, { profile, close: vi.fn(), activate: vi.fn(), setup: vi.fn() }))
    expect(html.match(/<h2>/g)).toHaveLength(6)
    for (const id of resourceIds) expect(html).toContain('data-service="' + id + '"')
    expect(html).toContain(profile.name)
    expect(editor()).toContain('Sign in with Planaria')
    expect(editor({ profile: { ...profile, directory: undefined }, infrastructure: vi.fn() })).toMatch(/data-action="login">/)
    expect(editor()).toMatch(/data-action="discover" disabled=""/)
    expect(editor({ profile: { ...profile, directory: undefined } })).toMatch(/data-action="login" disabled=""/)
    expect(actions.run).not.toHaveBeenCalled()
  })

  it('distinguishes read verification, user data, partial results and expiry', () => {
    const now = verified.checkedAt! + inventoryLifetimeMs
    const html = editor({ saved: currentAccount(verified, now - 1) })
    expect(html).toContain('Write access stays unverified')
    expect(html).toContain('Refresh resources')
    expect(html).toContain('Partial list')
    expect(html).toContain('open Resources in a product')
    expect(html).toContain('&lt;b&gt;Sample&lt;/b&gt;')
    expect(html).toContain('sample-team/example')
    const expired = editor({ saved: currentAccount(verified, now) })
    // Only the list is old. The account stays connected, with the time of its last check.
    expect(expired).toMatch(/data-status="expired"[^>]*>Connected · Last checked /)
    expect(expired).not.toContain('sample-team/example')
    for (const status of ['failed', 'unverified'] as const) {
      expect(editor({ saved: { ...verified, status } })).not.toContain('accounts-inventory')
    }
  })

  it('lets an owner save the expected login and return to a web task without a linked Chrome profile', () => {
    const named = { name: 'Studio', id: 'studio' }
    expect(editor({ profile: named, returnWeb: true })).toContain('value="browser" selected=""')
    const panel = editor({ id: 'vercel', profile: named })
    // The console needs a sign-in, so it waits for a linked Chrome. Saving the expected account does not.
    expect(panel).toMatch(/data-action="open" disabled="">Open console/)
    expect(panel).toContain('data-account-browser="unlinked"')
    const linked = editor({ id: 'vercel', profile: { ...named, directory: 'Profile 7' } })
    expect(linked).toContain('data-action="open">Open console')
    expect(linked).toContain('Opens in the linked Chrome: Studio')
    const html = editor({ id: 'vercel', profile: named, returnWeb: true,
      draft: { value: { id: 'vercel', via: 'browser', account: 'paper-team' } } })
    expect(html).toContain('Only the public account name is saved')
    expect(html).toContain('Save and return to tab permissions')
    expect(html).not.toMatch(/data-action="save"[^>]*disabled/)
    expect(html).not.toMatch(/data-action="(open|login|discover)"/)
  })

  it('hides outdated discovery and blocks verification during an edit', () => {
    const draft = { value: { ...verified, account: 'changed' }, revision: verified.revision }
    const html = editor({ saved: verified, draft })
    expect(html).toContain('value="changed"')
    expect(html).toContain('Unsaved changes')
    expect(html).not.toContain('>Verified<')
    expect(html).not.toContain('sample-team/example')
    expect(html).toMatch(/data-action="discover" disabled=""/)
    expect(editor({ saved: verified, draft: { ...draft, revision: 'old' } })).toContain('Settings changed.')
    expect(editor({ draft: { value: { ...verified, account: 'has spaces' } } })).toMatch(/data-action="save"[^>]*disabled=""/)
  })

  it('requires a deliberate rebind after an MCP endpoint changes', () => {
    const saved: ConnectionView = { id: 'aws', account: 'sample', via: 'mcp', server: 'ops', status: 'stale', revision: 'v1' }
    const html = editor({ id: 'aws', saved, servers: [{ name: 'ops', host: 'ops.example.invalid' }] })
    expect(html).toContain('ops · ops.example.invalid')
    expect(html).not.toContain('value="ops" selected=""')
    expect(html).toContain('Check the host')
    expect(html).toMatch(/data-action="save"[^>]*disabled=""/)
    expect(html).not.toContain('data-action="discover"')
    expect(html).not.toContain('value="native"')
  })

  it('shows the expected Google principal and localized setup guidance without translating account names', () => {
    const cn = editor({ id: 'ga4' }, 'zh-CN')
    expect(cn).toContain(profile.email)
    expect(cn).toContain('analytics.readonly')
    expect(cn).toContain('验证并列出资源')
    expect(editor({ id: 'gcp' }, 'zh-TW')).toContain('儲存帳號')
    expect(editor({ id: 'vercel' })).toContain('Manual connection')
    expect(editor({ id: 'vercel' })).toContain('Open console')
  })

  it('sends only fields used by the selected connection method', () => {
    const value = { ...verified, id: 'ga4' as const, account: profile.email, serviceAccount: 'service@example.invalid', server: 'ops' }
    expect(accountInput(value)).toEqual({ id: 'ga4', via: 'native', account: profile.email, serviceAccount: value.serviceAccount })
    expect(accountInput({ ...value, via: 'mcp' })).toEqual({ id: 'ga4', via: 'mcp', account: profile.email, server: 'ops' })
    expect(accountInput({ ...value, via: 'browser' })).toEqual({ id: 'ga4', via: 'browser', account: profile.email })
  })
})

describe('Using a profile connection in a product', () => {
  const connection = { ...verified, checkedAt: Date.now() }
  const callbacks = { select: vi.fn(), refresh: vi.fn(), bind: vi.fn(), configure: vi.fn() }
  function choice(props: Partial<ComponentProps<typeof AccountChoice>> = {}) {
    return renderToStaticMarkup(createElement(AccountChoice, {
      connection, target: '', busy: false, blocked: false, ...callbacks, ...props
    }))
  }

  it('requires a deliberate target selection and shows both identities when replacing a binding', () => {
    const html = choice()
    expect(html).toContain('name="discoveredTarget"')
    expect(html).not.toContain('data-action="bind"')
    expect(html).toContain('Refresh resources')
    const replacing = choice({ target: 'sample-team/example', saved: {
      id: 'github', via: 'native', target: 'former/repo', identity: { account: 'former-account' }
    } })
    for (const value of ['former-account', 'former/repo', 'sample-member', 'sample-team/example', 'Replace product binding']) {
      expect(replacing).toContain(value)
    }
    expect(callbacks.bind).not.toHaveBeenCalled()
    expect(callbacks.refresh).not.toHaveBeenCalled()
  })

  it('rejects expired, invalid or edited selections', () => {
    const target = 'sample-team/example'
    expect(canAdopt(connection, target, connection.checkedAt)).toBe(true)
    expect(canAdopt(connection, target, connection.checkedAt + inventoryLifetimeMs)).toBe(false)
    expect(canAdopt(connection, 'other/unlisted', connection.checkedAt)).toBe(false)
    expect(choice({ target, blocked: true })).not.toContain('data-action="bind"')
    expect(choice({ connection: verified })).not.toContain(target)
  })

  it('permits a public manual target and blocks changed MCP endpoints', () => {
    const manual: ConnectionView = { id: 'aws', via: 'mcp', account: 'sample', server: 'ops', revision: 'r1', status: 'unverified' }
    const target = '000000000000'
    const html = choice({ connection: manual, target })
    expect(html).toContain('Manual connection')
    expect(html).toContain('Bind to product')
    expect(html).not.toContain('data-action="discover"')
    expect(choice({ connection: { ...manual, status: 'stale' }, target })).not.toContain('data-action="bind"')
  })

  it('keeps a website review identity out of product binding actions', () => {
    const row: ConnectionView = { id: 'vercel', via: 'browser', account: 'paper', revision: 'v2', status: 'unverified', reviewOnly: true }
    expect(canAdopt(row, 'sample-site', Date.now())).toBe(false)
    const html = choice({ connection: row, target: 'sample-site' })
    expect(html).toContain('web review only')
    expect(html).not.toContain('data-action="bind"')
  })
})

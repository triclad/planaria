import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ProductRow, ServiceView } from '../src/main/domain/infrastructure'
import type { Language } from '../src/main/domain/language'
import { LanguageContext } from '../src/renderer/src/i18n'
import { Infrastructure, ProductAccounts, ServiceCard } from '../src/renderer/src/Infrastructure'
import { TrialSummary } from '../src/renderer/src/AccountTrial'
import { ConnectionSteps, newChecklist } from '../src/renderer/src/ConnectionPlan'

const mail = 'mina@example.invalid'
const act = vi.fn()
const base: ServiceView = { id: 'gcp', state: 'ready', account: mail, accounts: [mail], target: { id: 'kite-prod', label: 'Kite' }, targets: [{ id: 'kite-prod', label: 'Kite' }, { id: 'kite-test', label: 'Kite test' }], checkedAt: Date.UTC(2026, 0, 2) }
const render = (node: Parameters<typeof renderToStaticMarkup>[0], lang: Language = 'en') => renderToStaticMarkup(createElement(LanguageContext.Provider, { value: lang }, node))
const card = (over: Partial<ServiceView>, lang?: Language) => render(createElement(ServiceCard, { row: { ...base, ...over }, google: mail, project: 'kite-prod', act }), lang)

describe('signup and acceptance', () => {
  it('offers signup only for the relevant provider, with a return path for the owner', () => {
    const waiting = (id: ServiceView['id'], registering?: true) => render(createElement(ServiceCard, {
      row: { id, state: 'signed-out', accounts: [], targets: [] }, checklist: true, act, register: act, registering
    }))
    expect(waiting('gcp')).toContain('Create a Google account')
    expect(waiting('github')).toContain('Create a GitHub account')
    expect(waiting('cloudflare')).toContain('Create a Cloudflare account')
    expect(waiting('firebase')).not.toContain('Create a Google account')
    expect(waiting('ga4')).not.toContain('Create a Google account')
    const signup = waiting('github', true)
    expect(signup).toContain('Reopen sign-up')
    expect(signup).toContain('Connect the new account')
    expect(signup).toContain('Keep passwords and codes on that website')
    expect(signup).not.toContain('type="password"')
  })
  it('identifies simulations and prevents recording until access has been read', () => {
    const display = (kind: 'sandbox' | 'assisted', row: ServiceView, recorded = false) => render(createElement(TrialSummary, {
      rows: [row], data: { kind, services: [row.id], version: '0.2.3', recorded },
      busy: false, open: act, check: act, submit: act, exit: act
    }))
    const before = display('sandbox', { ...base, state: 'unchecked' })
    expect(before).toContain('Local registration test')
    expect(before).not.toContain('trial-submit')
    const empty: ServiceView = { ...base, state: 'no-target', target: undefined, inventory: { resources: [], truncated: false } }
    expect(display('assisted', empty)).toContain('Connected · no visible resources')
    expect(display('assisted', empty)).toContain('trial-submit')
    expect(display('assisted', empty, true)).not.toContain('trial-submit')
    expect(display('assisted', empty, true)).toContain('Results saved')
    const blocked = render(createElement(ServiceCard, { row: { ...base, id: 'ga4', state: 'trouble', trouble: 'api-off' },
      google: mail, project: 'kite-test', act, checklist: true, trial: true }))
    expect(blocked).not.toContain('data-action="fix"')
    expect(blocked).toContain('This window cannot change cloud settings')
  })
})

describe('infrastructure page', () => {
  it('starts empty, explains the required Google step and offers a local route to Skills', () => {
    const data: ServiceView[] = [
      { id: 'gcp', state: 'trouble', trouble: 'tool', accounts: [], targets: [] },
      { id: 'ga4', state: 'trouble', trouble: 'needs-google', accounts: [], targets: [] }
    ]
    const steps = (plan = newChecklist, lang: Language = 'en') => render(createElement(ConnectionSteps,
      { name: 'Kite', plan, data, change: act, pause: act, skills: act, finish: act, busy: false, act }), lang)
    const empty = steps()
    expect(empty).toContain('Requires Google Cloud CLI')
    expect(empty).toContain('data-action="begin-plan" disabled=""')
    const plan = { ...newChecklist, selected: ['ga4' as const] }
    expect(steps(plan)).toContain('Selected · 2')
    expect(steps(plan)).toMatch(/type="checkbox" disabled="" checked=""/)
    expect(steps(plan, 'zh-CN')).toContain('逐项接入')
    expect(steps(plan, 'zh-TW')).toContain('逐項連線')
    const active = steps({ ...plan, page: 'gcp' })
    for (const label of ['Review Skills in workspace', 'Pause setup', 'Skip for now']) expect(active).toContain(label)
    expect(act).not.toHaveBeenCalled()
  })
  it('exposes the list without default, setup or extra scope controls during the checklist', () => {
    const review = (over: Partial<ServiceView>) => render(createElement(ServiceCard,
      { checklist: true, row: { ...base, ...over }, act }))
    const ready = review({ inventory: { resources: [{ target: 'kite-prod', label: 'Paper League' }], truncated: false } })
    expect(ready).toContain('Paper League')
    expect(ready).not.toMatch(/name="target-|data-action="clear-default"|data-action="guide"/)
    const empty = review({ state: 'no-target', targets: [], inventory: { resources: [], truncated: false } })
    expect(empty).toContain('This account was checked. No resources were visible.')
    expect(empty).not.toContain('data-page="gcpNew"')
    expect(review({ id: 'github', state: 'signed-out' })).not.toContain('Allow GitHub workflow changes')
    expect(review({ state: 'unchecked' })).toContain('Check saved account')
    expect(act).not.toHaveBeenCalled()
  })
  it('does not preselect a quota or extra workflow access, and never offers a second Firebase sign-in', () => {
    const renderNew = (id: ServiceView['id']) => render(createElement(ServiceCard, { row: { ...base, id,
      state: 'signed-out', target: undefined, account: undefined, targets: [] }, google: mail, projects: base.targets, act }))
    const analytics = renderNew('ga4')
    expect(analytics).toContain('name="quota-ga4"')
    expect(analytics).toContain('Choose a quota project')
    expect(analytics).toContain('data-action="signin" disabled=""')
    expect(analytics).not.toContain('name="target-ga4"')
    const firebase = renderNew('firebase')
    expect(firebase).toContain('Choose a quota project')
    expect(firebase).toContain('Connect Firebase')
    expect(firebase).not.toContain('data-action="signin-elsewhere"')
    expect(firebase).toContain('data-action="signin" disabled=""')
    expect(analytics).toMatch(/class="primary" data-action="prepare-reader"/)
    expect(firebase).not.toContain('prepare-reader')
    expect(renderNew('github')).toContain('name="workflows"')
    expect(renderNew('github')).not.toContain('checked=""')
    expect(renderNew('cloudflare')).toContain('Publishing requests Pages access separately')
  })
  it('shows a searchable inventory independently from defaults and distinguishes view-only IDs', () => {
    const resources = Array.from({ length: 6 }, (_, i) => ({ label: 'Kite ' + i, target: 'kite-test-' + i }))
    const html = card({ state: 'choose', target: undefined, inventory: {
      resources: [...resources, { label: 'Old', target: 'nest', readOnly: true }], truncated: false
    } })
    for (const label of ['Connected', 'View resources (7)', 'Filter resources', 'No default selected', 'View only', 'nest']) expect(html).toContain(label)
    expect(html).not.toContain('value="nest"')
  })
  it('shows who is signed in, that it was checked, and the default', () => {
    const html = card({})
    for (const text of ['Ready', mail, 'Checked at', 'Kite · kite-prod', 'data-action="another"']) expect(html).toContain(text)
    expect(html).not.toContain('data-action="signin"')
    expect(act).not.toHaveBeenCalled()
  })
  it('gives each state one plain next step', () => {
    expect(card({ state: 'signed-out', account: undefined, target: undefined })).toMatch(/class="primary" data-action="signin"/)
    expect(card({ state: 'expired' })).toContain('The sign-in has ended')
    const wrong = card({ state: 'wrong-account', seen: 'theo@example.invalid', accounts: [mail, 'theo@example.invalid'] })
    expect(wrong).toContain('theo@example.invalid is signed in, but this profile uses ' + mail)
    expect(wrong).toContain('data-action="switch-back"')
    expect(card({ state: 'wrong-account', seen: 'theo@example.invalid', accounts: ['theo@example.invalid'] })).toContain('Sign in as ' + mail)
    expect(card({ state: 'no-target', targets: [], target: undefined })).toContain('data-page="gcpNew"')
    const missing = card({ state: 'trouble', trouble: 'tool' })
    expect(missing).toContain('One free program is missing: Google Cloud CLI')
    expect(missing).toMatch(/class="primary" data-action="locate"/)
    expect(card({ id: 'ga4', state: 'trouble', trouble: 'api-off' })).toContain('Two free Analytics switches are still off in kite-prod')
    expect(card({ id: 'ga4', state: 'trouble', trouble: 'launchkit' })).toContain('<details open=""')
  })
  it('leads from a project without Firebase to its page, and from a new reading account to Analytics', () => {
    const off = card({ id: 'firebase', state: 'trouble', trouble: 'firebase-off', quotaProject: 'kite-prod' })
    expect(off).toContain('Firebase is not set up in kite-prod yet')
    expect(off).toMatch(/class="primary" data-action="fix"[^>]*>Add Firebase/)
    for (const id of ['firebaseTerms', 'firebaseHome']) expect(off).toContain('data-page="' + id + '"')
    const reader = 'planaria-reader@kite-prod.iam.gserviceaccount.com'
    const left = card({ id: 'ga4', state: 'no-target', targets: [], target: undefined, serviceAccount: reader })
    for (const text of ['One step is left', 'too new', reader, 'data-action="copy-reader"', 'data-page="ga4New"', 'data-action="check"']) expect(left).toContain(text)
    expect(left).not.toContain('This account sees no Analytics property')
  })
  it('tells a Mac owner which file to take and where to put it', () => {
    vi.stubGlobal('window', { planaria: { mac: true } })
    try {
      expect(card({ id: 'github', state: 'trouble', trouble: 'tool' })).toContain('macOS_universal.pkg')
      expect(card({ state: 'trouble', trouble: 'tool' })).toContain('into your home folder')
      expect(card({ state: 'expired' })).not.toContain('install.sh')
    } finally { vi.unstubAllGlobals() }
  })
  it('tells a Linux owner which commands to use', () => {
    vi.stubGlobal('window', { planaria: { linux: true } })
    try {
      expect(card({ id: 'github', state: 'trouble', trouble: 'tool' })).toContain('copy its commands into a terminal')
      const google = card({ state: 'trouble', trouble: 'tool' })
      expect(google).toContain('sudo snap install google-cloud-cli --classic')
      expect(google).not.toContain('macOS')
    } finally { vi.unstubAllGlobals() }
  })
  it('shows a code to type, or a place to paste one, and always a way out', () => {
    const code = card({ id: 'github', state: 'signed-out', signing: { elsewhere: false, code: 'AB12-CD34', page: 'https://github.com/login/device' } })
    for (const text of ['AB12-CD34', 'Copy code', 'https://github.com/login/device', 'Never use one that somebody sent you', 'data-action="cancel"']) expect(code).toContain(text)
    const paste = card({ signing: { elsewhere: true, wantsCode: true, page: 'https://accounts.google.com/o/oauth2/auth?x=1' } })
    expect(paste).toContain('name="code"')
    expect(card({ id: 'cloudflare', signing: { elsewhere: false, preparing: true } })).toContain('about a minute')
  })
  it('speaks both kinds of Chinese and escapes names from the services', () => {
    expect(card({ state: 'expired' }, 'zh-CN')).toContain('登录已失效')
    expect(card({ state: 'expired' }, 'zh-TW')).toContain('登入已失效')
    expect(card({ targets: [{ id: 'x', label: '<b>Kite</b>' }] })).toContain('&lt;b&gt;Kite&lt;/b&gt;')
  })
  it('tells for each product what it follows, and offers the profile’s accounts where something is missing', () => {
    const cell = (relation: 'profile' | 'own' | 'none', target?: string) => ({ relation, target })
    const products: ProductRow[] = [{ id: 'kite', name: 'Paper kite', open: 1, services: { gcp: cell('profile', 'kite-prod'), cloudflare: cell('none'), github: cell('own', 'theo/kite'), firebase: cell('none'), ga4: cell('profile', '41') } }]
    const rows = (['gcp', 'cloudflare', 'github', 'firebase', 'ga4'] as const).map(id => ({ ...base, id }))
    const html = render(createElement(ProductAccounts, { products, rows, act }))
    for (const text of ['data-action="adopt"', 'Same as above', 'Its own: theo/kite', 'Not set']) expect(html).toContain(text)
  })
  it('explains in the Local window why there is nothing to sign in to', () => {
    const html = render(createElement(Infrastructure, { profile: null, close: vi.fn(), profiles: vi.fn(), accounts: vi.fn() }))
    expect(html).toContain('Open a profile first')
  })
})

import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pageRules } from '../src/main/domain/embedded-page'
import { trialResults, trialSelection, trialServices, validReceipt, validTrial, type TrialRequest } from '../src/main/domain/account-trial'
import { pages, parseChecklist, registrationPage, serviceIds, type Checklist, type ServiceView } from '../src/main/domain/infrastructure'
import { AccountTrial, readTrial } from '../src/main/integrations/account-trial'

const dirs: string[] = []
function directory() {
  const parent = mkdtempSync(join(tmpdir(), 'planaria-test-'))
  dirs.push(parent)
  const root = join(parent, 'app-data')
  mkdirSync(root)
  return root
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

function makeRequest(over: Partial<TrialRequest> = {}): TrialRequest {
  return { kind: 'assisted', version: '0.2.3-preview.4', nonce: randomUUID(), startedAt: 100,
    packageSha256: 'a'.repeat(64), appSha256: createHash('sha256').update('app').digest('hex'),
    services: [...trialServices], ...over }
}
function rows(): ServiceView[] {
  return serviceIds.map(id => ({
    id, state: 'choose', checkedAt: 110, targets: [], accounts: [],
    account: id === 'github' ? 'studio-owl' : id === 'cloudflare' ? 'edge@example.invalid' : 'notes@example.invalid',
    quotaProject: id === 'ga4' ? 'test-quota' : undefined,
    inventory: { resources: [{ target: 'sample-site', label: 'Example' }], truncated: false }
  }))
}

describe('registration and the handoff to a test account owner', () => {
  it('shares the same three signup pages between the product and verification', () => {
    expect(trialServices).toEqual(serviceIds)
    expect(serviceIds.map(registrationPage)).toEqual(['googleSignup', 'cloudflareNew', 'githubNew', undefined, undefined])
    const draft = { selected: [...serviceIds], skipped: [], registering: true }
    for (const page of ['gcp', 'cloudflare', 'github']) expect(parseChecklist({ ...draft, page })).toEqual({ ...draft, page })
    for (const page of ['firebase', 'ga4', 'pick', 'results']) expect(parseChecklist({ ...draft, page })).toBeUndefined()
    for (const registering of [false, 'true', 1, { password: 'never' }])
      expect(parseChecklist({ ...draft, page: 'github', registering })).toBeUndefined()
  })
  it('constrains embedded trial registrations to the same official pages as the product', () => {
    for (const id of trialServices) {
      const key = registrationPage(id)
      if (key) expect(pageRules(pages[key], 'signup').initial).toBe(pages[key])
    }
    for (const url of ['file:///private/example', 'http://example.invalid', 'https://u:p@example.invalid',
      'https://example.invalid:90','https://github.com/elsewhere','https://accounts.google.com/signup?redirect_uri=x'])
      expect(() => pageRules(url,'signup')).toThrow()
  })
  it('binds a run to its own data directory, unique request, application, version and instrumentation mode', () => {
    const root = directory(), file = join(root, 'trial-request.json'), app = join(root, 'app.asar')
    const request = makeRequest()
    const read = (instrumented = false) => readTrial(root, root, request.nonce, request.version, app, instrumented)
    writeFileSync(app, 'app')
    writeFileSync(file, JSON.stringify(request))
    expect(read()).toEqual(request)
    expect(() => read(true)).toThrow()
    expect(() => readTrial(root, directory(), request.nonce, request.version, app, false)).toThrow()
    expect(() => readTrial(root, root, randomUUID(), request.version, app, false)).toThrow()
    expect(() => readTrial(root, root, request.nonce, '0.1.0', app, false)).toThrow()
    writeFileSync(app, 'another package')
    expect(() => read()).toThrow()
    writeFileSync(file, JSON.stringify({ ...request, kind: 'sandbox' }))
    expect(read(true).kind).toBe('sandbox')
    writeFileSync(file, ' '.repeat(4096) + JSON.stringify(request))
    expect(() => read()).toThrow()
  })
  it('keeps only supported, ordered services and explicit prerequisites in each request', () => {
    expect(trialSelection(['ga4', 'github', 'firebase'])).toEqual(['gcp', 'github', 'firebase', 'ga4'])
    for (const ids of [[], ['git'], ['github', 'github'], ['__proto__']]) expect(() => trialSelection(ids)).toThrow()
    const request = makeRequest()
    expect(validTrial(request)).toBe(true)
    for (const change of [{ nonce: '../outside' }, { version: 'any' }, { kind: 'live' }, { appSha256: 'app' }, { token: 'extra' },
      { services: ['firebase'] }, { services: ['github', 'gcp'] }, { services: ['ga4', 'ga4'] }, { startedAt: 0 }])
      expect(validTrial({ ...request, ...change })).toBe(false)
  })
})

describe('fresh, scoped account evidence', () => {
  it('reports visible, partial and empty inventory without account names or resource IDs', () => {
    const list = rows()
    list[0].inventory!.truncated = true
    list[1].inventory!.resources = []
    const results = trialResults(makeRequest(), list, 120, 100)
    expect(results).toEqual(trialServices.map((id, i) => ({ id, inventory: i === 0 ? 'partial' : i === 1 ? 'empty' : 'visible' })))
  })
  it('does not turn stale, conflicting, busy, unauthorised or defaulted rows into successful trials', () => {
    const request = makeRequest()
    for (const change of [{ checkedAt: 99 }, { checkedAt: 121 }, { checkedAt: 100 }, { state: 'expired' as const },
      { account: undefined }, { seen: 'another' }, { checking: true }, { trouble: 'denied' as const },
      { inventory: undefined }, { target: { id: 'unsafe', label: 'Unexpected' } }]) {
      const list = rows()
      Object.assign(list[2], change)
      expect(trialResults(request, list, 120, 20), JSON.stringify(change)).toBeUndefined()
    }
    const list = rows()
    list[3].account = 'other@example.invalid'
    expect(trialResults(request, list, 120, 20)).toBeUndefined()
    list[3].account = list[0].account
    list[4].quotaProject = undefined
    expect(trialResults(request, list, 120, 20)).toBeUndefined()
    expect(trialResults(request, list.slice(1), 120, 20)).toBeUndefined()
  })
  it('rejects stale, unrequested, mixed-mode or over-detailed receipts', () => {
    const request = makeRequest()
    const results = trialResults(request, rows(), 120, 20)!
    const receipt = { ...request, completedAt: 120, results }
    expect(validReceipt(receipt, request, 120)).toBe(true)
    for (const change of [{ nonce: randomUUID() }, { kind: 'sandbox' }, { completedAt: 99 }, { completedAt: 121 },
      { packageSha256: 'b'.repeat(64) }, { email: 'private' }, { results: results.slice(0, 3) },
      { results: results.map(item => ({ ...item, code: 'private' })) }, { results: [...results].reverse() },
      { results: results.map(item => ({ ...item, inventory: 'maybe' })) }])
      expect(validReceipt({ ...receipt, ...change }, request, 120)).toBe(false)
  })
  function fixture(request = makeRequest()) {
    const root = directory(), list = rows()
    let paused: Checklist | undefined
    const center = { busy: false, connectionPlan: () => list, pausedPlan: () => paused,
      savePlan: (input: unknown) => { paused = parseChecklist(input) } }
    const approve = vi.fn(async (_summary: string) => true)
    const trial = new AccountTrial(request, root, center, approve, () => 120)
    return { center, trial, list, approve, file: join(root, 'trial-' + request.nonce + '.json'), request }
  }
  it('accepts only steps from the requested services and allows a matching signup to resume', () => {
    const { trial } = fixture(makeRequest({ services: ['github'] }))
    expect(trial.rows().map(row => row.id)).toEqual(['github'])
    expect(() => trial.service('gcp')).toThrow()
    const draft = { selected: ['github'], page: 'github', registering: true, skipped: [] }
    trial.savePlan(draft)
    expect(trial.view().resume).toEqual(draft)
    for (const change of [{ page: 'pick' }, { selected: ['gcp', 'github'] }, { code: 'unsafe' }])
      expect(() => trial.savePlan({ ...draft, ...change })).toThrow()
    trial.savePlan(null)
    expect(trial.view().resume).toBeUndefined()
  })
  it('requires one explicit approval for exactly the identities and readings that were presented', async () => {
    const { center, trial, list, approve, file, request } = fixture()
    center.busy = true
    expect(await trial.submit()).toBe(false)
    expect(approve).not.toHaveBeenCalled()
    center.busy = false
    approve.mockResolvedValueOnce(false)
    expect(await trial.submit()).toBe(false)
    expect(existsSync(file)).toBe(false)
    approve.mockImplementationOnce(async () => { list[1].account = 'switched@example.invalid'; return true })
    expect(await trial.submit()).toBe(false)
    approve.mockImplementationOnce(async () => { list[1].checkedAt = 119; return true })
    expect(await trial.submit()).toBe(false)
    expect(existsSync(file)).toBe(false)
    const pending = trial.submit()
    expect(await trial.submit()).toBe(false)
    expect(await pending).toBe(true)
    expect(await trial.submit()).toBe(false)
    expect(trial.view().recorded).toBe(true)
    expect(approve.mock.calls.at(-1)![0]).toContain('switched@example.invalid')
    const raw = readFileSync(file, 'utf8')
    expect(validReceipt(JSON.parse(raw), request, 120)).toBe(true)
    expect(raw).not.toMatch(/example|studio-owl|sample-site|test-quota/)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})

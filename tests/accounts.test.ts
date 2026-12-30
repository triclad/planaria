import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { AccountCenter, parseConnection } from '../src/main/integrations/accounts'
import { inventoryLifetimeMs } from '../src/main/domain/accounts'
import type { ProfileRuntime } from '../src/main/terminals/profile-env'

const target = 'demo-team/fictional-board'
const connection = { id: 'github', via: 'native', account: 'Example-Viewer' }
const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), 'accounts-test-'))
  const runtime: ProfileRuntime = {
    root, directory: join(root, 'home', 'work'), profile: { name: 'Workshop', id: 'workshop', directory: 'Profile 9' },
    prefs: { terminal: 'Built-in', shell: 'zsh', plugins: false, servers: [{ name: 'demo', url: 'https://example.invalid/demo' }] },
    env: { HOME: join(root, 'home') }, browserLauncher: 'planaria-profile-browser'
  }
  const host = {
    language: () => 'zh-CN' as const, changed: vi.fn(), busy: () => false,
    approve: vi.fn(async (_title: string, _detail: string) => true),
    verifyBrowser: vi.fn(async () => {}), login: vi.fn((_id: string, _done: () => void) => 'fake-session')
  }
  const fetch = vi.fn(async () => ({ resources: [{ target, label: 'Demo' }], truncated: false }))
  const center = new AccountCenter(runtime, host, fetch)
  return { center, root, runtime, host, fetch }
}

afterEach(() => { vi.restoreAllMocks() })

it('records an expected web identity in a named profile without granting console or product access', async () => {
  const { center, runtime, host, fetch } = fixture()
  delete runtime.profile.directory
  const row = { id: 'vercel', via: 'browser', account: 'paper-reader' }
  const { revision } = center.save(row).connections[0]
  expect(new AccountCenter(runtime, host, fetch).view().connections[0])
    .toEqual({ ...row, revision, status: 'unverified', reviewOnly: true })
  expect(() => center.selection('vercel', revision, 'paper-site')).toThrow(/Chrome profile/)
  await expect(center.discover('vercel', revision)).rejects.toThrow()
  await expect(center.login('github')).rejects.toThrow(/Chrome profile/)
  expect(host.approve).not.toHaveBeenCalled()
  expect(host.login).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  const linked = fixture().center
  const saved = linked.save(row).connections[0]
  expect(saved.reviewOnly).toBeUndefined()
  expect(linked.selection('vercel', saved.revision, 'paper-site')).toEqual(row)
})

it('shows legacy Google projects without allowing a product to adopt them', () => {
  const { center } = fixture()
  center.keep({ id: 'gcp', via: 'native', account: 'owner@example.invalid' }, {
    resources: [{ target: 'nest', label: 'Nest', readOnly: true }, { target: 'kite-cloud', label: 'Kite' }], truncated: false
  })
  const row = center.view().connections[0]
  expect(row.inventory?.resources).toHaveLength(2)
  expect(() => center.selection('gcp', row.revision, 'nest')).toThrow('Verify this account again')
  expect(center.selection('gcp', row.revision, 'kite-cloud').id).toBe('gcp')
})

it('requires explicit approval, caches only the listed targets, and never persists inventories', async () => {
  const { center, fetch, host, runtime, root } = fixture()
  const { revision } = center.save(connection).connections[0]
  expect(() => center.selection('github', revision, target)).toThrow(/Verify/)
  host.approve.mockResolvedValueOnce(false)
  await center.discover('github', revision)
  expect(fetch).not.toHaveBeenCalled()
  await center.discover('github', revision)
  expect(host.approve).toHaveBeenCalledWith('验证账号并列出资源？', expect.stringContaining('example-viewer'))
  expect(fetch).toHaveBeenCalledWith(runtime.env, { ...connection, account: 'example-viewer' })
  expect(center.selection('github', revision, target).account).toBe('example-viewer')
  expect(() => center.selection('github', revision, 'demo-team/other')).toThrow()
  expect(readFileSync(join(root, 'connections.json'), 'utf8')).not.toContain(target)
  expect(readFileSync(join(root, 'connection-checks.json'), 'utf8')).not.toMatch(/demo-team|example-viewer/i)
  expect(new AccountCenter(runtime, host, fetch).view().connections[0].status).toBe('expired')
  expect(fixture().center.view().connections).toEqual([])
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + inventoryLifetimeMs + 1)
  expect(center.view().connections[0].inventory).toBeUndefined()
  expect(() => center.selection('github', revision, target)).toThrow()
})

it('blocks stale edits, redacts unexpected errors, and invalidates a prior list on refresh failure', async () => {
  const { center, fetch } = fixture()
  const { revision } = center.save(connection).connections[0]
  await center.discover('github', revision)
  fetch.mockRejectedValueOnce(new Error('internal provider data'))
  await expect(center.discover('github', revision)).rejects.toThrow('Account verification failed')
  expect(center.view().connections[0].status).toBe('failed')
  expect(() => center.selection('github', revision, target)).toThrow()
  const next = center.save({ ...connection, account: 'Other' }, revision).connections[0]
  expect(() => center.save(connection, revision)).toThrow(/changed/)
  await expect(center.forget('github', revision)).rejects.toThrow(/changed/)
  expect((await center.forget('github', next.revision)).connections).toEqual([])
})

it('does not start a provider check when the AI session ends during the approval dialog', async () => {
  const { center, host, fetch } = fixture()
  const { revision } = center.save(connection).connections[0]
  const task = new AbortController()
  host.approve.mockImplementationOnce(async () => { task.abort(); return true })
  await expect(center.discover('github', revision, task.signal)).rejects.toHaveProperty('name', 'AbortError')
  expect(fetch).not.toHaveBeenCalled()
  expect(center.view().connections[0].status).toBe('unverified')
  await center.discover('github', revision)
  expect(fetch).toHaveBeenCalledOnce()
})

it('rechecks the profile server endpoint for manual bindings and rejects unsupported or sensitive inputs', () => {
  const { center, runtime } = fixture()
  const mcp = { id: 'aws', via: 'mcp', server: 'demo', account: 'ana@example.invalid' }
  const { revision } = center.save(mcp).connections[0]
  expect(center.selection('aws', revision, '123456789012')).toEqual(mcp)
  runtime.prefs.servers[0].url = 'https://other.invalid/demo'
  expect(center.view().connections[0].status).toBe('stale')
  expect(() => center.selection('aws', revision, '123456789012')).toThrow()
  for (const row of [{...mcp, via:'native'}, {...connection, token:'invalid'}, {...mcp, account:'ghp_' + 'x'.repeat(40)},
    {...mcp, account:'https://example.invalid'}, {...connection, id:'constructor'}]) {
    expect(() => parseConnection(row)).toThrow()
  }
})

it('opens only approved sign-in sessions and drops old inventory while the CLI changes identity', async () => {
  const { center, host } = fixture()
  const { revision } = center.save(connection).connections[0]
  await center.discover('github', revision)
  host.approve.mockResolvedValueOnce(false)
  await center.login('github')
  expect(host.login).not.toHaveBeenCalled()
  expect(await center.login('github')).toBe('fake-session')
  expect(host.verifyBrowser).toHaveBeenCalledOnce()
  expect(center.view().connections[0].status).toBe('unverified')
  await expect(center.discover('github', revision)).rejects.toThrow(/Wait/)
  host.login.mock.calls[0][1]()
  expect(center.loginActive).toBe(false)
})

it('remembers across a restart that an account passed, and forgets it once a check fails or the account changes', async () => {
  const { center, runtime, host, fetch } = fixture()
  const restart = () => new AccountCenter(runtime, host, fetch)
  const { revision } = center.save(connection).connections[0]
  expect(restart().view().connections[0].status).toBe('unverified')
  await center.discover('github', revision)
  const again = restart()
  expect(again.view().connections[0]).toMatchObject({ status: 'expired', checkedAt: expect.any(Number) })
  expect(again.view().connections[0].inventory).toBeUndefined()
  expect(() => again.selection('github', revision, target)).toThrow()
  fetch.mockRejectedValueOnce(new Error('signed out'))
  await expect(again.discover('github', revision)).rejects.toThrow()
  expect(again.view().connections[0].status).toBe('failed')
  expect(restart().view().connections[0].status).toBe('unverified')
  await again.discover('github', revision)
  again.save({ ...connection, account: 'other-viewer' }, revision)
  expect(restart().view().connections[0].status).toBe('unverified')
})

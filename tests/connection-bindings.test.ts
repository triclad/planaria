import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { ResourceCenter } from '../src/main/integrations/resources'
import { ReleaseCenter } from '../src/main/release/center'
import type { Run } from '../src/main/release/github'
import { profileRuntime } from '../src/main/terminals/profile-env'

const product = 'example'
const repo = 'fictional/example'
const github = { id: 'github', via: 'native', account: 'example-user' } as const
const google = {
  account: 'reader@example.invalid', serviceAccount: 'operator@fictional-ops.iam.gserviceaccount.com',
  quotaProject: 'fictional-ops'
}
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'planaria-connections-'))
  const runtime = profileRuntime(root, { id: 'sample', name: 'Workshop' }, { PATH: root })
  runtime.prefs.servers = [{ name: 'reports', url: 'https://reports.example.invalid/mcp' }]
  const target = { product, cwd: runtime.directory }
  const host = {
    product: (id: string) => ({ id, name: id, addedAt: '1', repoPath: join(root, id) }),
    approve: vi.fn(async (_title: string, _detail: string) => true),
    open: vi.fn(async () => {}), review: vi.fn(() => 'session'), busy: vi.fn(() => false), changed: vi.fn()
  }
  const reload = () => new ResourceCenter(runtime, host)
  const center = reload()
  const run = vi.fn<Run>(async (_file, args) => ({ code: 0, stdout: JSON.stringify(
    args.includes('user') ? { login: github.account } : { sha: 'f'.repeat(40) }
  ) }))
  const release = new ReleaseCenter(runtime, {
    ...host, targets: id => center.targets(id), identities: id => center.identities(id),
    selectEvidence: vi.fn(), agent: vi.fn(), terminal: vi.fn()
  }, run)
  writeFileSync(join(target.cwd, 'launch.yaml'), [
    'version: 1', 'product: {slug: example}', 'surfaces: {web: {repo: ' + repo + '}}',
    'google: {gcp_project: fictional-app, agent: ' + google.serviceAccount + '}'
  ].join('\n'))
  return { center, host, reload, target, runtime, release, run }
}

it('copies the selected identity per product with GA4 report compatibility and independent manual overrides', () => {
  const { center, reload, target, release } = fixture()
  const connection = { ...github, account: github.account as string }
  center.bind(product, connection, repo)
  connection.account = 'second-user'
  center.bind('other', connection, repo)
  center.bind(product, { id: 'gcp', via: 'native', ...google }, 'fictional-app')
  center.bind(product, { id: 'ga4', via: 'native', ...google }, '12345')
  const identities = { github: { account: github.account }, gcp: google, ga4: google }
  expect(reload().identities(product)).toEqual(identities)
  expect(release.view(target).identities).toEqual(identities)
  expect(center.identities('other')).toEqual({ github: { account: 'second-user' } })
  expect(reload().view(product).bindings.find(b => b.id === 'ga4')).toEqual({
    id: 'ga4', via: 'native', target: '12345', google
  })
  expect(center.reportView(product).binding).toEqual({ ...google, propertyId: '12345' })
  center.save(product, { id: 'github', via: 'native', target: repo })
  expect(reload().identities(product).github).toBeUndefined()
  expect(center.targets(product).github).toBe(repo)
})

it('refuses renderer identity overrides, invalid targets and unexpected saved identity fields', () => {
  const { center, host, runtime } = fixture()
  const [saved] = center.bind(product, github, repo).bindings
  expect(() => center.save(product, saved)).toThrow('Invalid binding')
  expect(() => center.bind(product, github, 'org/../other')).toThrow()
  expect(() => center.bind(product, { ...github, account: '--other host' }, repo)).toThrow()
  host.busy.mockReturnValueOnce(true)
  expect(() => center.bind(product, github, repo)).toThrow('operation')
  expect(host.changed).toHaveBeenCalledTimes(1)
  const dir = join(runtime.root, 'resources')
  const file = join(dir, readdirSync(dir)[0])
  const data = JSON.parse(readFileSync(file, 'utf8'))
  data.bindings[0].binding.identity.token = 'discard'
  writeFileSync(file, JSON.stringify(data))
  expect(() => center.identities(product)).toThrow('Invalid local resource settings')
})

it('keeps browser and MCP hints out of native identities and rechecks the MCP account after approval', async () => {
  const { center, target, host, runtime } = fixture()
  const mcp = { id: 'posthog', via: 'mcp', server: 'reports', account: 'example-reader' } as const
  center.bind(product, { ...github, via: 'browser' }, repo)
  const view = center.bind(product, mcp, '123')
  expect(view.bindings.map(b => b.identity)).toEqual([{ account: github.account }, { account: mcp.account }])
  expect(center.identities(product)).toEqual({})
  await center.review(target, 'posthog', 'codex')
  expect(host.approve.mock.calls[0][1]).toContain(mcp.account)
  expect(host.review).toHaveBeenCalledWith(target, 'codex', expect.stringContaining(mcp.account), runtime.prefs.servers[0])
  expect(JSON.stringify(host.review.mock.calls)).not.toContain(github.account)
  host.approve.mockImplementationOnce(async () => {
    center.bind(product, { ...mcp, account: 'second-reader' }, '123')
    return true
  })
  await expect(center.review(target, 'posthog', 'claude')).rejects.toThrow('Binding changed')
  expect(host.review).toHaveBeenCalledTimes(1)
  runtime.prefs.servers[0].url = 'https://other.example.invalid/mcp'
  expect(center.view(product).stale).toEqual(['posthog'])
})

it('requires the expected native GitHub login and invalidates approval on same-repository account changes', async () => {
  const { center, host, release, target, run } = fixture()
  center.bind(product, github, repo)
  for (const action of ['push', 'checks', 'deploy', 'preview', 'status'] as const) {
    await expect(release.perform(target, { product, action, login: 'other' })).rejects.toThrow('GitHub login differs')
  }
  expect(run).not.toHaveBeenCalled()
  host.approve.mockImplementationOnce(async () => {
    center.bind(product, { ...github, account: 'other' }, repo)
    return true
  })
  await expect(release.perform(target, { product, action: 'preview', login: github.account.toUpperCase() }))
    .rejects.toThrow('Manifest changed')
  expect(run).toHaveBeenCalledTimes(2)
  expect(run.mock.calls.every(([, args]) => !args.includes('POST'))).toBe(true)
})

it.each(['gcp', 'firebase'] as const)('pins the %s service account for Google operations only', async id => {
  const { center, release, target, run } = fixture()
  center.bind(product, { id, via: 'native', ...google, serviceAccount: 'other@fictional-ops.iam.gserviceaccount.com' }, 'fictional-app')
  for (const action of ['plan', 'apply', 'ready', 'review'] as const) {
    await expect(release.perform(target, { product, action })).rejects.toThrow('Set google.agent to the service account bound in Resources.')
  }
  expect(run).not.toHaveBeenCalled()
  expect(release.view(target).identities?.[id]?.serviceAccount).not.toBe(google.serviceAccount)
})

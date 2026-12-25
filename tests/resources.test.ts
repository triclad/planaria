import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { defaultGa4Config, type Ga4Report } from '../src/main/domain/ga4'
import { resourceIds } from '../src/main/domain/resources'
import { ResourceCenter } from '../src/main/integrations/resources'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { PtyManager, type PtyFactory } from '../src/main/terminals/pty-manager'

const product = 'harbor'
const target = { product, cwd: '/work/harbor', workspace: 'branch' }
const google = { account: 'owner@example.invalid', serviceAccount: 'reader@fictional-ops.iam.gserviceaccount.com' }
const saved = { id: 'ga4', via: 'native', target: '12345', google }
const expected = { propertyId: saved.target, ...google }
const config = { template: 'events', days: 7 } as const
const report: Ga4Report = { propertyId: saved.target, config, headers: [], at: 123, rows: [['private-result']],
  rowCount: 1, sampled: false, thresholded: false, otherRow: false }

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'planaria-resources-'))
  const runtime = profileRuntime(root, { id: 'profile', name: 'Workshop', directory: 'Default' }, { PATH: '/bin' })
  runtime.prefs.servers = [
    { name: 'reports', url: 'https://reports.example.invalid/mcp' },
    { name: 'ops', url: 'https://ops.example.invalid/mcp' }
  ]
  const stamp = { addedAt: '1' }
  const host = {
    product: (id: string) => [product, 'other'].includes(id) ? { id, name: id, repoPath: '/work/' + id, ...stamp } : undefined,
    approve: vi.fn(async (_title: string, _detail: string) => true),
    open: vi.fn(async (_url: string) => {}), review: vi.fn(() => 'session'),
    changed: vi.fn(), busy: vi.fn(() => false)
  }
  const fetchReport = vi.fn(async () => report)
  const reload = () => new ResourceCenter(runtime, host, fetchReport)
  const file = () => join(root, 'resources', readdirSync(join(root, 'resources'))[0])
  return { runtime, center: reload(), host, fetchReport, file, stamp, reload }
}

describe('Product resources', () => {
  it('persists opt-in bindings separately by profile, product and registration, independent of checkout', () => {
    const a = fixture()
    const b = fixture()
    a.center.saveReport(product, config)
    a.center.save(product, saved)
    expect(a.reload().reportView(product)).toEqual({ config, binding: expected })
    expect(a.center.targets(product)).toEqual({ ga4: saved.target })
    expect(a.center.reportView('other')).toEqual({ config: defaultGa4Config })
    expect(b.center.reportView(product)).toEqual({ config: defaultGa4Config })
    expect(() => a.center.view('unknown')).toThrow('Unknown product')
    if (process.platform !== 'win32') expect(statSync(a.file()).mode & 0o777).toBe(0o600)
    a.stamp.addedAt = '2'
    expect(a.center.view(product).bindings).toEqual([])
  })

  it('checks each service ID, channel and public target before persistence and routes only trusted origins', async () => {
    const { center, host, file } = fixture()
    const ids = {
      gcp:'fictional-app', firebase:'fictional-app', aws:'000000000000', github:'sample/team', gitlab:'group/sub/project',
      cloudflare:'a'.repeat(32), vercel:'team/example', ga4:'12345', posthog:'4567', appsflyer:'org.example.app',
      metaAds:'1234', metaDeveloper:'9876', apple:'org.example.app', play:'org.example.android'
    }
    expect(Object.keys(ids).sort()).toEqual([...resourceIds].sort())
    for (const id of resourceIds) {
      center.save(product, { id, target: ids[id], via:'browser' })
      await center.open(product, id)
    }
    expect(center.targets(product)).toEqual(ids)
    expect(host.open).toHaveBeenCalledWith('https://github.com/sample/team')
    expect(host.open).toHaveBeenCalledWith('https://developers.facebook.com/apps/9876')
    expect(host.open).toHaveBeenCalledWith('https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=1234')
    expect(center.reportView(product).binding).toBeUndefined()
    for (const row of [null, { ...saved, id:'constructor' }, { ...saved, target:'G-ABCD' }, { ...saved, target:'accounts/123' },
      { ...saved, token:'private' }, { ...saved, google:{ ...google, key:'private' } },
      { id:'gitlab',target:'group/../new',via:'browser' }, { id:'github',target:'org/ghp_secret',via:'browser' },
      { id:'aws',target:ids.aws,via:'native' }, { id:'aws',target:'https://example.invalid',via:'browser' },
      { id:'posthog',target:'11',via:'mcp',server:'unknown' }]) {
      expect(() => center.save(product, row)).toThrow()
    }
    expect(readFileSync(file(), 'utf8')).not.toMatch(/private|secret|example\.invalid/)
    writeFileSync(file(), '{ "bindings": [ {"binding":{"id":"constructor"}} ] }')
    expect(() => center.open(product, 'github')).toThrow('Invalid local')
    expect(host.open).toHaveBeenCalledTimes(resourceIds.length)
  })

  it('requires approval for local unlink, preserves preferences and blocks changes during cloud runs', async () => {
    const { host, center, fetchReport } = fixture()
    center.saveReport(product, config)
    center.save(product, saved)
    host.approve.mockResolvedValueOnce(false)
    expect((await center.unlink(product, 'ga4')).bindings).toHaveLength(1)
    host.busy.mockReturnValueOnce(true)
    expect(() => center.save(product, saved)).toThrow(/operation/)
    expect((await center.unlink(product, 'ga4')).bindings).toHaveLength(0)
    expect(center.reportView(product)).toEqual({ config })
    await expect(center.runReport(product, config, expected)).rejects.toThrow(/changed/)
    expect(fetchReport).not.toHaveBeenCalled()
  })

  it('pins MCP to the approved profile endpoint and asks for only the selected resource', async () => {
    const { center, host, runtime, file } = fixture()
    const input = { id: 'posthog', target: '99', via: 'mcp', server: 'reports' }
    center.save(product, input)
    center.save(product, saved)
    host.approve.mockResolvedValueOnce(false)
    expect(await center.review(target, 'posthog', 'claude')).toBeUndefined()
    expect(host.review).not.toHaveBeenCalled()
    expect(await center.review(target, 'posthog', 'codex')).toBe('session')
    expect(host.review).toHaveBeenCalledWith(target, 'codex', expect.stringContaining('"target":"99"'), runtime.prefs.servers[0])
    expect(JSON.stringify(host.review.mock.calls)).not.toContain(google.account)
    expect(readFileSync(file(), 'utf8')).not.toContain('https:')
    host.approve.mockImplementationOnce(async () => {
      runtime.prefs.servers[0].url = 'https://changed.example.invalid/mcp'
      return true
    })
    await expect(center.review(target, 'posthog', 'claude')).rejects.toThrow('changed')
    expect(center.view(product).stale).toEqual(['posthog'])
    expect(host.review).toHaveBeenCalledTimes(1)
    expect(center.save(product, input).stale).toEqual([])
  })

  it.each(['claude','codex'] as const)('narrows Planaria-injected MCP servers and browser flags in %s', agent => {
    const { runtime } = fixture()
    const factory: PtyFactory = { spawn: (_file, args, { env }) => {
      const command = args.join(' ')
      expect(command).toContain('reports.example.invalid')
      expect(command).not.toMatch(/ops\.example|planaria_profile/)
      expect(command).toContain(agent === 'claude' ? '--strict-mcp-config' : '--sandbox read-only')
      expect(env.PLANARIA_BROWSER_RESTRICTED).toBe('1')
      return { onData() {}, onExit() {} } as never
    } }
    new PtyManager(factory, { data() {}, changed() {} }, '/bin/sh', runtime)
      .start('branch', target.cwd, agent, 'Review', 100, 30, { resourceServer: runtime.prefs.servers[0] })
  })

  it('checks the displayed identity before approval, again after approval and on receipt of results', async () => {
    const { host, center, fetchReport, file, runtime } = fixture()
    center.save(product, saved)
    await expect(center.runReport(product, config, { ...expected, propertyId:'888' })).rejects.toThrow(/changed/)
    await expect(center.runReport(product, { ...config, days: 1 }, expected)).rejects.toThrow()
    expect(host.approve).not.toHaveBeenCalled()
    host.approve.mockResolvedValueOnce(false)
    await expect(center.runReport(product, config, expected)).rejects.toThrow(/cancelled/)
    host.approve.mockImplementationOnce(async () => {
      center.save(product, { ...saved, google:{ account:'other@example.invalid' } })
      return true
    })
    await expect(center.runReport(product, config, expected)).rejects.toThrow(/changed/)
    expect(fetchReport).not.toHaveBeenCalled()
    center.save(product, saved)
    expect(await center.runReport(product, config, expected)).toBe(report)
    expect(fetchReport).toHaveBeenCalledWith(runtime.env, expected, config)
    expect(host.approve.mock.calls.at(-1)?.[1]).toContain(google.serviceAccount)
    fetchReport.mockImplementationOnce(async () => {
      center.save(product, { ...saved, target:'999' })
      return report
    })
    await expect(center.runReport(product, config, expected)).rejects.toThrow(/changed/)
    expect(readFileSync(file(), 'utf8')).not.toContain('private-result')
    expect(host.review).not.toHaveBeenCalled()
  })
})

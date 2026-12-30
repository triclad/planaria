import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { inventoryLifetimeMs } from '../src/main/domain/accounts'
import { accountConnected, accountVerified, checkScope, type ServiceView } from '../src/main/domain/infrastructure'
import { localSetup, localIdentity } from '../src/main/integrations/local-setup'
import { onboardingMessages } from '../src/main/domain/locales/onboarding'

describe('account onboarding', () => {
  it('marks working identities with no resources or default green and rejects stale, pending or mismatched identities', () => {
    const verified: ServiceView = { id: 'github', state: 'no-target', account: 'paper-reader', accounts: [], targets: [], checkedAt: 100 }
    for (const state of ['no-target', 'choose', 'ready'] as const) expect(accountVerified({ ...verified, state }, 101)).toBe(true)
    for (const state of ['signed-out', 'wrong-account', 'unchecked', 'trouble', 'expired'] as const)
      expect(accountVerified({ ...verified, state }, 101)).toBe(false)
    for (const change of [{ checking: true }, { signing: { elsewhere: true } }, { account: undefined },
      { seen: 'other' }, { checkedAt: undefined }, { trouble: 'offline' as const }]) expect(accountVerified({ ...verified, ...change }, 101)).toBe(false)
    const older: ServiceView = { ...verified, state: 'unchecked', passedAt: 100 }, later = 100 + inventoryLifetimeMs
    expect(accountVerified(older, later)).toBe(false)
    expect(accountConnected(older, later)).toBe(true)
    for (const change of [{ passedAt: undefined }, { checking: true }, { account: undefined }, { state: 'expired' as const }, { state: 'trouble' as const },
      { state: 'wrong-account' as const }, { state: 'signed-out' as const }]) expect(accountConnected({ ...older, ...change }, later)).toBe(false)
    expect(accountVerified(undefined, 100)).toBe(false)
    expect(accountVerified(verified, 99)).toBe(false)
    expect(accountVerified(verified, 100 + inventoryLifetimeMs)).toBe(false)
  })
  it('accepts only a concrete checklist and adds Google before its dependent services', () => {
    expect(checkScope(['ga4', 'github', 'firebase'])).toEqual(['gcp','github','firebase','ga4'])
    for (const input of [[], ['__proto__'], ['github', 'github'], ['github', 'x'], 'github', {}, null]) expect(() => checkScope(input)).toThrow()
  })
  it('reports executable and config presence separately, without invoking tools or exposing filenames or contents', () => {
    const root = mkdtempSync(join(tmpdir(), 'planaria-local-'))
    const system = { HOME: join(root, 'system'), PATH: root }
    const env = { HOME: join(root, 'home'), PATH: root, GH_CONFIG_DIR: join(root, 'custom-gh') }
    const file = join(root, process.platform === 'win32' ? 'gh.exe' : 'gh')
    const called = join(root, 'called')
    writeFileSync(file, '#!/bin/sh\ntouch "' + called + '"\n')
    chmodSync(file, 0o755)
    const config = join(system.HOME, '.config', 'gcloud')
    mkdirSync(config, { recursive: true })
    writeFileSync(join(config, 'credentials.db'), 'sensitive fixture')
    mkdirSync(env.GH_CONFIG_DIR, { recursive: true })
    writeFileSync(join(env.GH_CONFIG_DIR, 'hosts.yml'), 'sensitive fixture')
    const scan = localSetup({ root, env }, system)
    expect(scan.services.gcp).toEqual({ installed: false, profileConfig: false, systemConfig: true })
    expect(scan.services.github).toEqual({ installed: true, profileConfig: true, systemConfig: false })
    expect(scan.services.ga4.systemConfig).toBe(false)
    expect(scan.services.cloudflare.installed).toBe(false)
    expect(JSON.stringify(scan)).not.toMatch(/sensitive|custom-gh|\/home|\.db|hosts\.yml/)
    expect(existsSync(called)).toBe(false)
    expect(localSetup(undefined, system).services.github.profileConfig).toBe(false)
  })
  it('uses only the selected tool and returns just a validated local account name without inherited credentials', async () => {
    const root = mkdtempSync(join(tmpdir(), 'planaria-hint-'))
    const system = { HOME: root, PATH: root }
    const env = { HOME: join(root, 'home'), PATH: root, GH_TOKEN: 'fixture', GITHUB_TOKEN: 'fixture', CLOUDSDK_AUTH_ACCESS_TOKEN: 'fixture' }
    const file = join(root, process.platform === 'win32' ? 'gh.exe' : 'gh')
    writeFileSync(file, 'never run', { mode: 0o755 })
    mkdirSync(join(root, '.config', 'gh'), { recursive: true })
    writeFileSync(join(root, '.config', 'gh', 'hosts.yml'), 'unread')
    const before = structuredClone(env)
    const hint = (output: string) => localIdentity('github', { root, env }, system, async (program, args, options) => {
      expect(program).toBe(file)
      expect(args).toContain('--active')
      expect(args).toContain('--jq')
      expect(args).not.toContain('--show-token')
      expect(options.env.GH_CONFIG_DIR).toBe(join(root, '.config', 'gh'))
      expect(options.env.HOME).toBe(env.HOME)
      expect(Object.values(options.env)).not.toContain('fixture')
      expect(options.log).toBeUndefined()
      return { code: 0, output }
    })
    expect(await hint('Paper-Reader\n')).toBe('paper-reader')
    expect(await hint('Paper-Reader\nAnother')).toBeUndefined()
    expect(await hint('some unsafe text')).toBeUndefined()
    expect(env).toEqual(before)
    expect(await localIdentity('github', { root, env }, { ...system, PLANARIA_PROFILE_ID: 'other' },
      async () => { throw new Error('must not run') })).toBeUndefined()
  })
  it('localizes setup and embedded-page controls in both Chinese variants', () => {
    const source = ['ProfileStart.tsx', 'EmbeddedPage.tsx', 'ChromeProfiles.tsx'].map(name => readFileSync('src/renderer/src/' + name, 'utf8')).join('\n')
    for (const [key, labels] of Object.entries(onboardingMessages)) {
      expect(labels, key).toHaveLength(2)
      for (const value of labels) expect(value.match(/\{\w+\}/g)).toEqual(key.match(/\{\w+\}/g))
    }
    for (const [, key] of source.matchAll(/\bon\('([^']+)'/g)) expect(onboardingMessages[key], key).toHaveLength(2)
  })
})

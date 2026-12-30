import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { profileFlags, profileMessage } from '../src/main/browser/profile-mcp'
import { openExtensionPage, openChromeProfile, openProfileCheck } from '../src/main/browser/profiles'
import { createTabShare } from '../src/main/browser/tab-share'
import { readAppearance, readTheme, saveTheme, saveTransparency } from '../src/main/settings/appearance'
import { nativeSource, THEMES } from '../src/main/domain/theme'
import { launchArgv } from '../src/main/agents/catalog'
import { ProfileRegistry } from '../src/main/settings/profiles'
import { randomUUID } from 'node:crypto'

const temporary = () => mkdtempSync(join(tmpdir(), 'planaria-tools-'))

describe('agent integrations', () => {
  it('keeps prompts as one interactive argument even with leading flags', () => {
    for (const [agent, flag] of [['gemini', '--prompt-interactive'], ['opencode', '--prompt']] as const) {
      expect(launchArgv(agent)).toEqual([agent])
      expect(launchArgv(agent, '--version with spaces')).toEqual([agent, flag + '=--version with spaces'])
    }
  })

  it('routes the same login to two distinct Chrome profiles and keeps browser tools scoped', async () => {
    const root = temporary()
    const registry = new ProfileRegistry(root)
    const login = 'owner@example.invalid'
    const profiles = ['Default', 'Profile 2'].map(directory => {
      mkdirSync(join(root, directory))
      return registry.create('Studio', { name: 'Studio', directory, email: login })
    })
    const [a,b] = profiles
    expect(a.id).not.toBe(b.id)
    const firstId = randomUUID()
    expect(registry.bind(a.id, firstId)).toBe(true)
    expect(registry.bind(b.id, firstId)).toBe(false)
    expect(registry.bind(b.id, randomUUID())).toBe(true)
    writeFileSync(join(root, 'Local State'), JSON.stringify({profile: {info_cache: Object.fromEntries(
      profiles.map(p => [p.directory, { user_name: login }]))}}))
    const launch = vi.fn(async (_args: string[]) => {})
    const url = 'https://studio.example.invalid/'
    const call = (args: unknown) => ({ id: 1, method: 'tools/call', params: { name: 'open_in_profile', arguments: args } })
    for (const p of profiles) {
      const open = (site?: string) => openChromeProfile(p.directory!, root, launch, login, site)
      await profileMessage(call({url}), open)
      expect(launch).toHaveBeenLastCalledWith(['--profile-directory=' + p.directory, '--user-data-dir=' + root, '--new-window', url])
      for (const target of ['claude','codex','planaria']) {
        await openExtensionPage(p, target, root, launch)
        expect(launch.mock.calls.at(-1)?.[0][0]).toBe('--profile-directory=' + p.directory)
        expect(launch.mock.calls.at(-1)?.[0][1]).toBe('--user-data-dir=' + root)
        const dest = launch.mock.calls.at(-1)?.[0].at(-1)
        if (target === 'planaria') expect(dest).toBe('chrome://extensions/')
        else expect(dest).toMatch(/^https:.*\/detail\/.*\/[a-p]{32}$/)
      }
      expect(await profileMessage(call({url, directory: 'Default'}), open)).toHaveProperty('error')
      expect(await profileMessage(call({url: 'file:///tmp'}), open)).toHaveProperty('result.isError', true)
    }
    await expect(openExtensionPage(a, 'unknown', root, launch)).rejects.toThrow()
    await expect(openExtensionPage({...a, email:'other@example.invalid'}, 'codex', root, launch)).rejects.toThrow()
    expect(launch).toHaveBeenCalledTimes(8)
  })

  it('passes a fixed MCP launcher to each CLI without setting a global browser', async () => {
    const path = '/tmp/space here/launcher'
    const claude = profileFlags('claude', path)
    expect(claude).toContain('--no-chrome')
    expect(JSON.parse(claude[claude.indexOf('--mcp-config')+1]).mcpServers.planaria_profile).toEqual({command:path,args:['--mcp']})
    expect(profileFlags('codex',path)).toContain('mcp_servers.planaria_profile.command=' + JSON.stringify(path))
    const open = vi.fn(async () => {})
    expect(await profileMessage({id:1,method:'tools/list'},open)).toHaveProperty('result.tools.0.name','open_in_profile')
    expect(await profileMessage({method:'notifications/initialized'},open)).toBeUndefined()
    expect(open).not.toHaveBeenCalled()
  })
})

it('persists one validated appearance for all windows and recovers invalid preferences', () => {
  const root = temporary()
  expect(readTheme(root)).toBe('dark')
  for (const key of Object.keys(THEMES)) {
    saveTheme(root,key)
    expect(readTheme(root)).toBe(key)
  }
  expect(nativeSource('forest')).toBe('dark')
  expect(nativeSource('system')).toBe('system')
  expect(nativeSource('light')).toBe('light')
  expect(() => saveTheme(root,'constructor')).toThrow()
  writeFileSync(join(root,'appearance.json'),'{')
  expect(readTheme(root)).toBe('dark')
})

it('requires a marker visible only in the intended Chrome profile during first pairing', async () => {
  const root = temporary()
  const registry = new ProfileRegistry(root)
  const profile = registry.create('Studio', { name: 'Studio', directory: 'Default' })
  mkdirSync(join(root, 'Default'))
  writeFileSync(join(root, 'Default', 'Preferences'), '{}')
  writeFileSync(join(root, 'Local State'), JSON.stringify({profile:{info_cache:{Default:{name:'Studio'}}}}))
  const origin = 'https://example.invalid'
  let page = ''
  const share = await createTabShare('studio', 'same@example.invalid', origin, true, {
    profile,
    openCheck: (port, marker) => openProfileCheck(profile, port, marker, root, async args => {
      expect(args[0]).toBe('--profile-directory=Default')
      expect(args[1]).toBe('--user-data-dir=' + root)
      page = args[3]
    }),
    bind: id => registry.bind(profile.id, id)
  })
  try {
    const [port, token] = share.request.code.split('.')
    const marker = page.split('/').at(-1)
    expect(share.request.checkingProfile).toBe(true)
    expect(page).not.toContain(token)
    expect((await fetch(page)).status).toBe(200)
    const send = (route: string, value?: string) => fetch('http://127.0.0.1:' + port + '/' + route, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, Origin: 'chrome-extension://' + 'a'.repeat(32),
        'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: profile.id, installation: randomUUID(), origin, marker: value })
    })
    expect(await (await send('check')).text()).not.toContain(marker)
    expect((await send('connect')).status).toBe(403)
    expect((await send('connect', 'a'.repeat(32))).status).toBe(403)
    expect(registry.paired(profile.id)).toBe(false)
    expect((await send('connect', marker)).status).toBe(200)
    expect(registry.paired(profile.id)).toBe(true)
  } finally {
    share.close()
  }
})

it('keeps the legacy theme and saves only valid surface percentages across restarts', () => {
  const root = temporary()
  writeFileSync(join(root, 'appearance.json'), JSON.stringify({ theme: 'forest' }))
  expect(readAppearance(root)).toEqual({ theme: 'forest', transparency: { cards: 22, dialogs: 10 } })
  saveTransparency(root, { cards: 0, dialogs: 20, extra: true })
  expect(readTheme(root)).toBe('forest')
  saveTheme(root, 'system')
  for (const value of [null, {}, { cards: 51, dialogs: 5 }, { cards: 0, dialogs: 21 }, { cards: -1, dialogs: 0 },
    { cards: '5', dialogs: 10 }, { cards: 1.5, dialogs: 0 }, { cards: 10, dialogs: Infinity }]) {
    expect(() => saveTransparency(root, value)).toThrow()
  }
  expect(readAppearance(root)).toEqual({ theme: 'system', transparency: { cards: 0, dialogs: 20 } })
})

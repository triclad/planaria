import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { listChromeProfiles, openChromeProfile, openProfileTab } from '../src/main/browser/profiles'
import { defaultChromeDataDirs } from '../src/main/browser/lanes'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'planaria-profiles-'))
  for (const dir of ['Default', 'Profile 10', 'Profile 2', 'Guest Profile', 'System Profile', 'Profile 9']) {
    mkdirSync(join(root, dir))
    if (dir !== 'Profile 9') writeFileSync(join(root, dir, 'Preferences'), '{}')
  }
  writeFileSync(join(root, 'Local State'), JSON.stringify({
    profile: { info_cache: {
      Default: { name: 'Personal', user_name: '', other: 'private' },
      'Profile 2': { name: ' 工作 ', user_name: 'owner@example.invalid', other: 'private' },
      'Profile 3': { name: 'No longer here' },
      '../outside': { name: 'Other' }
    } }
  }))
  return root
}

describe('local Chrome profiles', () => {
  it('uses the stable Chrome location for each platform', () => {
    expect(defaultChromeDataDirs('darwin', '/home/test')[0]).toBe('/home/test/Library/Application Support/Google/Chrome')
    expect(defaultChromeDataDirs('linux', '/home/test', { XDG_CONFIG_HOME: '/config' })[0]).toBe('/config/google-chrome')
    expect(defaultChromeDataDirs('win32', 'C:/Test', { LOCALAPPDATA: 'C:/Local' })[0]).toBe('C:\\Local\\Google\\Chrome\\User Data')
  })

  it('lists existing profiles in natural order and only exposes display fields', async () => {
    expect(await listChromeProfiles(fixture())).toEqual([
      { directory: 'Default', name: 'Personal' },
      { directory: 'Profile 2', name: '工作', email: 'owner@example.invalid' },
      { directory: 'Profile 10', name: 'Profile 10' }
    ])
  })

  it('can recover names from disk during a cache rewrite or on a new installation', async () => {
    const root = fixture()
    writeFileSync(join(root, 'Local State'), '{')
    expect((await listChromeProfiles(root)).map((p) => p.name)).toEqual(['Default', 'Profile 2', 'Profile 10'])
    expect(await listChromeProfiles(join(root, 'missing'))).toEqual([])
  })

  it('only opens a verified local profile in a normal Chrome window', async () => {
    const launch = vi.fn(async (_args: string[]) => {})
    const root = fixture()
    await openChromeProfile('Profile 2', root, launch)
    expect(launch).toHaveBeenCalledWith(['--profile-directory=Profile 2', '--user-data-dir=' + root, '--new-window', 'chrome://newtab/'])
    for (const key of ['Profile 3', 'Profile 9', '../Default', 'Guest Profile', '--other', 'Profile 2/..', '']) {
      await expect(openChromeProfile(key, root, launch)).rejects.toThrow('unavailable')
    }
    expect(launch).toHaveBeenCalledTimes(1)
  })
})

it('routes HTTPS CLI sign-ins only to the matching Chrome account', async () => {
  const root = fixture()
  const launch = vi.fn(async (_args: string[]) => {})
  const url = 'https://signin.example.invalid/authorize'
  await openChromeProfile('Profile 2', root, launch, 'owner@example.invalid', url)
  expect(launch).toHaveBeenCalledWith(['--profile-directory=Profile 2', '--user-data-dir=' + root, '--new-window', url])
  await expect(openChromeProfile('Profile 2', root, launch, 'other@example.invalid', url)).rejects.toThrow()
  for (const unsafe of ['file:///tmp', '--incognito', 'https://name@example.invalid', 'http://example.invalid']) {
    await expect(openChromeProfile('Profile 2', root, launch, undefined, unsafe)).rejects.toThrow()
  }
  expect(launch).toHaveBeenCalledTimes(1)
})

it('pins unsigned profiles too and only makes an HTTP exception for loopback previews', async () => {
  const root = fixture()
  const launch = vi.fn(async (_args: string[]) => {})
  for (const site of ['http://localhost:3000/', 'http://127.0.0.1:8800/?a=2#preview', 'http://[::1]:4545/']) {
    await openChromeProfile('Default', root, launch, '', site)
    expect(launch).toHaveBeenLastCalledWith(['--profile-directory=Default', '--user-data-dir=' + root, '--new-window', site])
  }
  for (const unsafe of ['http://localhost.example.invalid', 'http://127.0.0.1@site.invalid', 'http://user@localhost',
    'http://0.0.0.0', 'http://[::2]', 'https://example.invalid/\n--other', 'chrome://settings', 'javascript:void(0)']) {
    await expect(openChromeProfile('Default', root, launch, '', unsafe)).rejects.toThrow()
  }
  writeFileSync(join(root, 'Local State'), JSON.stringify({profile:{info_cache:{Default:{user_name:'new@example.invalid'}}}}))
  await expect(openChromeProfile('Default', root, launch, '')).rejects.toThrow('unavailable')
  writeFileSync(join(root, 'Local State'), '{')
  await expect(openChromeProfile('Default', root, launch, '')).rejects.toThrow('unavailable')
  expect(launch).toHaveBeenCalledTimes(3)
})

it('brings an existing window forward only through its own local page', async () => {
  const root = fixture()
  const launch = vi.fn(async (_args: string[]) => {})
  const linked = { directory: 'Profile 2', email: 'owner@example.invalid' }
  const page = 'http://127.0.0.1:45678/planaria-window/' + 'a'.repeat(32)
  await openProfileTab(linked, page, root, launch)
  expect(launch).toHaveBeenCalledWith(['--profile-directory=Profile 2', '--user-data-dir=' + root, page])
  for (const other of ['https://example.invalid/', page + '/x', page.replace('127.0.0.1', 'localhost')])
    await expect(openProfileTab(linked, other, root, launch)).rejects.toThrow('Invalid')
  await expect(openProfileTab({}, page, root, launch)).rejects.toThrow('Invalid')
  await expect(openProfileTab({ ...linked, email: 'new@example.invalid' }, page, root, launch)).rejects.toThrow('unavailable')
  expect(launch).toHaveBeenCalledTimes(1)
})

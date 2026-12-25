import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inspectClaudeExtension } from '../src/main/browser/claude-extension'
import { claudeExtensionId as id, openExtensionPage } from '../src/main/browser/profiles'

let root: string
const profile = (name = 'Default') => join(root, name)
const prefs = (name = 'Default') => join(profile(name), 'Secure Preferences')
const data = (name = 'Default') => join(profile(name), 'Extensions', id)
const inspect = (name = 'Default') => inspectClaudeExtension(name, root)
const write = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value))
function install(modifications: Record<string, unknown> = {}, version = '1.0.36',
  name = 'Default', file = 'Secure Preferences') {
  const folder = version + '_0'
  const entry = { path: id + '/' + folder, from_webstore: true, manifest: { version }, disable_reasons: [], ...modifications }
  mkdirSync(join(data(name), folder), { recursive: true })
  const manifest = join(data(name), folder, 'manifest.json')
  write(manifest, { version, manifest_version: 3 })
  write(join(profile(name), file), { other: 'unrelated', extensions: { settings: { [id]: entry } } })
  return manifest
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'planaria-extension-'))
  for (const name of ['Default', 'Profile 2']) mkdirSync(profile(name))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('Claude in Chrome local installation check', () => {
  it('only checks the requested Chrome profile, never an extension with a similar name', async () => {
    install({}, '1.0.43', 'Profile 2')
    mkdirSync(join(profile(), 'Extensions', 'claude'), { recursive: true })
    expect(await inspect()).toEqual({ state: 'missing' })
    expect(await inspect('Profile 2')).toEqual({ state: 'installed', version: '1.0.43' })
    for (const name of ['Profile 3', 'Default/../Profile 2', '../Default', 'Guest Profile', ''])
      expect(await inspect(name)).toEqual({ state: 'unknown' })
  })

  it.each(['1.0.36', '1.0.36.2', '1.1.0', '2.0.0'])('accepts a compatible registered version %s', async version => {
    install({}, version)
    expect(await inspect()).toEqual({ state: 'installed', version })
  })

  it('uses the registered version even with a newer version on disk', async () => {
    install({}, '1.1.0')
    install({}, '1.0.35')
    expect(await inspect()).toEqual({ state: 'outdated', version: '1.0.35' })
  })

  it('supports legacy Preferences and Windows separators but never overrides a secure disable flag', async () => {
    install({ path: id + '\\1.0.36_0', state: 1, disable_reasons: undefined }, '1.0.36', 'Default', 'Preferences')
    expect(await inspect()).toEqual({ state: 'installed', version: '1.0.36' })
    for (const disabled of [{ state: 0 }, { state: 2 }, { state: 1, disable_reasons: [1] },
      { disable_reasons: 8 }, { blacklist: true }, { blocklist_state: 1 }, { did_escalate_permissions: true }]) {
      install(disabled)
      expect(await inspect()).toEqual({ state: 'disabled' })
    }
    writeFileSync(prefs(), '{')
    expect(await inspect()).toEqual({ state: 'unknown' })
  })

  it('rejects unpacked, inconsistent or unreadable registrations without returning preferences', async () => {
    for (const invalid of [{ path: '../1.0.36_0' }, { path: id + '/../../1.0.36_0' }, { path: id + '/1.0.36_0/extra' },
      { path: id + '/70000_0' }, { path: '/outside/1.0.36_0' }, { from_webstore: false }, { from_webstore: undefined },
      { disable_reasons: undefined }, { manifest: { version: '2' } }]) {
      install(invalid)
      expect(await inspect()).toEqual({ state: 'unknown' })
    }
    const manifest = install()
    write(manifest, { manifest_version: 2, version: '1.0.36' })
    expect(await inspect()).toEqual({ state: 'unknown' })
    write(manifest, { manifest_version: 3, version: '9.9' })
    expect(await inspect()).toEqual({ state: 'unknown' })
    install()
    truncateSync(prefs(), 17 * 1024 * 1024)
    expect(await inspect()).toEqual({ state: 'unknown' })
    rmSync(prefs())
    expect(await inspect()).toEqual({ state: 'unknown' })
  })

  it.skipIf(process.platform === 'win32')('rejects a redirected installation directory or manifest', async () => {
    const target = install({}, '1.0.36', 'Profile 2')
    const manifest = install()
    rmSync(manifest)
    symlinkSync(target, manifest)
    expect(await inspect()).toEqual({ state: 'unknown' })
    rmSync(data(), { recursive: true })
    symlinkSync(data('Profile 2'), data())
    expect(await inspect()).toEqual({ state: 'unknown' })
  })

  it('opens only fixed install and settings pages in the verified Chrome profile', async () => {
    const selected = { directory: 'Profile 2', email: 'moon@example.invalid' }
    write(join(root, 'Local State'), { profile: { info_cache: { 'Profile 2': { user_name: selected.email } } } })
    const launch = vi.fn(async (_args: string[]) => {})
    await openExtensionPage(selected, 'claude', root, launch)
    await openExtensionPage(selected, 'claude-settings', root, launch)
    const args = ['--profile-directory=Profile 2', '--user-data-dir=' + root, '--new-window']
    expect(launch.mock.calls).toEqual([[[...args, 'https://chromewebstore.google.com/detail/claude/' + id]],
      [[...args, 'chrome://extensions/?id=' + id]]])
    await expect(openExtensionPage(selected, 'claude-settings?other', root, launch)).rejects.toThrow()
    await expect(openExtensionPage({ ...selected, email: '' }, 'claude-settings', root, launch)).rejects.toThrow()
    expect(launch).toHaveBeenCalledTimes(2)
  })
})

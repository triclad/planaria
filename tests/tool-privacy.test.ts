import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { protectedLocation, protectedTool } from '../src/main/integrations/tool-privacy'
import { shellGcloud } from '../src/main/integrations/shell-sdk'
import { discover, locate, protectedCloudVersion } from '../src/main/updates/discover'
import { operation } from '../src/main/updates/assist'

const state = vi.hoisted(() => ({ home: '' }))
vi.mock('node:os', async importOriginal => {
  const os = await importOriginal<typeof import('node:os')>()
  return { ...os, homedir: () => state.home || os.homedir() }
})
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, readFileSync: vi.fn(fs.readFileSync) }
})

afterEach(() => {
  vi.clearAllMocks()
  if (state.home) rmSync(state.home, { recursive: true, force: true })
  state.home = ''
})

function fixture() {
  const home = state.home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-privacy-')))
  const sdk = join(home, 'Downloads/google-cloud-sdk')
  const bin = join(sdk, 'bin')
  const file = join(bin, 'gcloud')
  const version = join(sdk, 'VERSION')
  const executed = join(home, 'ran')
  const alias = join(home, 'bin')
  mkdirSync(alias)
  mkdirSync(bin, { recursive: true, mode: 0o700 })
  mkdirSync(join(sdk, 'lib'), { mode: 0o700 })
  writeFileSync(file, '#!/bin/sh\necho ran > "' + executed + '"', { mode: 0o700 })
  writeFileSync(join(sdk, 'lib/gcloud.py'), '# test', { mode: 0o600 })
  writeFileSync(version, '234.0.5\n', { mode: 0o600 })
  writeFileSync(join(home, '.zshrc'), 'export PATH="$HOME/Downloads/google-cloud-sdk/bin:$PATH"', { mode: 0o600 })
  symlinkSync(file, join(alias, 'gcloud'))
  return { home, file, bin, alias, version, executed, env: { HOME: home, SHELL: '/bin/zsh', PATH: '' } }
}

describe('desktop tool privacy', () => {
  it('matches macOS consent boundaries, independent of profile HOME and without matching similarly named folders', () => {
    const home = '/Users/Sample'
    for (const dir of ['Downloads', 'desktop', 'Documents', 'Library/Mobile Documents', 'Library/CloudStorage']) {
      const file = home + '/' + dir + '/sdk/VERSION'
      expect(protectedLocation(file, home, 'darwin')).toBe(true)
      expect(protectedLocation(file, home, 'linux')).toBe(false)
    }
    expect(protectedLocation('/Volumes/Mobile/sdk', home, 'darwin')).toBe(true)
    expect(protectedLocation(home + '/Downloads/sdk', '/tmp/isolated-home', 'darwin')).toBe(true)
    expect(protectedLocation(home + '/Downloads-old/sdk', home, 'darwin')).toBe(false)
    expect(protectedLocation(home + '/Downloads/../sdk', home, 'darwin')).toBe(false)
  })

  it.skipIf(process.platform !== 'darwin')('defers metadata and execution for a protected SDK reached through a shell hint, PATH or symlink', async () => {
    const { file, bin, alias, version, executed, env } = fixture()
    const get = vi.fn(async () => Response.json({ version: '235.0.0' }))
    const signal = new AbortController().signal
    expect(protectedTool(join(alias, 'gcloud'))).toBe(true)
    expect(shellGcloud(env)).toBe(file)
    for (const PATH of ['', bin, alias]) {
      const options = { ...env, PATH }
      expect(locate('gcloud', options)).toMatchObject({ protected: true, source: 'native' })
      const rows = await discover(get, signal, options, false)
      const row = rows.find(r => r.id === 'gcloud')!
      expect(row).toEqual({ id: 'gcloud', source: 'native', state: 'unknown', versionHint: 'manual' })
      expect(operation(row, options)).toBeUndefined()
    }
    expect(JSON.stringify(get.mock.calls)).not.toContain('cloudsdk')
    const checked = await discover(get, signal, env, true)
    const cloud = checked.find(r => r.id === 'gcloud')!
    expect(cloud).toMatchObject({ state: 'available', installed: '234.0.5', latest: '235.0.0' })
    expect(operation(cloud, env)?.args).toEqual(['components', 'update'])
    expect(vi.mocked(readFileSync).mock.calls.some(args => args[0] === version)).toBe(false)
    expect(existsSync(executed)).toBe(false)
    const daily = await discover(get, signal, env, false)
    expect(daily.find(r => r.id === 'gcloud')?.installed).toBe('234.0.5')
    writeFileSync(version, '234.12.5')
    const changed = await discover(get, signal, env, false)
    expect(changed.find(r => r.id === 'gcloud')?.versionHint).toBe('manual')
    writeFileSync(version, 'invalid')
    const failed = await discover(get, signal, env, true)
    expect(failed.find(r => r.id === 'gcloud')?.versionHint).toBe('unreadable')
    chmodSync(version, 0o666)
    expect(shellGcloud(env)).toBeUndefined()
  })

  it.skipIf(process.platform === 'win32')('coalesces a pending consent prompt and releases a cancelled check without blocking the next one', async () => {
    const { file } = fixture()
    let finish!: (text: string) => void
    const read = vi.fn(() => new Promise<string>(resolve => { finish = resolve }))
    const first = new AbortController()
    const second = new AbortController()
    const cancelled = protectedCloudVersion(file, first.signal, true, read)
    const waiting = protectedCloudVersion(file, second.signal, true, read)
    first.abort()
    expect(await cancelled).toBeUndefined()
    expect(read).toHaveBeenCalledTimes(1)
    finish('234.0.5\n')
    expect(await waiting).toBe('234.0.5')
    expect(await protectedCloudVersion(file, second.signal, true, async () => { throw new Error('permission denied') })).toBeUndefined()
    expect(await protectedCloudVersion(file, second.signal, true, async () => 'invalid')).toBeUndefined()
  })
})

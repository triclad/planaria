import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { testKeychain } from '../scripts/test-keychain.mjs'

describe('keychain of a walk', () => {
  // Mac folders and Mac paths: on Windows the walk never makes a keychain.
  it.skipIf(process.platform === 'win32')('stays inside the temporary home and never in the owner’s', () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'walk-keychain-')))
    const path = join(home, 'Library', 'Keychains', 'planaria-test.keychain-db')
    const run = vi.fn((_file: string, _args: string[], _options: { env: Record<string, string> }) => '"' + path + '"')
    try {
      expect(testKeychain(home, { platform: 'darwin', run })).toBe(path)
      for (const [, , options] of run.mock.calls) expect(options.env).toEqual({ HOME: home, PATH: '/usr/bin:/bin' })
      // Unlocked before anything else touches it: a locked keychain opens a password dialog.
      expect(run.mock.calls.slice(0, 2).map(call => call[1][0])).toEqual(['create-keychain', 'unlock-keychain'])
      run.mockClear()
      for (const other of [homedir(), '/']) expect(() => testKeychain(other, { platform: 'darwin', run })).toThrow('temporary home')
      expect(testKeychain(home, { platform: 'linux', run })).toBeUndefined()
      expect(run).not.toHaveBeenCalled()
    } finally { rmSync(home, { recursive: true, force: true }) }
  })
})

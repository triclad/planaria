import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openProfileKeychain } from '../src/main/terminals/profile-keychain'

const temp: string[] = []
function profile() {
  // The app data folder on a Mac has a space in its path.
  const root = join(realpathSync(mkdtempSync(join(tmpdir(), 'profile-keychain-'))), 'App Data')
  temp.push(join(root, '..'))
  const home = join(root, 'home')
  mkdirSync(home, { recursive: true })
  return { root, env: { HOME: home }, path: join(home, 'Library', 'Keychains', 'planaria.keychain-db') }
}
function store() {
  const saved = new Map<string, string>()
  return { saved, get: (key: string) => saved.get(key), set: (key: string, value: unknown) => { saved.set(key, String(value)) } }
}
afterEach(() => { for (const path of temp.splice(0)) rmSync(path, { recursive: true, force: true }) })

describe('profile keychain', () => {
  it.skipIf(process.platform === 'win32')('creates one keychain per profile and keeps its password out of arguments', () => {
    const p = profile()
    const secrets = store()
    const calls: { args: string[]; input?: string }[] = []
    const run = (args: string[], env: NodeJS.ProcessEnv, input?: string) => {
      expect(env).toEqual({ HOME: p.env.HOME, PATH: '/usr/bin:/bin' })
      calls.push({ args, input })
      if (input?.startsWith('create-keychain')) writeFileSync(p.path, '')
      return args[0] === 'default-keychain' ? '"' + p.path + '"' : ''
    }
    expect(openProfileKeychain(p, secrets, run, 'darwin')).toBe(true)
    const password = [...secrets.saved.values()][0]
    expect(password).toMatch(/^[a-f0-9]{48}$/)
    expect(calls.flatMap(c => c.args).join(' ')).not.toContain(password)
    calls.length = 0
    expect(openProfileKeychain(p, secrets, run, 'darwin')).toBe(true)
    expect(calls.some(c => c.input?.startsWith('create-keychain'))).toBe(false)
    expect(calls.some(c => c.input === 'unlock-keychain -p ' + password + ' "' + p.path + '"\n')).toBe(true)
  })

  it('never replaces a keychain without its password, follows a link or runs in the owner’s home', () => {
    const none = () => { throw Error('No command expected') }
    const lost = profile()
    mkdirSync(join(lost.path, '..'), { recursive: true })
    writeFileSync(lost.path, 'kept')
    expect(openProfileKeychain(lost, store(), none, 'darwin')).toBe(false)
    const linked = profile()
    const target = profile()
    mkdirSync(join(linked.env.HOME, 'Library'))
    symlinkSync(target.root, join(linked.env.HOME, 'Library', 'Keychains'), 'junction')
    expect(openProfileKeychain(linked, store(), none, 'darwin')).toBe(false)
    expect(openProfileKeychain({ root: join(homedir(), '..'), env: { HOME: homedir() } }, store(), none, 'darwin')).toBe(false)
    expect(openProfileKeychain(profile(), store(), none, 'linux')).toBe(true)
  })

  it('reports a keychain that does not open', () => {
    expect(openProfileKeychain(profile(), store(), () => { throw Error('locked') }, 'darwin')).toBe(false)
  })

  it.skipIf(process.platform !== 'darwin')('saves entries that other profiles and the owner cannot find, and opens again after a lock', () => {
    const a = profile()
    const b = profile()
    const secrets = store()
    const run = (home: string, args: string[]) => execFileSync('/usr/bin/security', args,
      { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const owner = () => run(homedir(), ['default-keychain']) + run(homedir(), ['list-keychains'])
    const before = owner()
    expect(openProfileKeychain(a, secrets)).toBe(true)
    expect(openProfileKeychain(b, store())).toBe(true)
    expect(existsSync(a.path)).toBe(true)
    const find = ['find-generic-password', '-w', '-s', 'planaria-keychain-test']
    run(a.env.HOME, ['add-generic-password', '-a', 'test', '-s', 'planaria-keychain-test', '-w', 'example'])
    run(a.env.HOME, ['lock-keychain', a.path])
    expect(openProfileKeychain(a, secrets)).toBe(true)
    expect(run(a.env.HOME, find).trim()).toBe('example')
    expect(() => run(b.env.HOME, find)).toThrow()
    expect(() => run(homedir(), find)).toThrow()
    expect(owner()).toBe(before)
  })
})

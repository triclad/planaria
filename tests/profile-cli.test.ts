import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkedIdentity, cliRows } from '../src/main/domain/cli'
import { CliIdentity } from '../src/main/integrations/cli-identity'
import { cliAccounts } from '../src/main/terminals/profile-cli'
import { profileRuntime } from '../src/main/terminals/profile-env'

let root: string
beforeEach(() => { root = join(realpathSync(mkdtempSync(join(tmpdir(), 'planaria-cli-'))), 'Application Support') })
afterEach(() => rmSync(join(root, '..'), { recursive: true, force: true }))
const open = (id: string) => profileRuntime(join(root, id), { id, name: id })
const put = (path: string, text: string) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text) }
const posix = process.platform !== 'win32'

describe('command line accounts of a profile', () => {
  it('gives each profile its own commit author and refuses to guess one', async () => {
    const a = open('sun'), b = open('moon')
    const desk = new CliIdentity({ root: a.root, env: a.env, others: () => [] })
    expect((await desk.view()).git).toBeUndefined()
    expect((await desk.save({ name: ' Sun ', email: 'sun@example.invalid' })).git).toEqual({ name: 'Sun', email: 'sun@example.invalid' })
    const git = (env: NodeJS.ProcessEnv, ...args: string[]) => execFileSync('git', args, { env, cwd: env.HOME, encoding: 'utf8', stdio: 'pipe' })
    for (const { env } of [a, b]) git(env, 'init', '--quiet', 'repo')
    const commit = (env: NodeJS.ProcessEnv) => git(env, '-C', join(env.HOME!, 'repo'), 'commit', '--quiet', '--allow-empty', '-m', 'one')
    commit(a.env)
    expect(git(a.env, '-C', join(a.env.HOME!, 'repo'), 'log', '-1', '--format=%an %ae').trim()).toBe('Sun sun@example.invalid')
    expect(() => commit(b.env)).toThrow()
    // A second start keeps what the owner saved.
    open('sun')
    expect((await desk.view()).git?.name).toBe('Sun')
    expect(readFileSync(join(a.env.HOME!, '.gitconfig'), 'utf8').match(/\[include\]/g)).toHaveLength(1)
  })

  it('reaches GitHub with the sign-in of the profile until it has a key of its own', async () => {
    const { root: dir, env } = open('sun')
    const url = () => execFileSync('git', ['ls-remote', '--get-url', 'git@github.com:paper/kite.git'], { env, cwd: env.HOME, encoding: 'utf8' }).trim()
    expect(url()).toBe('https://github.com/paper/kite.git')
    expect(execFileSync('git', ['config', '--get-urlmatch', 'credential.helper', 'https://github.com/paper/kite.git'], { env, cwd: env.HOME, encoding: 'utf8' }).trim())
      .toBe('!gh auth git-credential')
    put(join(env.HOME!, '.ssh', 'id_ed25519'), 'fixture')
    expect((await new CliIdentity({ root: dir, env, others: () => [] }).view()).keys).toBe(1)
    expect(url()).toBe('git@github.com:paper/kite.git')
  })

  it.runIf(posix && existsSync('/usr/bin/ssh'))('never offers the personal SSH keys or hosts of the computer’s user', () => {
    const { root: dir, env } = open('sun')
    put(join(env.HOME!, '.ssh', 'config'), 'Host kite\n  HostName kite.example.invalid\n')
    const shown = execFileSync(join(dir, 'bin', 'ssh'), ['-G', 'kite'], { env, encoding: 'utf8' }).split('\n')
    const files = shown.filter(line => /^(identityfile|userknownhostsfile) /.test(line))
    expect(shown).toContain('hostname kite.example.invalid')
    expect(files.length).toBeGreaterThan(1)
    for (const line of files) {
      expect(line).toContain(env.HOME)
      expect(line).not.toContain('~')
      expect(line).not.toContain(join(homedir(), '.ssh'))
    }
    expect(env.GIT_SSH).toBe(join(dir, 'bin', 'ssh'))
  })

  it.runIf(posix && existsSync('/usr/bin/ssh-keygen'))('makes a new key inside the profile', () => {
    const { root: dir, env } = open('sun')
    execFileSync(join(dir, 'bin', 'ssh-keygen'), ['-q', '-t', 'ed25519', '-N', '', '-C', 'kite'], { env, stdio: 'pipe' })
    expect(existsSync(join(env.HOME!, '.ssh', 'id_ed25519.pub'))).toBe(true)
    const named = join(env.HOME!, 'other')
    execFileSync(join(dir, 'bin', 'ssh-keygen'), ['-q', '-t', 'ed25519', '-N', '', '-f', named], { env, stdio: 'pipe' })
    expect(existsSync(named)).toBe(true)
  })

  it('reads account names only, and tells which profiles share one', async () => {
    const a = open('sun'), b = open('moon')
    put(join(a.env.HOME!, '.config/gh/hosts.yml'), 'github.com:\n    users:\n        paper:\n            oauth_token: private-value\n    oauth_token: private-value\n    user: paper\n')
    for (const { env } of [a, b]) put(join(env.HOME!, '.config/gcloud/configurations/config_default'), '[core]\naccount = Kite@example.invalid\n')
    put(join(b.env.HOME!, '.claude/.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'moon@example.invalid' } }))
    expect(cliAccounts(a.env.HOME!)).toEqual({ github: 'paper', gcp: 'Kite@example.invalid' })
    const view = await new CliIdentity({ root: a.root, env: a.env, others: () => [{ name: 'Moon', home: b.env.HOME! }] }).view()
    expect(view.rows).toEqual([{ id: 'github', account: 'paper', shared: [] }, { id: 'gcp', account: 'Kite@example.invalid', shared: ['Moon'] }, { id: 'claude', shared: [] }])
    expect(JSON.stringify(view)).not.toContain('private-value')
    expect(cliRows({}, [{ name: 'Moon', accounts: {} }]).every(row => !row.shared.length)).toBe(true)
  })

  it('suggests GitHub’s private address and rejects anything that is not an identity', async () => {
    const { root: dir, env } = open('sun')
    put(join(dir, 'bin', 'gh'), '#!/bin/sh\n')
    execFileSync('chmod', ['700', join(dir, 'bin', 'gh')])
    let answer = JSON.stringify({ id: 42, login: 'paper', name: null })
    const desk = new CliIdentity({ root: dir, env, others: () => [], run: async () => answer })
    expect(await desk.suggest()).toEqual({ name: 'paper', email: '42+paper@users.noreply.github.com' })
    answer = 'signed out: private-value'
    await expect(desk.suggest()).rejects.toThrow('Sign in to GitHub in this profile first.')
    for (const bad of [undefined, { name: '', email: 'a@b' }, { name: 'a\nb', email: 'a@b' }, { name: 'a', email: 'none' }]) expect(() => checkedIdentity(bad)).toThrow('commits')
  })
})

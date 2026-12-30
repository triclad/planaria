import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { unfinished } from '../src/main/domain/leaving'
import { PlanariaService } from '../src/main/service'
import { StateStore } from '../src/main/settings/store'
import { signInState, terminalRequest } from '../src/main/domain/terminal'
import { signInAssistant, terminalProgram } from '../src/main/terminals/panel'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { PtyManager, type PtyFactory } from '../src/main/terminals/pty-manager'
import { localSetup } from '../src/main/integrations/local-setup'
import { localToolEnvironment, rememberProgram } from '../src/main/integrations/tool-folders'

const roots: string[] = []
afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true })
})
const windows = process.platform === 'win32'
const programName = (name: string) => windows ? name + (name === 'gcloud' ? '.cmd' : '.exe') : name
const executable = (dir: string, name: string) => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, programName(name))
  writeFileSync(file, 'fixture', { mode: 0o700 })
  return file
}

function fixture(named = true) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'terminal-test-')))
  roots.push(root)
  const runtime = named ? profileRuntime(root, { id: 'paper', name: 'Paper' },
    { PATH: '', GH_TOKEN: 'parent-only', SSH_AUTH_SOCK: 'parent-only' }) : undefined
  const children: Array<{
    file: string; args: string[]; options: Parameters<PtyFactory['spawn']>[2]
    process?: string
    write: ReturnType<typeof vi.fn>; kill: ReturnType<typeof vi.fn>; resize: ReturnType<typeof vi.fn>
    output: (s: string) => void; exit: (result: { exitCode: number }) => void
  }> = []
  const manager = new PtyManager({
    spawn(file, args, options) {
      const child: typeof children[number] = { file, args, options, write: vi.fn(), kill: vi.fn(), resize: vi.fn(), output() {}, exit() {} }
      children.push(child)
      return { ...child, get process() { return child.process ?? file },
        onData(fn: typeof child.output) { child.output = fn },
        onExit(fn: typeof child.exit) { child.exit = fn }
      } as never
    }
  }, { changed: vi.fn(), data: vi.fn() }, '/bin/sh', runtime)
  const store = new StateStore(join(root, 'state.json'))
  const service = new PlanariaService(store, manager, root)
  const repo = join(root, 'Paper repo')
  const worktree = join(root, 'Paper task')
  for (const dir of [repo, worktree]) mkdirSync(dir)
  store.update(state => {
    state.products.push({ id: 'example', name: 'Paper', addedAt: '', repoPath: repo },
      { id: 'other', name: 'Other', addedAt: '', repoPath: join(root, 'other') })
    state.workspaces.push({ productId: 'example', id: 'task', name: 'Task', path: worktree, branch: 'feature', baseRef: 'main', createdAt: '' })
  })
  return { root, children, runtime, manager, store, service, repo, worktree }
}

describe('profile assistant sign-in', () => {
  it('allows only known agents in a named profile', () => {
    const { manager, children } = fixture()
    for (const name of ['sh', 'claude; command', 'toString', '', undefined, { cmd: 'codex' }])
      expect(() => signInAssistant(manager, name)).toThrow()
    expect(() => signInAssistant(fixture(false).manager, 'claude')).toThrow()
    expect(children).toHaveLength(0)
  })
  it.each(['claude','codex'] as const)('launches only the %s sign-in command and never resumes it as a shell', agent => {
    const { manager, runtime, children, root, service } = fixture()
    const bin = join(root, 'fixture-bin')
    const file = executable(bin, agent)
    runtime!.env.PATH = bin
    const row = signInAssistant(manager,agent)
    expect(signInAssistant(manager,agent).id).toBe(row.id)
    expect(children).toHaveLength(1)
    const child = children[0]
    expect(child.file).toBe(file)
    expect(child.args).toEqual(agent === 'claude' ? ['auth','login'] : ['login'])
    expect(child.options.env.HOME).toBe(runtime!.env.HOME)
    expect(child.options.env.PLANARIA_SETUP_KEY).toBeUndefined()
    expect(child.options.env.GH_TOKEN).toBeUndefined()
    expect(row.panel?.assistantLogin).toBe(agent)
    child.exit({ exitCode: 0 })
    expect(() => service.resumeSession(row.id)).toThrow()
  })
})

describe('sign-in outcome', () => {
  it('reports success once, and says when a finished sign-in takes no more codes', () => {
    const { manager, runtime, children, root } = fixture()
    const bin = join(root, 'fixture-bin')
    executable(bin, 'claude')
    runtime!.env.PATH = bin
    const finished = vi.fn()
    const first = signInAssistant(manager, 'claude', finished)
    expect(signInState(first)).toBe('waiting')
    manager.write(first.id, 'example-code')
    expect(children[0].write).toHaveBeenCalledWith('example-code')
    children[0].exit({ exitCode: 1 })
    expect(finished).not.toHaveBeenCalled()
    expect(signInState(first)).toBe('failed')
    manager.write(first.id, 'late-code')
    expect(children[0].write).toHaveBeenCalledTimes(1)

    const second = signInAssistant(manager, 'claude', finished)
    expect(second.id).not.toBe(first.id)
    children[1].exit({ exitCode: 0 })
    expect(finished).toHaveBeenCalledTimes(1)
    expect(signInState(second)).toBe('done')
  })
  it('counts a stopped sign-in as unfinished and ignores other terminals', () => {
    const { manager, runtime, children, root, service } = fixture()
    const bin = join(root, 'fixture-bin')
    executable(bin, 'claude')
    runtime!.env.PATH = bin
    const finished = vi.fn()
    const row = signInAssistant(manager, 'claude', finished)
    manager.kill(row.id)
    children[0].exit({ exitCode: 0 })
    expect(signInState(row)).toBe('failed')
    expect(finished).not.toHaveBeenCalled()
    expect(signInState(service.openTerminal({}))).toBeUndefined()
  })
})

describe('terminal panel', () => {
  it('opens Local before profile setup and never persists commands or process output', () => {
    const { manager, service, children, store } = fixture(false)
    const before = store.read()
    const shell = service.openTerminal({})
    expect(shell).toMatchObject({ agent: 'shell', workspaceId: 'local', panel: { directory: homedir(), shell: 'sh' } })
    expect(shell.profileId).toBeUndefined()
    expect(children[0]).toMatchObject({ file: '/bin/sh', args: ['-l'], options: { cwd: homedir() } })
    manager.write(shell.id, 'printf example-input\r')
    expect(children[0].write).toHaveBeenCalledWith('printf example-input\r')
    children[0].output('example-output')
    expect(manager.snapshot(shell.id).text).toBe('example-output')
    expect(JSON.stringify(manager.list())).not.toMatch(/example-input|example-output/)
    expect(store.read()).toEqual(before)
  })

  it.each(['ioctl(2) failed, EBADF', 'ioctl(2) failed, ENOTTY', 'ioctl(2) failed, EIO', 'Cannot resize a pty that has already exited'])(
    'keeps output and the real exit code when resize races with process exit (%s)', message => {
      const { manager, children, service } = fixture()
      const shell = service.openTerminal({})
      const child = children[0]
      child.output('before exit')
      child.resize.mockImplementationOnce(() => { throw new Error(message) })
      expect(() => manager.resize(shell.id, 120, 24)).not.toThrow()
      expect(child.kill).not.toHaveBeenCalled()
      child.output(' · final line')
      child.exit({ exitCode: 7 })
      expect(manager.snapshot(shell.id).text).toBe('before exit · final line')
      expect(manager.list()[0]).toMatchObject({ exitCode: 7, status: 'failed' })
      manager.resize(shell.id, 100, 20)
      expect(child.resize).toHaveBeenCalledTimes(1)
    })

  it('validates terminal dimensions and preserves unrelated resize errors', () => {
    const { manager, children, service } = fixture()
    const shell = service.openTerminal({})
    for (const n of [0, -1, 1.5, Infinity, NaN, 65536]) {
      manager.resize(shell.id, n, 12)
      manager.resize(shell.id, 48, n)
    }
    const child = children[0]
    expect(child.resize).not.toHaveBeenCalled()
    manager.resize(shell.id, 80, 16)
    expect(child.resize).toHaveBeenCalledWith(80, 16)
    child.resize.mockImplementationOnce(() => { throw new Error('unexpected resize failure') })
    expect(() => manager.resize(shell.id, 100, 20)).toThrow('unexpected resize failure')
    manager.kill(shell.id)
    manager.resize(shell.id, 108, 32)
    expect(child.resize).toHaveBeenCalledTimes(2)
  })

  it('uses the profile shell and credentials directory without importing parent credentials', () => {
    const { root, children, service, runtime } = fixture()
    const shell = service.openTerminal({})
    expect(shell).toMatchObject({ profileId: 'paper', workspaceId: 'profile',
      panel: { directory: join(root, 'home', 'work'), shell: basename(runtime!.env.SHELL!) } })
    expect(children[0].file).toBe(runtime!.env.SHELL)
    expect(children[0].options.env).toMatchObject({ HOME: join(root, 'home'), GH_CONFIG_DIR: join(root, 'home', '.config', 'gh') })
    expect(children[0].options.env).not.toHaveProperty('GH_TOKEN')
    expect(children[0].options.env).not.toHaveProperty('SSH_AUTH_SOCK')
    expect(() => service.resumeSession(shell.id)).toThrow(/finished/)
    children[0].exit({ exitCode: 1 })
    const next = service.resumeSession(shell.id)
    expect(next.panel).toEqual(shell.panel)
    expect(next.id).not.toBe(shell.id)
  })

  it('resolves product and worktree IDs within a desktop and checks again on reopen', () => {
    const { service, children, repo, worktree } = fixture()
    const shell = service.openTerminal({ product: 'example' })
    const task = service.openTerminal({ product: 'example', workspace: 'task' })
    expect(children.map(child => child.options.cwd)).toEqual([repo, worktree])
    expect(task.workspaceId).toEqual('task')
    expect(() => service.openTerminal({ product: 'other', workspace: 'task' })).toThrow(/not available/)
    expect(() => service.openTerminal({ product: 'missing' })).toThrow(/not available/)
    expect(() => service.openTerminal({ product: 'example', workspace: '../path' })).toThrow(/not available/)
    expect(children).toHaveLength(2)
    expect(() => service.checkIdle('other')).not.toThrow()
    children[1].exit({ exitCode: 0 })
    expect(() => service.checkIdle('example')).toThrow(/Stop/)
    children[0].exit({ exitCode: 0 })
    service.removeProduct('example')
    expect(() => service.resumeSession(shell.id)).toThrow(/not available/)
    expect(() => service.resumeSession(task.id)).toThrow(/not available/)
  })

  it('rejects arbitrary shell lines, paths, cross-profile selectors, and invalid check keys', () => {
    const { service, children } = fixture()
    for (const raw of [null, [], false, '', 1, undefined, { command: 'pwd' }, { cwd: '/tmp' }, { profile: 'other' },
      { env: {} }, { workspace: 'task' }, { product: false }, { workspace: '' }, { check: 'status' },
      { check: ['git'] }, { check: null }, { check: 'toString' }, { check: '__proto__' }, { check: 'git\nwhoami' },
      { check: 'git', args: ['add'] }])
      expect(() => service.openTerminal(raw)).toThrow(/Invalid terminal request/)
    expect(terminalRequest({ check: 'github' })).toMatchObject({ check: 'github' })
    expect(children).toHaveLength(0)
  })

  it('offers explicit Claude Code and Codex version checks that do not start an agent session', () => {
    const { root, manager, service, children } = fixture()
    for (const check of ['claude', 'codex']) {
      const file = executable(join(root, 'bin'), check)
      const result = service.openTerminal({ check })
      expect(result.agent).toBe('shell')
      expect(result.program).toBe(check + ' --version')
      const child = children.at(-1)!
      expect(child).toMatchObject({ file, args: ['--version'], options: { env: { DISABLE_AUTOUPDATER: '1' } } })
      manager.write(result.id, 'ignored')
      expect(child.write).not.toHaveBeenCalled()
    }
  })

  it('runs checks as separate read-only processes and preserves pending shell input and exit codes', () => {
    const { root, manager, service, children } = fixture()
    const git = executable(join(root, 'bin'), 'git')
    const shell = service.openTerminal({})
    manager.write(shell.id, 'pending')
    const result = service.openTerminal({ product: 'example', check: 'status' })
    expect(children[1]).toMatchObject({ file: git, args: ['--no-optional-locks', 'status', '--short', '--branch'] })
    manager.write(result.id, 'ignored')
    children[1].output('http://localhost:8800\n')
    children[1].exit({ exitCode: 17 })
    expect(result.preview).toBeUndefined()
    expect(result).toMatchObject({ status: 'failed', exitCode: 17 })
    const retry = service.resumeSession(result.id)
    expect(children[2].args).toEqual(children[1].args)
    expect(retry.panel).toEqual(result.panel)
    expect(children[1].write).not.toHaveBeenCalled()
    expect(children[0].write.mock.calls).toEqual([['pending']])
    expect(shell.endedAt).toBeUndefined()
  })

  it.skipIf(windows)('warns at quit about foreground work in a hidden panel, without collecting the command', () => {
    const { children, manager, service } = fixture()
    service.openTerminal({})
    expect(manager.panelCommands()).toBe(0)
    children[0].process = 'a-long-task'
    expect(manager.panelCommands()).toBe(1)
    const work = unfinished([{ sessions: manager.list(), busy: { panelCommands: manager.panelCommands() } }])
    expect(work).toEqual([{ text: 'Closing will interrupt {count} terminal command(s).', params: { count: 1 } }])
    children[0].exit({ exitCode: 0 })
    expect(manager.panelCommands()).toBe(0)
  })

  it('uses the approved GitHub CLI and refuses a changed executable even if a fallback is installed', async () => {
    const { root, runtime, service, children } = fixture()
    const file = executable(join(root, 'selected tool'), 'gh')
    executable(join(root, 'bin'), 'gh')
    await rememberProgram('gh', runtime!.env, file, async () => true)
    service.openTerminal({ check: 'github' })
    expect(children[0]).toMatchObject({ file, args: ['--version'], options: { env: { GH_NO_UPDATE_NOTIFIER: '1' } } })
    writeFileSync(file, 'new version')
    expect(() => service.openTerminal({ check: 'github' })).toThrow(/Tool not found/)
    expect(children).toHaveLength(1)
  })

  it('shares the desktop installer paths with Local checks without changing the system PATH', () => {
    const { root } = fixture(false)
    const system = { HOME: root, LOCALAPPDATA: root, PATH: 'relative' }
    const sdk = windows ? join(root, 'Google', 'Cloud SDK', 'google-cloud-sdk') : join(root, 'google-cloud-sdk')
    const file = executable(join(sdk, 'bin'), 'gcloud')
    const python = executable(join(sdk, 'platform', 'bundledpython'), 'python')
    mkdirSync(join(sdk, 'lib'))
    writeFileSync(join(sdk, 'lib', 'gcloud.py'), 'fixture')
    const env = localToolEnvironment(system)
    expect(localSetup(undefined, system).services.gcp.installed).toBe(true)
    expect(terminalProgram('google', env)?.file).toBe(windows ? python : file)
    expect(env.PATH).not.toContain('relative')
    expect(system.PATH).toBe('relative')
  })

  it('keeps checks independent of shell parsing and handles a missing program', () => {
    const { root } = fixture()
    const dir = join(root, 'bin with spaces')
    const env = { PATH: dir }
    expect(terminalProgram('google', env)).toBeUndefined()
    const node = executable(dir, 'node')
    expect(terminalProgram('node', env)).toMatchObject({ file: node, args: ['--version'] })
    const sdk = executable(dir, 'gcloud')
    const python = executable(join(root, 'platform', 'bundledpython'), 'python')
    mkdirSync(join(root, 'lib'))
    const script = join(root, 'lib', 'gcloud.py')
    writeFileSync(script, 'fixture')
    expect(terminalProgram('google', env)).toMatchObject({ file: windows ? python : sdk,
      args: windows ? [script, '--version'] : ['--version'] })
  })
})

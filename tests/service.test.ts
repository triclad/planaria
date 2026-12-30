import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PlanariaService } from '../src/main/service'
import { StateStore } from '../src/main/settings/store'
import { PtyManager, type PtyFactory } from '../src/main/terminals/pty-manager'

function fakePty() {
  const spawned: { file: string; args: string[]; cwd: string }[] = []
  const exits: (() => void)[] = []
  const factory: PtyFactory = {
    spawn(file, args, options) {
      spawned.push({ file, args, cwd: options.cwd })
      return {
        onData: () => ({ dispose() {} }),
        onExit: (cb: (event: { exitCode: number }) => void) => { exits.push(() => cb({ exitCode: 0 })) },
        write() {}, resize() {}, kill() {}
      } as never
    }
  }
  return { factory, spawned, exits }
}

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'planaria-prod-'))
  const g = (...args: string[]): void => void execFileSync('git', args, { cwd: dir })
  g('init', '-q', '-b', 'main')
  g('config', 'user.email', 'test@example.invalid')
  g('config', 'user.name', 'Test')
  writeFileSync(join(dir, 'index.html'), '<h1>example</h1>\n')
  g('add', '.')
  g('commit', '-q', '-m', 'init')
  return dir
}

describe('Planaria service', () => {
  it('requires fresh authorization instead of resuming an MCP review with wider permissions', () => {
    const { factory, exits, spawned } = fakePty()
    const tmp = mkdtempSync(join(tmpdir(), 'planaria-review-'))
    const manager = new PtyManager(factory, { data() {}, changed() {} }, '/bin/zsh')
    const service = new PlanariaService(new StateStore(join(tmp, 's.json')), manager, tmp)
    const session = manager.start('profile', tmp, 'claude', 'Review', 100, 30,
      { resourceServer: { name: 'reports', url: 'https://reports.example.invalid/mcp' } })
    exits[0]()
    expect(() => service.resumeSession(session.id)).toThrow('Resources')
    expect(spawned).toHaveLength(1)
  })
  it('adds a product, starts a task in a new worktree and runs the agent there through a login shell', async () => {
    const { factory, spawned } = fakePty()
    const tmp = mkdtempSync(join(tmpdir(), 'planaria-state-'))
    const service = new PlanariaService(
      new StateStore(join(tmp, 'planaria.json')),
      new PtyManager(factory, { data() {}, changed() {} }, '/bin/zsh'),
      join(tmp, 'workspaces')
    )
    const product = await service.addProduct(repo(), 'Example Shop')
    expect(product.id).toBe('example-shop')
    expect((await service.addProduct(product.repoPath)).id).toBe('example-shop') // same repo, same product

    const { workspace, session } = await service.startTask(product.id, 'Add analytics', 'claude', "add GA4; don't commit keys")
    expect(workspace.branch).toBe('planaria/add-analytics')
    expect(session.agent).toBe('claude')
    expect(spawned[0]).toMatchObject({ file: '/bin/zsh', args: ['-l', '-c', expect.stringMatching(/^exec claude --session-id [a-f0-9-]{36} -- 'add GA4; don'\\''t commit keys'$/)], cwd: workspace.path })
    expect(service.listWorkspaces(product.id)).toHaveLength(1)

    service.startSession(workspace.id, 'shell')
    expect(spawned[1].args).toEqual(['-l'])
    expect(() => service.startSession(workspace.id, 'rm' as never)).toThrow()
  })

  it.each(['claude', 'codex'] as const)('reopens the %s picker in the same worktree without repeating a task', async (agent) => {
    const { factory, spawned, exits } = fakePty()
    const tmp = mkdtempSync(join(tmpdir(), 'planaria-resume-'))
    const service = new PlanariaService(new StateStore(join(tmp, 's.json')), new PtyManager(factory, { data() {}, changed() {} }, '/bin/zsh'), tmp)
    const product = await service.addProduct(repo())
    const { session, workspace } = await service.startTask(product.id, 'feature', agent, 'original request')
    expect(() => service.resumeSession(session.id)).toThrow('finished')
    exits[0]()
    const resumed = service.resumeSession(session.id)
    expect(resumed.workspaceId).toBe(workspace.id)
    expect(resumed.id).not.toBe(session.id)
    expect(spawned[1].cwd).toBe(workspace.path)
    expect(spawned[1].args[2]).toBe(agent === 'claude' ? 'exec claude --resume' : 'exec codex resume')
    if (agent === 'claude') {
      const again = service.resumeSession(session.id, true)
      expect(spawned[2].args[2]).toBe('exec claude --resume ' + session.id)
      expect(again.conversation).toBe(session.id)
    }
  })

  it('binds the approved selection to one product and account and keeps it out of state and argv', async () => {
    const { factory, spawned, exits } = fakePty()
    const tmp = mkdtempSync(join(tmpdir(), 'planaria-share-'))
    const store = new StateStore(join(tmp, 's.json'))
    const service = new PlanariaService(store, new PtyManager(factory, { data() {}, changed() {} }, '/bin/zsh'),
      join(tmp, 'work'), undefined, undefined, { filesRoot: join(tmp, 'files') })
    const product = await service.addProduct(repo())
    service.setExpectedAccount(product.id, 'owner@example.invalid')
    const origin = 'https://console.example.invalid'
    const { code } = await service.requestTab(product.id, origin)
    const [port, token] = code.split('.')
    const selection = 'Wednesday report'
    try {
      await fetch('http://127.0.0.1:' + port + '/share', {
        method: 'POST', body: JSON.stringify({ origin, selection }),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, Origin: 'chrome-extension://' + 'a'.repeat(32) }
      })
      expect(service.tabReady(code)).toBe(true)
      await expect(service.startTabTask('different', code, 'report', 'codex', '')).rejects.toThrow('account changed')
      service.setExpectedAccount(product.id, 'different@example.invalid')
      await expect(service.startTabTask(product.id, code, 'report', 'codex', '')).rejects.toThrow('account changed')
      expect(service.listWorkspaces(product.id)).toHaveLength(0)
      service.setExpectedAccount(product.id, 'owner@example.invalid')
      const { session } = await service.startTabTask(product.id, code, 'report', 'codex', 'Summarize')
      exits[0]()
      expect(() => service.resumeSession(session.id)).toThrow('browser task')
      expect(session.sharedOrigin).toBe(origin)
      expect(service.tabReady(code)).toBe(false)
      expect(spawned[0].args[2]).toContain('planaria_tab.read_selection')
      for (const value of [selection, token]) {
        expect(JSON.stringify([spawned, store.read(), session])).not.toContain(value)
      }
    } finally {
      service.cancelTab()
    }
  })

  it('refuses a folder that is not a git repository', async () => {
    const { factory } = fakePty()
    const tmp = mkdtempSync(join(tmpdir(), 'planaria-state-'))
    const service = new PlanariaService(new StateStore(join(tmp, 's.json')), new PtyManager(factory, { data() {}, changed() {} }, '/bin/zsh'), tmp)
    await expect(service.addProduct(tmp)).rejects.toThrow('not a git repository')
  })
})

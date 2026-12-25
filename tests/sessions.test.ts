import { describe, expect, it, vi } from 'vitest'
import { PtyManager, type PtyFactory, type StartOptions } from '../src/main/terminals/pty-manager'

function fixture(options: StartOptions = {}) {
  let output!: (text: string) => void
  let exit!: (event: { exitCode: number; signal?: number }) => void
  const pty = {
    onData(cb: typeof output) { output = cb },
    onExit(cb: typeof exit) { exit = cb },
    kill: vi.fn(), write: vi.fn(), resize: vi.fn()
  }
  const factory: PtyFactory = { spawn: () => pty as never }
  const changed = vi.fn()
  const manager = new PtyManager(factory, { data: vi.fn(), changed }, '/bin/sh')
  const onEnd = vi.fn()
  const { id } = manager.start('w', '/work', 'codex', undefined, 80, 24, { ...options, onEnd })
  const status = () => manager.list()[0].status
  return { manager, pty, output, exit, id, status, changed, onEnd }
}

describe('terminal sessions', () => {
  it.each([undefined, 'login', 'signup', 'verify'] as const)('recognizes a split assistant error for account action %s', action => {
    const { manager, output, exit } = fixture({ connectionTask: { id: 'github', task: 'account' }, connectionAction: action })
    output('\x1b[31mNot log')
    output('ged in · Please run /login\x1b[0m')
    exit({ exitCode: 1 })
    expect(manager.list()[0].assistantNeedsLogin).toBe(true)
    expect(manager.list()[0].connectionAction).toBe(action)
    expect(JSON.stringify(manager.list())).not.toContain('/login')
  })

  it('keeps ordinary terminals and completed handoffs out of assistant sign-in recovery', () => {
    for (const options of [{}, { connectionTask: { id: 'github', task: 'account' } }] as const) {
      const { manager, id, output, exit } = fixture(options)
      manager.reportConnection(id, 'opened')
      output('Please run /login')
      exit({ exitCode: 1 })
      expect(manager.list()[0].assistantNeedsLogin).toBeUndefined()
    }
  })

  it('reports input requests without treating silence or title changes as a prompt', () => {
    const { manager, output, id, status } = fixture()
    expect(status()).toBe('running')
    output('\x1b]0;Building…\x07')
    expect(status()).toBe('running')
    output('\x1b]13')
    output('3;B\x1b\\')
    expect(status()).toBe('waiting')
    manager.write(id, 'ok\r')
    expect(status()).toBe('running')
    output('Proceed? [y/N] ')
    expect(status()).toBe('waiting')
    output('\x1b]133;C\x07')
    expect(status()).toBe('running')
  })

  it('keeps a stopped session readable and holds its lane until actual exit', () => {
    const { manager, pty, output, exit, id, status, onEnd } = fixture()
    output('hello')
    manager.kill(id)
    manager.kill(id)
    expect(pty.kill).toHaveBeenCalledTimes(1)
    expect(status()).toBe('stopping')
    expect(onEnd).not.toHaveBeenCalled()
    expect(() => manager.dismiss(id)).toThrow()
    output(' goodbye')
    exit({ exitCode: 1, signal: 1 })
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(status()).toBe('stopped')
    expect(manager.snapshot(id)).toMatchObject({ text: 'hello goodbye', sequence: 2 })
    manager.write(id, 'ignored')
    manager.resize(id, 10, 10)
    expect(pty.write).not.toHaveBeenCalled()
    expect(pty.resize).not.toHaveBeenCalled()
    manager.dismiss(id)
    expect(manager.list()).toEqual([])
  })

  it.each([[0, 0, 'ended'], [1, 0, 'failed'], [0, 9, 'failed']] as const)(
    'records exit code %i and signal %i as %s even for an immediate exit', (exitCode, signal, status) => {
      const { manager, exit, changed } = fixture()
      exit({ exitCode, signal })
      expect(manager.list()[0]).toMatchObject({ exitCode, status, endedAt: expect.any(String) })
      expect(changed).toHaveBeenCalledTimes(2)
    }
  )

  it('bounds the replay and keeps output out of metadata', () => {
    const { manager, output, id } = fixture()
    output('x'.repeat(600_000))
    output('tail')
    expect(manager.snapshot(id).text.length).toBeLessThanOrEqual(512 * 1024)
    expect(manager.snapshot(id).text.endsWith('tail')).toBe(true)
    expect(JSON.stringify(manager.list())).not.toContain('tail')
  })
})

describe('terminal replay', () => {
  it('delivers concurrent data exactly once, including output during attachment', async () => {
    const { attachTerminal } = await import('../src/renderer/src/terminal-stream')
    const chunks: string[] = []
    let send!: (id: string, chunk: string, n: number) => void
    const append = (text: string) => { chunks.push(text) }
    const off = vi.fn()
    const dispose = attachTerminal({
      onData: (cb) => { send = cb; return off },
      snapshot: async () => ({ text: 'before', sequence: 2, truncated: false })
    }, 'one', append, append, vi.fn())
    send('two', 'other', 1)
    send('one', 'before', 2)
    send('one', 'during', 3)
    await Promise.resolve()
    send('one', 'after', 4)
    dispose()
    send('one', 'late', 5)
    expect(chunks).toEqual(['before', 'during', 'after'])
    expect(off).toHaveBeenCalledOnce()
  })
})

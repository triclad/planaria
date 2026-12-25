import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { directCommand } from '../src/main/publish/commands'
import { defaultShell, nodeInTerminal, posixShell } from '../src/main/terminals/shells'
import { PtyManager, type PtyFactory } from '../src/main/terminals/pty-manager'

afterEach(() => vi.unstubAllEnvs())
const powershell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
function manager(shell: string) {
  const spawned: { file: string; args: string[] }[] = []
  const factory: PtyFactory = { spawn(file, args) {
    spawned.push({ file, args })
    return { onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} } as never
  } }
  return { pty: new PtyManager(factory, { data() {}, changed() {} }, shell), spawned }
}

it('opens PowerShell on Windows and a login shell elsewhere', () => {
  expect(defaultShell({ SYSTEMROOT: 'C:\\Windows' }, 'win32')).toMatch(/powershell\.exe$/)
  expect(posixShell('/bin/zsh')).toBe(true)
  expect(posixShell(powershell)).toBe(false)
  const { pty, spawned } = manager(powershell)
  pty.start('w', tmpdir(), 'shell', undefined, 80, 24)
  expect(spawned).toEqual([{ file: powershell, args: ['-NoLogo'] }])
})

it('starts an agent without a login shell and hands over quotes and line breaks unchanged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-path-'))
  const file = join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude')
  writeFileSync(file, '', { mode: 0o755 })
  vi.stubEnv('PATH', dir)
  const { pty, spawned } = manager(powershell)
  const brief = 'Add "notes" & don\'t break %PATH%\nsecond line'
  pty.start('w', dir, 'claude', brief, 80, 24)
  expect(spawned[0].file).toBe(file)
  expect(spawned[0].args.at(-1)).toBe(brief)
  expect(() => pty.start('w', dir, 'codex', brief, 80, 24)).toThrow('available agent')
})

it('follows npm’s command file on Windows to the program behind it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'npm-shim-'))
  const entry = join(dir, 'node_modules', '@example', 'agent', 'cli.js')
  mkdirSync(join(entry, '..'), { recursive: true })
  writeFileSync(entry, '')
  writeFileSync(join(dir, 'node.exe'), '')
  const shim = join(dir, 'agent.cmd')
  writeFileSync(shim, '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\@example\\agent\\cli.js" %*\r\n')
  if (process.platform === 'win32') expect(directCommand(shim, {})).toEqual({ file: join(dir, 'node.exe'), args: [entry] })
  writeFileSync(shim, '@echo off\r\ndel everything\r\n')
  expect(directCommand(shim, {})).toBeUndefined()
})

it('runs the app’s own Node through a console program on Windows only', () => {
  expect(nodeInTerminal(['--test', 'test.mjs'], '/opt/Planaria/planaria', 'linux')).toEqual({ file: '/opt/Planaria/planaria', args: ['--test', 'test.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } })
  const windows = nodeInTerminal(['server.mjs'], 'C:\\Users\\A (B)\\Planaria.exe', 'win32', { SYSTEMROOT: 'C:\\Windows' })
  expect(windows.file).toMatch(/cmd\.exe$/)
  expect(windows.args).toEqual(['/d', '/c', '%PLANARIA_NODE%', 'server.mjs'])
  expect(windows.env.PLANARIA_NODE).toBe('"C:\\Users\\A (B)\\Planaria.exe"')
  if (process.platform === 'win32') {
    const real = nodeInTerminal(['-p', '6*7'], process.execPath)
    expect(execFileSync(real.file, real.args, { env: { ...process.env, ...real.env } }).toString().trim()).toBe('42')
  }
})

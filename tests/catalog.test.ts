import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectAgents, launchArgv, shellQuote } from '../src/main/agents/catalog'
import { sessionCommand } from '../src/main/terminals/pty-manager'

describe('agent catalog', () => {
  it('passes the first prompt after -- so it is never read as a flag', () => {
    expect(launchArgv('claude', '- [ ] fix login')).toEqual(['claude', '--', '- [ ] fix login'])
    expect(launchArgv('codex', 'help')).toEqual(['codex', '--', 'help'])
    expect(launchArgv('claude')).toEqual(['claude'])
    expect(launchArgv('codex', '   ')).toEqual(['codex'])
  })

  it('quotes prompts for the shell', () => {
    expect(shellQuote('plain')).toBe('plain')
    expect(shellQuote("it's $HOME; rm -rf /")).toBe(`'it'\\''s $HOME; rm -rf /'`)
    expect(sessionCommand('claude', "don't break")).toBe(`claude -- 'don'\\''t break'`)
    expect(sessionCommand('shell')).toBeNull()
  })

  it.skipIf(process.platform === 'win32')('detects executables without launching a shell or running its startup files', async () => {
    const bin = mkdtempSync(join(tmpdir(), 'planaria agent-'))
    for (const name of ['claude', 'codex', 'gemini']) writeFileSync(join(bin, name), '#!/bin/sh\nexit 1', { mode: 0o700 })
    chmodSync(join(bin, 'codex'), 0o600)
    const calls: string[][] = []
    const found = await detectAgents('/bin/fish', { PATH: bin }, async (cmd, args) => {
      calls.push([cmd, ...args])
      return { ok: false, stdout: '' }
    })
    expect(found).toEqual({ claude: true, codex: false, gemini: false, opencode: false })
    expect(calls).toEqual([[join(bin, 'gemini'), '--version']])
  })

  it.skipIf(process.platform !== 'darwin')('does not mark a broken native OpenCode installation as available', async () => {
    const bin = mkdtempSync(join(tmpdir(), 'planaria app-'))
    const file = join(bin, 'opencode')
    writeFileSync(file, 'fixture', { mode: 0o700 })
    const calls: string[][] = []
    const found = await detectAgents('/bin/zsh', { PATH: bin }, async (cmd, args) => {
      calls.push([cmd, ...args])
      return { ok: cmd === '/usr/bin/file', stdout: 'Mach-O' }
    })
    expect(calls).toEqual([['/usr/bin/file', '-L', file], ['/usr/bin/codesign', '-v', file]])
    expect(found.opencode).toBe(false)
  })
})

import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentEnvironment } from '../src/main/agents/environment'
import { findProgram } from '../src/main/publish/commands'

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'agent directory '))
  const alias = join(home, '.nvm', 'alias')
  const pref = join(alias, 'default')
  mkdirSync(alias, { recursive: true })
  const version = (name: string, installed = true) => {
    const bin = join(home, '.nvm', 'versions', 'node', name, 'bin')
    mkdirSync(bin, { recursive: true })
    if (installed) symlinkSync(process.execPath, join(bin, 'node'))
    writeFileSync(join(bin, 'sample-cli'), '#!/bin/sh\nexit 0\n', { mode: 0o700 })
    return bin
  }
  const base = { HOME: join(home, 'separate'), PATH: '/bin:/usr/bin', PLANARIA_PROFILE_ID: 'test' }
  const bins = () => agentEnvironment(base, home).PATH!.split(delimiter)
  return { home, base, pref, version, bins }
}

describe.skipIf(process.platform === 'win32')('agent tools launched from the desktop', () => {
  it('uses the default major, respects numeric patch order, and keeps the profile environment independent', () => {
    const { home, base, pref, version, bins } = fixture()
    const old = version('v22.9.9'), current = version('v22.10.13'), other = version('v24.1.0')
    writeFileSync(pref, '22\n')
    const env = agentEnvironment(base, home)
    expect(bins()).toContain(join(home, '.local', 'bin'))
    expect(bins()).not.toContain(old)
    expect(bins()).not.toContain(other)
    expect(findProgram('sample-cli', env)).toBe(join(current, 'sample-cli'))
    expect(env.HOME).toBe(base.HOME)
    expect(Object.keys(env)).toEqual(Object.keys(base))
    expect(base.PATH).toBe('/bin:/usr/bin')
    writeFileSync(pref, 'v22.9')
    expect(bins()).toContain(old)
    writeFileSync(pref, 'node')
    expect(bins()).toContain(other)
  })
  it('respects an explicit path, removes duplicates and rechecks installations without an app restart', () => {
    const { home, base, pref, version, bins } = fixture()
    writeFileSync(pref, '22.10.1')
    expect(bins().some(folder => folder.includes('.nvm'))).toBe(false)
    const chosen = version('v22.10.1')
    expect(bins()).toContain(chosen)
    const explicit = version('v22.10.10')
    base.PATH = [explicit, chosen, base.PATH].join(delimiter)
    expect(bins().filter(folder => folder === chosen)).toHaveLength(1)
    expect(findProgram('sample-cli', agentEnvironment(base, home))).toBe(join(explicit, 'sample-cli'))
  })
  it('ignores unexpected aliases, files masquerading as versions, and installations with no Node', () => {
    const { base, pref, version, bins } = fixture()
    version('v22.5.0', false)
    version('v22.5.0-old')
    version('v220.5.0')
    for (const value of ['22', '', '../v220.5.0', '22\n220', '$(exit 1)', '.'.repeat(65)]) {
      writeFileSync(pref, value)
      expect(bins().some(folder => folder.includes('.nvm'))).toBe(false)
    }
    expect(agentEnvironment(base, '/invalid:path')).toBe(base)
  })
})

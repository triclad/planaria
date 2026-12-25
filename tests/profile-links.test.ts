import { expect, it, vi } from 'vitest'
import type { SessionInfo } from '../src/main/domain/model'
import { profileLinks } from '../src/main/domain/profile-links'
import { profileMarkers } from '../src/main/domain/profile-markers'
import { PtyManager } from '../src/main/terminals/pty-manager'

const profiles = [{ id: 'one', name: 'Day studio', directory: 'Default', email: 'sun@example.invalid' }, { id: 'two', name: 'Night studio' }]
const row = (id: string, more: Partial<SessionInfo> = {}): SessionInfo => ({
  id, workspaceId: 'profile', agent: 'claude', mode: 'terminal', status: 'running', startedAt: '2026-01-01T00:00:00Z', profileId: 'one', ...more })

it('puts every window and running process in one profile and reports what no longer fits', () => {
  const groups = profileLinks(profileMarkers(profiles, 'one'), profiles, [
    { profileId: 'one', page: 'https://github.com', external: [{ pid: 10, stale: false }, { pid: 11, stale: true }], sessions: [
      row('a'), row('b', { signInChanged: true }), row('c', { program: 'Claude in Chrome', chromeCheck: 'waiting' }),
      row('d', { agent: 'shell' }), row('e', { profileId: 'two' }), row('f', { endedAt: '2026-01-01T00:01:00Z' })] },
    { profileId: 'two', external: [], sessions: [], lanes: ['Secret plan'] },
    { external: [], sessions: [] }
  ])
  expect(groups.map(g => [g.slot, g.label, g.current, g.running])).toEqual([[0, 'Day studio', true, 7], [1, 'Night studio', false, 1]])
  expect(groups[0].items.map(i => [i.id, i.kind, i.state])).toEqual([
    ['window', 'window', 'linked'], ['page', 'page', 'linked'], ['chrome', 'chrome', 'linked'],
    ['a', 'agent', 'linked'], ['b', 'agent', 'changed'], ['c', 'program', 'checking'], ['d', 'terminal', 'linked'], ['e', 'agent', 'changed'],
    ['external-10', 'external', 'linked'], ['external-11', 'external', 'changed']])
  expect(groups[1].items).toEqual([{ id: 'chrome', kind: 'chrome', state: 'missing' }, { id: 'lane-0', kind: 'lane', state: 'linked' }])
  expect(JSON.stringify(groups)).not.toMatch(/@|Secret|Default|"one"|"two"/)
})

it('shows Local as a group of its own', () => {
  const groups = profileLinks(profileMarkers(profiles), profiles, [{ external: [], sessions: [row('x', { profileId: undefined, agent: 'shell' })] }])
  expect(groups.at(-1)).toMatchObject({ label: 'Local', current: true, running: 1 })
  expect(groups.at(-1)).not.toHaveProperty('slot')
  expect(groups.at(-1)!.items.map(i => i.state)).toEqual(['linked', 'linked'])
})

it('marks sessions that started before a completed sign-in of the same assistant', () => {
  const exits: ((value: { exitCode: number }) => void)[] = []
  const terminals = new PtyManager({ spawn: () => ({ onData() {}, onExit: (fn: typeof exits[number]) => { exits.push(fn) }, kill: vi.fn() }) as never },
    { data() {}, changed() {} }, '/bin/sh')
  const claude = terminals.start('w', '/', 'claude')
  const codex = terminals.start('w', '/', 'codex')
  const login = () => terminals.start('profile', '/', 'shell', undefined, 80, 24, { panel: { assistantLogin: 'claude' } })
  login()
  exits[2]({ exitCode: 1 })
  expect(claude.signInChanged).toBeUndefined()
  login()
  exits[3]({ exitCode: 0 })
  expect(claude.signInChanged).toBe(true)
  expect(codex.signInChanged).toBeUndefined()
  expect(terminals.start('w', '/', 'claude').signInChanged).toBeUndefined()
})

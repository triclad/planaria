import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ProfileRegistry } from '../src/main/settings/profiles'
import { StateStore } from '../src/main/settings/store'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { PtyManager, type PtyFactory } from '../src/main/terminals/pty-manager'
import { PlanariaService } from '../src/main/service'
import { createTabShare } from '../src/main/browser/tab-share'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'planaria-profiles-'))
  const registry = new ProfileRegistry(root)
  const a = registry.create('Studio', { directory: 'Default', name: 'Studio', email: 'a@example.invalid' })
  const b = registry.create('Studio', { directory: 'Profile 2', name: 'Studio', email: 'b@example.invalid' })
  return { root, registry, a, b }
}

describe('session profile isolation', () => {
  it('preserves IDs across launches and never assigns an old context to a changed Chrome account', () => {
    const { root, a, b } = setup()
    expect(a.id).not.toBe(b.id)
    const reload = new ProfileRegistry(root)
    expect(reload.create('Renamed', { directory: 'Default', name: 'Renamed', email: a.email }).id).toBe(a.id)
    expect(reload.create('Studio', { directory: 'Default', name: 'Studio', email: 'new@example.invalid' }).id).not.toBe(a.id)
    expect(new ProfileRegistry(root).list()).toHaveLength(3)
  })

  it('gives all three CLIs the same scoped environment without forwarding parent auth', () => {
    const { root, a, b } = setup()
    const run = (profile: typeof a) => {
      const dir = join(root, profile.id)
      const runtime = profileRuntime(dir, profile, { GH_TOKEN: 'parent', AWS_PROFILE: 'shared', SSH_AUTH_SOCK: 'shared',
        OPENAI_API_KEY: 'parent', ANTHROPIC_API_KEY: 'parent', CODEX_HOME: '/global', PATH: '/bin' })
      const launches: NodeJS.ProcessEnv[] = []
      const factory: PtyFactory = {
        spawn(_file, _args, options) {
          launches.push(options.env)
          return { onExit() {}, onData() {}, kill() {}, write() {}, resize() {} } as never
        }
      }
      const manager = new PtyManager(factory, { data() {}, changed() {} }, '/bin/sh', runtime)
      const service = new PlanariaService(new StateStore(join(dir, 'planaria.json')), manager, dir)
      for (const kind of ['shell', 'claude', 'codex'] as const) {
        expect(service.startSession('profile', kind).profileId).toBe(profile.id)
      }
      expect(launches[0]).toEqual(launches[1])
      expect(launches[0]).toEqual(launches[2])
      expect(launches[0].PLANARIA_CHROME_PROFILE).toBe(profile.directory)
      for (const k of ['GH_TOKEN', 'AWS_PROFILE', 'SSH_AUTH_SOCK', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY']) {
        expect(launches[0][k]).toBeUndefined()
      }
      return { env: launches[0], manager }
    }
    const first = run(a)
    const second = run(b)
    expect(() => second.manager.snapshot(first.manager.list()[0].id)).toThrow('no longer available')
    for (const k of ['HOME', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'GH_CONFIG_DIR', 'CLOUDSDK_CONFIG',
      'KUBECONFIG', 'AWS_SHARED_CREDENTIALS_FILE', 'HISTFILE', 'XDG_CONFIG_HOME', 'DOCKER_CONFIG']) {
      expect(first.env[k]).toContain(a.id)
      expect(second.env[k]).toContain(b.id)
    }
    writeFileSync(join(first.env.CODEX_HOME!, 'marker'), 'studio')
    expect(readFileSync(join(run(a).env.CODEX_HOME!, 'marker'), 'utf8')).toBe('studio')
  })

  it('pins one Chrome extension installation per profile, including two simultaneous pairings', async () => {
    const { root, a, b, registry } = setup()
    const origin = 'https://console.example.invalid'
    const start = (profile: typeof a) => createTabShare('example', profile.email!, origin, true, {
      profile, bind: (installation) => registry.bind(profile.id, installation)
    })
    const [first, second] = await Promise.all([start(a), start(b)])
    const connect = async (req: typeof first, profileId: string, installation: string) => {
      const [port, code] = req.request.code.split('.')
      return (await fetch('http://127.0.0.1:' + port + '/connect', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + code,
          Origin: 'chrome-extension://' + 'a'.repeat(32) },
        body: JSON.stringify({ origin, profileId, installation })
      })).status
    }
    const browserA = randomUUID()
    const browserB = randomUUID()
    try {
      expect(await connect(first, b.id, browserA)).toBe(403)
      expect(await connect(first, a.id, browserA)).toBe(200)
      expect(await connect(second, b.id, browserA)).toBe(403)
      expect(await connect(second, b.id, browserB)).toBe(200)
      expect(first.activate('claude').env.PLANARIA_TAB_KEY).not.toEqual(second.activate('codex').env.PLANARIA_TAB_KEY)
      const reload = new ProfileRegistry(root)
      expect(reload.bind(a.id, browserA)).toBe(true)
      expect(reload.bind(a.id, browserB)).toBe(false)
      expect(reload.bind(a.id, randomUUID())).toBe(false)
      expect(JSON.stringify(reload.list())).not.toContain(browserA)
    } finally {
      first.close()
      second.close()
    }
  })
})

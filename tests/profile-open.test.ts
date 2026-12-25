import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { profileMessage } from '../src/main/browser/profile-mcp'
import { openChromeProfile } from '../src/main/browser/profiles'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { profileOpen } from '../src/main/terminals/profile-open'
import { PtyManager } from '../src/main/terminals/pty-manager'
import { saveSetup, toolInfo } from '../src/main/terminals/setup'

const temporary = () => mkdtempSync(join(tmpdir(), "planaria team's "))

describe('profile browser commands', () => {
  it('reports a missing binding without dispatching a Chrome request', async () => {
    const open = vi.fn(async () => {})
    const call = { id: 1, method: 'tools/call', params: { name: 'open_in_profile' } }
    expect(await profileMessage(call, open, false)).toHaveProperty('result.isError', true)
    expect(open).not.toHaveBeenCalled()
  })

  it('keeps simultaneous commands with the same account bound to their own directories and refuses stale bindings', async () => {
    const root = temporary()
    const account = 'team@example.invalid'
    const update = (email: string) => writeFileSync(join(root, 'Local State'), JSON.stringify({ profile: { info_cache: {
      Default: { user_name: account }, 'Profile 2': { user_name: email }
    } } }))
    for (const dir of ['Default', 'Profile 2']) mkdirSync(join(root, dir))
    update(account)
    const launch = vi.fn(async (_args: string[]) => {})
    const file = vi.fn(async () => {})
    const send = (dir: string) => (url: string) => openChromeProfile(dir, root, launch, account, url)
    const site = 'https://app.example.invalid/'
    const local = 'http://127.0.0.1:4567/'
    await Promise.all([
      profileOpen('open', ['--', local], send('Default'), file),
      profileOpen('browser', [site], send('Profile 2'), file)
    ])
    expect(launch).toHaveBeenCalledWith(['--profile-directory=Default', '--user-data-dir=' + root, '--new-window', local])
    expect(launch).toHaveBeenCalledWith(['--profile-directory=Profile 2', '--user-data-dir=' + root, '--new-window', site])
    update('other@example.invalid')
    for (const dir of ['', 'Profile 2']) await expect(profileOpen('open', [site], send(dir), file)).rejects.toThrow()
    for (const url of ['http://app.example.invalid/', 'https://user@app.example.invalid/']) {
      await expect(profileOpen('open', [url], send('Default'), file)).rejects.toThrow()
    }
    expect(launch).toHaveBeenCalledTimes(2)
    expect(file).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform === 'win32')('delegates only resolved local documents or folders, never URL handlers or options', async () => {
    const root = temporary()
    const file = vi.fn(async (_path: string) => {})
    const web = vi.fn(async (_url: string) => {})
    const document = join(root, 'draft one.md')
    const link = join(root, 'notes.md')
    const page = join(root, 'preview.html')
    writeFileSync(document, 'Draft')
    writeFileSync(page, '')
    symlinkSync(page, link)
    await profileOpen('open', [document], web, file)
    await profileOpen('open', [root], web, file)
    expect(file.mock.calls).toEqual([[realpathSync(document)], [realpathSync(root)]])
    const site = 'https://app.example.invalid/'
    for (const args of [[], ['--mcp'], ['-a', 'Chrome', site], ['--args', site], [document, site],
      ['file://' + document], ['mailto:team@example.invalid'], ['about:blank'], [page], [link]]) {
      await expect(profileOpen('open', args, web, file)).rejects.toThrow()
    }
    await expect(profileOpen('browser', [document], web, file)).rejects.toThrow()
    expect(file).toHaveBeenCalledTimes(2)
    expect(web).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform === 'win32')('keeps each shim first in login shells even when plugins are disabled', () => {
    const root = temporary()
    const runtime = profileRuntime(root, { id: 'river', name: 'River', directory: 'Profile 2' })
    expect(runtime.env.BROWSER).toBe(runtime.env.GH_BROWSER)
    for (const shell of toolInfo(runtime).shells) {
      saveSetup(runtime, { ...runtime.prefs, shell, plugins: false })
      const result = execFileSync(runtime.env.SHELL!, ['-l', '-c', 'command -v open; command -v "$GH_BROWSER"'],
        { encoding: 'utf8', env: runtime.env, timeout: 7000 })
      expect(result.trim().split('\n')).toEqual([join(root, 'bin', 'open'), runtime.browserLauncher])
    }
  })

  it.skipIf(process.platform === 'win32')('keeps unlinked agents on the scoped MCP and blocks shell opens during tab and lane tasks', () => {
    const runtime = profileRuntime(temporary(), { id: 'studio', name: 'Studio' })
    const calls: { args: string[], env: NodeJS.ProcessEnv }[] = []
    const pty = new PtyManager({
      spawn(_file, args, options) {
        calls.push({ args, env: options.env })
        return { onData() {}, onExit() {} } as never
      }
    }, { changed() {}, data() {} }, '/bin/sh', runtime)
    for (const agent of ['codex', 'claude'] as const) {
      pty.start('profile', runtime.directory, agent)
      expect(calls.at(-1)?.args.join(' ')).toContain('planaria_profile')
    }
    expect(calls[1].args.join(' ')).toContain('--no-chrome')
    for (const options of [{ sharedOrigin: 'https://app.example.invalid' }, { lane: { productId: 'test', port: 4567 } }]) {
      pty.start('profile', runtime.directory, 'codex', undefined, 80, 20, options)
      const { args, env } = calls.at(-1)!
      expect(args.join(' ')).not.toContain('planaria_profile')
      const result = spawnSync(join(runtime.root, 'bin', 'open'), ['https://app.example.invalid/'], { env, encoding: 'utf8' })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('assigned browser task')
      expect(result.stderr).not.toContain('app.example.invalid')
    }
    expect(runtime.env.PLANARIA_BROWSER_RESTRICTED).toBeUndefined()
  })
})

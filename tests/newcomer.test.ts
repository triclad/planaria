// What a first-time user met on a plain Linux computer: no agent, no Chrome, an unknown desktop, and work still running
// when the window closes.
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { defaultFilesRoot } from '../src/main/browser/folders'
import { chromeExecutable, ensureLane, startDetached } from '../src/main/browser/lanes'
import { previewAddress, sessionUrl } from '../src/main/browser/site-url'
import { agentPage, claudeInstaller } from '../src/main/domain/agent-install'
import { unfinished } from '../src/main/domain/leaving'
import { appMessages } from '../src/main/domain/locales/app'
import { nativeMessages } from '../src/main/domain/locales/native'
import type { SessionInfo } from '../src/main/domain/model'
import { discoverGitHub } from '../src/main/integrations/github-discovery'
import { PlanariaService } from '../src/main/service'
import { keyringSwitch } from '../src/main/settings/key-storage'
import { StateStore } from '../src/main/settings/store'
import { PtyManager, type PtyFactory } from '../src/main/terminals/pty-manager'
import { AgentSetup } from '../src/renderer/src/AgentSetup'
import { errorText } from '../src/renderer/src/ErrorText'
import { LanguageContext } from '../src/renderer/src/i18n'

const session = (over: Partial<SessionInfo> = {}): SessionInfo =>
  ({ id: 's', workspaceId: 'w', agent: 'claude', mode: 'terminal', status: 'running', startedAt: '2026-01-02T03:04:05Z', ...over })

describe('a computer without an AI agent', () => {
  it('shows what is missing, the makers’ own pages and the installer for this system', () => {
    const page = (planaria: object, lang: 'en' | 'zh-CN' = 'en') => {
      vi.stubGlobal('window', { planaria })
      try {
        return renderToStaticMarkup(createElement(LanguageContext.Provider, { value: lang }, createElement(AgentSetup, { recheck: async () => false })))
      } finally { vi.unstubAllGlobals() }
    }
    const linux = page({ linux: true })
    for (const text of ['no AI coding tool yet', 'data-action="install-claude"', 'data-action="install-codex"', 'install.sh | bash', 'data-action="recheck-agents"']) expect(linux).toContain(text)
    expect(page({ windows: true })).toContain('install.ps1 | iex')
    expect(page({ linux: true }, 'zh-CN')).toContain('这台电脑还没有 AI 开发工具')
  })
  it('opens only the two official pages', () => {
    for (const agent of ['claude', 'codex']) expect(new URL(agentPage(agent)).protocol).toBe('https:')
    for (const other of ['gemini', 'constructor', 'https://site.example.invalid', undefined]) expect(() => agentPage(other)).toThrow()
    expect(claudeInstaller(false)).not.toContain('sudo')
  })
})

describe('a computer without Chrome', () => {
  it('says so when the agent’s own Chrome is opened, instead of crashing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'planaria-lane-'))
    const missing = 'Google Chrome was not found. Install it and try again.'
    await expect(startDetached('no-such-browser-here', [])).rejects.toThrow(missing)
    await expect(ensureLane({ productId: 'kite', userDataDir: join(dir, 'data') }, 'no-such-browser-here')).rejects.toThrow(missing)
    await expect(ensureLane({ productId: 'kite', userDataDir: join(dir, 'data') }, join(dir, 'chrome'))).rejects.toThrow(missing)
    expect(errorText('zh-CN', missing)).toContain('请安装后重试')
  })
  it('uses Chromium on Linux when that is the only one', () => {
    vi.stubEnv('PLANARIA_CHROME', '')
    vi.stubEnv('PATH', '/usr/bin:/snap/bin')
    try {
      expect(chromeExecutable('linux', path => path === '/snap/bin/chromium')).toBe('chromium')
      expect(chromeExecutable('linux', path => path.startsWith('/usr/bin/google-chrome') || path === '/snap/bin/chromium')).toBe('google-chrome')
      expect(chromeExecutable('linux', () => false)).toBe('google-chrome')
    } finally { vi.unstubAllEnvs() }
  })
})

describe('the preview', () => {
  it('finds the address a local server prints, and no other', () => {
    expect(previewAddress('Open http://127.0.0.1:43817 to see it')).toBe('http://127.0.0.1:43817')
    expect(previewAddress('\x1b[32mhttp://localhost:5173/\x1b[0m')).toBe('http://localhost:5173/')
    for (const other of ['https://site.example.invalid:443/', 'http://192.0.2.1:80/', 'http://127.0.0.1.example.invalid:80/', 'none']) expect(previewAddress(other)).toBeUndefined()
    expect(sessionUrl('http://127.0.0.1:43817')).toBe('http://127.0.0.1:43817/')
  })
  it('offers it for a program Planaria started, even when the address arrives in pieces, never for a shell', () => {
    let print!: (text: string) => void
    const factory: PtyFactory = { spawn: () => ({ onData(cb: typeof print) { print = cb }, onExit() {}, kill() {}, write() {}, resize() {} }) as never }
    const changed = vi.fn()
    const manager = new PtyManager(factory, { data: vi.fn(), changed }, '/bin/sh')
    manager.start('w', '/work', 'shell', undefined, 80, 24, { program: { file: 'node', args: [], label: 'kite · preview', onExit() {} } })
    changed.mockClear()
    print('Ready: http://127.0.'); print('0.1:43817\r\n')
    expect(manager.list()[0].preview).toBe('http://127.0.0.1:43817')
    expect(changed).toHaveBeenCalled()
    manager.start('w', '/work', 'shell')
    print('http://127.0.0.1:43817\r\n')
    expect(manager.list()[1].preview).toBeUndefined()
  })
})

describe('closing Planaria', () => {
  it('names what would be cut off, and stays quiet when nothing would', () => {
    expect(unfinished([])).toEqual([])
    expect(unfinished([{ sessions: [session({ agent: 'shell' }), session({ endedAt: '2026-01-02T03:05:05Z' })], busy: {} }])).toEqual([])
    const all = unfinished([
      { sessions: [session(), session({ agent: 'codex', status: 'waiting' }), session({ agent: 'shell', program: 'kite · preview' })], busy: { launching: true } },
      { sessions: [session()], busy: { signingIn: true, settingUp: true } }
    ])
    expect(all.map(row => row.params?.count)).toEqual([3, 1, undefined, undefined, undefined])
    for (const { text } of all) expect(nativeMessages).toHaveProperty([text])
  })
})

describe('a plain Linux desktop', () => {
  it('names the keyring service on desktops Chromium does not know, and leaves the others alone', () => {
    for (const desktop of ['MATE', 'LXQt', 'Budgie:X-Budgie', 'sway', 'i3', 'Hyprland', '', undefined]) expect(keyringSwitch('linux', desktop, false), String(desktop)).toBe('gnome-libsecret')
    for (const desktop of ['GNOME', 'ubuntu:GNOME', 'KDE', 'XFCE', 'X-Cinnamon', 'Pantheon', 'COSMIC', 'Budgie:GNOME']) expect(keyringSwitch('linux', desktop, false), desktop).toBeUndefined()
    expect(keyringSwitch('linux', 'MATE', true)).toBeUndefined()
    for (const system of ['darwin', 'win32'] as const) expect(keyringSwitch(system, undefined, false)).toBeUndefined()
  })
  it('keeps one folder in the home folder, and the earlier one for someone who has it', () => {
    const home = mkdtempSync(join(tmpdir(), 'planaria-home-'))
    expect(defaultFilesRoot(home, 'linux')).toBe(join(home, 'planaria'))
    for (const system of ['darwin', 'win32'] as const) expect(defaultFilesRoot(home, system)).toBe(join(home, 'Planaria'))
    mkdirSync(join(home, 'Planaria'))
    expect(defaultFilesRoot(home, 'linux')).toBe(join(home, 'Planaria'))
  })
  it('says that GitHub CLI is missing instead of asking to check its sign-in', async () => {
    const home = resolve('test-home')
    const env = { HOME: home, GH_CONFIG_DIR: join(home, '.config', 'gh'), PATH: resolve('no-tools-here') }
    const failure = await discoverGitHub({ ...env, HOME: tmpdir(), GH_CONFIG_DIR: join(tmpdir(), '.config', 'gh') }, 'mina').catch(String)
    expect(failure).toContain('GitHub CLI is not installed')
    expect(errorText('zh-CN', String(failure))).toContain('还没有装 GitHub 命令行工具')
  })
})

it('forgets a product only when nothing of it runs', () => {
  const store = new StateStore(join(mkdtempSync(join(tmpdir(), 'planaria-state-')), 'state.json'))
  let exit!: (event: { exitCode: number }) => void
  const factory: PtyFactory = { spawn: () => ({ onData() {}, onExit(cb: typeof exit) { exit = cb }, kill() {}, write() {}, resize() {} }) as never }
  const terminals = new PtyManager(factory, { data() {}, changed() {} }, '/bin/sh')
  const service = new PlanariaService(store, terminals, tmpdir())
  store.update(s => {
    s.products.push({ id: 'kite', name: 'Kite', repoPath: tmpdir(), addedAt: '2026-01-02T03:04:05Z' })
    s.workspaces.push({ id: 'w', productId: 'kite', name: 'first', branch: 'b', path: tmpdir(), baseRef: 'main', createdAt: '2026-01-02T03:04:05Z' })
  })
  terminals.start('w', tmpdir(), 'claude')
  expect(() => service.removeProduct('kite')).toThrow('sessions first')
  expect(errorText('zh-CN', 'Stop this product’s sessions first.')).toContain('请先停止')
  expect(service.listProducts()).toHaveLength(1)
  exit({ exitCode: 0 })
  service.removeProduct('kite')
  expect(service.listProducts()).toEqual([])
  expect(service.listWorkspaces('kite')).toEqual([])
})

it('has both kinds of Chinese for the new words', () => {
  for (const key of ['Open the preview', 'How to install Codex', 'Remove this product from the list…', 'Copied']) expect(appMessages[key]?.every(Boolean), key).toBe(true)
})

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

// Run Planaria's real window ownership and IPC handlers without starting Electron or Chrome.
const root = mkdtempSync(join(tmpdir(), 'planaria-windows-'))
const handlers = new Map<string, (...args: unknown[]) => unknown>()
const events = new Map<string, (...args: unknown[]) => void>()
const windows: Contents[] = []
const children: Contents[] = []
class Contents {
  popup!: (details: { url: string }) => { action: string }
  setWindowOpenHandler(fn: Contents['popup']) { this.popup = fn }
  on() {}
  once() {}
  loadFile() { return Promise.resolve() }
  loadURL() { return Promise.resolve() }
  close() {}
  focus() {}
  send = vi.fn()
  isDestroyed() { return false }
}
async function invoke(sender: Contents, channel: string, ...args: unknown[]) {
  return handlers.get(channel)!({ sender }, ...args)
}
const email = 'same@example.invalid'
const launch = vi.fn()
const tab = vi.fn(async (_profile: { directory?: string }, _page: string) => {})
const verify = vi.fn(async () => {})
const defaultBrowser = vi.fn()
const embedded = vi.fn()
const pendingPages = new Set<Contents>()
vi.mock('../src/main/browser/embedded', async () => {
  const { pageRules } = await import('../src/main/domain/embedded-page')
  return { EmbeddedBrowser: class {
    constructor(private host: unknown, private owner: Contents, private partition: string) {}
    async open(url: string) {
      const rules = pageRules(url, 'site')
      await embedded(this.owner, rules.initial, this.partition)
      pendingPages.add(this.owner)
    }
    state() { return pendingPages.has(this.owner) ? { key: 'test-page', minimized: true, origin: 'https://site.example.invalid' } : null }
    close() { pendingPages.delete(this.owner) }
    action(key: string, action: string) { if (key === 'test-page' && action === 'close') this.close() }
    visible() { return false }
  } }
})
vi.mock('node-pty', () => ({}))
vi.mock('original-fs', () => import('node:fs'))
vi.mock('../src/main/browser/profiles', () => ({
  listChromeProfiles: async () => [
    { directory: 'Default', name: 'A', email },
    { directory: 'Profile 2', name: 'B', email },
    { directory: 'Profile 3', name: 'C', email: 'three@example.invalid' }
  ],
  verifyChromeProfile: verify,
  openChromeProfile: launch,
  openProfileTab: tab
}))
vi.mock('electron', () => ({
  app: { setName() {}, getPath: () => root, getAppPath: () => root, getVersion: () => '1.0.0', once() {}, whenReady: async () => {}, on() {},
    requestSingleInstanceLock: () => true, setAppUserModelId() {} },
  Menu: { buildFromTemplate: () => ({ getMenuItemById() { return undefined } }), setApplicationMenu() {} },
  WebContentsView: class {
    webContents = new Contents()
    constructor() { children.push(this.webContents) }
    setBounds() {}
  },
  BrowserWindow: class {
    contentView = { addChildView() {}, removeChildView() {} }
    getContentSize() { return [1280, 820] }
    isFocused() { return false }
    getTitle() { return 'Planaria' }
    setTitle() {}
    isDestroyed() { return false }
    once() {}
    removeListener() {}
    webContents = new Contents()
    constructor() { windows.push(this.webContents) }
    on() {}
    loadFile() {}
    loadURL() {}
    setMenuBarVisibility() {}
  },
  nativeTheme: {},
  powerMonitor: { on() {} },
  shell: { openExternal: defaultBrowser },
  ipcMain: { on: events.set.bind(events), handle: handlers.set.bind(handlers) }
}))

it('keeps web pages in the initiating desktop with distinct sessions even for identical Chrome emails', async () => {
  Object.assign((await import('electron')).app, { commandLine: {
    hasSwitch: (key: string) => key === 'password-store', getSwitchValue: () => '', appendSwitch() {}
  } })
  await import('../src/main/index')
  expect(handlers.has('trial:submit')).toBe(false)
  for (const action of ['get', 'automatic', 'check', 'download', 'cancel', 'restart', 'guide', 'prepare', 'execute'])
    await expect(invoke(new Contents(), 'updates:' + action)).rejects.toThrow('not attached')
  await expect(invoke(new Contents(), 'terminal:open', {})).rejects.toThrow('not attached')
  await invoke(windows[0], 'updates:automatic', false)
  await expect(invoke(windows[0], 'updates:get')).resolves.toMatchObject({ automatic: false, app: { version: '1.0.0' } })
  await expect(invoke(windows[0], 'updates:prepare', 'bad command')).rejects.toThrow('Check again')
  const local = windows[0]
  for (const name of ['inspect', 'launch'])
    await expect(invoke(local, 'claudeBrowser:' + name, 'invalid')).rejects.toThrow('Open a session profile')
  await expect(invoke(local, 'profiles:manage')).rejects.toThrow('Open a session profile')
  await expect(invoke(local, 'desktop:create', 'A', 'Default', '')).rejects.toThrow('changed')
  await invoke(local, 'desktop:create', 'A', 'Default', email)
  const [a] = children
  const current = await invoke(a, 'desktop:current') as { id: string }
  await expect(invoke(a, 'profiles:list')).rejects.toThrow('main window')
  await expect(invoke(a, 'profiles:link', current.id, 'Profile 2', email)).rejects.toThrow('main window')
  await expect(invoke(local, 'profiles:link', current.id, 'Profile 2', email)).rejects.toThrow('main window')
  await expect(invoke(a, 'claudeBrowser:launch', 'unreviewed')).rejects.toThrow('changed')
  const first = 'https://site.example.invalid/a'
  const second = 'https://site.example.invalid/b'
  await expect(invoke(local, 'desktop:create', 'B', 'Profile 2', email)).rejects.toThrow('main window')
  await expect(invoke(local, 'profiles:openLink', first)).rejects.toThrow('not attached')
  await invoke(a, 'profiles:openLink', first, 'Profile 2')
  expect(embedded.mock.calls.map(([owner, url]) => [owner, url])).toEqual([[a, first]])
  expect(a.popup({ url: second })).toEqual({ action: 'deny' })
  expect(embedded).toHaveBeenLastCalledWith(a, second, embedded.mock.calls[0][2])
  await expect(invoke(a, 'profiles:open', 'Profile 2')).rejects.toThrow('this window')
  expect(defaultBrowser).not.toHaveBeenCalled()
  // A console opens in the Chrome of this profile, never in the window's own page.
  const shown = embedded.mock.calls.length, console = 'https://dash.cloudflare.com/'
  await invoke(a, 'profiles:openLink', console)
  expect(launch).toHaveBeenCalledExactlyOnceWith('Default', undefined, undefined, email, console)
  expect(embedded).toHaveBeenCalledTimes(shown)
  launch.mockClear()
  // An embedded error must not cause fallback to any external browser.
  embedded.mockRejectedValueOnce(new Error('Page unavailable'))
  await expect(invoke(a, 'profiles:openLink', first)).rejects.toThrow('Page unavailable')
  expect(defaultBrowser).not.toHaveBeenCalled()
  expect(await invoke(a, 'language:get')).toEqual({ setting: 'system', language: 'en' })
  await expect(invoke(a, 'language:set', 'constructor')).rejects.toThrow('Unknown language')
  await expect(invoke(a, 'profiles:manage')).rejects.toThrow('close its terminals')
  await expect(invoke(a, 'desktop:show')).resolves.toBe(false)
  await invoke(a, 'embedded:action', 'test-page', 'close')
  await expect(invoke(a, 'desktop:show')).resolves.toBe(true)
  await expect(invoke(a, 'profiles:openLink', first)).rejects.toThrow('not attached')
  await invoke(local, 'desktop:create', 'B', 'Profile 2', email)
  const b = children.at(-1)!
  await invoke(b, 'profiles:openLink', second, 'Default')
  expect(embedded.mock.calls[0][2]).not.toEqual(embedded.mock.calls.at(-1)![2])
  expect(embedded.mock.calls.at(-1)![0]).toBe(b)
  await invoke(b, 'language:set', 'zh-TW')
  const state = { setting: 'zh-TW', language: 'zh-TW' }
  for (const win of [local, b]) {
    expect(win.send).toHaveBeenCalledWith('language:changed', state)
    expect(await invoke(win, 'language:get')).toEqual(state)
  }
  await invoke(b, 'language:set', 'system')
  // A minimized page protects both ways out. Only the current profile can request a switch.
  await expect(invoke(b, 'desktop:markers')).resolves.toEqual([
    { slot: 0, initials: 'A', label: 'A', current: false },
    { slot: 1, initials: 'B', label: 'B', current: true }
  ])
  await expect(invoke(b, 'desktop:list')).resolves.toEqual([])
  await expect(invoke(new Contents(), 'desktop:links')).rejects.toThrow('not attached')
  const links = await invoke(b, 'desktop:links') as { label: string; current: boolean; items: { kind: string }[] }[]
  expect(links.map(g => [g.label, g.current, g.items.map(i => i.kind)])).toEqual([['A', false, ['chrome']], ['B', true, ['window', 'page', 'chrome']]])
  expect(JSON.stringify(links)).not.toMatch(/same@|Profile 2/)
  await expect(invoke(local, 'desktop:switch', 0)).rejects.toThrow('Unknown profile')
  await expect(invoke(local, 'desktop:show')).rejects.toThrow('main window')
  for (const slot of [-1, 0.5, 2, '0', null]) await expect(invoke(b, 'desktop:switch', slot)).rejects.toThrow('Unknown profile')
  await expect(invoke(b, 'desktop:switch', 0)).resolves.toBe(false)
  await expect(invoke(b, 'desktop:show')).resolves.toBe(false)
  expect(children).toHaveLength(2)
  await invoke(b, 'embedded:action', 'test-page', 'close')
  await expect(invoke(new Contents(), 'desktop:follow', true)).rejects.toThrow('not attached')
  await expect(invoke(b, 'desktop:follow')).resolves.toBe(false)
  expect(tab).not.toHaveBeenCalled()
  await expect(invoke(b, 'desktop:follow', true)).resolves.toBe(true)
  await expect(invoke(b, 'desktop:switch', 0, true)).resolves.toBe(true)
  // The linked Chrome of the chosen profile follows, never another one.
  await vi.waitFor(() => expect(tab).toHaveBeenCalledTimes(1))
  expect(tab.mock.calls[0][0]).toMatchObject({ name: 'A', directory: 'Default' })
  expect(tab.mock.calls[0][1]).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/planaria-window\/[a-f0-9]{32}$/)
  await expect(invoke(children.at(-1)!, 'desktop:follow', false)).resolves.toBe(false)
  const reselected = children.at(-1)!
  await expect(invoke(reselected, 'desktop:current')).resolves.toMatchObject({ name: 'A' })
  await expect(invoke(b, 'desktop:current')).rejects.toThrow('not attached')
  // Late terminal messages from B must neither throw nor reach A.
  const { PtyManager } = await import('../src/main/terminals/pty-manager')
  const resize = vi.spyOn(PtyManager.prototype, 'resize')
  const write = vi.spyOn(PtyManager.prototype, 'write')
  try {
    for (const sender of [b, reselected]) {
      events.get('terminal:resize')!({ sender }, 'tab', 80, 24)
      events.get('terminal:write')!({ sender }, 'tab', 'draft')
    }
    expect(resize).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledTimes(1)
  } finally {
    resize.mockRestore()
    write.mockRestore()
  }
  await expect(invoke(reselected, 'desktop:show')).resolves.toBe(true)
  await invoke(local, 'desktop:create', 'Unlinked')
  const unlinked = children.at(-1)!
  // Unlinked profiles and the local desktop follow the same in-window rules.
  const preview = 'http://127.0.0.1:4567/'
  await invoke(unlinked, 'profiles:openLink', first)
  await invoke(unlinked, 'embedded:action', 'test-page', 'close')
  // Without a Chrome of its own, a window opens no console at all.
  await expect(invoke(unlinked, 'profiles:openLink', console)).rejects.toThrow('Link Chrome to this profile first')
  await invoke(unlinked, 'desktop:show')
  expect(windows).toHaveLength(1)
  await invoke(local, 'profiles:openLink', preview)
  expect(embedded.mock.calls.slice(-2).map(([owner, url]) => [owner, url])).toEqual([[unlinked, first], [local, preview]])
  for (const unsafe of ['http://site.example.invalid/', 'https://user:word@site.example.invalid/', 'file:///etc/passwd', 'javascript:alert(1)', 7, undefined]) {
    await expect(invoke(local, 'profiles:openLink', unsafe)).rejects.toThrow('HTTPS')
  }
  await expect(invoke(new Contents(), 'profiles:openLink', first)).rejects.toThrow('not attached')
  expect(local.popup({ url: 'file:///etc/passwd' })).toEqual({ action: 'deny' })
  await new Promise(resolve => setTimeout(resolve))
  expect(local.send).toHaveBeenCalledWith('profiles:linkError')
  expect(launch).not.toHaveBeenCalled()
  expect(defaultBrowser).not.toHaveBeenCalled()
  await expect(invoke(local, 'agents:page', 'https://site.example.invalid/')).rejects.toThrow('available agent')
  await invoke(local, 'agents:page', 'claude')
  expect(embedded).toHaveBeenLastCalledWith(local, 'https://code.claude.com/docs/en/setup', 'account-web-local')
  expect(defaultBrowser).not.toHaveBeenCalled()

  await expect(invoke(new Contents(), 'language:set', 'zh-CN')).rejects.toThrow('not attached')
  expect(await invoke(local, 'language:get')).toEqual({ setting: 'system', language: 'en' })
  await invoke(local, 'embedded:action', 'test-page', 'close')
  const list = await invoke(local, 'desktop:list') as { id: string; name: string }[]
  const named = list.find(p => p.name === 'Unlinked')!
  await invoke(local, 'desktop:show', named.id)
  const edit = children.at(-1)!
  await invoke(edit, 'profiles:manage')
  expect(local.send).toHaveBeenCalledWith('profiles:edit', named)
  await expect(invoke(edit, 'claudeBrowser:inspect')).rejects.toThrow('not attached')
  await expect(invoke(local, 'profiles:link', named.id, 'Default', email)).rejects.toThrow('already linked')
  await expect(invoke(local, 'profiles:link', named.id, 'Profile 3', email)).rejects.toThrow('changed')
  verify.mockRejectedValueOnce(new Error('unavailable'))
  await expect(invoke(local, 'profiles:link', named.id, 'Profile 3', 'three@example.invalid')).rejects.toThrow('unavailable')
  const updated = await invoke(local, 'profiles:link', named.id, 'Profile 3', 'three@example.invalid')
  const linked = { ...named, directory: 'Profile 3', email: 'three@example.invalid' }
  expect(updated).toEqual([list[0], list[1], linked])
  await invoke(local, 'desktop:show', named.id, true)
  const linkedPage = children.at(-1)!
  await expect(invoke(linkedPage, 'desktop:current')).resolves.toEqual(linked)
  await expect(invoke(linkedPage, 'desktop:list')).resolves.toEqual([])
  expect(launch).not.toHaveBeenCalled()
  await invoke(linkedPage, 'profiles:open')
  expect(launch).toHaveBeenCalledWith('Profile 3', undefined, undefined, 'three@example.invalid')
  expect(defaultBrowser).not.toHaveBeenCalled()
})

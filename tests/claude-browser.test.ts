import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { get, type IncomingHttpHeaders } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { inspectClaude, parseClaudeStatus } from '../src/main/browser/claude-account'
import { ClaudeBrowser } from '../src/main/browser/claude-browser'
import type { ClaudeExtension } from '../src/main/domain/claude-browser'
import { startChromeCheck } from '../src/main/browser/claude-check'
import { ProfileRegistry } from '../src/main/settings/profiles'
import { profileRuntime, updateBrowserRouting } from '../src/main/terminals/profile-env'
import { PtyManager } from '../src/main/terminals/pty-manager'
import { profileFlags } from '../src/main/browser/profile-mcp'

const temp: string[] = []
function dir() {
  const path = mkdtempSync(join(tmpdir(), 'browser-link-'))
  temp.push(path)
  return path
}
const cleanup: (() => void)[] = []
afterEach(() => {
  for (const stop of cleanup.splice(0)) stop()
  for (const path of temp.splice(0)) rmSync(path, { recursive: true, force: true })
})
const first = { name: 'Studio', directory: 'Default', email: 'team@example.invalid' }
const second = { name: 'Garden', directory: 'Profile 2', email: 'garden@example.invalid' }
const row = { loggedIn: true, authMethod: 'claude.ai', email: 'Model@example.invalid', orgName: 'Example Studio', orgId: 'org-one' }

describe('Chrome links and identity', () => {
  it('keeps stable owners, invalidates old authorizations, and hides comparison values', () => {
    const root = dir()
    const profiles = new ProfileRegistry(root)
    const a = profiles.create('Sun')
    const b = profiles.create('Moon', second)
    expect(() => profiles.linkChrome(a.id, second)).toThrow('already linked')
    const linked = profiles.linkChrome(a.id, first)
    expect(linked).toEqual({ ...first, name: a.name, id: a.id })
    const identity = 'a'.repeat(64)
    profiles.rememberClaude(linked, identity)
    expect(profiles.bind(a.id, randomUUID())).toBe(true)
    const restored = new ProfileRegistry(root)
    expect(restored.list()).toEqual([linked, b])
    expect(restored.claudeIdentity(a.id)).toBe(identity)
    restored.linkChrome(a.id, { ...first, email: first.email.toUpperCase() })
    expect(restored.paired(a.id)).toBe(true)
    expect(restored.claudeIdentity(a.id)).toBe(identity)
    const relinked = restored.linkChrome(a.id, { ...first, email: 'changed@example.invalid' })
    expect(relinked.id).toBe(a.id)
    expect(restored.paired(a.id)).toBe(false)
    expect(restored.claudeIdentity(a.id)).toBeUndefined()
    expect(() => restored.rememberClaude(linked, identity)).toThrow('changed')
    expect(() => restored.rememberClaude(relinked, row.email)).toThrow('changed')
    expect(() => restored.linkChrome('absent', first)).toThrow()
    expect(() => restored.linkChrome(a.id, { ...first, directory: '../Other' })).toThrow()
  })

  it.skipIf(process.platform === 'win32')('routes a relink in place, while pre-existing external shells fail closed', () => {
    const root = dir()
    const runtime = profileRuntime(root, { id: 'day', name: 'Day', directory: 'Default' })
    const previous = { ...runtime.env }
    const original = runtime.profile
    updateBrowserRouting(runtime, { ...second, name: 'Day', id: 'day' })
    expect(original.directory).toBe('Profile 2')
    expect(runtime.env.HOME).toEqual(previous.HOME)
    expect(runtime.env.CLAUDE_CONFIG_DIR).toEqual(previous.CLAUDE_CONFIG_DIR)
    expect(runtime.env.PLANARIA_BROWSER_BINDING).not.toEqual(previous.PLANARIA_BROWSER_BINDING)
    for (const file of ['open', 'xdg-open', 'planaria-profile-browser']) {
      const result = spawnSync(join(root, 'bin', file), ['https://example.invalid/'], { env: previous, encoding: 'utf8' })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('binding changed')
      expect(result.stderr).not.toContain('example.invalid')
    }
    expect(profileFlags('codex', runtime.browserLauncher).join(' ')).toContain('PLANARIA_BROWSER_BINDING')
    expect(() => updateBrowserRouting(runtime, { ...first, id: 'night' })).toThrow()
  })

  it('compares the account and the organization, scoped to this profile and the expected CLI folder', () => {
    const config = dir()
    const parse = (o = {}, exit = 0, profile = 'a') => parseClaudeStatus(JSON.stringify({ ...row, configDirectory: config, ...o }), exit, config, profile)
    const ok = parse({ diagnostics: 'private', apiKey: 'private' })
    expect(ok.status).toEqual({ state: 'ready', email: 'model@example.invalid', organization: row.orgName })
    expect(ok.identity).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(ok)).not.toMatch(/private|org-one/)
    expect(parse({ email: row.email.toLowerCase(), orgName: 'Renamed' }).identity).toEqual(ok.identity)
    for (const other of [parse({ orgId: 'org-two' }), parse({ email: 'other@example.invalid' }), parse({}, 0, 'b')])
      expect(other.identity).not.toEqual(ok.identity)
    expect(parse({ configDirectory: dir() }).status).toEqual({ state: 'wrong-directory' })
    expect(parse({ loggedIn: false }, 1).status).toEqual({ state: 'signed-out' })
    for (const authMethod of ['api_key', 'setup-token', 'bedrock'])
      expect(parse({ authMethod }).status).toEqual({ state: 'unsupported' })
    for (const invalid of [parse({ orgId: undefined }), parse({ email: 'not an email' }), parse({ email: 'a\u202e@example.invalid' }),
      parse({ configDirectory: undefined }), parse({}, 1), parseClaudeStatus('secret error', 0, config, 'a')])
      expect(invalid).toEqual({ status: { state: 'unknown' } })
  })

  it.skipIf(process.platform === 'win32')('executes only the CLI status command in the isolated home and discards diagnostics', async () => {
    const runtime = profileRuntime(dir(), { id: 'one', name: 'One' }, { ANTHROPIC_API_KEY: 'parent', CLAUDE_CODE_OAUTH_TOKEN: 'parent' })
    const bin = join(runtime.root, 'bin')
    const env = { ...runtime.env, PATH: bin }
    expect((await inspectClaude(runtime, env)).status.state).toBe('missing')
    expect((await inspectClaude(runtime, { ...env, CLAUDE_CONFIG_DIR: dir() })).status.state).toBe('wrong-directory')
    writeFileSync(join(bin, 'claude'), [
      '#!/bin/sh',
      'test "$*" = "auth status --json" && test . -ef "$HOME/work" && test -z "$ANTHROPIC_API_KEY$CLAUDE_CODE_OAUTH_TOKEN" || exit 5',
      'echo "private error" >&2',
      'printf \'{"configDirectory":"%s","loggedIn":false,"diagnostic":"private"}\\n\' "$CLAUDE_CONFIG_DIR"',
      'exit 1'
    ].join('\n'), { mode: 0o700 })
    expect(await inspectClaude(runtime, env)).toEqual({ status: { state: 'signed-out' } })
  })
})

const nav = { 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' }
function visit(url: string, cookies = '', headers: Record<string, string> = nav) {
  return new Promise<{ code: number | undefined; headers: IncomingHttpHeaders; text: string }>((done, fail) => {
    get(url, { headers: { Cookie: cookies, ...headers }, agent: false }, res => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', chunk => text += chunk)
      res.on('end', () => done({ code: res.statusCode, headers: res.headers, text }))
      res.on('error', fail)
    }).on('error', fail)
  })
}
async function seed(url: string) {
  const first = await visit(url)
  expect(first.code).toBe(303)
  const set = first.headers['set-cookie']![0]
  expect(set).toMatch(/HttpOnly; SameSite=Lax; Path=\/planaria\/[a-f0-9]+\//)
  const cookie = set.split(';')[0]
  const second = await visit(new URL(first.headers.location!, url).href, cookie)
  expect(second.code).toBe(200)
  expect(second.headers['cache-control']).toBe('no-store')
  expect(second.headers['content-security-policy']).toContain("frame-ancestors 'none'")
  return cookie
}

describe('one-use Chrome context check', () => {
  it('rejects subresources, prefetches and unexpected hosts and accepts only the prepared profile', async () => {
    const check = await startChromeCheck('zh-CN')
    cleanup.push(check.close)
    expect(() => check.begin()).toThrow()
    for (const headers of [{}, { ...nav, 'Sec-Purpose': 'prefetch' }, { ...nav, Host: 'example.invalid' },
      { ...nav, 'Sec-Fetch-Dest': 'iframe' }]) expect((await visit(check.setupUrl, '', headers)).code).toBe(403)
    const cookie = await seed(check.setupUrl)
    expect(await check.opened).toBe(true)
    const url = check.begin()
    expect(url).not.toContain(cookie.split('=')[1])
    expect(url).not.toContain(check.setupUrl.split('/').at(-1))
    expect(() => check.begin()).toThrow()
    expect((await visit(check.setupUrl)).code).toBe(404)
    expect((await visit(url, '', {})).code).toBe(403)
    const match = await visit(url, 'other=test; ' + cookie)
    expect(match.text).toContain('Chrome 窗口匹配')
    expect(match.headers['set-cookie']![0]).toContain('Max-Age=0')
    expect(await check.result).toBe('matched')
    await expect(visit(url, cookie)).rejects.toThrow()
  })

  it('rejects a lost cookie, times out on either side of startup and cancels cleanly', async () => {
    const blocked = await startChromeCheck('en')
    cleanup.push(blocked.close)
    const redirect = await visit(blocked.setupUrl)
    await visit(new URL(redirect.headers.location!, blocked.setupUrl).href)
    expect(await blocked.opened).toBe(false)
    expect(await blocked.result).toBe('interrupted')
    const early = await startChromeCheck('en', 30)
    expect(await early.opened).toBe(false)
    expect(await early.result).toBe('expired')
    const late = await startChromeCheck('en', 2000, 30)
    cleanup.push(late.close)
    await seed(late.setupUrl)
    late.begin()
    expect(await late.result).toBe('expired')
    const closed = await startChromeCheck('en')
    closed.close()
    closed.close()
    expect(await closed.opened).toBe(false)
    expect(await closed.result).toBe('interrupted')
  })
})

function fixture(chrome = first) {
  const root = dir()
  const registry = new ProfileRegistry(root)
  const profile = registry.create(chrome.name, chrome)
  const runtime = profileRuntime(join(root, profile.id), profile)
  const executable = join(runtime.root, 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude')
  writeFileSync(executable, '#!/bin/sh\nexit 6\n', { mode: 0o700 })
  let exit: (value: { exitCode: number }) => void
  let print: (value: string) => void
  const kill = vi.fn(() => exit({ exitCode: 1 }))
  const calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = []
  const terminals = new PtyManager({
    spawn(file, args, options) {
      calls.push({ file, args, env: options.env })
      return { onData(fn: typeof print) { print = fn }, onExit(fn: typeof exit) { exit = fn }, kill } as never
    }
  }, { data() {}, changed() {} }, '/bin/sh', runtime)
  const account = { ...row, email: chrome.email, configDirectory: runtime.env.CLAUDE_CONFIG_DIR }
  const read = vi.fn(async () => parseClaudeStatus(JSON.stringify(account), 0, runtime.env.CLAUDE_CONFIG_DIR!, profile.id))
  const verify = vi.fn(async () => {})
  let cookie: string
  const open = vi.fn(async (url: string) => { cookie = await seed(url) })
  const confirm = vi.fn(async () => true)
  const extension = vi.fn(async (_directory: string): Promise<ClaudeExtension> => ({ state: 'installed', version: '1.0.40' }))
  const browser = new ClaudeBrowser({ confirm, runtime, registry, terminals, language: () => 'en', verify, open, read, extension, directory: () => '/work/kite' })
  cleanup.push(() => { browser.detach(); terminals.killAll() })
  return { profile, account, confirm, browser, runtime, registry, terminals, verify, read, extension, open, calls, kill, executable,
    print: (chunk: string) => print(chunk), cookie: () => cookie,
    checkURL: () => calls[0].args.at(-1)!.match(/http:\/\/127\.0\.0\.1:\d+\/planaria\/[a-f0-9]+\/check/)![0] }
}

const save = async (f: ReturnType<typeof fixture>) => f.registry.rememberClaude(f.profile, (await f.read()).identity!)

describe('official sessions', () => {
  it('saves the account only after the extension opened the page in the linked Chrome', async () => {
    const f = fixture()
    const { review, binding } = await f.browser.inspect()
    expect(binding).toBe('none')
    const session = (await f.browser.launch(review!))!
    expect(f.registry.claudeIdentity(f.profile.id)).toBeUndefined()
    await visit(f.checkURL(), f.cookie())
    await vi.waitFor(() => expect(session.chromeCheck).toBe('matched'))
    expect(f.registry.claudeIdentity(f.profile.id)).toBe((await f.read()).identity)
    expect((await f.browser.inspect()).binding).toBe('matched')

    const wrong = fixture(second)
    const other = (await wrong.browser.launch((await wrong.browser.inspect()).review!))!
    await visit(wrong.checkURL(), 'planaria_check=other')
    await vi.waitFor(() => expect(other.chromeCheck).toBe('different'))
    expect(wrong.registry.claudeIdentity(wrong.profile.id)).toBeUndefined()
  })

  it('replaces a saved account only on request and only after a match', async () => {
    const f = fixture()
    await save(f)
    const before = f.registry.claudeIdentity(f.profile.id)
    f.account.orgId = 'org-two'
    const { review } = await f.browser.inspect()
    for (const replace of [undefined, false, 'yes']) await expect(f.browser.launch(review!, replace)).rejects.toThrow('changed')
    expect(f.confirm).not.toHaveBeenCalled()
    const session = (await f.browser.launch(review!, true))!
    expect(f.registry.claudeIdentity(f.profile.id)).toBe(before)
    await visit(f.checkURL(), f.cookie())
    await vi.waitFor(() => expect(session.chromeCheck).toBe('matched'))
    expect(f.registry.claudeIdentity(f.profile.id)).toBe((await f.read()).identity)
    expect(f.registry.claudeIdentity(f.profile.id)).not.toBe(before)
  })

  it('withholds review tokens when the linked profile has no usable official extension, even when paired', async () => {
    const f = fixture()
    f.registry.bind(f.profile.id, randomUUID())
    for (const entry of [{ state: 'missing' }, { state: 'disabled' }, { state: 'unknown' },
      { state: 'outdated', version: '1.0.35' }] as const) {
      f.extension.mockResolvedValue(entry)
      const info = await f.browser.inspect()
      expect(info).toMatchObject({ paired: true, chrome: 'linked', claude: { state: 'ready' }, extension: entry, review: undefined })
      await expect(f.browser.launch('forged')).rejects.toThrow('changed')
    }
    expect(f.extension.mock.calls).toEqual(Array(4).fill([first.directory]))
    f.verify.mockRejectedValueOnce(new Error('unavailable'))
    expect(await f.browser.inspect()).toMatchObject({ chrome: 'unavailable', review: undefined })
    expect(f.extension).toHaveBeenCalledTimes(4)
    expect(f.confirm).not.toHaveBeenCalled()
    expect(f.open).not.toHaveBeenCalled()
    expect(f.calls).toHaveLength(0)
  })

  it('refuses stale reviews and saved matches without requesting permission or creating a session', async () => {
    const f = fixture(second)
    const initial = await f.browser.inspect()
    f.extension.mockResolvedValueOnce({ state: 'disabled' })
    await expect(f.browser.launch(initial.review)).rejects.toThrow('extension')
    const { review } = await f.browser.inspect()
    await save(f)
    expect(f.extension).toHaveBeenCalledWith(second.directory)
    for (const entry of [{ state: 'missing' }, { state: 'installed', version: '1.1.0' }] as const) {
      f.extension.mockResolvedValueOnce(entry)
      await expect(f.browser.launch(review)).rejects.toThrow('extension')
    }
    f.extension.mockResolvedValue({ state: 'missing' })
    expect(await f.browser.inspect()).toMatchObject({ binding: 'matched', extension: { state: 'missing' }, review: undefined })
    await expect(f.browser.launch(review)).rejects.toThrow('changed')
    expect(f.confirm).not.toHaveBeenCalled()
    expect(f.open).not.toHaveBeenCalled()
    expect(f.calls).toHaveLength(0)
  })

  it('stops before sending any prompt if the extension disappears during confirmation or Chrome startup', async () => {
    const f = fixture()
    const { review } = await f.browser.inspect()
    await save(f)
    f.confirm.mockImplementationOnce(async () => { f.extension.mockResolvedValueOnce({ state: 'missing' }); return true })
    await expect(f.browser.launch(review)).rejects.toThrow('extension')
    expect(f.open).not.toHaveBeenCalled()
    f.open.mockImplementationOnce(async url => { await seed(url); f.extension.mockResolvedValueOnce({ state: 'disabled' }) })
    await expect(f.browser.launch(review)).rejects.toThrow('extension')
    expect(f.open).toHaveBeenCalledOnce()
    expect(f.calls).toHaveLength(0)
    expect(f.browser.busy).toBe(false)
  })

  it('stops a session if the extension is removed during the window check', async () => {
    const f = fixture()
    const { review } = await f.browser.inspect()
    await save(f)
    const session = (await f.browser.launch(review))!
    f.extension.mockResolvedValue({ state: 'missing' })
    await visit(f.checkURL(), f.cookie())
    expect(session).toMatchObject({ status: 'stopped', chromeCheck: 'changed' })
    expect(f.kill).toHaveBeenCalledOnce()
  })

  it('rejects stale reviews, relogins, a changed organization and unavailable Chrome before launching', async () => {
    const f = fixture()
    const first = await f.browser.inspect()
    expect(first).toMatchObject({ chrome: 'linked', paired: false, binding: 'none' })
    expect(f.open).not.toHaveBeenCalled()
    const next = await f.browser.inspect()
    await expect(f.browser.launch(first.review!)).rejects.toThrow('changed')
    f.account.orgId = 'org-two'
    await expect(f.browser.launch(next.review!)).rejects.toThrow('changed')
    await f.browser.inspect()
    await save(f)
    expect((await f.browser.inspect()).binding).toBe('matched')
    expect(readFileSync(join(f.runtime.root, '..', 'profiles.json'), 'utf8')).not.toContain('org-two')
    f.account.orgId = 'org-three'
    const changed = await f.browser.inspect()
    expect(changed.binding).toBe('different')
    await expect(f.browser.launch(changed.review!)).rejects.toThrow('changed')
    f.verify.mockRejectedValueOnce(new Error('missing'))
    expect(await f.browser.inspect()).toMatchObject({ chrome: 'unavailable', review: undefined })
    f.browser.detach()
    await expect(f.browser.launch(changed.review!, true)).rejects.toThrow('changed')
    expect(f.calls).toHaveLength(0)
    expect(f.open).not.toHaveBeenCalled()
  })

  it('requires separate approval even with a saved match and never opens a browser on cancellation', async () => {
    const f = fixture()
    const { review } = await f.browser.inspect()
    await save(f)
    f.confirm.mockResolvedValueOnce(false)
    expect(await f.browser.launch(review!)).toBeUndefined()
    expect(f.confirm).toHaveBeenCalledOnce()
    expect(f.open).not.toHaveBeenCalled()
    expect(f.calls).toHaveLength(0)
  })

  it('rejects a change between opening the linked browser and starting the CLI', async () => {
    const f = fixture()
    const { review } = await f.browser.inspect()
    await save(f)
    f.open.mockImplementationOnce(async url => { await seed(url); f.account.email = 'switched@example.invalid' })
    await expect(f.browser.launch(review!)).rejects.toThrow('changed')
    expect(f.calls).toHaveLength(0)
    await expect(visit(f.open.mock.calls[0][0])).rejects.toThrow()
    expect(f.browser.busy).toBe(false)
  })

  it('revokes a pending check on detach and prevents overlapping confirmations', async () => {
    const f = fixture()
    const { review } = await f.browser.inspect()
    await save(f)
    f.open.mockImplementationOnce(async () => { f.browser.detach() })
    const launch = f.browser.launch(review!)
    await expect(f.browser.launch(review!)).rejects.toThrow('Finish')
    await expect(launch).rejects.toThrow('Chrome')
    expect(f.calls).toHaveLength(0)
    expect(f.browser.busy).toBe(false)
  })

  it('rechecks account changes during the vendor prompt even when the right Chrome returns', async () => {
    const f = fixture()
    const { review } = await f.browser.inspect()
    await save(f)
    const session = (await f.browser.launch(review!))!
    f.account.orgId = 'switched'
    await visit(f.checkURL(), f.cookie())
    expect(session).toMatchObject({ status: 'stopped', chromeCheck: 'changed' })
    expect(f.kill).toHaveBeenCalledOnce()
  })

  it('keeps two simultaneous desktops independent and stops only the mismatched session', async () => {
    const a = fixture(), b = fixture(second)
    const launch = async (f: typeof a) => {
      const { review } = await f.browser.inspect()
      await save(f)
      const session = (await f.browser.launch(review!))!
      expect(session.chromeCheck).toBe('waiting')
      const [{ file, args, env }] = f.calls
      expect(file).toBe(f.executable)
      expect(env.CLAUDE_CONFIG_DIR).toBe(f.runtime.env.CLAUDE_CONFIG_DIR)
      expect(env.PLANARIA_BROWSER_RESTRICTED).toBe('1')
      expect(args.slice(0, 3)).toEqual(['--session-id', session.id, '--append-system-prompt'])
      expect(args.slice(4, 6)).toEqual(['--chrome', '--'])
      expect(args).toHaveLength(7)
      expect(args.join(' ')).not.toMatch(/@|org-one|--mcp-config|--no-chrome/)
      expect(args[6]).not.toContain(f.cookie().split('=')[1])
      expect(args[6]).not.toContain(f.open.mock.calls[0][0])
      f.print(args[6])
      expect(session.preview).toBeUndefined()
      await expect(f.browser.launch(review!)).rejects.toThrow('Finish')
      return session
    }
    const [sa, sb] = await Promise.all([launch(a), launch(b)])
    a.browser.detach()
    expect(a.checkURL()).not.toEqual(b.checkURL())
    expect(a.runtime.env.HOME).not.toEqual(b.runtime.env.HOME)
    await Promise.all([visit(a.checkURL(), a.cookie()), visit(b.checkURL(), a.cookie())])
    expect(sa).toMatchObject({ status: 'running', chromeCheck: 'matched' })
    expect(sb).toMatchObject({ status: 'stopped', chromeCheck: 'different' })
    expect(a.kill).not.toHaveBeenCalled()
    expect(b.kill).toHaveBeenCalledOnce()
    a.terminals.reportChromeCheck(sa.id, 'different')
    expect(sa.chromeCheck).toBe('matched')
  })

  it('keeps Chrome off in an ordinary profile without a shell launcher', () => {
    const f = fixture()
    f.runtime.browserLauncher = undefined
    f.terminals.start('kite', '/work/kite', 'claude', 'Build the page')
    expect(f.calls[0].args.join(' ')).toContain('--no-chrome')
  })

  it('goes on with the same conversation in its worktree, and never runs it twice', async () => {
    const f = fixture()
    f.runtime.prefs.servers = [{ name: 'notes', url: 'https://notes.example/mcp' }]
    const { review } = await f.browser.inspect()
    const task = f.terminals.start('kite', '/work/kite', 'claude', 'Build the page')
    expect(f.calls[0].args.join(' ')).toContain('--no-chrome')
    f.confirm.mockImplementationOnce(async () => false)
    expect(await f.browser.launch(review!, false, { id: task.id, recorded: true })).toBeUndefined()
    expect(task.endedAt).toBeUndefined()

    const next = (await f.browser.launch(review!, false, { id: task.id, recorded: true }))!
    expect(f.confirm).toHaveBeenLastCalledWith(true)
    expect(task.status).toBe('stopped')
    expect(next).toMatchObject({ workspaceId: 'kite', conversation: task.id, chromeCheck: 'waiting' })
    const { args } = f.calls[1]
    expect(args.slice(args.indexOf('--resume'), args.indexOf('--resume') + 2)).toEqual(['--resume', task.id])
    expect(args).toContain('--chrome')
    expect(args.join(' ')).toContain('https://notes.example/mcp')
    // The extension's own tools must load beside the servers of the owner.
    for (const flag of ['--strict-mcp-config', '--no-chrome', '--session-id']) expect(args).not.toContain(flag)
  })

  it('starts a new conversation when nothing was said yet, and leaves controlled tasks alone', async () => {
    const f = fixture()
    const { review } = await f.browser.inspect()
    const shell = f.terminals.start('kite', '/work/kite', 'shell')
    const lane = f.terminals.start('kite', '/work/kite', 'claude', undefined, 100, 30, { sharedOrigin: 'https://kite.example' })
    for (const { id } of [shell, lane, { id: 'absent' }]) await expect(f.browser.launch(review!, false, { id, recorded: true })).rejects.toThrow('cannot use Chrome')
    const task = f.terminals.start('kite', '/work/kite', 'claude')
    const next = (await f.browser.launch(review!, false, { id: task.id, recorded: false }))!
    expect(next.id).not.toBe(task.id)
    expect(f.calls.at(-1)!.args).toEqual(expect.arrayContaining(['--session-id', next.id]))
    expect(f.calls.at(-1)!.args).not.toContain('--resume')
  })
})

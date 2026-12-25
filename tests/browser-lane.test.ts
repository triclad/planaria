import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { BROWSER_SERVER, laneFlags, writeClaudeMcpConfig } from '../src/main/browser/agent-wiring'
import { acquireLane, readHolder, releaseLane } from '../src/main/browser/lane-lock'
import { connectCdp, type Cdp } from '../src/main/browser/cdp'
import { assertNotDefaultDataDir, chromeArgs, chromeCandidates, closeLane, ensureLane, isInside, probeLane, type BrowserLane, type Fetcher, type LaneConfig } from '../src/main/browser/lanes'
import { accountMatches, browserTaskPrompt, parseAccountLine } from '../src/main/browser/prompt'
import type { StepPage } from '../src/main/domain/guided'
import { SetupPage } from '../src/main/guided/page'
import { PlanariaService } from '../src/main/service'
import { StateStore } from '../src/main/settings/store'
import { PtyManager, type PtyFactory } from '../src/main/terminals/pty-manager'

const tmp = (p: string): string => mkdtempSync(join(tmpdir(), p))

function lane(over: Partial<BrowserLane> = {}): BrowserLane {
  return { productId: 'example-shop', userDataDir: tmp('lane-'), port: 9301, ...over }
}

/** A fake /json/version endpoint and the DevToolsActivePort file a Chrome started with port 0 writes. */
function fakeChrome(l: BrowserLane): { fetcher: Fetcher; up(): void; urls: string[] } {
  let running = false
  const urls: string[] = []
  return {
    urls,
    up() {
      running = true
      writeFileSync(join(l.userDataDir, 'DevToolsActivePort'), `${l.port}\n/devtools/browser/abc`)
    },
    fetcher: async (url) => {
      urls.push(url)
      if (!running) throw new Error('ECONNREFUSED')
      return { ok: true, json: async () => ({ Browser: 'Chrome/160', webSocketDebuggerUrl: `ws://127.0.0.1:${l.port}/devtools/browser/abc` }) }
    }
  }
}

describe('browser lanes', () => {
  it("never starts Chrome on Chrome's own data folder", () => {
    expect(() => assertNotDefaultDataDir('/Users/a/Library/Application Support/Google/Chrome', 'darwin', '/Users/a')).toThrow('refusing')
    expect(() => assertNotDefaultDataDir('/Users/a/Library/Application Support/Google/Chrome/Profile 2', 'darwin', '/Users/a')).toThrow('refusing')
    expect(() => assertNotDefaultDataDir('/Users/a/Library/Application Support/Planaria/browser-lanes/x/chrome-data', 'darwin', '/Users/a')).not.toThrow()
    const l = lane()
    expect(chromeArgs(l)).toEqual([`--user-data-dir=${l.userDataDir}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check'])
  })

  it('compares paths the way each platform does', () => {
    expect(isInside('C:\\Users\\Max\\AppData\\Local\\Google\\Chrome\\User Data', 'c:/users/max/appdata/local/google/chrome/user data/Profile 2', 'win32')).toBe(true)
    expect(isInside('C:\\Users\\Max\\Planaria', 'C:\\Users\\Max\\Planaria-other\\x', 'win32')).toBe(false)
    expect(isInside('/Users/max/Planaria', '/users/MAX/planaria/a.png', 'darwin')).toBe(true) // APFS is case-insensitive by default
    expect(isInside('/home/max/Planaria', '/home/max/planaria/a.png', 'linux')).toBe(false)
    const env = { LOCALAPPDATA: 'C:\\Users\\Max\\AppData\\Local' }
    expect(() => assertNotDefaultDataDir('C:\\Users\\max\\appdata\\local\\Google\\Chrome\\User Data', 'win32', 'C:\\Users\\Max', env)).toThrow('refusing')
    expect(() => assertNotDefaultDataDir('C:\\Users\\Max\\AppData\\Roaming\\Planaria\\browser-lanes\\x\\chrome-data', 'win32', 'C:\\Users\\Max', env)).not.toThrow()
    expect(chromeCandidates('win32', 'C:\\Users\\Max', { PROGRAMFILES: 'C:\\Program Files', LOCALAPPDATA: env.LOCALAPPDATA })).toEqual([
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Users\\Max\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'
    ])
  })

  it('only counts the browser at the port its own data folder reports', async () => {
    const l = lane()
    const chrome = fakeChrome(l)
    expect((await probeLane(l, chrome.fetcher)).state).toBe('down') // no DevToolsActivePort yet
    expect(chrome.urls).toEqual([]) // and no port is guessed
    chrome.up()
    expect(await probeLane(l, chrome.fetcher)).toMatchObject({ state: 'ours', port: 9301 })
    // A different browser now answers on that port (the lane's Chrome died, something else took the port).
    writeFileSync(join(l.userDataDir, 'DevToolsActivePort'), `${l.port}\n/devtools/browser/other`)
    expect((await probeLane(l, chrome.fetcher)).state).toBe('down')
    await expect(ensureLane(l, 'chrome', [], { spawn() {}, fetcher: chrome.fetcher, sleep: async () => {} })).rejects.toThrow('did not report')
  })

  it('starts the lane once and reuses it after', async () => {
    const l = lane()
    const chrome = fakeChrome(l)
    const spawned: string[][] = []
    const deps = { spawn: (_f: string, args: string[]) => { spawned.push(args); chrome.up() }, fetcher: chrome.fetcher, sleep: async () => {} }
    expect((await ensureLane(l, 'chrome', [], deps)).started).toBe(true)
    expect((await ensureLane(l, 'chrome', [], deps)).started).toBe(false)
    expect(spawned).toHaveLength(1)
    expect(spawned[0]).toContain('--remote-debugging-port=0')
  })
})

describe('handing the lane to an agent', () => {
  it('gives Claude Code only the lane browser and Codex an override for it', () => {
    const l = lane({ port: 9302 })
    const file = writeClaudeMcpConfig(join(tmp('cfg-'), 'claude-mcp.json'), l)
    const cfg = JSON.parse(readFileSync(file, 'utf8'))
    expect(Object.keys(cfg.mcpServers)).toEqual([BROWSER_SERVER])
    expect(cfg.mcpServers[BROWSER_SERVER].args).toContain('http://127.0.0.1:9302')
    expect(laneFlags('claude', l, file)).toEqual(['--mcp-config', file, '--strict-mcp-config', '--disallowedTools', 'mcp__planaria_browser__upload_file'])
    expect(cfg.mcpServers[BROWSER_SERVER].args).toContain('--fileNavigations=false')
    const codex = laneFlags('codex', l, file)
    expect(codex[1]).toBe(`mcp_servers.${BROWSER_SERVER}.command="${process.platform === 'win32' ? 'cmd' : 'npx'}"`)
    expect(codex[3]).toContain('"--browserUrl","http://127.0.0.1:9302"')
    expect(codex).toContain('mcp_servers.planaria_browser.disabled_tools=["upload_file"]')
  })

  it('makes the agent check the signed-in account before acting, and reads its report', () => {
    const l = lane({ expectedAccount: 'owner@example.invalid' })
    const prompt = browserTaskPrompt(l, 'https://console.example.invalid', 'read the latest release status')
    expect(prompt).toContain('owner@example.invalid')
    expect(prompt).toContain('PLANARIA_STOP')
    expect(parseAccountLine(prompt)).toBeNull() // the echoed prompt is never taken for a report
    const out = 'thinking…\r\n\u001b[1mPLANARIA_ACCOUNT: Owner@Example.invalid\u001b[0m\r\n'
    expect(parseAccountLine(out)).toBe('Owner@Example.invalid')
    expect(accountMatches(l, 'Owner@Example.invalid')).toBe(true)
    expect(accountMatches(l, 'someone@example.invalid')).toBe(false)
    expect(accountMatches(l, 'none')).toBe(false)
  })

  it('lets one session hold a lane at a time and takes over a dead holder', () => {
    const file = join(tmp('lock-'), 'p', 'lane.lock')
    const a = { sessionId: 'a', agent: 'claude', pid: 111, since: 't' }
    const b = { sessionId: 'b', agent: 'codex', pid: 222, since: 't' }
    expect(acquireLane(file, a, () => true)).toEqual({ ok: true })
    expect(acquireLane(file, b, () => true)).toEqual({ ok: false, heldBy: a })
    releaseLane(file, 'b') // not the holder: no effect
    expect(readHolder(file)?.sessionId).toBe('a')
    expect(acquireLane(file, b, (pid) => pid !== 111)).toEqual({ ok: true }) // a's process is gone
    releaseLane(file, 'b')
    expect(existsSync(file)).toBe(false)
  })
})

function repo(): string {
  const dir = tmp('planaria-prod-')
  const g = (...args: string[]): void => void execFileSync('git', args, { cwd: dir })
  g('init', '-q', '-b', 'main')
  g('config', 'user.email', 'test@example.invalid')
  g('config', 'user.name', 'Test')
  writeFileSync(join(dir, 'index.html'), '<h1>example</h1>\n')
  g('add', '.')
  g('commit', '-q', '-m', 'init')
  return dir
}

describe('browser tasks in the service', () => {
  it('opens the lane for a sign-in like any Chrome, and never closes one an agent works in', async () => {
    const dir = tmp('planaria-state-')
    let open: 'none' | 'yours' | 'operated' = 'none', yes = false
    const asked: string[] = []
    const service = new PlanariaService(new StateStore(join(dir, 'planaria.json')), new PtyManager({ spawn: () => ({ onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as never }, { data() {}, changed() {} }, '/bin/zsh'),
      join(dir, 'workspaces'), undefined, undefined, { lanesRoot: join(dir, 'lanes'), filesRoot: join(dir, 'files'), approve: async message => { asked.push(message); return yes },
        laneWindow: l => ({ isOperated: async () => open === 'operated', yours: async () => { open = 'yours' }, operated: async () => { open = 'operated'; return { ...l, port: 9301, webSocketDebuggerUrl: '', browser: '', started: true } } }) })
    const shop = await service.addProduct(repo(), 'Example Shop')
    expect(await service.openBrowserLane(shop.id)).not.toHaveProperty('port')
    expect(open).toBe('yours')
    await service.startBrowserTask(shop.id, 'check console', 'claude', 'https://console.example.invalid', '')
    expect(open).toBe('operated')
    await expect(service.openBrowserLane(shop.id)).rejects.toThrow('An agent is working in this Chrome')
    // The task is over, but its window is still open and may hold a page for the owner.
    releaseLane(service.laneLockFile(shop.id), readHolder(service.laneLockFile(shop.id))!.sessionId)
    await service.openBrowserLane(shop.id)
    expect([open, asked.length]).toEqual(['operated', 1])
    yes = true
    await service.openBrowserLane(shop.id)
    expect(open).toBe('yours')
  }, 20_000)
  it('binds the session to the product lane, blocks a second session, and frees the lane when it ends', async () => {
    const spawned: { args: string[]; env: NodeJS.ProcessEnv }[] = []
    const exits: (() => void)[] = []
    const factory: PtyFactory = {
      spawn(_file, args, options) {
        spawned.push({ args, env: options.env })
        return {
          onData: () => ({ dispose() {} }),
          onExit: (cb: (e: { exitCode: number }) => void) => { exits.push(() => cb({ exitCode: 0 })); return { dispose() {} } },
          write() {}, resize() {}, kill() {}
        } as never
      }
    }
    const dir = tmp('planaria-state-')
    const ensured: string[] = []
    const service = new PlanariaService(
      new StateStore(join(dir, 'planaria.json')),
      new PtyManager(factory, { data() {}, changed() {} }, '/bin/zsh'),
      join(dir, 'workspaces'),
      undefined,
      undefined,
      { lanesRoot: join(dir, 'lanes'), filesRoot: join(dir, 'files'), filesLauncher: { command: 'node', script: '/app/planaria-files.js' }, ensureLane: async (l) => { ensured.push(l.productId); return { ...l, port: l.productId === 'example-shop' ? 9301 : 9302 } } }
    )
    const shop = await service.addProduct(repo(), 'Example Shop')
    const blog = await service.addProduct(repo(), 'Example Blog')
    service.setExpectedAccount(shop.id, 'owner@example.invalid')
    expect(service.browserLane(blog.id).userDataDir).not.toBe(service.browserLane(shop.id).userDataDir) // each product its own Chrome

    const { session } = await service.startBrowserTask(shop.id, 'check console', 'claude', 'https://console.example.invalid', 'report status')
    expect(session.lane).toEqual({ productId: shop.id, port: 9301, expectedAccount: 'owner@example.invalid' })
    const claudeCfg = JSON.parse(readFileSync(join(dir, 'lanes', shop.id, 'claude-mcp.json'), 'utf8'))
    expect(claudeCfg.mcpServers.planaria_files.args).toEqual(['/app/planaria-files.js', '--browser-url', 'http://127.0.0.1:9301', '--files-root', join(dir, 'files'), '--product', shop.id])
    expect(existsSync(join(dir, 'files', shop.id, 'planaria-files.json'))).toBe(true)
    const cmd = spawned[0].args[2]
    expect(cmd).toContain('--mcp-config')
    expect(cmd).toContain('--strict-mcp-config')
    expect(cmd).toContain(join(dir, 'lanes', shop.id, 'claude-mcp.json'))
    expect(spawned[0].env.PLANARIA_BROWSER_URL).toBe('http://127.0.0.1:9301')
    expect(ensured).toEqual([shop.id])

    await expect(service.startBrowserTask(shop.id, 'second', 'codex', 'https://console.example.invalid', '')).rejects.toThrow('in use')
    const other = await service.startBrowserTask(blog.id, 'blog', 'codex', 'https://blog.example.invalid', '')
    expect(other.session.lane?.port).toBe(9302)
    expect(spawned[1].args[2]).toContain('mcp_servers.planaria_browser.command')

    exits[0]() // the first session ends
    expect(() => service.resumeSession(session.id)).toThrow('browser task')
    const again = await service.startBrowserTask(shop.id, 'second', 'codex', 'https://console.example.invalid', '')
    expect(again.session.lane?.port).toBe(9301)
  }, 20_000)
})

// A real Chrome, when one is installed (CI's Ubuntu image has google-chrome; set PLANARIA_CHROME elsewhere).
const chrome = process.env.PLANARIA_CHROME || (spawnSync('which', ['google-chrome']).stdout?.toString().trim() ?? '')
describe.skipIf(!chrome)('a real Chrome lane', () => {
  it('starts on its own data folder and port, is recognised as ours, and is reused', async () => {
    const l = lane()
    const args = ['--headless=new', '--no-sandbox', '--disable-gpu']
    try {
      const first = await ensureLane(l, chrome, args)
      expect(first.started).toBe(true)
      expect(first.webSocketDebuggerUrl).toMatch(new RegExp(`^ws://127\\.0\\.0\\.1:${first.port}/devtools/browser/`))
      const again = await ensureLane(l, chrome, args)
      expect(again).toMatchObject({ started: false, port: first.port })
      expect(await closeLane(l)).toBe(true)
      await new Promise((r) => setTimeout(r, 500))
      expect((await probeLane(l)).state).toBe('down')
    } finally {
      await closeLane(l).catch(() => false)
    }
  }, 60_000)
})

describe('planaria_files MCP protocol', () => {
  it('answers initialize, lists its tools and reports a refused path as a tool error', async () => {
    const { FilesServer, handleMcp } = await import('../src/main/browser/files-server')
    const { productFolders } = await import('../src/main/browser/folders')
    const server = new FilesServer({ browserUrl: 'http://127.0.0.1:1', folders: productFolders(tmp('files-'), 'example-shop') })
    const init = await handleMcp(server, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
    expect((init?.result as { serverInfo: { name: string } }).serverInfo.name).toBe('planaria_files')
    const list = await handleMcp(server, { jsonrpc: '2.0', id: 2, method: 'tools/list' })
    expect((list?.result as { tools: { name: string }[] }).tools.map((t) => t.name)).toEqual(['list_files', 'attach_file', 'set_download_folder', 'downloads'])
    const outside = join(tmp('elsewhere-'), 'secret.txt')
    writeFileSync(outside, 'not for the web')
    const call = await handleMcp(server, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'attach_file', arguments: { paths: [outside] } } })
    expect(call?.result).toMatchObject({ isError: true, content: [{ text: `refused: ${outside} is outside the product folder` }] })
    expect(await handleMcp(server, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
  })
})

describe.skipIf(!chrome)('files in a real Chrome lane', () => {
  it('uploads from the product folder without a dialog, refuses other files, and files downloads by rule', async () => {
    const { createServer } = await import('node:http')
    const { FilesServer } = await import('../src/main/browser/files-server')
    const { connectCdp } = await import('../src/main/browser/cdp')
    const { ensureProductFolders, productFolders } = await import('../src/main/browser/folders')
    const site = createServer((req, res) => {
      if (req.url === '/report') {
        res.setHeader('content-disposition', 'attachment; filename="sales.csv"')
        return res.end('a,b\n1,2\n')
      }
      res.setHeader('content-type', 'text/html')
      res.end(`<input type=file id=f multiple style="display:none"><button id=b onclick="f.click()">Upload</button><a id=d href="/report">Export</a><pre id=out></pre>
<script>f.onchange=()=>out.textContent=[...f.files].map(x=>x.name).join(',')</script>`)
    })
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
    const siteUrl = `http://127.0.0.1:${(site.address() as { port: number }).port}/`
    const folders = ensureProductFolders(productFolders(tmp('files-'), 'example-shop'))
    writeFileSync(join(folders.storeAssets, 'screenshots', 'home.png'), 'png')
    const l = lane()
    let server: InstanceType<typeof FilesServer> | undefined
    try {
      const running = await ensureLane(l, chrome, ['--headless=new', '--no-sandbox', '--disable-gpu'])
      server = new FilesServer({ browserUrl: `http://127.0.0.1:${running.port}`, folders })
      await server.start()
      // The "agent": its own CDP client opens the page and clicks, as a browser tool would.
      const agent = await connectCdp(running.webSocketDebuggerUrl)
      const { targetId } = await agent.send<{ targetId: string }>('Target.createTarget', { url: siteUrl })
      const { sessionId } = await agent.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
      // Wait for the page to load, then click at once: the chooser must already be intercepted.
      for (let i = 0; i < 50; i++) {
        const ready = (await agent.send<{ result: { value: unknown } }>('Runtime.evaluate', { expression: "document.readyState === 'complete' && !!window.b", returnByValue: true }, sessionId)).result.value
        if (ready) break
        await new Promise((r) => setTimeout(r, 100))
      }
      const evalIn = async (expression: string) =>
        (await agent.send<{ result: { value: unknown } }>('Runtime.evaluate', { expression, userGesture: true, returnByValue: true }, sessionId)).result.value

      expect((await server.call('attach_file', { kind: 'store-screenshots' })).text).toContain('click the site')
      await evalIn('b.click()')
      await new Promise((r) => setTimeout(r, 300))
      const outside = join(tmp('elsewhere-'), 'secret.txt')
      writeFileSync(outside, 'not for the web')
      expect(await server.call('attach_file', { paths: [outside] })).toMatchObject({ isError: true })
      // The chooser event can take a moment (slower on Windows runners): retry until it is open.
      let attached = ''
      for (let i = 0; i < 25 && !attached.startsWith('attached'); i++) {
        attached = (await server.call('attach_file', { kind: 'store-screenshots' })).text
        if (!attached.startsWith('attached')) await new Promise((r) => setTimeout(r, 200))
      }
      expect(attached).toBe('attached: store-assets/screenshots/home.png')
      await new Promise((r) => setTimeout(r, 300))
      expect(await evalIn('out.textContent')).toBe('home.png')

      await evalIn('d.click()')
      const filed = (await server.call('downloads', { wait_seconds: 10 })).text
      expect(filed).toMatch(/^downloads\/\d{4}-\d{2}-\d{2}\/reports\/sales\.csv$/)
      expect(readFileSync(join(folders.root, filed), 'utf8')).toBe('a,b\n1,2\n')
      agent.close()
    } finally {
      server?.close()
      site.close()
      await closeLane(l).catch(() => false)
    }
  }, 60_000)
})

// Google's claim that Chrome 136+ ignores --remote-debugging-port on its default data folder holds only for
// branded Google Chrome (Chrome for Testing keeps the old behaviour). CI's Ubuntu image has branded Chrome
// and xvfb; the check runs with a window, as a user's Chrome would.
const branded = chrome && process.platform === 'linux' ? spawnSync(chrome, ['--version']).stdout?.toString() ?? '' : ''
const brandedMajor = /^Google Chrome (\d+)/.exec(branded.trim())?.[1]
const xvfb = process.platform === 'linux' ? spawnSync('which', ['xvfb-run']).stdout?.toString().trim() ?? '' : ''
describe.skipIf(!brandedMajor || Number(brandedMajor) < 136 || !xvfb)('branded Google Chrome on its default data folder', () => {
  it('opens no debugging port, which is why lanes use their own data folder', async () => {
    const home = tmp('home-') // Chrome's default data folder is $HOME/.config/google-chrome
    const { spawn } = await import('node:child_process')
    const port = 9555
    const child = spawn(xvfb, ['-a', chrome, '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`, 'about:blank'], {
      env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config') },
      stdio: ['ignore', 'ignore', 'pipe']
    })
    let stderr = ''
    child.stderr?.on('data', (c) => (stderr += String(c)))
    try {
      await new Promise((r) => setTimeout(r, 8000))
      const answered = await fetch(`http://127.0.0.1:${port}/json/version`).then(() => true, () => false)
      const chromeSays = stderr.split('\n').filter((l) => /DevTools|remote.debugging|user.data/i.test(l)).join(' | ')
      console.log(`branded Chrome ${brandedMajor}, default data folder, port answered: ${answered}; Chrome said: ${chromeSays || '(nothing)'}`)
      expect(answered).toBe(false)
    } finally {
      spawnSync('pkill', ['-f', `remote-debugging-port=${port}`])
      child.kill()
    }
  }, 60_000)
})

// The guided setup's view of a page. It is here so that the tests that start a real Chrome run one after another. The page is
// answered inside the browser, so no request leaves this computer.
const setupSpec: StepPage = { url: 'https://setup.example/start', hosts: ['setup.example'], buttons: 'ask', views: ['admin'], task: '', byHand: [] }
const setupHtml = `<!doctype html><title>Setup</title><h1>Access</h1><p>Support: 1234 5678 9012</p>
<button onclick="document.title='Admin'">Admin</button><label>Card number<input id="card"></label><label>Email<input id="mail"></label>
<button id="add" onclick="this.textContent='Added'">Add</button><a href="https://elsewhere.example/">Leave</a><input type="password" aria-label="Field">`

describe.skipIf(!chrome)('a setup page in a real Chrome', () => {
  const setup: LaneConfig = { productId: 'setup', userDataDir: join(tmp('setup-'), 'chrome-data') }
  let cdp: Cdp, session: string, page: SetupPage
  beforeAll(async () => {
    const { webSocketDebuggerUrl } = await ensureLane(setup, chrome, ['--headless=new', '--no-sandbox', '--disable-gpu'])
    cdp = await connectCdp(webSocketDebuggerUrl)
    const { targetInfos } = await cdp.send<{ targetInfos: { type: string; targetId: string }[] }>('Target.getTargets')
    session = (await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: targetInfos.find(t => t.type === 'page')!.targetId, flatten: true })).sessionId
    cdp.on(({ method, params }) => { if (method === 'Fetch.requestPaused') void cdp.send('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }], body: Buffer.from(setupHtml).toString('base64') }, session) })
    await cdp.send('Fetch.enable', {}, session)
    page = new SetupPage(webSocketDebuggerUrl, setupSpec, ['robot@setup.example'])
    await page.open()
    await vi.waitFor(async () => expect((await page.look()).controls.length).toBeGreaterThan(5), 10_000)
  }, 60_000)
  afterAll(async () => { page?.close(); cdp?.close(); await closeLane(setup).catch(() => false) })
  const ref = async (name: string) => (await page.look()).controls.find(row => row.name === name)!.ref
  const value = async (expression: string) => (await cdp.send<{ result: { value: unknown } }>('Runtime.evaluate', { expression }, session)).result.value

  it('reads headings and controls, and nothing that the person typed', async () => {
    await cdp.send('Runtime.evaluate', { expression: 'card.value="Mina 4000 0000 0000 0000"' }, session)
    const look = await page.look()
    expect(look).toMatchObject({ address: 'https://setup.example/start', title: 'Setup' })
    expect(look.text).toEqual(expect.arrayContaining(['# Access', 'Support: (number)']))
    expect(look.controls.map(row => row.name)).toEqual(expect.arrayContaining(['Admin', 'Card number', 'Email', 'Add', 'Leave']))
    expect(JSON.stringify(look)).not.toMatch(/Mina|4000/)
  })
  it('judges by what is on the page now, and presses for real', async () => {
    expect((await page.judge({ ref: await ref('Leave'), act: 'click' })).verdict).toBe('yours')
    expect((await page.judge({ ref: await ref('Field'), act: 'fill', value: 'robot@setup.example' })).verdict).toBe('never')
    expect((await page.judge({ ref: await ref('Email'), act: 'fill', value: 'robot@setup.example' })).verdict).toBe('go')
    await page.perform({ ref: await ref('Email'), act: 'fill', value: 'robot@setup.example' })
    expect(await value('mail.value')).toBe('robot@setup.example')
    const add = await ref('Add')
    expect(await page.judge({ ref: add, act: 'click' })).toMatchObject({ verdict: 'ask', control: { name: 'Add' }, host: 'setup.example' })
    await page.perform({ ref: add, act: 'click' })
    expect(await value('add.textContent')).toBe('Added')
    // The button has another name now, so the old permission is worth nothing.
    await expect(page.judge({ ref: add, act: 'click' })).rejects.toThrow('The page has changed')
  })
  it('circles the place, says what to do, and cleans up', async () => {
    await page.show('Press this one.', await ref('Email'))
    expect(await value('mail.style.outline.includes("4px") && document.getElementById("planaria-guide").textContent')).toBe('Planaria · Press this one.')
    expect((await page.look()).text.join()).not.toContain('Press this one')
    await page.show('')
    expect(await value('mail.style.outline + document.querySelectorAll("#planaria-guide").length')).toBe('0')
  })
  it('opens only pages of the step', async () => { await expect(page.open('https://elsewhere.example/')).rejects.toThrow('does not belong') })
})

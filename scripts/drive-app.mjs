// Drives the real Planaria window over the Chrome DevTools Protocol: real mouse clicks and typing, no stubs in
// the app. Works for the compiled project and for a packaged app on Linux, macOS and Windows.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolve(port))
  })
})

class ViewClosed extends Error {}

class Session {
  #next = 1
  #waiting = new Map()
  constructor(socket) {
    this.socket = socket
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data)
      const job = this.#waiting.get(message.id)
      if (!job) return
      this.#waiting.delete(message.id)
      if (message.error) job.reject(new Error(message.error.message))
      else job.resolve(message.result)
    })
    socket.addEventListener('close', () => {
      for (const job of this.#waiting.values()) job.reject(new ViewClosed('The page closed before it replied'))
      this.#waiting.clear()
    })
  }
  static open(url) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url)
      socket.addEventListener('open', () => resolve(new Session(socket)))
      socket.addEventListener('error', () => reject(new Error('Cannot attach to ' + url)))
    })
  }
  send(method, params = {}) {
    if (this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new ViewClosed('The page is no longer open'))
    const id = this.#next++
    return new Promise((resolve, reject) => {
      // Capture the call site, never the request body (it may contain a challenge).
      // On timeout, a screenshot and teardown must not wait another minute each on the same socket.
      const timeout = new Error('The app stopped answering during ' + method)
      const timer = setTimeout(() => {
        this.#waiting.delete(id)
        reject(timeout)
        this.socket.close()
      }, 60_000)
      const end = done => value => { clearTimeout(timer); done(value) }
      this.#waiting.set(id, { resolve: end(resolve), reject: end(reject) })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async evaluate(expression, extra = {}) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...extra })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
}

/** One Planaria window. Every action waits for its element, as a person would. */
export class Window {
  constructor(session, shots) { this.session = session; this.shots = shots; this.count = 0 }
  js(expression) { return this.session.evaluate(expression) }
  text() { return this.js('document.body.innerText') }

  async until(expression, what = expression, seconds = 20) {
    const end = Date.now() + seconds * 1000
    while (Date.now() < end) {
      // IPC predicates return promises. Coerce the resolved value, never the promise object.
      const value = await this.js("Promise.resolve((" + expression + ")).then(value => !!value)").catch(() => undefined)
      if (value) return value
      await pause(100)
    }
    throw new Error('Did not appear: ' + what + '\n--- window text ---\n' + (await this.text()).slice(-1500))
  }
  see(text, seconds) {
    return this.until('document.body.innerText.includes(' + JSON.stringify(text) + ')', '“' + text + '”', seconds)
  }
  async #point(selector, label) {
    const find = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].filter(el => !el.disabled && el.getClientRects().length' +
      (label ? ' && (el.innerText.trim() === ' + JSON.stringify(label) + ' || el.title === ' + JSON.stringify(label) + ')' : '') + ').at(-1)'
    await this.until('!!' + find, selector + (label ? ' “' + label + '”' : ''))
    return JSON.parse(await this.js('(() => { const el = ' + find + '; el.scrollIntoView({ block: "center" });' +
      'const r = el.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]) })()'))
  }
  async click(label, selector = 'button', { closesView = false } = {}) {
    const [x, y] = await this.#point(selector, label)
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      try {
        await this.session.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 })
      } catch (error) {
        // Closing an embedded profile can destroy its CDP target before the mouse-up reply arrives.
        if (!closesView || type !== 'mouseReleased' || !(error instanceof ViewClosed)) throw error
      }
    }
    await pause(250)
  }
  async openSettings(action) {
    const more = 'details[data-nav=settings]'
    await this.until('document.querySelector("' + more + '")', 'the settings section')
    if (!await this.js('document.querySelector("' + more + '").open')) await this.click(undefined, more + ' > summary')
    await this.click(undefined, more + ' [data-action=' + action + ']')
  }
  async type(selector, value) {
    await this.#point(selector)
    await this.js('(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); el.focus(); el.select?.() })()')
    await this.session.send('Input.insertText', { text: value })
    await pause(120)
  }
  /** Native select popups are outside the page, so set the value the way the browser would. */
  async choose(selector, value) {
    await this.#point(selector)
    await this.js('(() => { const el = document.querySelector(' + JSON.stringify(selector) + '); el.value = ' + JSON.stringify(value) +
      '; el.dispatchEvent(new Event("change", { bubbles: true })) })()')
    await pause(150)
  }
  async shot(name) {
    await pause(350)
    const { data } = await this.session.send('Page.captureScreenshot', { format: 'png' })
    const file = join(this.shots, String(++this.count).padStart(2, '0') + '-' + name + '.png')
    writeFileSync(file, Buffer.from(data, 'base64'))
    console.log('shot', file)
  }
}

/** Start the app with its own home and data folder. `answer` decides native approval dialogs, which CDP cannot press. */
export async function launch({ command, args = [], home, userHome = home, shots, env = {}, answer }) {
  const [port, inspect] = [await freePort(), await freePort()]
  for (const dir of [home, shots]) mkdirSync(dir, { recursive: true })
  // Synthetic accounts and UI regression tests stay offline unless a walk explicitly simulates an update feed.
  const prefs = join(home, 'app-data', 'updates.json')
  if (!existsSync(prefs)) {
    mkdirSync(join(home, 'app-data'), { recursive: true })
    writeFileSync(prefs, JSON.stringify({ automatic: false }), { flag: 'wx', mode: 0o600 })
  }
  // A test window may be behind another app while the owner works. Keep its timers and
  // paint loop running so simulated mouse events can finish without stealing focus.
  const quiet = process.platform === 'darwin' && process.env.PLANARIA_SHOW_QA !== '1'
  const child = spawn(command, ['--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--inspect=127.0.0.1:' + inspect, ...args, '--remote-debugging-port=' + port,
    ...(quiet ? ['--planaria-background-qa'] : []),
    '--user-data-dir=' + join(home, 'app-data')], {
    env: { ...process.env, HOME: userHome, USERPROFILE: userHome, ...env }, stdio: ['ignore', 'pipe', 'pipe']
  })
  let log = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log += chunk })
  let exited
  child.on('exit', code => { exited = code ?? 'signal' })
  const targets = async (from, wanted) => {
    for (let i = 0; i < 300; i++) {
      if (exited !== undefined) throw new Error('The app exited early (' + exited + ')\n' + log.slice(-3000))
      const rows = await fetch('http://127.0.0.1:' + from + '/json').then(r => r.json(), () => [])
      const found = rows.find(wanted)
      if (found) return found.webSocketDebuggerUrl
      await pause(100)
    }
    throw new Error('No window appeared\n' + log.slice(-3000))
  }
  const main = await Session.open(await targets(inspect, () => true))
  // The inspector answers before Electron has put its own `electron` module in place. Until the app's main file is
  // loaded, asking for it would find the npm package of that name instead.
  for (let i = 0; i < 100 && !await main.evaluate('!!process.mainModule').catch(() => false); i++) await pause(100)
  // Hidden Mac tests cannot dismiss Electron's native exception dialog.
  // Fail immediately on a crash or an unexpected visible test window.
  if (quiet) await main.evaluate('(() => { const { app, BrowserWindow, dialog } = process.getBuiltinModule("module").createRequire(' +
    JSON.stringify(join(process.cwd(), 'x.js')) + ')("electron"); const watch = w => { if (w.isVisible()) app.exit(3);' +
    ' w.on("show", () => app.exit(3)) }; process.on("uncaughtException", () => app.exit(4)); dialog.showErrorBox = () => app.exit(4);' +
    ' BrowserWindow.getAllWindows().forEach(watch); app.on("browser-window-created", (_,w) => watch(w)) })()')
  // The app's own question panel can only be pressed by a person. Where the test window is on the screen, make it count as
  // hidden: the app then asks with the system dialog, which the walks answer.
  else await main.evaluate('process.getBuiltinModule("module").createRequire(' + JSON.stringify(join(process.cwd(), 'x.js')) + ')("electron").BrowserWindow.prototype.isVisible = () => false; 0')
  if (answer) {
    await main.evaluate('(() => { const { dialog } = process.getBuiltinModule("module").createRequire(' +
      JSON.stringify(join(process.cwd(), 'x.js')) + ')("electron"); globalThis.__asked = [];' +
      'dialog.showMessageBox = async (...a) => { const o = a.at(-1); globalThis.__asked.push(o.message + "\\n" + (o.detail ?? "")); return { response: ' + (answer === 'approve' ? 1 : 0) + ' } } })()')
  }
  const attach = async (wanted = () => true) => {
    const url = await targets(port, t => t.type === 'page' && !t.url.startsWith('devtools:') && wanted(t))
    const session = await Session.open(url)
    await session.send('Page.enable')
    return new Window(session, shots)
  }
  /** The window of a named profile, told apart by asking the page itself. */
  const profileWindow = async () => {
    for (let i = 0; i < 100; i++) {
      const rows = await fetch('http://127.0.0.1:' + port + '/json').then(r => r.json(), () => [])
      for (const row of rows.filter(t => t.type === 'page')) {
        const session = await Session.open(row.webSocketDebuggerUrl)
        if (await session.evaluate('window.planaria?.desktop.current()').catch(() => null)) {
          await session.send('Page.enable')
          return new Window(session, shots)
        }
        session.socket.close()
      }
      await pause(100)
    }
    throw new Error('The profile window did not open')
  }
  return {
    main, attach, profileWindow,
    asked: () => main.evaluate('globalThis.__asked ?? []'),
    log: () => log,
    async close() {
      if (exited === undefined) {
        await main.evaluate('process.getBuiltinModule("module").createRequire(' + JSON.stringify(join(process.cwd(), 'x.js')) + ')("electron").app.quit()').catch(() => {})
        for (let i = 0; i < 50 && exited === undefined; i++) await pause(100)
      }
      if (exited === undefined) child.kill('SIGKILL')
      if (quiet && exited === 3) throw new Error('An isolated test window became visible.')
      if (quiet && exited === 4) throw new Error('The isolated main process raised an uncaught exception or native error dialog.')
    }
  }
}

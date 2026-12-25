import { BrowserWindow, safeStorage, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { trackerHost, type Visit } from '../domain/analytics'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Vault } from './android'
import { pathOf } from './commands'

/** The system keychain. Electron's plain-text fallback on Linux does not count as one. */
export function systemVault(): Vault | undefined {
  const ready = () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  if (!ready()) return
  return { protect: value => safeStorage.encryptString(value), reveal: value => safeStorage.decryptString(value) }
}

/** An app started from the desktop has a shorter search path than a terminal. */
export function toolEnvironment(parent: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (process.platform === 'win32') return { ...parent }
  const usual = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', join(homedir(), '.local', 'bin')]
  return { ...parent, PATH: [...new Set([...pathOf(parent).split(delimiter), ...usual])].filter(Boolean).join(delimiter) }
}

/** Draw one of Planaria's own pages as a PNG. No script, no network and no access to the app. */
export async function renderPicture(html: string, width: number, height: number): Promise<Buffer> {
  const win = new BrowserWindow({ show: false, width, height, useContentSize: true, frame: false, enableLargerThanScreen: true,
    webPreferences: { offscreen: true, javascript: false, sandbox: true, partition: 'publish-artwork' } })
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    // capturePage needs a graphics card on some systems. A frame painted off screen does not. The first frames can
    // still be blank, so keep the newest one and stop when the page's own background has arrived and settled.
    let frame: Electron.NativeImage | undefined
    let quiet = 0
    win.webContents.on('paint', (_event, _area, image) => { frame = image; quiet = 0 })
    win.webContents.invalidate()
    for (let i = 0; i < 100; i++) {
      await new Promise(done => setTimeout(done, 100))
      if (frame && !frame.isEmpty() && frame.toBitmap().subarray(0, 3).some(value => value < 250) && ++quiet > 3) return frame.resize({ width, height }).toPNG()
    }
    throw new Error('The picture stayed empty')
  } finally { win.destroy() }
}

/** Chromium's network stack follows the system proxy and certificates. Node's own follows NODE_EXTRA_CA_CERTS and the
 * proxy variables, which some Linux and company setups rely on instead, so it gets the second try. */
export function systemFetch(first: typeof fetch, second: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    try { return await first(input, init) } catch (error) {
      if (init?.signal?.aborted) throw error
      return second(input, init)
    }
  }
}

/**
 * Visit a published site once, the way a new visitor would: a hidden window with its own empty, in-memory storage.
 * Planaria reads only whether its consent bar is there, presses Accept through the loader's own call, asks for one
 * test event and notes the requests to counting services. `offline` stops every request that leaves the site.
 */
export async function visitSite(url: string, { nonce, offline, signal }: { nonce: string; offline: boolean; signal: AbortSignal }): Promise<Visit> {
  const partition = 'planaria-visit-' + randomUUID()
  const visitor = session.fromPartition(partition, { cache: false })
  const origin = new URL(url).origin
  let accepted = false
  const before: string[] = []
  const after: { url: string; body?: string }[] = []
  visitor.webRequest.onBeforeRequest((details, done) => {
    let host = '', external = true
    try { const target = new URL(details.url); host = target.hostname; external = target.origin !== origin } catch { /* data: and the like */ }
    if (trackerHost.test(host)) {
      const body = details.uploadData?.map(part => part.bytes ? Buffer.from(part.bytes).toString('utf8') : '').join('') || undefined
      if (accepted) after.push({ url: details.url, ...(body ? { body: body.slice(0, 20_000) } : {}) })
      else before.push(details.url)
    }
    done({ cancel: offline && external && !details.url.startsWith('data:') })
  })
  const win = new BrowserWindow({ show: false, width: 1200, height: 800,
    webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true } })
  const pause = (ms: number) => new Promise<void>((done, fail) => {
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', () => { clearTimeout(timer); fail(new Error('Stopped')) }, { once: true })
  })
  const run = (code: string) => win.webContents.executeJavaScript(code, true)
  try {
    await win.loadURL(url)
    await pause(1500)
    const banner = await run("!!document.getElementById('planaria-consent')") === true
    accepted = true
    await run('window.planariaAnalytics && window.planariaAnalytics.accept()')
    await pause(offline ? 1000 : 4000)
    const tested = await run('!!(window.planariaAnalytics && window.planariaAnalytics.test(' + JSON.stringify(nonce) + '))') === true
    // Services send in batches. Give them time, then leave the page so that what is queued goes out.
    await pause(offline ? 500 : 6000)
    await win.loadURL('about:blank').catch(() => undefined)
    await pause(offline ? 0 : 1500)
    return { banner, before, after, tested }
  } finally {
    win.destroy()
    visitor.webRequest.onBeforeRequest(null)
    await visitor.clearStorageData().catch(() => undefined)
  }
}

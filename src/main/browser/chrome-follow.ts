import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { translate, type Language } from '../domain/language'
import { linkMessages } from '../domain/locales/profile-links'

export interface FollowProfile { slot: number; label: string; initials: string }
const host = '127.0.0.1'
const escape = (text: string) => text.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')

/** Chrome's command line can raise the window of a profile only by opening a page in it. The first page stays as that
 * profile's tab and carries its name and colour. Every later one finds that tab and closes itself, so switching
 * profiles never adds windows or tabs. The page reads nothing from Chrome and reports nothing but that it opened. */
export class ChromeFollow {
  enabled = false
  private port = 0
  private server?: Promise<Server>
  private pages = new Map<string, { profile: FollowProfile; opened(): void }>()

  constructor(private root: string, private language: () => Language) {
    try {
      const saved = JSON.parse(readFileSync(join(root, 'chrome-follow.json'), 'utf8'))
      this.enabled = saved.enabled === true
      if (Number.isInteger(saved.port) && saved.port >= 1024 && saved.port <= 65535) this.port = saved.port
    } catch { /* First launch or invalid settings. */ }
  }

  set(enabled: unknown) {
    if (typeof enabled !== 'boolean') throw new Error('Invalid setting')
    this.enabled = enabled
    this.save()
    return enabled
  }

  /** Each address works once. */
  async page(profile: FollowProfile, opened: () => void) {
    this.server ??= this.listen().catch(error => { this.server = undefined; throw error })
    const { port } = (await this.server).address() as AddressInfo
    const path = '/planaria-window/' + randomBytes(16).toString('hex')
    // A Chrome that never opened its page must not leave addresses behind.
    if (this.pages.size > 20) this.pages.clear()
    this.pages.set(path, { profile, opened })
    return 'http://' + host + ':' + port + path
  }

  async close() {
    const server = await this.server?.catch(() => undefined)
    this.server = undefined
    server?.close()
    server?.closeAllConnections()
  }

  private save() {
    const tmp = join(this.root, randomUUID() + '.tmp')
    writeFileSync(tmp, JSON.stringify({ enabled: this.enabled, port: this.port }), { flag: 'wx', mode: 0o600 })
    renameSync(tmp, join(this.root, 'chrome-follow.json'))
  }

  /** The same port after a restart, so a tab from the last run is still found. */
  private async listen() {
    const start = (port: number) => new Promise<Server>((done, fail) => {
      const server = createServer({ requestTimeout: 5000, headersTimeout: 4000 }, (req, res) => {
        const nonce = randomBytes(16).toString('base64')
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Referrer-Policy', 'no-referrer')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Connection', 'close')
        res.setHeader('Content-Security-Policy',
          "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-" + nonce + "'; frame-ancestors 'none'; base-uri 'none'")
        const { port: own } = server.address() as AddressInfo
        const page = req.method === 'GET' && req.headers.host === host + ':' + own && req.headers['sec-fetch-dest'] === 'document' &&
          !req.headers['sec-purpose'] && this.pages.get(req.url ?? '')
        if (!page) { res.writeHead(404).end(); return }
        this.pages.delete(req.url!)
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(this.render(page.profile, nonce))
        page.opened()
      })
      server.once('error', fail)
      server.listen(port, host, () => { server.off('error', fail); server.on('error', () => {}); done(server) })
    })
    const server = await start(this.port).catch(() => start(0))
    server.unref()
    const { port } = server.address() as AddressInfo
    if (port !== this.port) { this.port = port; this.save() }
    return server
  }

  private render({ slot, label, initials }: FollowProfile, nonce: string) {
    const language = this.language()
    const colour = 'hsl(' + (249 + slot * 137) % 360 + ' 39% 33%)'
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="10" fill="' + colour + '"/></svg>'
    return '<!doctype html><html lang="' + language + '"><meta charset="utf-8"><meta name="color-scheme" content="light dark">' +
      '<title>' + escape(label) + ' · Planaria</title><link rel="icon" href="data:image/svg+xml,' + encodeURIComponent(icon) + '">' +
      '<style>body{font:17px/1.6 system-ui;max-width:34em;margin:14vh auto;padding:24px}b{display:inline-grid;place-content:center;width:52px;' +
      'height:52px;border-radius:16px;color:#fff;background:' + colour + '}h1{font-size:24px}</style><b>' + escape(initials) + '</b><h1>' +
      escape(label) + '</h1><p>' + escape(translate(language, linkMessages, 'This Chrome window belongs to this Planaria profile. Keep this tab so the window can follow the profile.')) +
      '</p><script nonce="' + nonce + '">let kept=false;const c=new BroadcastChannel("planaria-window");' +
      'c.onmessage=({data})=>{if(data==="ask"){if(kept)c.postMessage("kept")}else if(!kept)close()};' +
      'c.postMessage("ask");setTimeout(()=>{kept=true},1500)</script></html>'
  }
}

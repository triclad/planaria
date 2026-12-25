import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { translate, type Language } from '../domain/language'
import { browserMessages } from '../domain/locales/claude-browser'

type Outcome = 'matched' | 'different' | 'expired' | 'interrupted'
const host = '127.0.0.1'
const nonce = () => randomBytes(24).toString('hex')

/** An anonymous one-shot window check. Only the selected Chrome receives the
 * setup URL. The public check URL cannot set the cookie and carries no account
 * data. A match proves a browser context at that moment, not who operates it. */
export async function startChromeCheck(language: Language, setupMs = 20_000, checkMs = 600_000) {
  const path = '/planaria/' + nonce() + '/'
  const seed = path + 'open/' + nonce()
  const marker = 'planaria_check=' + nonce()
  const attributes = '; HttpOnly; SameSite=Lax; Path=' + path
  const t = (key: string) => translate(language, browserMessages, key)
  const page = (message: string) => '<!doctype html><html lang="' + language + '"><meta charset="utf-8">' +
    '<meta name="color-scheme" content="light dark"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Planaria · Chrome</title><style>body{font:17px/1.6 system-ui;max-width:34em;margin:14vh auto;padding:24px}' +
    'b{font-size:15px;opacity:.75}h1{font-size:24px}</style><b>Planaria · Claude in Chrome</b><h1>' + t(message) + '</h1></html>'
  let phase: 'opening' | 'seeded' | 'ready' | 'checking' | 'closed' = 'opening'
  let ready!: (ok: boolean) => void
  let resolve!: (outcome: Outcome) => void
  const opened = new Promise<boolean>(done => { ready = done })
  const result = new Promise<Outcome>(done => { resolve = done })
  let timer: ReturnType<typeof setTimeout>
  let origin: string
  const server = createServer({ requestTimeout: 5000, headersTimeout: 4000 }, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Connection', 'close')
    if ('http://' + req.headers.host !== origin || req.method !== 'GET' || req.headers['sec-fetch-mode'] !== 'navigate' ||
        req.headers['sec-fetch-dest'] !== 'document' || req.headers['sec-purpose'] || req.headers.purpose) {
      res.writeHead(403).end()
      return
    }
    const same = (req.headers.cookie ?? '').split(/;\s*/).includes(marker)
    if (phase === 'opening' && req.url === seed) {
      phase = 'seeded'
      res.writeHead(303, { Location: path + 'ready', 'Set-Cookie': marker + attributes + '; Max-Age=660' }).end()
      return
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (phase === 'seeded' && req.url === path + 'ready') {
      if (!same) {
        res.end(page('Chrome could not keep the window marker. Return to Planaria.'))
        finish('interrupted')
        return
      }
      phase = 'ready'
      res.end(page('This Chrome profile is ready. Return to Planaria to continue.'))
      ready(true)
      return
    }
    if (phase === 'checking' && req.url === path + 'check') {
      res.setHeader('Set-Cookie', 'planaria_check=' + attributes + '; Max-Age=0')
      res.end(page(same ? 'The Chrome window matches. Check the site account before working.' :
        'Another Chrome profile opened this page. Stop and check the extension.'))
      finish(same ? 'matched' : 'different')
      return
    }
    res.writeHead(404).end()
  })
  function finish(outcome: Outcome) {
    if (phase === 'closed') return
    phase = 'closed'
    clearTimeout(timer)
    ready(false)
    resolve(outcome)
    server.close()
    // A stale preconnect or an incomplete request must not keep the listener alive.
    server.closeIdleConnections()
  }
  const port = await new Promise<number>((done, fail) => {
    const unavailable = () => {
      if (server.listening) server.close()
      fail(new Error('Could not start the Chrome check.'))
    }
    server.once('error', unavailable)
    server.listen(0, host, () => {
      const address = server.address()
      if (!address || typeof address === 'string') return unavailable()
      server.off('error', unavailable)
      server.on('error', () => finish('interrupted'))
      done(address.port)
    })
  })
  origin = 'http://' + host + ':' + port
  timer = setTimeout(() => finish('expired'), setupMs)
  return {
    setupUrl: origin + seed, opened, result,
    begin() {
      if (phase !== 'ready') throw new Error('Chrome did not confirm this window. Open the linked Chrome and try again.')
      phase = 'checking'
      clearTimeout(timer)
      timer = setTimeout(() => finish('expired'), checkMs)
      return origin + path + 'check'
    },
    close: () => finish('interrupted')
  }
}

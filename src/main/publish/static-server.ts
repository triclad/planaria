import { createServer, type Server } from 'node:http'
import { lstatSync, readFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'

const types: Record<string, string> = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.txt': 'text/plain', '.xml': 'application/xml',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.pdf': 'application/pdf', '.wasm': 'application/wasm'
}
const text = /^(?:text\/|image\/svg|application\/(?:json|xml|manifest))/

/** Read one public file of a folder. Hidden files, links and anything outside the folder do not exist. */
export function publicFile(root: string, pathname: string): { path: string; type: string; body: Buffer } | undefined {
  let name: string
  try { name = decodeURIComponent(pathname) } catch { return }
  if (name.endsWith('/')) name += 'index.html'
  const parts = name.split('/').slice(1)
  if (!name.startsWith('/') || /[\\\0]/.test(name) || parts.some(part => !part || part.startsWith('.') || part.startsWith('_'))) return
  const base = resolve(root)
  const file = resolve(join(base, ...parts))
  if (!file.startsWith(base + sep)) return
  try {
    // A linked folder could lead outside, so every part is checked.
    let at = base
    for (const [n, part] of parts.entries()) {
      at = join(at, part)
      const stat = lstatSync(at)
      if (n === parts.length - 1 ? !stat.isFile() : !stat.isDirectory()) return
    }
    return { path: '/' + parts.join('/'), type: types[extname(file).toLowerCase()] ?? 'application/octet-stream', body: readFileSync(file) }
  } catch { return }
}

export interface LocalSite { url: string; close(): void }
/** Serve a finished site on this computer only. */
export function serveFolder(root: string): Promise<LocalSite> {
  return new Promise((done, fail) => {
    const server: Server = createServer((req, res) => {
      const { port } = server.address() as { port: number }
      if (req.headers.host !== '127.0.0.1:' + port || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(403).end(); return }
      const pathname = (req.url ?? '/').split('?')[0]
      const found = publicFile(root, pathname) ?? undefined
      const page = found ?? publicFile(root, '/404.html')
      if (!page) { res.writeHead(404).end('Not found'); return }
      res.writeHead(found ? 200 : 404, { 'Content-Type': page.type + (text.test(page.type) ? '; charset=utf-8' : ''), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
      res.end(req.method === 'HEAD' ? undefined : page.body)
    })
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      server.unref()
      const { port } = server.address() as { port: number }
      done({ url: 'http://127.0.0.1:' + port, close: () => { server.close(); server.closeAllConnections() } })
    })
  })
}

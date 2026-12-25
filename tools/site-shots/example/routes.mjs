import { readFileSync } from 'node:fs'

const publicFiles = new Map([
  ['/index.html', 'text/html'],
  ['/style.css', 'text/css'],
  ['/app.js', 'text/javascript'],
  ['/packing.js', 'text/javascript']
])

export function route(path, method = 'GET') {
  if (method !== 'GET' && method !== 'HEAD') return { status: 405, type: 'text/plain', body: 'Method not allowed' }
  if (path === '/') path = '/index.html'
  const type = publicFiles.get(path)
  if (!type) return { status: 404, type: 'text/plain', body: 'Not found' }
  try {
    // Pictures and fonts stay as bytes. Reading them as text would damage them.
    const body = readFileSync(new URL('.' + path, import.meta.url), /^(?:text\/|image\/svg|application\/(?:json|manifest))/.test(type) ? 'utf8' : undefined)
    return { status: 200, type, body }
  } catch {
    return { status: 500, type: 'text/plain', body: 'Missing application asset' }
  }
}

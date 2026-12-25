import type { TemplateId } from '../domain/bootstrap'
import { webFiles } from './templates/web'

const packageFile = JSON.stringify({
  private: true,
  version: '0.1.0',
  type: 'module',
  engines: { node: '>=22' },
  scripts: { start: 'node server.mjs', test: 'node --test test.mjs' }
}, null, 2) + '\n'

// Keep the editable starter independent of Planaria. Only the assets listed below can be served.
const server = `import { createServer } from 'node:http'
import { route } from './routes.mjs'

const host = '127.0.0.1'
const port = Number(process.env.PORT ?? 3000)
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT')

const server = createServer((req, res) => {
  const suffix = req.socket.localPort === 80 ? '' : ':' + req.socket.localPort
  if (req.headers.host !== host + suffix && req.headers.host !== 'localhost' + suffix) {
    res.writeHead(403).end()
    return
  }
  const { status, type, body } = route(req.url.split('?')[0], req.method)
  res.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache'
  })
  res.end(body)
})

server.listen(port, host, () => {
  console.log('Listening at http://' + host + ':' + server.address().port)
})
`

const test = `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { route } from './routes.mjs'

test('private files and unsupported methods stay unavailable', () => {
  for (const path of ['/.env', '/launch.yaml', '/.git/config', '/../package.json']) {
    assert.equal(route(path).status, 404)
  }
  assert.equal(route('/', 'POST').status, 405)
})
`

function apiFiles(name: string) {
  return {
    'routes.mjs': `import { channel } from 'node:diagnostics_channel'

const requests = channel('request_completed')
const product = ${JSON.stringify(name)}

function json(status, data) {
  const body = JSON.stringify(data)
  requests.publish({ status })
  return { status, type: 'application/json', body }
}

export function route(path, method = 'GET') {
  if (method !== 'GET' && method !== 'HEAD') return json(405, { error: 'Method not allowed' })
  if (path === '/') return json(200, { product, endpoints: ['/health', '/api/status'] })
  if (path === '/health') return json(200, { ok: true })
  if (path === '/api/status') return json(200, { product, status: 'ready' })
  return json(404, { error: 'Unknown endpoint' })
}
`,
    'test.mjs': test + `
test('health and product status return JSON', () => {
  assert.deepEqual(JSON.parse(route('/health').body), { ok: true })
  const result = route('/api/status')
  assert.equal(result.type, 'application/json')
  assert.equal(JSON.parse(result.body).status, 'ready')
})
`
  }
}

function staticFiles(id: Exclude<TemplateId, 'api'>, name: string) {
  const assets = webFiles(id, name)
  const entries = Object.keys(assets).map(file => {
    const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css'
      : file.endsWith('.svg') ? 'image/svg+xml' : file.endsWith('.webmanifest') ? 'application/manifest+json' : 'text/javascript'
    return "  ['/" + file + "', '" + type + "']"
  })
  return {
    ...assets,
    'routes.mjs': `import { readFileSync } from 'node:fs'

const publicFiles = new Map([
${entries.join(',\n')}
])

export function route(path, method = 'GET') {
  if (method !== 'GET' && method !== 'HEAD') return { status: 405, type: 'text/plain', body: 'Method not allowed' }
  if (path === '/') path = '/index.html'
  const type = publicFiles.get(path)
  if (!type) return { status: 404, type: 'text/plain', body: 'Not found' }
  try {
    // Pictures and fonts stay as bytes. Reading them as text would damage them.
    const body = readFileSync(new URL('.' + path, import.meta.url), /^(?:text\\/|image\\/svg|application\\/(?:json|manifest))/.test(type) ? 'utf8' : undefined)
    return { status: 200, type, body }
  } catch {
    return { status: 500, type: 'text/plain', body: 'Missing application asset' }
  }
}
`,
    'test.mjs': test + `
test('the page and linked resources load', () => {
  const page = route('/')
  assert.equal(page.type, 'text/html')
  assert.match(page.body, /<main/)
  for (const [, path] of page.body.matchAll(/(?:src|href)="(\\/[^"]+)"/g)) {
    assert.equal(route(path).status, 200, path)
  }
})
`
  }
}

export function starterFiles(id: TemplateId, name: string): Record<string, string> {
  const shared = { 'package.json': packageFile, 'server.mjs': server }
  switch (id) {
    case 'api': return { ...shared, ...apiFiles(name) }
    case 'landing':
    case 'webapp':
    case 'mobile': return { ...shared, ...staticFiles(id, name) }
    default: throw new Error('Unknown starter template')
  }
}

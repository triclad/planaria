import { createServer } from 'node:http'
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

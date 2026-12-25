// The program behind "planaria-mcp" (built to out/main/planaria-mcp.js). A coding tool starts it and talks MCP over its
// standard input. It carries each call to the open Planaria window through a private socket and holds nothing itself.
import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'
import { bridgeSession, type BridgeReply } from './tools'

const [socket = ''] = process.argv.slice(2)
const closed: BridgeReply = { isError: true, text: 'Planaria is not open, or calls from other tools are switched off for this profile. Ask the owner to open Planaria and look at Profile setup → MCP servers.' }

const answer = bridgeSession(request => new Promise(resolve => {
  let body = ''
  const connection = createConnection(socket, () => connection.write(JSON.stringify({ ...request, code: process.env.PLANARIA_TASK_CODE ?? '' }) + '\n'))
  connection.setEncoding('utf8')
  connection.on('data', chunk => { body += chunk })
  connection.on('error', () => resolve(closed))
  connection.on('close', () => {
    try {
      const { text, isError } = JSON.parse(body)
      resolve(typeof text === 'string' ? { text, ...(isError === true ? { isError } : {}) } : closed)
    } catch { resolve(closed) }
  })
}))
createInterface({ input: process.stdin }).on('line', line => {
  let message: unknown
  try { message = JSON.parse(line) } catch { process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}}\n'); return }
  void answer(message).then(reply => { if (reply) process.stdout.write(JSON.stringify(reply) + '\n') })
}).on('close', () => process.exit(0))

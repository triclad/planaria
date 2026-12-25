// Test-only account service. No outbound requests, no credentials on disk. Every run starts empty.
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

export async function registrationLab() {
  const profiles = new Map()
  const inbox = new Map()
  const grants = new Map()
  const secret = randomUUID()
  const label = 'kite-' + randomUUID().slice(0, 10)
  const accounts = { gcp: label + '@team.example.invalid', cloudflare: label + '@edge.example.invalid', github: label }
  const server = createServer(async (req, res) => {
    const reply = (status, body = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'POST' || req.headers.origin || req.headers.authorization !== 'Bearer ' + secret) return reply(403)
    try {
      let raw = ''
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 1024) return reply(413)
      }
      const { id, account, code, grant } = JSON.parse(raw)
      if (!Object.hasOwn(accounts, id) || account !== accounts[id]) return reply(400)
      if (req.url === '/register') {
        if (profiles.has(id)) return reply(409)
        profiles.set(id, { account, verified: false })
        inbox.set(id, randomUUID())
        return reply(201)
      }
      const profile = profiles.get(id)
      if (!profile) return reply(404)
      if (req.url === '/confirm') {
        if (!inbox.has(id) || code !== inbox.get(id)) return reply(403)
        inbox.delete(id)
        profile.verified = true
        return reply(200)
      }
      if (!profile.verified) return reply(403)
      if (req.url === '/authorize') {
        const ticket = randomUUID()
        grants.set(ticket, id)
        return reply(201, { grant: ticket })
      }
      if (req.url === '/redeem') {
        if (grants.get(grant) !== id) return reply(403)
        grants.delete(grant)
        return reply(200, { account: profile.account })
      }
      return reply(404)
    } catch { return reply(400) }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  server.unref()
  const endpoint = 'http://127.0.0.1:' + server.address().port
  async function post(id, path, body = {}, expected = 200) {
    const result = await fetch(endpoint + path, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3000),
      headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
      body: JSON.stringify({ id, account: accounts[id], ...body }) })
    if (result.status !== expected) throw new Error('Unexpected local account response for ' + path + ' (' + result.status + ')')
    return result.json()
  }
  return {
    accounts,
    async register(id) {
      await post(id, '/register', {}, 201)
      await post(id, '/register', {}, 409)
      await post(id, '/authorize', {}, 403)
      await post(id, '/confirm', { code: 'wrong' }, 403)
      const code = inbox.get(id)
      await post(id, '/confirm', { code })
      await post(id, '/confirm', { code }, 403)
    },
    async signIn(id) {
      const { grant } = await post(id, '/authorize', {}, 201)
      const { account } = await post(id, '/redeem', { grant })
      await post(id, '/redeem', { grant }, 403)
      return account
    },
    async close() {
      profiles.clear()
      inbox.clear()
      grants.clear()
      await new Promise(resolve => server.close(resolve))
    }
  }
}

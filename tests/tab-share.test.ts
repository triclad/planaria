import { describe, expect, it } from 'vitest'
import { TabCommands } from '../src/main/browser/tab-commands'
import { createTabShare } from '../src/main/browser/tab-share'

const origin = 'https://console.example.invalid'
const account = 'operator@example.invalid'
const extension = 'chrome-extension://' + 'a'.repeat(32)

describe('signed-in tab sharing', () => {
  it('requires a site and an expected account', async () => {
    await expect(createTabShare('shop', '', origin)).rejects.toThrow('account')
    for (const site of ['http://example.invalid', 'file:///home', 'https://user@example.invalid', '']) {
      await expect(createTabShare('shop', account, site)).rejects.toThrow('HTTPS')
    }
  })

  it.each(['claude', 'codex'] as const)('gives %s only the confirmed selection, once authorized', async (agent) => {
    const share = await createTabShare('shop', account, origin + '/private?query=abc')
    const [port, sender] = share.request.code.split('.')
    const selection = 'Report for Wednesday'
    const post = (route: string, body: object, auth = sender, from = extension) =>
      fetch('http://127.0.0.1:' + port + '/' + route, {
        method: 'POST', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth, ...(from ? { Origin: from } : {}) }
      })
    const payload = { origin, selection }
    try {
      expect(share.request.origin).toBe(origin)
      expect(() => share.activate(agent)).toThrow('Share')
      expect((await post('share', payload, 'wrong')).status).toBe(403)
      expect((await post('share', payload, sender, origin)).status).toBe(403)
      expect((await post('share', { ...payload, origin: 'https://other.example.invalid' })).status).toBe(403)
      expect((await post('share', { origin, selection: 'x'.repeat(12001) })).status).toBe(400)
      expect(await (await post('check', { origin })).json()).toEqual({ productId: 'shop', origin, account, live: false })
      expect(share.ready()).toBe(false)
      expect((await post('share', payload)).ok).toBe(true)
      expect(share.ready()).toBe(true)
      expect((await post('share', { origin, selection: 'replacement' })).status).toBe(403)
      const options = share.activate(agent)
      const token = options.env.PLANARIA_TAB_KEY
      expect(options.flags.join(' ')).toContain('PLANARIA_TAB_KEY')
      for (const value of [token, sender, selection, account]) expect(options.flags.join(' ')).not.toContain(value)
      expect(() => share.activate(agent)).toThrow()
      expect((await post('mcp', {}, sender, '')).status).toBe(403)
      expect((await post('mcp', {}, token, extension)).status).toBe(403)
      const call = async (method: string, name?: string) =>
        (await post('mcp', { id: 1, jsonrpc: '2.0', method, params: { name } }, token, '')).json()
      expect(await call('initialize')).toMatchObject({ result: { serverInfo: { name: 'planaria_tab' } } })
      expect(await call('tools/list')).toMatchObject({ result: { tools: [{ name: 'read_selection' }] } })
      expect(await call('tools/call', 'click')).toHaveProperty('error')
      expect(await call('tools/call', 'read_selection')).toMatchObject({
        result: { content: [{ type: 'text', text: JSON.stringify(payload) }] }
      })
      options.onEnd()
      await expect(call('tools/list')).rejects.toThrow()
    } finally {
      share.close()
    }
  })
})

describe('agent-operated live tabs', () => {
  const ref = '00000000-1111-2222-3333-444444444444'

  it('only accepts bounded tool inputs and revokes a pending action on cancellation', async () => {
    const commands = new TabCommands()
    const abort = new AbortController()
    for (const [name, args] of [
      ['evaluate', {}], ['click', { ref, selector: 'button' }], ['snapshot', { url: origin }],
      ['fill', { ref, text: 'x'.repeat(1001) }], ['scroll', { direction: 'left' }]
    ] as const) {
      expect((await commands.call(name, args, abort.signal)).isError).toBe(true)
    }
    const answer = commands.call('fill', { ref, text: 'New title' }, abort.signal)
    expect(commands.poll()).toEqual({ id: 1, action: { name: 'fill', ref, text: 'New title' } })
    expect(commands.poll()).toEqual({ id: 1 })
    expect(commands.finish(1, 'early', false)).toBe(false)
    expect((await commands.call('snapshot', {}, abort.signal)).isError).toBe(true)
    abort.abort()
    expect((await answer).isError).toBe(true)
    expect(commands.claim(1)).toBe(false)
  })

  it.each(['claude', 'codex'] as const)('relays %s calls to the paired extension only and disconnects on stop', async (agent) => {
    const share = await createTabShare('shop', account, origin, true)
    const [port, sender] = share.request.code.split('.')
    const post = (route: string, token: string, data: object = {}, from = extension) =>
      fetch('http://127.0.0.1:' + port + '/' + route, {
        method: 'POST', body: JSON.stringify({ origin, ...data }),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...(from ? { Origin: from } : {}) }
      })
    try {
      expect((await post('share', sender, { selection: 'text' })).status).toBe(403)
      expect((await post('connect', sender, { origin: 'https://other.example.invalid' })).status).toBe(403)
      const { controller } = await (await post('connect', sender)).json()
      expect((await post('connect', sender)).status).toBe(403)
      expect((await post('poll', sender)).status).toBe(403)
      expect((await post('poll', controller, {}, 'chrome-extension://' + 'b'.repeat(32))).status).toBe(403)
      const opts = share.activate(agent)
      const reader = opts.env.PLANARIA_TAB_KEY
      expect(opts.liveTab).toBe(true)
      expect((await post('poll', reader)).status).toBe(403)
      expect((await post('mcp', controller, {}, '')).status).toBe(403)
      const rpc = async (method: string, params = {}) => (await post('mcp', reader, { method, id: 3, params }, '')).json()
      const tools = (await rpc('tools/list')).result.tools
      expect(tools.map((t: {name: string}) => t.name)).toEqual(['snapshot', 'scroll', 'click', 'fill'])
      const call = rpc('tools/call', { name: 'click', arguments: { ref } })
      let job
      for (let n = 0; n < 20 && !job?.id; n++) job = await (await post('poll', controller)).json()
      expect(job.action).toEqual({ name: 'click', ref })
      const { id } = job
      expect((await post('claim', controller, { id })).status).toBe(200)
      expect((await post('claim', controller, { id })).status).toBe(409)
      expect((await post('result', controller, { id, isError: true, text: 'Declined' })).ok).toBe(true)
      expect((await call).result).toMatchObject({ isError: true, content: [{ text: 'Declined' }] })
      opts.onStop()
      await expect(rpc('tools/list')).rejects.toThrow()
    } finally {
      share.close()
    }
  })
})

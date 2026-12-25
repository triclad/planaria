import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { afterEach, expect, it, vi } from 'vitest'
import { ChromeFollow } from '../src/main/browser/chrome-follow'

const open: ChromeFollow[] = []
const make = (root: string) => { const follow = new ChromeFollow(root, () => 'en'); open.push(follow); return follow }
afterEach(async () => { for (const follow of open.splice(0)) await follow.close() })
const get = (url: string, headers: Record<string, string> = { 'sec-fetch-dest': 'document' }) =>
  new Promise<{ status?: number; body: string; csp?: string }>((done, fail) => request(url, { headers }, res => {
    let body = ''
    res.on('data', data => { body += data })
    res.on('end', () => done({ status: res.statusCode, body, csp: String(res.headers['content-security-policy']) }))
  }).on('error', fail).end())
const profile = { slot: 1, label: 'Night <b>studio</b>', initials: 'NS' }

it('serves the profile tab once, without page markup from its name', async () => {
  const follow = make(mkdtempSync(join(tmpdir(), 'planaria-follow-')))
  const opened = vi.fn()
  const url = await follow.page(profile, opened)
  expect((await get(url, {})).status).toBe(404)
  expect((await get(url, { 'sec-fetch-dest': 'document', host: 'site.example.invalid' })).status).toBe(404)
  expect(opened).not.toHaveBeenCalled()
  const page = await get(url)
  expect(page.status).toBe(200)
  expect(page.body).not.toContain('<b>studio')
  const nonce = /script nonce="([^"]+)"/.exec(page.body)![1]
  expect(page.csp).toContain("default-src 'none'")
  expect(page.csp).toContain("'nonce-" + nonce + "'")
  expect(opened).toHaveBeenCalledTimes(1)
  expect((await get(url)).status).toBe(404)
})

it('stays off until chosen, then keeps the choice and the address after a restart', async () => {
  const root = mkdtempSync(join(tmpdir(), 'planaria-follow-'))
  const first = make(root)
  expect(first.enabled).toBe(false)
  expect(() => first.set('yes')).toThrow('Invalid')
  first.set(true)
  const origin = new URL(await first.page(profile, () => {})).origin
  await first.close()
  const second = make(root)
  expect(second.enabled).toBe(true)
  expect(new URL(await second.page(profile, () => {})).origin).toBe(origin)
  // Another program took the port: use a free one instead of failing.
  const third = make(root)
  expect(new URL(await third.page(profile, () => {})).origin).not.toBe(origin)
  expect(readFileSync(join(root, 'chrome-follow.json'), 'utf8')).not.toContain('studio')
})

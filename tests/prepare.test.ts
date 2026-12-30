import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ServiceView } from '../src/main/domain/infrastructure'
import { prepareMessages } from '../src/main/domain/locales/prepare'
import { parseSiteMarks, prepareView, siteIds, sites } from '../src/main/domain/prepare'
import { Preparation } from '../src/main/integrations/prepare'
import { grantTexts } from '../src/renderer/src/Prepare'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'planaria-prepare-')) })
afterEach(() => rmSync(root, { recursive: true, force: true }))
const service = (id: ServiceView['id'], state: ServiceView['state'], account?: string): ServiceView => ({ id, state, account, accounts: [], targets: [] })
function fixture() {
  const chrome: { directory?: string; email?: string } = { directory: 'Profile 2', email: 'moon@example.invalid' }
  const services: ServiceView[] = []
  const open = vi.fn(async (_url: string) => {})
  const verify = vi.fn(async () => {})
  return { chrome, services, open, verify, desk: new Preparation(root, { chrome: () => chrome, services: () => services, connections: () => [], open, verify, now: () => 100 }) }
}
const row = (view: ReturnType<Preparation['view']>, id: string) => view.rows.find(item => item.id === id)!

it('needs both the Chrome sign-in and the tool permission', async () => {
  const { desk, services } = fixture()
  desk.confirm('github', true)
  expect(row(desk.view(), 'github')).toMatchObject({ web: 'confirmed', grant: 'none', ready: false })
  services.push(service('github', 'choose', 'paper'))
  expect(row(desk.view(), 'github')).toMatchObject({ grant: 'checked', ready: true })
  services[0] = service('github', 'expired', 'paper')
  expect(row(desk.view(), 'github')).toMatchObject({ grant: 'problem', ready: false })
  services[0] = service('github', 'unchecked', 'paper')
  expect(row(desk.view(), 'github')).toMatchObject({ grant: 'saved', ready: true })
  expect(row(desk.confirm('gtm', true), 'gtm')).toMatchObject({ grant: 'browser', ready: true })
})
it('opens only what is needed and left, and never calls an opened page signed in', async () => {
  const { desk, open } = fixture()
  desk.confirm('google', true)
  desk.need('claude', false)
  const view = await desk.openRest()
  expect(open.mock.calls.map(([url]) => url)).toEqual((['github', 'gcp', 'ga4', 'gtm', 'cloudflare'] as const).map(id => sites[id].page))
  expect(row(view, 'github')).toMatchObject({ web: 'opened', ready: false })
  await desk.open('google')
  expect(row(desk.view(), 'google').web).toBe('confirmed')
  await expect((async () => desk.open('https://example.invalid'))()).rejects.toThrow('supported')
})
it('stops at the first page that does not open', async () => {
  const { desk, open } = fixture()
  open.mockRejectedValueOnce(new Error('changed'))
  await expect(desk.openRest()).rejects.toThrow('changed')
  expect(open).toHaveBeenCalledTimes(1)
  expect(desk.view().rows.every(item => item.web === 'none')).toBe(true)
})
it('asks again after another Chrome is linked, and keeps what is needed', () => {
  const { desk, chrome } = fixture()
  desk.confirm('github', true)
  desk.need('posthog', true)
  chrome.directory = 'Profile 3'
  expect(row(desk.view(), 'github').web).toBe('none')
  expect(row(desk.view(), 'posthog').needed).toBe(true)
  delete chrome.directory
  expect(() => desk.confirm('github', true)).toThrow('Chrome')
})
it('saves no account, email or Chrome folder', () => {
  const { desk } = fixture()
  desk.confirm('github', true)
  expect(readFileSync(join(root, 'prepare.json'), 'utf8')).not.toMatch(/moon|Profile 2|example/)
  expect(parseSiteMarks({ github: { web: 'yes', at: 1 }, other: { web: 'opened', at: 1 }, gtm: { web: 'opened', at: -1 } })).toEqual({ github: {}, gtm: {} })
})
it('counts optional services only when they are wanted, in three languages', () => {
  expect(prepareView(true, {}, [], [])).toMatchObject({ needed: 7, ready: 0 })
  for (const text of Object.values(grantTexts)) expect(prepareMessages[text], text).toHaveLength(2)
  for (const id of siteIds) expect(new URL(sites[id].page).protocol).toBe('https:')
})

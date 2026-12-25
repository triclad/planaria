import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectionView } from '../src/main/domain/accounts'
import { openingKind, openingMail, openingRows, openings, parseMarks, type OpeningState } from '../src/main/domain/openings'
import { openingMessages } from '../src/main/domain/locales/openings'
import { resourceIds } from '../src/main/domain/resources'
import { AccountOpenings } from '../src/main/integrations/openings'
import { openingStates } from '../src/renderer/src/Openings'

const linked = (id: ConnectionView['id'], status: ConnectionView['status'] = 'unverified'): ConnectionView =>
  ({ id, via: 'browser', account: 'paper', status, revision: 'r' })

describe('every service of the catalogue can be opened', () => {
  it('names an official HTTPS page, a cost and what to have ready, in all three languages', () => {
    expect(Object.keys(openings).sort()).toEqual([...resourceIds].sort())
    const words = (text: string) => { expect(openingMessages[text], text).toHaveLength(2) }
    for (const id of resourceIds) {
      const { pages, cost, prepare } = openings[id]
      expect(pages.length).toBeGreaterThan(0)
      expect(pages.length === 1 || pages.every(page => page.label), id).toBe(true)
      for (const { url, label } of pages) {
        const page = new URL(url)
        expect([page.protocol, page.username, page.search, page.hash], id).toEqual(['https:', '', '', ''])
        if (label) words(label)
      }
      words(cost)
      expect(prepare.length).toBeGreaterThan(0)
      prepare.forEach(words)
    }
    Object.values(openingStates).forEach(words)
    for (const [key, texts] of Object.entries(openingMessages)) for (const text of texts)
      expect((text.match(/\{\w+\}/g) ?? []).sort(), key).toEqual((key.match(/\{\w+\}/g) ?? []).sort())
  })
  it('checks three with a guided plan, two with the Google account, and claims nothing for the rest', () => {
    const of = (kind: string) => resourceIds.filter(id => openingKind(id) === kind)
    expect(of('assisted').sort()).toEqual(['cloudflare', 'gcp', 'github'])
    expect(of('google').sort()).toEqual(['firebase', 'ga4'])
    expect(of('manual')).toHaveLength(9)
  })
  it('filters mail by sender and never by address', () => {
    expect(openingMail('gitlab')).toBe('https://mail.google.com/mail/u/0/#search/from%3Agitlab.com+newer_than%3A1d')
    expect(openingMail('aws')).toBe('https://mail.google.com/mail/u/0/#search/from%3A%28amazon.com+OR+signin.aws+OR+awsapps.com%29+newer_than%3A1d')
    expect(openingMail('apple')).toContain('newer_than%3A14d')
    expect(openingMail('firebase')).toBeUndefined()
  })
  it('keeps only known steps and lets a real connection win over a reminder', () => {
    const marks = parseMarks({ aws: { step: 'opened', at: 5, account: 'x' }, apple: { step: 'review', at: 6 }, vercel: { step: 'review', at: 6 },
      gitlab: { step: 'done', at: 1 }, posthog: { step: 'opened', at: -1 }, other: { step: 'opened', at: 1 } })
    expect(marks).toEqual({ aws: { step: 'opened', at: 5 }, apple: { step: 'review', at: 6 } })
    for (const bad of [null, 3, [], 'x']) expect(parseMarks(bad)).toEqual({})
    const states = Object.fromEntries(openingRows(marks, [linked('aws'), linked('github', 'verified'), linked('play', 'expired')])
      .map(row => [row.id, row.state])) as Record<string, OpeningState>
    expect(states).toMatchObject({ aws: 'linked', github: 'verified', play: 'linked', apple: 'review', vercel: 'none' })
  })
})

describe('the owner signs up; Planaria opens pages and remembers the step', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'planaria-openings-')) })
  afterEach(() => rmSync(root, { recursive: true, force: true }))
  function fixture(chrome = true) {
    const connections: ConnectionView[] = []
    const open = vi.fn(async (_url: string) => {})
    const save = vi.fn((row: { id: ConnectionView['id']; account: string }) => {
      if (!row.account) throw new Error('Check the connection method and public account identifier.')
      connections.push({ ...linked(row.id), account: row.account })
    })
    const center = new AccountOpenings(root, { open, save, connections: () => connections, now: () => 100,
      profile: () => ({ linked: chrome, ...(chrome ? { email: 'paper@example.invalid' } : {}) }) })
    const state = (id: string) => center.view().rows.find(row => row.id === id)?.state
    return { center, open, save, connections, state }
  }
  it('opens only listed pages and stores no account, address or email', async () => {
    const f = fixture()
    await f.center.open('posthog', 1)
    expect(f.open).toHaveBeenLastCalledWith('https://eu.posthog.com/signup')
    for (const [id, choice] of [['posthog', 2], ['posthog', '0'], ['posthog', -1], ['https://example.invalid', 0], ['__proto__', 0], [undefined, 0]])
      await expect(f.center.open(id, choice)).rejects.toThrow('Choose a supported service.')
    expect(f.open).toHaveBeenCalledTimes(1)
    expect(JSON.parse(readFileSync(join(root, 'openings.json'), 'utf8'))).toEqual({ posthog: { step: 'opened', at: 100 } })
    await f.center.mail('posthog')
    expect(f.open).toHaveBeenLastCalledWith(openingMail('posthog'))
    expect(f.state('posthog')).toBe('opened')
  })
  it('does not mark a page that failed to open', async () => {
    const f = fixture()
    f.open.mockRejectedValueOnce(new Error('No browser'))
    await expect(f.center.open('vercel')).rejects.toThrow('No browser')
    expect(f.state('vercel')).toBe('none')
    expect(existsSync(join(root, 'openings.json'))).toBe(false)
  })
  it('keeps a review across restarts and reopening, only where the provider reviews', async () => {
    const f = fixture()
    f.center.review('apple')
    await f.center.open('apple')
    expect(fixture().state('apple')).toBe('review')
    expect(() => f.center.review('gitlab')).toThrow()
    f.center.reset('apple')
    expect(f.state('apple')).toBe('none')
    writeFileSync(join(root, 'openings.json'), 'broken')
    expect(f.state('apple')).toBe('none')
  })
  it('links the name the owner gives without calling it verified, and never replaces an account', async () => {
    const f = fixture()
    await f.center.open('aws')
    expect(() => f.center.finish('aws', ' ')).toThrow()
    expect(f.state('aws')).toBe('opened')
    f.center.finish('aws', ' paper ')
    expect(f.save).toHaveBeenLastCalledWith({ id: 'aws', via: 'browser', account: 'paper' })
    expect(f.state('aws')).toBe('linked')
    for (const again of [() => f.center.finish('aws', 'other'), () => f.center.review('aws'), () => f.center.reset('aws')]) expect(again).toThrow()
    await expect(f.center.open('aws')).rejects.toThrow()
    // These have a tool that can prove the account, so a typed name is not accepted.
    for (const id of ['github', 'gcp', 'cloudflare', 'firebase', 'ga4']) expect(() => f.center.finish(id, 'paper')).toThrow()
    expect(f.save).toHaveBeenCalledTimes(2)
  })
  it('never opens a mailbox outside the linked Chrome', async () => {
    const f = fixture(false)
    await f.center.open('gitlab')
    await expect(f.center.mail('gitlab')).rejects.toThrow('Choose a Chrome profile first')
    expect(f.open).toHaveBeenCalledTimes(1)
  })
})

import { expect, it } from 'vitest'
import { lookOf, parseLook, partNote, productParts, type ProductStatus } from '../src/main/domain/product-nav'
import { productNavMessages } from '../src/main/domain/locales/product-nav'

const product = { id: 'paper-kite', name: 'Paper kite', repoPath: '/x', addedAt: '' }
it('takes a look from the lists only, and falls back for older products', () => {
  expect(parseLook({ name: ' Kite ', icon: 'globe', color: 'teal', id: 'other' })).toEqual({ name: 'Kite', icon: 'globe', color: 'teal' })
  for (const bad of [null, { name: '', icon: 'globe', color: 'teal' }, { name: 'a\nb', icon: 'globe', color: 'teal' }, { name: 'x'.repeat(61), icon: 'globe', color: 'teal' }, { name: 'x', icon: 'constructor', color: 'teal' }, { name: 'x', icon: 'globe', color: '#fff' }])
    expect(() => parseLook(bad)).toThrow()
  expect(lookOf(product)).toEqual({ name: 'Paper kite', icon: 'folder', color: 'gray' })
  expect(lookOf({ ...product, icon: 'gone', color: 'blue' })).toMatchObject({ icon: 'folder', color: 'blue' })
})
it('says unknown for what could not be read, and never invents a state', () => {
  for (const part of productParts) { expect(partNote(part, undefined).text).toBe('…'); expect(partNote(part, { product: 'a' }).text).toBe('Unknown') }
  expect(partNote('version', { product: 'a', version: { live: true } }).text).toBe('Unknown')
  const s: ProductStatus = { product: 'a', direction: { done: 5, total: 5 }, tasks: { open: 3, waiting: 1 }, work: { copies: 2, running: 0 }, version: { live: true, ahead: 2 }, resources: { bound: 4, stale: 0 }, numbers: 'waiting',
    growth: { creatives: 3, social: { linked: true, signedIn: true, scheduled: 2, failed: 0 }, ads: { linked: true, signedIn: false, running: 1, paused: 0 } } }
  expect(productParts.map(part => [partNote(part, s).text, partNote(part, s).tone])).toEqual([['Direction chosen', 'good'], ['{count} waiting for you', 'act'], ['{count} copies', 'quiet'],
    ['{count} changes to publish', 'act'], ['{count} linked', 'good'], ['{count} scheduled', 'good'], ['Connected', 'good'], ['{count} spending', 'act'], ['Check the test visit', 'act']])
  expect(partNote('version', { product: 'a', version: { live: false } }).text).toBe('Not online')
  expect(partNote('numbers', { product: 'a', numbers: 'counting' })).toMatchObject({ text: 'Counting, reading not set up', tone: 'act' })
  // With a linked property there is nothing left to connect.
  expect(partNote('numbers', { product: 'a', numbers: 'ready' })).toMatchObject({ text: 'Ready to read', tone: 'good' })
  const posts = (social: object) => partNote('creatives', { ...s, growth: { ...s.growth!, social: { ...s.growth!.social, ...social } } }).text
  expect([posts({ failed: 1 }), posts({ scheduled: 0 })]).toEqual(['{count} posts failed', '{count} files'])
  expect(partNote('analysis', { product: 'a', direction: { done: 2, total: 6 } })).toMatchObject({ text: '{done} of {total} steps', params: { done: 2, total: 6 } })
})
it('translates every note', () => {
  for (const [key, pair] of Object.entries(productNavMessages)) for (const text of pair) expect((text.match(/\{\w+\}/g) ?? []).sort(), key).toEqual((key.match(/\{\w+\}/g) ?? []).sort())
  const states: ProductStatus[] = [{ product: 'a', direction: { done: 2, total: 5 }, tasks: { open: 1, waiting: 0 }, work: { copies: 0, running: 0 }, version: { live: true, ahead: 0 }, resources: { bound: 0, stale: 0 }, numbers: 'on',
      growth: { creatives: 0, social: { linked: false, signedIn: false, scheduled: 0, failed: 0 }, ads: { linked: false, signedIn: true, running: 0, paused: 0 } } },
    { product: 'a', direction: { done: 0, total: 0 }, tasks: { open: 0, waiting: 0 }, work: { copies: 1, running: 1 }, version: { live: false }, resources: { bound: 1, stale: 1 }, numbers: 'off',
      growth: { creatives: 1, social: { linked: true, signedIn: false, scheduled: 0, failed: 0 }, ads: { linked: true, signedIn: false, running: 0, paused: 1 } } },
    ...([[true, 0, 1, 1], [true, 0, 0, 0]] as const).map(([signedIn, scheduled, failed, paused]) => ({ product: 'a', growth: { creatives: 1, social: { linked: true, signedIn, scheduled, failed }, ads: { linked: true, signedIn, running: 0, paused } } }))]
  for (const s of states) for (const part of productParts) expect(productNavMessages[partNote(part, s).text], partNote(part, s).text).toBeDefined()
})

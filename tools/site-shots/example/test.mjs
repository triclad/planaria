import assert from 'node:assert/strict'
import { test } from 'node:test'
import { route } from './routes.mjs'

test('private files and unsupported methods stay unavailable', () => {
  for (const path of ['/.env', '/launch.yaml', '/.git/config', '/../package.json']) {
    assert.equal(route(path).status, 404)
  }
  assert.equal(route('/', 'POST').status, 405)
})

test('the page and linked resources load', () => {
  const page = route('/')
  assert.equal(page.type, 'text/html')
  assert.match(page.body, /<main/)
  for (const [, path] of page.body.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
    assert.equal(route(path).status, 200, path)
  }
})

const { clampDays, left, makeList, restore } = await import('./packing.js')
const names = list => list.map(item => item.text)

test('a trip gets what everyone needs, what it needs, and enough underwear', () => {
  const list = makeList({ trip: 'beach', days: 5 })
  assert.ok(names(list).includes('身份证件') && names(list).includes('防晒霜'))
  assert.equal(list.find(item => item.text === '换洗内衣').count, 5)
  assert.equal(left(list), list.length)
  assert.ok(!names(list).includes('雨伞'))
  assert.ok(names(makeList({ trip: 'work', days: 1, rain: true, abroad: true })).includes('护照和签证'))
})
test('own things come back on the next trip, once', () => {
  const list = makeList({ trip: 'weekend', days: 2, own: ['相机', '家门钥匙'] })
  assert.equal(names(list).filter(text => text === '家门钥匙').length, 1)
  assert.equal(list.find(item => item.text === '相机').own, true)
})
test('days stay between 1 and 30, and a damaged save starts empty', () => {
  assert.deepEqual([0, 3.4, 99, 'x'].map(clampDays), [1, 3, 30, 1])
  assert.deepEqual(restore('{broken'), { list: [], own: [], title: '' })
  assert.deepEqual(restore(null), { list: [], own: [], title: '' })
  assert.deepEqual(restore(JSON.stringify({ list: [{ text: '伞', done: true }, 7], own: ['伞', 3], title: 'x' })), { list: [{ text: '伞', count: 1, done: true, own: false }], own: ['伞'], title: 'x' })
})

test('the way home starts with the same things, all unticked', async () => {
  const { again } = await import('./packing.js')
  const list = makeList({ trip: 'work', days: 2 }).map(item => ({ ...item, done: true }))
  assert.equal(left(again(list)), list.length)
  assert.equal(left(list), 0)
})

import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { StateStore } from '../src/main/settings/store'

describe('state store', () => {
  it('starts empty, saves atomically and privately, and survives a bad file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'planaria-')), 'planaria.json')
    const store = new StateStore(file)
    expect(store.read().products).toEqual([])
    store.update((s) => s.products.push({ id: 'a', name: 'A', repoPath: '/x', addedAt: 't' }))
    expect(JSON.parse(readFileSync(file, 'utf8')).products[0].id).toBe('a')
    // Unix permission bits; Windows has no such bits (files there are private to the user profile instead).
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
    writeFileSync(file, '{broken')
    expect(store.read().products).toEqual([])
  })
})

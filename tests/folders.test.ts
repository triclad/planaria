import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { downloadFolder, ensureProductFolders, fileDownload, filesOfKind, nameMatches, productFolders, resolveUploadPath, safeFileName, writeDownloadPrefs } from '../src/main/browser/folders'

function product() {
  const filesRoot = mkdtempSync(join(tmpdir(), 'planaria-files-'))
  const f = ensureProductFolders(productFolders(filesRoot, 'example-shop'))
  return { filesRoot, f }
}

describe('product folders', () => {
  it('creates the layout and an editable rules file', () => {
    const { f } = product()
    for (const d of ['store-assets/screenshots', 'builds', 'downloads']) expect(existsSync(join(f.root, d))).toBe(true)
    expect(JSON.parse(readFileSync(join(f.root, 'planaria-files.json'), 'utf8')).files[0].kind).toBe('store-screenshots')
  })

  it('matches name patterns', () => {
    expect(nameMatches('*.{png,jpg}', 'Shot 1.PNG')).toBe(true)
    expect(nameMatches('*.{png,jpg}', 'notes.txt')).toBe(false)
    expect(nameMatches('icon.png', 'icon.png')).toBe(true)
  })

  it('hands out only regular, visible files inside the product folder', () => {
    const { filesRoot, f } = product()
    writeFileSync(join(f.storeAssets, 'screenshots', '1.png'), 'x')
    writeFileSync(join(f.root, '.env'), 'SECRET=1')
    const outside = join(filesRoot, 'other-product.txt')
    writeFileSync(outside, 'not yours')
    symlinkSync(outside, join(f.storeAssets, 'sneaky.png'))
    expect(resolveUploadPath(f.root, 'store-assets/screenshots/1.png')).toMatch(/1\.png$/)
    expect(() => resolveUploadPath(f.root, outside)).toThrow('outside the product folder')
    expect(() => resolveUploadPath(f.root, '../other-product.txt')).toThrow('outside the product folder')
    expect(() => resolveUploadPath(f.root, 'store-assets/sneaky.png')).toThrow('outside the product folder') // symlink resolved
    expect(() => resolveUploadPath(f.root, '.env')).toThrow('hidden')
    expect(() => resolveUploadPath(f.root, 'store-assets')).toThrow('not a file')
    writeFileSync(join(f.storeAssets, 'old.lnk'), 'shortcut')
    expect(() => resolveUploadPath(f.root, 'store-assets/old.lnk')).toThrow('shortcut')
    expect(() => resolveUploadPath(f.root, 'store-assets/screenshots/1.png:hidden', 'win32')).toThrow('not a plain file name')
  })

  it('finds files by kind, newest first', () => {
    const { f } = product()
    writeFileSync(join(f.storeAssets, 'screenshots', 'a.png'), 'a')
    writeFileSync(join(f.storeAssets, 'screenshots', 'b.jpg'), 'b')
    writeFileSync(join(f.storeAssets, 'screenshots', 'readme.txt'), 'no')
    expect(filesOfKind(f.root, 'store-screenshots').map((p) => basename(p)).sort()).toEqual(['a.png', 'b.jpg'])
    expect(() => filesOfKind(f.root, 'nope')).toThrow('no rule')
  })

  it('files downloads by day and rule, without overwriting', () => {
    const { f } = product()
    const day = downloadFolder(f, '', new Date(2026, 11, 17))
    expect(day).toBe(join(f.downloads, '2026-12-17'))
    expect(() => downloadFolder(f, '../../..')).toThrow('outside the downloads folder')
    const incoming = join(f.downloads, '.incoming')
    mkdirSync(incoming, { recursive: true })
    const routes = [{ match: '*.csv', into: 'reports' }]
    writeFileSync(join(incoming, 'g1'), 'a')
    writeFileSync(join(incoming, 'g2'), 'b')
    expect(fileDownload(join(incoming, 'g1'), 'sales.csv', day, routes)).toBe(join(day, 'reports', 'sales.csv'))
    expect(fileDownload(join(incoming, 'g2'), 'sales.csv', day, routes)).toBe(join(day, 'reports', 'sales-2.csv'))
  })

  it('names downloads safely on every platform', () => {
    expect(safeFileName('..\\..\\evil.csv')).toBe('evil.csv')
    expect(safeFileName('a:b?.csv')).toBe('a_b_.csv')
    expect(safeFileName('CON.txt')).toBe('_CON.txt')
    expect(safeFileName('.bashrc')).toBe('bashrc')
    expect(safeFileName('')).toBe('download')
  })

  it("sets Chrome's own download folder for the lane, keeping its other preferences", () => {
    const dir = mkdtempSync(join(tmpdir(), 'lane-'))
    mkdirSync(join(dir, 'Default'))
    writeFileSync(join(dir, 'Default', 'Preferences'), JSON.stringify({ intl: { accept_languages: 'zh-TW' } }))
    writeDownloadPrefs(dir, '/x/downloads')
    const prefs = JSON.parse(readFileSync(join(dir, 'Default', 'Preferences'), 'utf8'))
    expect(prefs.download).toMatchObject({ default_directory: '/x/downloads', prompt_for_download: false })
    expect(prefs.intl.accept_languages).toBe('zh-TW')
  })
})

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error The builder is a plain script.
import { inline, order, pages, read, render } from '../tools/site-docs/build.mjs'

const site = (path: string) => join('site', 'docs', path)
const built = pages() as Record<string, string>
const closed = { repository: '', discussions: '', discord: '', x: '' }

describe('tutorials and cases on the public site', () => {
  it('matches the Markdown they are made from', () => {
    for (const [path, text] of Object.entries(built)) expect(readFileSync(site(path), 'utf8'), path).toBe(text)
    for (const lang of ['zh', 'en']) expect(readdirSync(site(lang)).sort()).toEqual([...order, 'changelog', 'index.html'].sort())
  })
  it('offers the same pages in both languages, each with a source and a sitemap entry', () => {
    const map = readFileSync(join('site', 'sitemap.xml'), 'utf8')
    for (const slug of order) {
      expect(read('zh', slug).kind).toBe(read('en', slug).kind)
      for (const lang of ['zh', 'en']) expect(map).toContain('/docs/' + lang + '/' + slug + '/<')
    }
    for (const folder of ['zh-CN', 'en']) expect(readdirSync(join('docs', 'learn', folder)).sort()).toEqual(order.map((slug: string) => slug + '.md').sort())
  })
  it('has no broken link or picture', () => {
    for (const [path, text] of Object.entries(built))
      for (const [, url] of text.matchAll(/(?:href|src)="(\/[^"#]*)/g)) {
        const file = join('site', url.endsWith('/') ? url + 'index.html' : url)
        expect(existsSync(file), path + ' -> ' + url).toBe(true)
      }
  })
  it('shows the English interface on English pages and on the front page of the repository', () => {
    for (const [path, text] of Object.entries(built)) if (path.startsWith('en/')) expect(text, path).not.toMatch(/\/img\/(?!en\/)/)
    for (const name of ['README.md', 'README.zh-CN.md']) expect(readFileSync(name, 'utf8'), name).not.toMatch(/\/(?:img|shots)\/(?!en\/)/)
  })
  it('labels every case as a real record or a fictional example', () => {
    for (const slug of order.filter((s: string) => s.startsWith('case-')))
      for (const [lang, words] of [['zh', { real: '真实记录', example: '虚构示例' }], ['en', { real: 'Real record', example: 'Fictional example' }]] as const) {
        const page = built[lang + '/' + slug + '/index.html']
        expect(page).toContain('">' + words[read(lang, slug).kind as 'real' | 'example'] + '</span><h1>')
      }
  })
  it('makes no promise that the product cannot keep', () => {
    for (const [path, text] of Object.entries(built))
      expect(text, path).not.toMatch(/安全隔离[^吗]|自动注册账号|绕过额度|official partner|guaranteed|@gmail|[a-z0-9]\.pages\.dev/)
  })
  it('shows community links only after they are filled in', () => {
    const page = 'en/community/index.html'
    expect((pages(closed) as Record<string, string>)[page]).toContain('not open yet')
    expect((pages({ ...closed, discord: 'https://example.com/chat' }) as Record<string, string>)[page]).toContain('<a href="https://example.com/chat">Discord</a>')
    expect(() => pages({ ...closed, x: 'http://example.com' })).toThrow('https')
  })
  it('escapes text and stops at Markdown it does not know', () => {
    expect(inline('<b> & **bold** [next](two-clients.md)', 'en')).toBe('&lt;b&gt; &amp; <strong>bold</strong> <a href="/docs/en/two-clients/">next</a>')
    expect(() => inline('[x](missing.md)', 'en')).toThrow('Unknown link')
    expect(() => render('![x](other.png "y")', 'en')).toThrow()
    expect(render('| A | B |\n| --- | --- |\n| 1 | 2 |', 'en')).toContain('<td data-h="B">2</td>')
  })
})

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { providers } from '../src/main/domain/resources'
import { taskSkills, validTask, type TaskScope } from '../src/main/domain/workbench'

const asset = (...parts: string[]) => join('site', 'assets', ...parts)
const home = readFileSync(join('site', 'index.html'), 'utf8')
const examples: TaskScope[] = [
  { id: 'github', task: 'account' },
  { id: 'posthog', task: 'key' },
  { id: 'appsflyer', task: 'mcp' },
  { id: 'github', task: 'web' }
]
type Example = { service: string; goal: string; method: string; ai: string[]; me: string[]; handoff: string }
type Page = {
  lede: string
  feats: { id: string; t: string; p: string; c: string }[]
  examples: Example[]
  [key: string]: unknown
}
const window = {} as { T: Record<string, Page>; SHOTS: Record<string, number[]> }
for (const file of [asset('text.js'), asset('shots', 'sizes.js')]) {
  runInNewContext(readFileSync(file, 'utf8'), { window }, { filename: file })
}

describe('account workspace on the public site', () => {
  it('keeps the fallback copy and descriptions in sync with Simplified Chinese', () => {
    const zh = window.T.zh
    for (const [, key, text] of home.matchAll(/data-k="(\w+)">([^<]*)</g)) {
      expect(String(zh[key]).replaceAll('\u200B', ''), key).toBe(text)
    }
    expect(home).toContain('name="description" content="' + zh.lede + '"')
    expect(home).toContain('property="og:description" content="' + zh.lede + '"')
  })

  for (const lang of ['zh', 'tw', 'en']) {
    it('has complete controls and matching desktop captures in ' + lang, () => {
      const page = window.T[lang]
      for (const [, key] of home.matchAll(/data-k="(\w+)"/g)) expect(page[key], key).toMatch(/\S/)
      expect(page.feats.map(f => f.id)).toEqual(['workspace', 'resources', 'skills', 'permission'])
      for (const { id, t, p, c } of page.feats) {
        for (const text of [t, p, c]) expect(text).toMatch(/\S/)
        expect(window.SHOTS[id]).toEqual([1650, 1050])
        const image = readFileSync(asset('shots', lang, id + '.webp'))
        expect(image.toString('ascii', 0, 4)).toBe('RIFF')
        expect(image.toString('ascii', 8, 12)).toBe('WEBP')
        expect(image.readUInt32LE(4) + 8).toBe(image.length)
        // The CDP screenshots include a VP8X canvas. Match the real dimensions to the page's layout hints.
        if (image.toString('ascii', 12, 16) === 'VP8X')
          expect([image.readUIntLE(24, 3) + 1, image.readUIntLE(27, 3) + 1]).toEqual(window.SHOTS[id])
      }
      const preview = page.feats.find(f => f.id === 'resources')!
      for (const provider of ['Google Cloud', 'GitHub', 'Cloudflare', 'Firebase', 'GA4']) expect(preview.p).toContain(provider)
      expect(preview.c).toContain('ID')
    })

    it('offers the same tasks with AI steps, manual steps and an owner decision in ' + lang, () => {
      const demos = window.T[lang].examples
      expect(demos).toHaveLength(examples.length)
      examples.forEach((scope, index) => {
        const demo = demos[index]
        expect(validTask(scope)).toBe(true)
        expect(demo.service).toBe(providers[scope.id].name)
        expect(demo.ai).toHaveLength(taskSkills(scope).length)
        expect(demo.me).toHaveLength(demo.ai.length)
        for (const text of [demo.method, demo.goal, demo.handoff, ...demo.ai, ...demo.me]) expect(text).toMatch(/\S/)
      })
    })
  }
})

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { readable, sourceTraces } from '../scripts/readable-code.mjs'

const written = `// Every launch passes here, and only after the owner said yes to it.
export async function launchForReal(target: string) {
  const everythingReady = target.length > 0
  return everythingReady
}
`
it('stops a package whose code reads like the source, and lets packed code through', () => {
  const dir = mkdtempSync(join(tmpdir(), 'planaria-readable-'))
  try {
    writeFileSync(join(dir, 'launch.ts'), written)
    const traces = sourceTraces(dir)
    expect([...traces.names]).toEqual(['launchForReal', 'everythingReady'])
    const check = (text: string) => readable(traces, [['out/main/index.js', text]]).join('\n')
    expect(check('async function e(e){return e.length>0}exports.launchForReal=e;')).toBe('')
    expect(check('async function launchForReal(e){return e.length>0}')).toContain('1 names of the source, such as launchForReal')
    expect(check('e();// Every launch passes here, and only after the owner said yes to it.')).toContain('1 comments of the source')
    expect(check('async function e(e) {\n  const t = e.length > 0\n  return t\n}\n')).toContain('indented like written code')
    expect(check('e();\n//# sourceMappingURL=index.js.map')).toContain('source map')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

it('knows the source of this app', () => {
  const { names, comments } = sourceTraces('src')
  expect(names.size).toBeGreaterThan(500)
  expect(comments.size).toBeGreaterThan(300)
})

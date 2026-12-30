import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { duetPage, pageRules } from '../src/main/domain/embedded-page'
import { implementationPrompt, parseWorkflow, workflowFile } from '../src/main/domain/workflow'
import { readWorkflow } from '../src/main/products/workflow'

const step = { tool: 'shell', brief: 'Check the gallery.', title: 'Verify' }
const flow = { version: 1, steps: [step] }
it('loads only the selected product file and includes the self-development workflow', () => {
  expect(readWorkflow(process.cwd())?.steps.map(s => s.tool)).toEqual(['duet', 'claude', 'shell', 'review'])
  const root = mkdtempSync(join(tmpdir(), 'local-flow-'))
  expect(readWorkflow(root)).toBeNull()
  mkdirSync(join(root, '.planaria'))
  expect(readWorkflow(root)).toBeNull()
  writeFileSync(join(root, workflowFile), JSON.stringify(flow))
  expect(readWorkflow(root)).toEqual(flow)
  writeFileSync(join(root, workflowFile), ' '.repeat(65536) + JSON.stringify(flow))
  expect(() => readWorkflow(root)).toThrow('Invalid product workflow')
})
it.skipIf(process.platform === 'win32')('does not follow symlinks out of the selected checkout', () => {
  const root = mkdtempSync(join(tmpdir(), 'local-flow-'))
  mkdirSync(join(root, '.planaria'))
  writeFileSync(join(root, 'other'), JSON.stringify(flow))
  symlinkSync(join(root, 'other'), join(root, workflowFile))
  expect(() => readWorkflow(root)).toThrow()
  const other = mkdtempSync(join(tmpdir(), 'other-flow-'))
  writeFileSync(join(root, 'workflow.json'), JSON.stringify(flow))
  symlinkSync(root, join(other, '.planaria'))
  expect(() => readWorkflow(other)).toThrow()
})
it('rejects hidden actions, unexpected providers and unbounded steps', () => {
  for (const extra of [{ title: ' ' }, { tool: 'other' }, { command: 'test' }, { brief: 'password=example' }, { auto: true }, { url: '/login' },
    { brief: 'x\u202ey' }, { brief: 'x'.repeat(1801) }]) {
    expect(() => parseWorkflow({ ...flow, steps: [{ ...step, ...extra }] })).toThrow()
  }
  for (const bad of [undefined, { ...flow, approve: true }, { ...flow, version: 2 }, { ...flow, steps: [] },
    { ...flow, steps: Array(17).fill(step) }]) expect(() => parseWorkflow(bad)).toThrow()
  const text = 'Repair the filter.\nStop after tests.'
  expect(implementationPrompt(text, 'English')).toContain(JSON.stringify({ task: text }))
  for (const bad of ['', 'api_key=example', 'x\u202ey', 'x'.repeat(6001)]) expect(() => implementationPrompt(bad, 'English')).toThrow()
})
it('only opens Duet on the built-in origin and denies cross-site main frame redirects', () => {
  const rules = pageRules(duetPage, 'duet')
  expect(rules.check(duetPage + '/example')).toBeUndefined()
  expect(rules.check('https://other.invalid/')).toBe('blocked')
  expect(() => pageRules(duetPage + '?task=secret', 'duet')).toThrow()
})

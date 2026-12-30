import { expect, it, vi } from 'vitest'
import { recommendedSkills, refineTask, taskSuggestion, topicOf } from '../src/main/domain/task-editor'

const draft = { title: 'Review retention', detail: 'Compare the two periods.', context: 'A short study.' }
it('only sends approved material to the isolated assistant and returns a proposal, never a command', async () => {
  const write = vi.fn(async (_prompt: string) => JSON.stringify({ title: 'Check cohorts', detail: 'Verify denominators.', start: true }))
  expect(await refineTask(draft, 'English', async () => false, write)).toBeUndefined()
  expect(write).not.toHaveBeenCalled()
  const approve = vi.fn(async (_text: string) => true)
  expect(await refineTask(draft, 'English', approve, write)).toEqual({ title: 'Check cohorts', detail: 'Verify denominators.' })
  for (const text of Object.values(draft)) {
    expect(approve.mock.calls[0][0]).toContain(text)
    expect(write.mock.calls[0][0]).toContain(text)
  }
  expect(draft.title).toBe('Review retention')
})
it('stops bad input before approval and rejects incomplete or unsafe output', async () => {
  const approve = vi.fn(async () => true), write = vi.fn(async () => '')
  for (const input of [{}, { ...draft, context: 'password=example' }, { ...draft, title: 'x\u202ey' }, { ...draft, detail: 'x'.repeat(3001) }]) {
    await expect(refineTask(input, 'English', approve, write)).rejects.toThrow()
  }
  expect(approve).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
  for (const output of ['no proposal', '{}', '{"title":"Only"}', '{"title":"Title","detail":"password=example"}']) {
    expect(() => taskSuggestion(output)).toThrow()
  }
})
it('prioritizes matching installed skills in each task language without inventing availability', () => {
  const skills = ['design-review', 'ga4-analysis', 'release-test', 'design-review']
  for (const task of ['GA4', '数据分析', '產品留存']) expect(recommendedSkills(skills, topicOf(task))[0]).toBe('ga4-analysis')
  for (const task of ['product research', '产品研发', '使用者調研']) expect(recommendedSkills(skills, topicOf(task))[0]).toBe('design-review')
  expect(recommendedSkills([], 'general')).toEqual([])
})

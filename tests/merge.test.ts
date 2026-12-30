import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { firstLaunchMessages } from '../src/main/domain/locales/first-launch'
import { mergeProblems, mergeWork, planMerge } from '../src/main/workspaces/merge'
import type { Git } from '../src/main/workspaces/worktrees'

const git: Git = async (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
async function repo() {
  const root = mkdtempSync(join(tmpdir(), 'merge-')), main = join(root, 'main'), work = join(root, 'work')
  await git(['init', '-q', '--initial-branch=main', main], root)
  for (const [key, value] of [['user.name', 'Mina'], ['user.email', 'mina@example.invalid'], ['core.autocrlf', 'false']]) await git(['config', key, value], main)
  writeFileSync(join(main, 'index.html'), 'one\n')
  await git(['add', '.'], main); await git(['commit', '-qm', 'Start'], main)
  await git(['worktree', 'add', '-q', '-b', 'studio/first', work], main)
  const save = async (dir: string, text: string, title: string) => { writeFileSync(join(dir, 'index.html'), text); await git(['commit', '-qam', title], dir) }
  return { main, work, save }
}
it('brings the tried version into the main copy', async () => {
  const { main, work, save } = await repo()
  await save(work, 'two\n', 'Prices')
  const plan = await planMerge(git, main, 'studio/first', 'HEAD')
  expect(plan).toEqual({ branch: 'studio/first', into: 'main', commits: ['Prices'] })
  expect(await mergeWork(git, main, plan)).toBe((await git(['rev-parse', 'HEAD'], work)).trim())
  expect(readFileSync(join(main, 'index.html'), 'utf8')).toBe('two\n')
  expect((await planMerge(git, main, 'studio/first', 'HEAD')).commits).toEqual([])
})
it('leaves the main copy alone when it has open changes, is elsewhere or conflicts', async () => {
  const { main, work, save } = await repo()
  await save(work, 'two\n', 'Prices')
  writeFileSync(join(main, 'index.html'), 'draft\n')
  await expect(planMerge(git, main, 'studio/first', 'HEAD')).rejects.toThrow(mergeProblems.dirty)
  await save(main, 'three\n', 'Other')
  await expect(planMerge(git, main, 'studio/first', 'origin/release')).rejects.toThrow(mergeProblems.other)
  await expect(mergeWork(git, main, { branch: 'studio/first' })).rejects.toThrow(mergeProblems.conflict)
  expect(await git(['status', '--porcelain'], main)).toBe('')
  expect(readFileSync(join(main, 'index.html'), 'utf8')).toBe('three\n')
  await git(['checkout', '-q', '--detach'], main)
  await expect(planMerge(git, main, 'studio/first', 'HEAD')).rejects.toThrow(mergeProblems.detached)
  for (const text of Object.values(mergeProblems)) expect(Object.hasOwn(firstLaunchMessages, text)).toBe(true)
})

// Finished work goes from its worktree into the product's main copy, on this computer only. Nothing is pushed.
import type { Git } from './worktrees'

export interface MergePlan { branch: string; into: string; commits: string[] }
export const mergeProblems = {
  dirty: 'The main copy has changes that are not saved. Commit or discard them there first.',
  detached: 'The main copy is not on a branch. Switch it to the main branch first.',
  other: 'The main copy is on another branch. Switch it to the main branch first.',
  conflict: 'The main copy and this version changed the same lines. Nothing was merged. Let the assistant bring this worktree up to date first.'
}

export async function planMerge(git: Git, repo: string, branch: string, baseRef: string): Promise<MergePlan> {
  const into = (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'], repo).catch(() => { throw new Error(mergeProblems.detached) })).trim()
  const wanted = baseRef.replace(/^origin\//, '')
  if (baseRef !== 'HEAD' && into !== wanted) throw new Error(mergeProblems.other)
  // A merge also stops by itself at a new file that would be written over.
  if ((await git(['status', '--porcelain=v1', '--untracked-files=no'], repo)).trim()) throw new Error(mergeProblems.dirty)
  const commits = (await git(['log', '--format=%s', into + '..' + branch], repo)).split('\n').filter(Boolean)
  return { branch, into, commits }
}

export async function mergeWork(git: Git, repo: string, { branch }: Pick<MergePlan, 'branch'>): Promise<string> {
  const known = await git(['config', 'user.email'], repo).then(value => !!value.trim(), () => false)
  try {
    await git([...(known ? [] : ['-c', 'user.name=Planaria', '-c', 'user.email=starter@local.invalid']), 'merge', '--quiet', '--no-edit', branch], repo)
  } catch {
    await git(['merge', '--abort'], repo).catch(() => {}) // Nothing to undo when the merge did not begin.
    throw new Error(mergeProblems.conflict)
  }
  return (await git(['rev-parse', 'HEAD'], repo)).trim()
}

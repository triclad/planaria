import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createWorktree, defaultBaseRef, isGitRepo, parseWorktreeList, uniqueName } from '../src/main/workspaces/worktrees'

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'planaria-repo-'))
  const g = (...args: string[]): void => void execFileSync('git', args, { cwd: dir })
  g('init', '-q', '-b', 'main')
  g('config', 'user.email', 'test@example.invalid')
  g('config', 'user.name', 'Test')
  writeFileSync(join(dir, 'README.md'), '# example\n')
  g('add', '.')
  g('commit', '-q', '-m', 'init')
  return dir
}

describe('worktrees', () => {
  it('names: slug, then -2, -3', () => {
    expect(uniqueName('Fix Login!', new Set())).toBe('fix-login')
    expect(uniqueName('fix login', new Set(['fix-login', 'fix-login-2']))).toBe('fix-login-3')
  })

  it('parses git worktree list', () => {
    const out = 'worktree /r\nHEAD abc\nbranch refs/heads/main\n\nworktree /w/x\nHEAD def\nbranch refs/heads/planaria/x\n'
    expect(parseWorktreeList(out)).toEqual([
      { path: '/r', head: 'abc', branch: 'main' },
      { path: '/w/x', head: 'def', branch: 'planaria/x' }
    ])
  })

  it('creates one worktree per task on its own branch, outside the checkout', async () => {
    const r = repo()
    const root = mkdtempSync(join(tmpdir(), 'planaria-ws-'))
    expect(await isGitRepo(r)).toBe(true)
    expect(await isGitRepo(root)).toBe(false)
    expect(await defaultBaseRef(r)).toBe('main')
    const a = await createWorktree(r, root, 'Add tracking')
    const b = await createWorktree(r, root, 'Add tracking')
    expect(a.branch).toBe('planaria/add-tracking')
    expect(b.branch).toBe('planaria/add-tracking-2')
    expect(existsSync(join(a.path, 'README.md'))).toBe(true)
    expect(a.path.startsWith(root)).toBe(true)
    expect(execFileSync('git', ['config', 'branch.planaria/add-tracking.base'], { cwd: r }).toString().trim()).toBe('main')
  })

  it('allows concurrent profiles to start the same task against the same repository', async () => {
    const r = repo()
    const root = mkdtempSync(join(tmpdir(), 'planaria-parallel-'))
    const results = await Promise.all(['amber', 'ivy', 'amber'].map((id) =>
      createWorktree(r, join(root, id), 'Check build', undefined, id + '/')))
    expect(results.map((w) => w.branch)).toEqual([
      'planaria/amber/check-build', 'planaria/ivy/check-build', 'planaria/amber/check-build-2'
    ])
    expect(new Set(results.map((w) => w.path)).size).toBe(3)
    for (const { branch, path } of results) {
      expect(execFileSync('git', ['config', 'branch.' + branch + '.base'], { cwd: path }).toString().trim()).toBe('main')
    }
  })
})

it('starts a product workflow from the current development branch and leaves uncommitted files behind', async () => {
  const r = repo(), root = mkdtempSync(join(tmpdir(), 'planaria-flow-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: r })
  git('checkout', '-q', '-b', 'develop')
  writeFileSync(join(r, 'feature'), 'New feature')
  git('add', 'feature')
  git('commit', '-qm', 'Feature')
  writeFileSync(join(r, 'draft'), 'Local draft')
  const tree = await createWorktree(r, root, 'iteration', undefined, '', 'checkout')
  expect(tree.baseRef).toBe('develop')
  expect(existsSync(join(tree.path, 'feature'))).toBe(true)
  expect(existsSync(join(tree.path, 'draft'))).toBe(false)
  expect(existsSync(join(r, 'draft'))).toBe(true)
})

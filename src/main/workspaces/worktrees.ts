// One task, one git worktree, outside the product's own checkout.
//
// The creation sequence follows Orca (src/main/git/worktrees/creation/worktree-add.ts and
// src/shared/git/refs/git-default-base-ref.ts, https://github.com/stablyai/orca at 7fa08e51, MIT License,
// Copyright (c) 2026 Lovecast Inc.): pick the base from origin/HEAD, then origin/main, origin/master, main,
// master; create the branch from that commit with `--no-track`; remember the base in `branch.<name>.base`;
// never reuse a branch that already exists.
import { execFile } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { basename, delimiter, dirname, join } from 'node:path'
import { slugify } from '../domain/model'
import { gitFolders } from '../integrations/tool-folders'
import { findProgram } from '../publish/commands'

export type Git = (args: string[], cwd: string) => Promise<string>

/** Shown as it is, and translated in ErrorText. A new Windows computer has no Git. */
export const gitMissing = 'Planaria saves every version of a product with Git, and this computer does not have Git yet. Install it from git-scm.com, then try again.'

/** Git from the search path, or from where its Windows installer puts it when it was installed after Planaria started. */
export const findGit = (env: NodeJS.ProcessEnv, extra = gitFolders()): string | undefined =>
  findProgram('git', env) ?? findProgram('git', { PATH: extra.join(delimiter) })

export const gitWithEnv = (parent: NodeJS.ProcessEnv): Git => {
  // A desktop opened from a Git hook may inherit another repository's index and worktree.
  // Respect user settings and auth, but resolve repository paths from the selected cwd only.
  const env = { ...parent }
  for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE', 'GIT_QUARANTINE_PATH', 'GIT_PREFIX']) delete env[key]
  return (args, cwd) => new Promise((resolve, reject) => {
    const program = findGit(env)
    if (!program) { reject(new Error(gitMissing)); return }
    execFile(program, args, { cwd, env, timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) =>
      error ? reject(new Error(String(stderr || error.message).trim())) : resolve(String(stdout))
    )
  })
}

export const git = gitWithEnv(process.env)

async function succeeds(run: Git, args: string[], cwd: string): Promise<boolean> {
  try {
    await run(args, cwd)
    return true
  } catch {
    return false
  }
}

export async function isGitRepo(path: string, run: Git = git): Promise<boolean> {
  try {
    return (await run(['rev-parse', '--is-inside-work-tree'], path)).trim() === 'true'
  } catch (error) {
    if (error instanceof Error && error.message === gitMissing) throw error
    return false
  }
}

export async function defaultBaseRef(repo: string, run: Git = git): Promise<string> {
  try {
    const head = (await run(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], repo)).trim()
    if (head) return head
  } catch {
    // no origin/HEAD: fall through
  }
  for (const ref of ['origin/main', 'origin/master', 'main', 'master']) {
    if (await succeeds(run, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], repo)) return ref
  }
  return 'HEAD'
}

/** Pick a name nobody uses yet: the slug, then -2, -3 ... (at most 100 tries). */
export function uniqueName(wanted: string, taken: Set<string>): string {
  const base = slugify(wanted)
  if (!taken.has(base)) return base
  for (let i = 2; i <= 100; i++) {
    const name = `${base}-${i}`
    if (!taken.has(name)) return name
  }
  throw new Error(`no free name for ${base}`)
}

export interface WorktreeInfo {
  path: string
  branch: string | null
  head: string | null
}

export function parseWorktreeList(porcelain: string): WorktreeInfo[] {
  return porcelain
    .split('\n\n')
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const info: WorktreeInfo = { path: '', branch: null, head: null }
      for (const line of block.split('\n')) {
        if (line.startsWith('worktree ')) info.path = line.slice(9)
        else if (line.startsWith('HEAD ')) info.head = line.slice(5)
        else if (line.startsWith('branch ')) info.branch = line.slice(7).replace(/^refs\/heads\//, '')
      }
      return info
    })
}

export async function listWorktrees(repo: string, run: Git = git): Promise<WorktreeInfo[]> {
  return parseWorktreeList(await run(['worktree', 'list', '--porcelain'], repo))
}

export interface CreatedWorktree {
  name: string
  branch: string
  path: string
  baseRef: string
}

// Worktrees in separate profile roots still share repository refs and the Git config lock.
const creating = new Map<string, Promise<CreatedWorktree>>()

export async function createWorktree(repo: string, root: string, wanted: string, run: Git = git, namespace = '', base: 'default' | 'checkout' = 'default'): Promise<CreatedWorktree> {
  const previous = creating.get(repo)
  const next = async () => addWorktree(repo, root, wanted, run, namespace, base)
  const pending = previous ? previous.then(next, next) : next()
  creating.set(repo, pending)
  try {
    return await pending
  } finally {
    if (creating.get(repo) === pending) creating.delete(repo)
  }
}

async function addWorktree(repo: string, root: string, wanted: string, run: Git, namespace: string, base: 'default' | 'checkout'): Promise<CreatedWorktree> {
  const parent = join(root, slugify(basename(repo)))
  const taken = new Set<string>()
  for (const w of await listWorktrees(repo, run)) {
    if (dirname(w.path) === parent) taken.add(basename(w.path))
    if (w.branch?.startsWith('planaria/' + namespace)) taken.add(w.branch.slice('planaria/'.length + namespace.length))
  }
  const branches = await run(['for-each-ref', '--format=%(refname:short)', 'refs/heads/planaria/'], repo)
  for (const b of branches.split('\n').filter(Boolean)) {
    if (b.startsWith('planaria/' + namespace)) taken.add(b.slice('planaria/'.length + namespace.length))
  }

  const name = uniqueName(wanted, taken)
  const branch = `planaria/${namespace}${name}`
  // Product-defined steps belong to the currently checked-out revision. Use
  // the branch name for normal merge checks, or the exact commit if detached.
  const baseRef = base === 'checkout'
    ? (await run(['symbolic-ref', '--short', 'HEAD'], repo).catch(() => run(['rev-parse', '--verify', 'HEAD'], repo))).trim()
    : await defaultBaseRef(repo, run)
  mkdirSync(parent, { recursive: true })
  const path = join(parent, name)
  await run(['worktree', 'add', '--no-track', '-b', branch, path, `${baseRef}^{commit}`], repo)
  await run(['config', `branch.${branch}.base`, baseRef], repo)
  return { name, branch, path, baseRef }
}

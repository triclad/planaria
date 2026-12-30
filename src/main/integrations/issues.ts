// Issues and pull requests on GitHub, through the profile's own gh sign-in. It creates issues and reads; it never closes,
// edits or deletes anything there.
import { execFile } from 'node:child_process'
import { delimiter, isAbsolute, join } from 'node:path'
import { repoName, type Issue, type Pull } from '../domain/tracker'
import { ReleaseError, requireRelease } from '../release/manifest'
import { profileProgram } from './tool-folders'

const unexpected = 'Unexpected GitHub answer. Try again.'
export type GitHubCall = (path: string, body?: object) => Promise<unknown>
export function githubCall(env: NodeJS.ProcessEnv): GitHubCall {
  return (path, body) => new Promise((resolve, reject) => {
    const { HOME, GH_CONFIG_DIR, PATH } = env, file = profileProgram('gh', env)
    if (!file) { reject(new ReleaseError('GitHub CLI is not installed. Open the infrastructure profile: it shows how to get it.')); return }
    if (!HOME || !isAbsolute(HOME) || GH_CONFIG_DIR !== join(HOME, '.config', 'gh') || !PATH?.split(delimiter).every(isAbsolute)) { reject(new ReleaseError('Open a named profile to use its GitHub sign-in.')); return }
    // The sign-in of this profile only: a token in the parent's environment must not win.
    const child = execFile(file, ['api', '--hostname', 'github.com', path, ...(body ? ['--method', 'POST', '--input', '-'] : [])],
      { cwd: HOME, timeout: 30_000, maxBuffer: 4 * 1024 ** 2, env: { HOME, GH_CONFIG_DIR, PATH, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false' } },
      (error, stdout) => {
        if (error) { reject(new ReleaseError('GitHub request failed. Check the GitHub sign-in of this profile and its access to the repository.')); return }
        try { resolve(JSON.parse(stdout)) } catch { reject(new ReleaseError(unexpected)) }
      })
    child.stdin?.on('error', () => {}).end(body && JSON.stringify(body))
  })
}

const record = (value: unknown): Record<string, unknown> => {
  requireRelease(value && typeof value === 'object' && !Array.isArray(value), unexpected)
  return value as Record<string, unknown>
}
const list = (value: unknown): Record<string, unknown>[] => { requireRelease(Array.isArray(value), unexpected); return value.map(record) }
const issueOf = (repo: string, row: Record<string, unknown>): Issue => {
  requireRelease(Number.isSafeInteger(row.number) && ['open', 'closed'].includes(String(row.state)), unexpected)
  return { repo, number: row.number as number, state: row.state as Issue['state'] }
}
const mark = (task: string) => '<!-- planaria-task ' + task + ' -->'

export interface RepoFacts { repo: string; private: boolean }
export async function readRepo(call: GitHubCall, repo: string): Promise<RepoFacts> {
  requireRelease(repoName(repo), 'Enter the repository as owner/name.')
  const row = record(await call('repos/' + repo))
  requireRelease(typeof row.full_name === 'string' && row.full_name.toLowerCase() === repo.toLowerCase(), 'This repository was renamed or moved. Enter its present name.')
  requireRelease(row.has_issues === true && row.archived !== true, 'Issues are switched off in this repository.')
  return { repo: row.full_name, private: row.private === true }
}
/** An earlier try can have reached GitHub although its answer did not arrive. */
export async function findIssue(call: GitHubCall, repo: string, task: string): Promise<Issue | undefined> {
  const row = list(await call('repos/' + repo + '/issues?state=all&sort=created&direction=desc&per_page=100')).find(row => typeof row.body === 'string' && row.body.includes(mark(task)))
  return row && issueOf(repo, row)
}
export async function createIssue(call: GitHubCall, repo: string, { id, title, detail }: { id: string; title: string; detail: string }): Promise<Issue> {
  // An @name in a text that a stranger may have written must not notify anybody.
  const quiet = (text: string) => text.replace(/@(?=\w)/g, '@\u200b')
  return issueOf(repo, record(await call('repos/' + repo + '/issues', { title: quiet(title), body: quiet(detail) + '\n\n' + mark(id) })))
}
export const readIssue = async (call: GitHubCall, { repo, number }: Issue): Promise<Issue> => issueOf(repo, record(await call('repos/' + repo + '/issues/' + number)))
/** The newest pull request of a branch in the same repository. */
export async function readPull(call: GitHubCall, repo: string, branch: string): Promise<Pull | undefined> {
  const [row] = list(await call('repos/' + repo + '/pulls?state=all&per_page=1&head=' + encodeURIComponent(repo.split('/')[0] + ':' + branch)))
  if (!row) return undefined
  requireRelease(Number.isSafeInteger(row.number), unexpected)
  return { number: row.number as number, state: row.merged_at ? 'merged' : row.state === 'open' ? 'open' : 'closed' }
}

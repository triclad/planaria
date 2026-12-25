import { execFile } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { ManifestView } from '../domain/release'
import { ReleaseError, requireRelease } from './manifest'

export type Run = (file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, input?: string) => Promise<{ stdout: string; code: number }>
export const execute: Run = (file, args, cwd, env, input) => new Promise((resolve, reject) => {
  const child = execFile(file, args, { env, cwd, timeout: 120_000, maxBuffer: 2 ** 21 }, (err, stdout) => {
    if (err && (err.code !== 2 || err.killed || err.signal)) {
      reject(new ReleaseError(file === 'gh' ? 'GitHub request failed. Check gh login, repository access and Actions permissions.' :
        file === 'git' ? 'Git failed. Check the checkout, access and branch protections.' : 'Launchkit failed. Check the CLI version and validate launch.yaml.'))
    } else resolve({ stdout, code: err ? 2 : 0 })
  })
  child.stdin?.on('error', () => {}).end(input)
})

export interface RunRef {
  repo: string
  id: number
  sha: string
  login: string
  workflow: string
  kind: 'preview' | 'create' | 'deploy' | 'ios' | 'android'
}
export class GitHub {
  private readonly env: NodeJS.ProcessEnv
  constructor(private run: Run, env: NodeJS.ProcessEnv, private cwd: string) {
    this.env = { ...env, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'https', GH_NO_UPDATE_NOTIFIER: '1' }
  }

  private async api(path: string, body?: object) {
    const args = ['api', '--hostname', 'github.com', '-H', 'X-GitHub-Api-Version: 2026-03-10', path]
    if (body) args.push('--method', 'POST', '--input', '-')
    const result = await this.run('gh', args, this.env.HOME!, this.env, body && JSON.stringify(body))
    requireRelease(!result.code && result.stdout.trim(), body ? 'Dispatch unconfirmed. Check Actions before retrying.' : 'No GitHub response')
    return JSON.parse(result.stdout)
  }
  async identity(login?: string) {
    requireRelease(typeof login === 'string' && /^[\w-]{1,100}$/.test(login), 'Enter the expected GitHub login.')
    requireRelease((await this.api('user')).login?.toLowerCase() === login.toLowerCase(), 'Active GitHub account mismatch. Check gh auth status in this profile.')
    return login.toLowerCase()
  }
  async remote(repo: string, branch: string) {
    const { sha } = await this.api('repos/' + repo + '/commits/' + encodeURIComponent(branch))
    requireRelease(typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha), 'Cannot resolve remote commit')
    return sha
  }
  async dispatch(kind: RunRef['kind'], repo: string, branch: string, sha: string, login: string, workflow: string, m: ManifestView) {
    const init = kind === 'preview' || kind === 'create'
    const inputs = init ? { repo: m.repo!.split('/')[1], name: m.name, slug: m.slug, domain: m.domain ?? '',
      visibility: 'private', apply: kind === 'create' } : { expected_sha: sha }
    const { workflow_run_id: id } = await this.api('repos/' + repo + '/actions/workflows/' + workflow + '/dispatches', { ref: branch, inputs })
    requireRelease(Number.isSafeInteger(id) && id > 0, 'No run ID returned. Check Actions before retrying.')
    return { repo, id, sha, login, workflow, kind }
  }
  async status(ref: RunRef) {
    const result = await this.api('repos/' + ref.repo + '/actions/runs/' + ref.id)
    requireRelease(result.id === ref.id && result.head_sha === ref.sha &&
      result.path === '.github/workflows/' + ref.workflow && result.event === 'workflow_dispatch',
      'Unexpected workflow or commit. Inspect the run in GitHub.')
    return result.status !== 'completed' ? 'pending' : result.conclusion === 'success' ? 'completed' : 'failed'
  }
  async checks(repo: string, sha: string) {
    const result = await this.api('repos/' + repo + '/actions/runs?head_sha=' + sha + '&event=push&per_page=100')
    const runs = result.workflow_runs
    requireRelease(Array.isArray(runs) && runs.length === result.total_count &&
      runs.every(r => r.head_sha === sha), 'Incomplete workflow results')
    if (!runs.length || runs.some(r => r.status !== 'completed')) return 'pending'
    return runs.every(r => r.conclusion === 'success') ? 'completed' : 'failed'
  }

  private async git(args: string[]) {
    const result = await this.run('git', ['-c', 'core.hooksPath=/dev/null', ...args], this.cwd, this.env)
    requireRelease(!result.code, 'Git read failed')
    return result.stdout.trim()
  }
  async head() {
    const sha = await this.git(['rev-parse', '--verify', 'HEAD'])
    const branch = await this.git(['symbolic-ref', '--short', 'HEAD'])
    requireRelease(/^[0-9a-f]{40}$/.test(sha) && /^[a-z0-9][a-z0-9._/-]{0,200}$/i.test(branch) &&
      !branch.includes('..'), 'Use a named branch with a commit.')
    requireRelease(!await this.git(['status', '--porcelain', '--untracked-files=normal']), 'Review and commit local changes before delivery.')
    return { sha, branch }
  }

  /** An isolated bare repo avoids product-local URL rewrites, hooks and credential helpers. */
  async push(repo: string, sha: string, branch: string) {
    const objects = await this.git(['rev-parse', '--path-format=absolute', '--git-path', 'objects'])
    requireRelease(isAbsolute(objects) && !/[:\r\n]/.test(objects), 'Unsupported Git object path')
    const folder = mkdtempSync(join(this.env.TMPDIR!, 'push-'))
    const init = await this.run('git', ['init', '--bare', '--template='], folder, this.env)
    requireRelease(!init.code, 'Cannot prepare isolated push')
    const result = await this.run('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
      'push', '--no-follow-tags', 'https://github.com/' + repo + '.git', sha + ':refs/heads/' + branch],
    folder, { ...this.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects })
    requireRelease(!result.code, 'Push not confirmed')
  }
}

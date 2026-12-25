import { execFile } from 'node:child_process'
import { profileProgram } from './tool-folders'
import { delimiter, isAbsolute, join } from 'node:path'
import type { DiscoveredResource, Inventory } from '../domain/accounts'
import { providers } from '../domain/resources'
import { ReleaseError, requireRelease } from '../release/manifest'

const maxPages = 5
const pageSize = 100
const maxBuffer = 128 * 1024
const noTool = 'GitHub CLI is not installed. Open the infrastructure profile: it shows how to get it.'
const failed = 'GitHub discovery failed. Check gh login, network and repository permissions in this profile.'
const invalid = 'Unexpected GitHub discovery response. Try again.'
const mismatch = 'Active GitHub account mismatch. Check gh auth status in this profile.'
const loginPattern = /^[a-z0-9][a-z0-9_-]{0,38}$/i
const credentialPrefix = /(?:^|\/)(?:gh[pousr]_|github_pat_|glpat-|ph[cx]_|sk-|AKIA|AIza|ya29\.|eyJ[\w-]+\.)/i
const viewerQuery = 'query { viewer { id login } }'

// GitHub defaults ownerAffiliations to OWNER and COLLABORATOR. Include team access too.
const repositoriesQuery = [
  'query($after: String) { viewer { id login',
  'repositories(first: ' + pageSize + ', after: $after,',
  'affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER],',
  'ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) {',
  'nodes { nameWithOwner } pageInfo { hasNextPage endCursor }',
  '} } }'
].join(' ')

type GitHubCLI = (args: string[], options: {
  cwd: string; env: NodeJS.ProcessEnv; timeout: number; maxBuffer: number
}, input: string) => Promise<string>

const gh: GitHubCLI = (args, options, input) => new Promise((resolve, reject) => {
  const file = profileProgram('gh', options.env)
  if (!file) { reject(new ReleaseError(noTool)); return }
  const child = execFile(file, args, options, (err, stdout) => err ? reject((err as NodeJS.ErrnoException).code === 'ENOENT' ? new ReleaseError(noTool) : undefined) : resolve(stdout))
  child.stdin?.on('error', () => {}).end(input)
})

function record(value: unknown): Record<string, unknown> {
  requireRelease(value && typeof value === 'object' && !Array.isArray(value), invalid)
  return value as Record<string, unknown>
}

export async function discoverGitHub(env: NodeJS.ProcessEnv, account: string, run: GitHubCLI = gh): Promise<Inventory> {
  requireRelease(typeof account === 'string' && loginPattern.test(account) && !credentialPrefix.test(account),
    'Enter the expected GitHub login.')
  const { HOME, GH_CONFIG_DIR, PATH } = env
  requireRelease(HOME && isAbsolute(HOME) && GH_CONFIG_DIR === join(HOME, '.config', 'gh') &&
    PATH && PATH.split(delimiter).every(isAbsolute), 'Open a Planaria profile to discover GitHub repositories.')

  // gh resolves its own credentials. Parent tokens, host overrides and debugging settings must not win.
  const options = {
    cwd: HOME, maxBuffer, env: {
      HOME, GH_CONFIG_DIR, PATH, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false'
    }
  }
  const deadline = Date.now() + 30_000
  async function viewer(query: string, after?: string) {
    const timeout = Math.min(10_000, deadline - Date.now())
    requireRelease(timeout > 0, failed)
    let output: string
    try {
      output = await run(['api', 'graphql', '--hostname', 'github.com', '--method', 'POST', '--input', '-'],
        { ...options, timeout }, JSON.stringify({ query, variables: { after } }))
    } catch (error) {
      if (error instanceof ReleaseError) throw error
      // Suppress both stdout and stderr, including errors returned with a partial GraphQL response.
      throw new ReleaseError(failed)
    }
    requireRelease(typeof output === 'string' && Buffer.byteLength(output) <= maxBuffer, invalid)
    let data: unknown
    try { data = JSON.parse(output) } catch { throw new ReleaseError(invalid) }
    const response = record(data)
    requireRelease(!('errors' in response) || (Array.isArray(response.errors) && !response.errors.length), failed)
    const user = record(record(response.data).viewer)
    requireRelease(typeof user.login === 'string' && loginPattern.test(user.login) &&
      typeof user.id === 'string' && /^[\w+/=-]{1,256}$/.test(user.id), invalid)
    requireRelease(user.login.toLowerCase() === account.toLowerCase(), mismatch)
    return user
  }

  // Verify identity before requesting repository names and in each page of data. Discard all pages on a switch.
  const identity = await viewer(viewerQuery)
  const resources = new Map<string, DiscoveredResource>()
  const cursors = new Set<string>()
  let after: string | undefined
  let truncated = false
  for (let page = 0; page < maxPages; page++) {
    const user = await viewer(repositoriesQuery, after)
    requireRelease(user.id === identity.id, mismatch)
    const { nodes, pageInfo } = record(user.repositories)
    const { hasNextPage, endCursor } = record(pageInfo)
    requireRelease(Array.isArray(nodes) && nodes.length <= pageSize && typeof hasNextPage === 'boolean', invalid)
    for (const node of nodes) {
      const target = record(node).nameWithOwner
      requireRelease(typeof target === 'string' && /^[a-z0-9][\w-]{0,38}\/[\w.-]{1,100}$/i.test(target), invalid)
      // Some valid GitHub names, e.g. .github, cannot be used as a Planaria release target.
      if (!providers.github.pattern.test(target) || credentialPrefix.test(target)) {
        truncated = true
        continue
      }
      resources.set(target.toLowerCase(), { target, label: target })
    }
    if (!hasNextPage) return { resources: [...resources.values()], truncated }
    requireRelease(nodes.length && typeof endCursor === 'string' && /^[\w+/=-]{1,1024}$/.test(endCursor) &&
      !cursors.has(endCursor), invalid)
    cursors.add(endCursor)
    after = endCursor
  }
  return { resources: [...resources.values()], truncated: true }
}

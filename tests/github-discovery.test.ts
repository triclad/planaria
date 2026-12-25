import { delimiter, join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { discoverGitHub } from '../src/main/integrations/github-discovery'

type Run = NonNullable<Parameters<typeof discoverGitHub>[2]>
const home = resolve('example-profile', 'home')
const env = {
  HOME: home, GH_CONFIG_DIR: join(home, '.config', 'gh'), PATH: resolve('test-bin'),
  GH_HOST: 'override.invalid', GH_DEBUG: 'api', GH_TOKEN: 'discard', GITHUB_TOKEN: 'discard',
  GITHUB_ENTERPRISE_TOKEN: 'discard', HTTPS_PROXY: 'discard', GH_REPO: 'discard'
}
const identity = { id: 'U_example', login: 'Example-Viewer' }
const account = identity.login.toLowerCase()
const check = JSON.stringify({ data: { viewer: identity } })
const mismatch = 'Active GitHub account mismatch. Check gh auth status in this profile.'
const invalid = 'Unexpected GitHub discovery response. Try again.'
const failure = 'GitHub discovery failed. Check gh login, network and repository permissions in this profile.'
function page(targets: string[], cursor?: string, viewer = identity) {
  const nodes = targets.map(nameWithOwner => ({ nameWithOwner, description: 'discard' }))
  const pageInfo = { hasNextPage: cursor !== undefined, endCursor: cursor ?? null }
  return JSON.stringify({ data: { viewer: { ...viewer, repositories: { nodes, pageInfo } } } })
}
function cli(...pages: string[]) {
  const run = vi.fn<Run>().mockResolvedValueOnce(check)
  for (const response of pages) run.mockResolvedValueOnce(response)
  return run
}

it('uses the profile CLI with a fixed query, handles team access and only returns distinct owner/name pairs', async () => {
  const run = cli(page(['example-viewer/task-board'], 'cursor+/='), page(['Example-Team/Lab', 'example-viewer/task-board']))
  expect(await discoverGitHub(env, account, run)).toEqual({
    resources: [
      { target: 'example-viewer/task-board', label: 'example-viewer/task-board' },
      { target: 'Example-Team/Lab', label: 'Example-Team/Lab' }
    ], truncated: false
  })
  const requests = run.mock.calls.map(([args, opts, input]) => {
    expect(args).toEqual(['api', 'graphql', '--hostname', 'github.com', '--method', 'POST', '--input', '-'])
    expect(opts.cwd).toBe(home)
    expect(opts.env).toEqual({
      HOME: home, PATH: env.PATH, GH_CONFIG_DIR: env.GH_CONFIG_DIR, GH_HOST: 'github.com',
      GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false'
    })
    expect(opts.timeout).toBeGreaterThan(0)
    expect(opts.timeout).toBeLessThanOrEqual(10_000)
    expect(opts.maxBuffer).toBe(128 * 1024)
    return JSON.parse(input)
  })
  expect(requests[0].query).toBe('query { viewer { id login } }')
  expect(requests[1].query).toContain('viewer { id login repositories(first: 100, after: $after')
  expect(requests[1].query).toContain('ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]')
  expect(requests[1].query).not.toContain('mutation')
  expect(requests[1].variables).toEqual({})
  expect(requests[2]).toEqual({ query: requests[1].query, variables: { after: 'cursor+/=' } })
})

it('rejects unscoped profiles and invalid logins before invoking the CLI', async () => {
  const run = cli()
  for (const override of [{ HOME: '' }, { GH_CONFIG_DIR: resolve('other') }, { PATH: env.PATH + delimiter + '.' }]) {
    await expect(discoverGitHub({ ...env, ...override }, account, run)).rejects.toThrow('Open a Planaria profile')
  }
  for (const login of ['', '--host', 'owner/repo', 'ghp_synthetic', 'a'.repeat(40)]) {
    await expect(discoverGitHub(env, login, run)).rejects.toThrow('Enter the expected GitHub login.')
  }
  expect(run).not.toHaveBeenCalled()
})

it('checks identity before listing and discards every page if the login or stable id changes', async () => {
  const wrong = cli()
  await expect(discoverGitHub(env, 'other-user', wrong)).rejects.toThrow(mismatch)
  expect(wrong).toHaveBeenCalledTimes(1)
  for (const change of [{ id: 'U_other' }, { login: 'other-user' }]) {
    const run = cli(page(['team/one'], 'next'), page(['other/two'], undefined, { ...identity, ...change }))
    await expect(discoverGitHub(env, account, run)).rejects.toThrow(mismatch)
    expect(run).toHaveBeenCalledTimes(3)
  }
})

it('keeps empty results distinct from skipped targets and a truncated inventory', async () => {
  expect(await discoverGitHub(env, account, cli(page([])))).toEqual({ resources: [], truncated: false })
  const filtered = cli(page(['team/.github', 'team/ghp_synthetic', 'team/normal']))
  expect(await discoverGitHub(env, account, filtered)).toEqual({
    resources: [{ target: 'team/normal', label: 'team/normal' }], truncated: true
  })
  for (const more of [true, false]) {
    const pages = Array.from({ length: 5 }, (_, i) =>
      page(Array.from({ length: 100 }, (_, j) => 'team/example-' + i + '-' + j), more || i < 4 ? 'next' + i : undefined))
    const run = cli(...pages)
    const result = await discoverGitHub(env, account, run)
    expect(result.truncated).toBe(more)
    expect(result.resources).toHaveLength(500)
    expect(run).toHaveBeenCalledTimes(6)
  }
})

it('rejects invalid data, oversized responses, unsafe cursors and loops', async () => {
  for (const raw of ['not-json', '{}', 'null', page([]).padEnd(128 * 1024 + 1),
    page(['team/../../other']), page(['team/label\n']), page(['team/ok'], '--next value'),
    page([], 'next'), page(Array(101).fill('team/project'))]) {
    await expect(discoverGitHub(env, account, cli(raw))).rejects.toThrow(invalid)
  }
  const repeated = cli(page(['team/a'], 'next'), page(['team/b'], 'next'))
  await expect(discoverGitHub(env, account, repeated)).rejects.toThrow(invalid)
  expect(repeated).toHaveBeenCalledTimes(3)
})

it('discards CLI diagnostics and partial GraphQL errors and enforces the overall deadline', async () => {
  const partial = { ...JSON.parse(page(['team/a'])), errors: [{ message: 'private details' }] }
  for (const run of [cli().mockRejectedValueOnce(new Error('private details')), cli(JSON.stringify(partial))]) {
    await expect(discoverGitHub(env, account, run)).rejects.toEqual(new Error(failure))
  }
  const now = vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(30_001)
  try {
    const run = cli(page([]))
    await expect(discoverGitHub(env, account, run)).rejects.toThrow(failure)
    expect(run).toHaveBeenCalledTimes(1)
  } finally { now.mockRestore() }
})

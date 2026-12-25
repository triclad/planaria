import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { isAbsolute, resolve } from 'node:path'
import type { ClaudeStatus } from '../domain/claude-browser'
import type { ProfileRuntime } from '../terminals/profile-env'
import { agentProgram } from '../terminals/shells'

type Status = { status: ClaudeStatus; identity?: string }
const unavailable: Status = { status: { state: 'unknown' } }

// Never pass CLI output, paths, tokens or errors to the renderer. A successful
// API-key sign-in cannot connect to the vendor's Chrome extension.
export function parseClaudeStatus(output: string, exit: number, directory: string, profileId: string): Status {
  try {
    const row = JSON.parse(output)
    if (typeof row?.configDirectory !== 'string' || !row.configDirectory) return unavailable
    if (!isAbsolute(row.configDirectory) || resolve(row.configDirectory) !== resolve(directory)) return { status: { state: 'wrong-directory' } }
    if (row.loggedIn === false && (exit === 1 || exit === 0)) return { status: { state: 'signed-out' } }
    if (row.loggedIn !== true || exit !== 0 || typeof row.authMethod !== 'string') return unavailable
    if (row.authMethod !== 'claude.ai') return { status: { state: 'unsupported' } }
    const clean = (value: unknown, limit: number) => typeof value === 'string' && value.length <= limit &&
      !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value) ? value.trim() : ''
    const email = clean(row.email, 254).toLowerCase()
    const org = clean(row.orgId, 128)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[a-zA-Z0-9_-]+$/.test(org)) return unavailable
    const organization = clean(row.orgName, 160) || '…' + org.slice(-6)
    const identity = createHash('sha256').update(JSON.stringify([profileId, email, org])).digest('hex')
    return { status: { state: 'ready', email, organization }, identity }
  } catch { return unavailable }
}

export async function inspectClaude(runtime: ProfileRuntime, env: NodeJS.ProcessEnv): Promise<Status> {
  const directory = runtime.env.CLAUDE_CONFIG_DIR
  if (!directory || env.CLAUDE_CONFIG_DIR !== directory) return { status: { state: 'wrong-directory' } }
  const program = agentProgram('claude', env)
  if (!program) return { status: { state: 'missing' } }
  return new Promise(done => {
    execFile(program.file, [...program.args, 'auth', 'status', '--json'], {
      env: { ...env, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
      cwd: runtime.directory, encoding: 'utf8', timeout: 8000, maxBuffer: 32_768, windowsHide: true,
      killSignal: 'SIGKILL'
    }, (error, stdout) => done(error && error.code !== 1 ? unavailable :
      parseClaudeStatus(stdout, error ? 1 : 0, directory, runtime.profile.id)))
  })
}

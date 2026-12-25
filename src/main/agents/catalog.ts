// How Planaria starts the user's own coding agents in a terminal.
//
// Adapted from Orca's agent table (src/shared/agent-launch/catalog/tui-agent-config.ts,
// https://github.com/stablyai/orca at 7fa08e51, MIT License, Copyright (c) 2026 Lovecast Inc.):
// the detect command, passing the first prompt as argv, and the `--` separator before it so a prompt that
// starts with "-" or a subcommand name is never read as a flag.
// Gemini and OpenCode prompt modes follow the same Orca table at ff1c8603 (MIT, Copyright (c) 2026 Lovecast Inc.).
import { execFile } from 'node:child_process'
import { AGENT_KINDS, type AgentKind } from '../domain/model'
import { protectedTool } from '../integrations/tool-privacy'
import { agentProgram, posixShell } from '../terminals/shells'

export const AGENTS = {
  claude: { prompt: '--', resume: ['--resume'] },
  codex: { prompt: '--', resume: ['resume'] },
  gemini: { prompt: '--prompt-interactive', resume: ['--resume', 'latest'] },
  opencode: { prompt: '--prompt', resume: ['--continue'] }
}

export function launchArgv(kind: AgentKind, prompt?: string, flags: string[] = []): string[] {
  const text = prompt?.trim()
  const argv = [kind, ...flags]
  if (!text) return argv
  const mode = AGENTS[kind].prompt
  return mode === '--' ? [...argv, '--', text] : [...argv, mode + '=' + text]
}

/** Quote one argument for a POSIX shell. */
export function shellQuote(arg: string): string {
  return /^[A-Za-z0-9_./=:@%+-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`
}

export type Runner = (cmd: string, args: string[]) => Promise<{ ok: boolean; stdout: string }>

const runnerWithEnv = (env: NodeJS.ProcessEnv): Runner => (cmd, args) =>
  new Promise((resolve) =>
    execFile(cmd, args, { env, timeout: 10_000 }, (error, stdout) => resolve({ ok: !error, stdout: String(stdout) }))
  )

/** Detection runs on launch. Resolve the same explicit installer paths as the
 * terminal without executing login scripts, shell aliases or interactive prompts. */
export async function detectAgents(shell: string, env: NodeJS.ProcessEnv, run: Runner = runnerWithEnv(env)): Promise<Record<AgentKind, boolean>> {
  const out = {} as Record<AgentKind, boolean>
  await Promise.all(AGENT_KINDS.map(async agent => {
    out[agent] = false
    try {
      const program = agentProgram(agent, env)
      if (!program) return
      const { file, args } = program
      if (posixShell(shell) && !protectedTool(file)) {
        // A Homebrew wrapper can outlive its interpreter. Never interpolate the path in a shell.
        if (agent === 'gemini' && !(await run(file, [...args, '--version'])).ok) return
        if (agent === 'opencode' && process.platform === 'darwin') {
          const type = await run('/usr/bin/file', ['-L', file])
          if (!type.ok || type.stdout.includes('Mach-O') && !(await run('/usr/bin/codesign', ['-v', file])).ok) return
        }
      }
      out[agent] = true
    } catch { /* One missing interpreter must not hide the other assistants. */ }
  }))
  return out
}

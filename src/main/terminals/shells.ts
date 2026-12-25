// Which shell a terminal opens and how an agent is started from it. macOS and Linux go through the owner's login
// shell, so the agent sees the usual search path. Windows has no login shell: the program is started directly.
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { directCommand, findProgram } from '../publish/commands'

export const windowsPowerShell = (env: NodeJS.ProcessEnv = process.env) =>
  join(env.SYSTEMROOT ?? env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

export function defaultShell(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (platform === 'win32') return windowsPowerShell(env)
  return [env.SHELL, '/bin/zsh', '/bin/bash'].find(file => file && existsSync(file)) ?? '/bin/sh'
}
export const posixShell = (shell: string) => /^(?:sh|bash|zsh|fish|dash|ksh)$/.test(basename(shell))

/**
 * Run a script with the app's own Node in a terminal. The app is a windowed program, and on Windows such a program
 * prints nothing in a terminal unless a console program started it, so cmd.exe does. The path travels in the
 * environment: cmd.exe would drop its quotes on the command line when it holds characters like ( or &.
 */
export function nodeInTerminal(args: string[], executable = process.execPath, platform = process.platform, env: NodeJS.ProcessEnv = process.env):
  { file: string; args: string[]; env: Record<string, string> } {
  if (platform !== 'win32') return { file: executable, args, env: { ELECTRON_RUN_AS_NODE: '1' } }
  return { file: join(env.SYSTEMROOT ?? env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), args: ['/d', '/c', '%PLANARIA_NODE%', ...args],
    env: { ELECTRON_RUN_AS_NODE: '1', PLANARIA_NODE: '"' + executable + '"' } }
}

/** The program behind an agent's name, ready for a direct start. */
export function agentProgram(name: string, env: NodeJS.ProcessEnv): { file: string; args: string[] } | undefined {
  const file = findProgram(name, env)
  return file ? directCommand(file, env) : undefined
}

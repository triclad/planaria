import { delimiter } from 'node:path'
import { isBrowserAgent } from '../domain/model'
import { agentProgram } from './shells'
import { homedir } from 'node:os'
import type { Product, Workspace } from '../domain/model'
import { terminalChecks, terminalRequest, type TerminalCheck } from '../domain/terminal'
import { gcloudCommand, profileProgram } from '../integrations/tool-folders'
import { directCommand, findProgram } from '../publish/commands'
import type { PtyManager } from './pty-manager'

/** Resolve the same tool as Local checks, including a file explicitly selected in this profile.
 * A diagnostic runs in its own process and never writes to a shell prompt. */
export function terminalProgram(check: TerminalCheck, env: NodeJS.ProcessEnv) {
  const [tool, ...args] = terminalChecks[check]
  const exe = tool === 'gh' || tool === 'gcloud' ? profileProgram(tool, env) : findProgram(tool, env)
  if (!exe) return
  const command = tool === 'gcloud' ? gcloudCommand(env) : directCommand(exe, env)
  if (!command || (tool === 'gcloud' && command.file === 'gcloud')) return
  return { file: command.file, args: [...command.args, ...args], label: terminalChecks[check].join(' '), onExit() {} }
}

/** An explicit user action starts just the vendor CLI's login in the current profile.
 * No model prompt, setup server, credentials from another profile or renderer-supplied command. */
export function signInAssistant(terminals: PtyManager, agent: unknown, finished: () => void = () => {}) {
  const runtime = terminals.runtime
  if (!runtime || !isBrowserAgent(agent)) throw new Error('Choose an available agent.')
  const waiting = terminals.list().find(row => !row.endedAt && row.panel?.assistantLogin === agent)
  if (waiting) return waiting
  const env = { ...terminals.panelEnvironment() }
  // The ordinary profile opener requires a linked Chrome profile. A custom profile
  // lets this one interactive login command use its vendor's default browser.
  if (!runtime.profile.directory && env.PLANARIA_BIN) {
    env.PATH = env.PATH?.split(delimiter).filter(dir => dir !== env.PLANARIA_BIN).join(delimiter)
    delete env.BROWSER
    delete env.GH_BROWSER
  }
  const command = agentProgram(agent, env)
  if (!command) throw new Error('Choose an available agent.')
  const args = agent === 'claude' ? ['auth', 'login'] : ['login']
  return terminals.start('profile', runtime.directory, 'shell', undefined, 96, 16, {
    panel: { assistantLogin: agent }, programEnvironment: env,
    program: { file: command.file, args: [...command.args, ...args], label: [agent, ...args].join(' '), onExit(code) { if (code === 0) finished() } }
  })
}

/** The caller's own desktop determines its home, shell, profile environment and list of accessible checkouts. */
export function openPanelTerminal(terminals: PtyManager, state: { products: Product[]; workspaces: Workspace[] }, raw: unknown) {
  const request = terminalRequest(raw)
  const runtime = terminals.runtime
  const product = request.product ? state.products.find(item => item.id === request.product) : undefined
  const workspace = request.workspace
    ? state.workspaces.find(item => item.id === request.workspace && item.productId === request.product) : undefined
  if ((request.product && !product) || (request.workspace && !workspace))
    throw new Error('Workspace is not available in this profile')
  const directory = workspace?.path ?? product?.repoPath ?? runtime?.directory ?? homedir()
  const id = workspace?.id ?? (product ? 'product:' + product.id : runtime ? 'profile' : 'local')
  const program = request.check ? terminalProgram(request.check, terminals.panelEnvironment()) : undefined
  if (request.check && !program) throw new Error('Tool not found. Install or locate it in Local checks.')
  return terminals.start(id, directory, 'shell', undefined, 96, 16, {
    panel: request, program,
    // A shortcut is never interactive, including a long Git status on a small screen.
    env: program ? {
      DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DO_NOT_TRACK: '1',
      GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', GH_NO_UPDATE_NOTIFIER: '1', GH_PROMPT_DISABLED: '1', GH_TELEMETRY: 'false',
      CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK: 'true', CLOUDSDK_CORE_DISABLE_PROMPTS: '1',
      CLOUDSDK_CORE_DISABLE_USAGE_REPORTING: 'true', CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true'
    } : undefined
  })
}

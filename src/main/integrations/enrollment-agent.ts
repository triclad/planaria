import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { launchArgv } from '../agents/catalog'
import { agentEnvironment } from '../agents/environment'
import type { BrowserAgent } from '../domain/model'
import type { EnrollmentPath, EnrollmentPlan, Registrar } from '../domain/enrollment'
import { startScopedHelper, tool, type HelperReply } from '../guided/helper'
import { agentProgram } from '../terminals/shells'
import { ollamaPlan } from './enrollment-ollama'
import { taskOptions } from './workbench'

export interface SetupInstruction { service: Registrar; action: EnrollmentPath | 'verified' | 'review' }
export type SetupAction = (id: Registrar, path: EnrollmentPath) => void
export type AgentResult = 'approved' | 'assistant-login' | 'assistant'
export type PlanAgent = (plan: EnrollmentPlan, inspect: () => Promise<SetupInstruction[]>, enqueue: SetupAction,
  signal: AbortSignal) => Promise<AgentResult>

const server = 'planaria_accounts'
const denied = (): HelperReply => ({ isError: true, text: 'Invalid or expired action. Stop.' })

/** A model may inspect once and request only the matching action for each selected account once.
 * Commit the validated batch before launching the first owner page. No model stays connected during sign-in. */
export function setupTools(plan: EnrollmentPlan, inspect: () => Promise<SetupInstruction[]>, enqueue: SetupAction, signal: AbortSignal) {
  const service = { service: { type: 'string', enum: plan.services } }
  const tools = [
    tool('inspect_accounts', 'Check selected profile sign-ins and return only allowed next actions. Call once.'),
    tool('register_account', 'Queue registration, identity verification, authorization and resource discovery for one missing account.', service),
    tool('connect_account', 'Queue sign-in and resource discovery for an existing identity. No registration.', service),
    tool('run_setup', 'Start all queued steps and owner handoffs. Call once, last, even when nothing needs registration.')
  ]
  let actions: SetupInstruction[] | undefined
  let committed = false
  let working = false
  let invalid = false
  const execute = async (name: string, args: Record<string, string>, gone: AbortSignal): Promise<HelperReply> => {
    const closed = () => signal.aborted || gone.aborted || invalid || committed
    const refuse = () => { invalid = true; return denied() }
    if (working || closed()) return refuse()
    working = true
    try {
      if (name === 'inspect_accounts' && !actions) {
        actions = await inspect()
        if (closed()) return refuse()
        return { text: JSON.stringify(actions) }
      }
      if (!actions) return refuse()
      if (name === 'run_setup' && !actions.some(item => item.action === 'login' || item.action === 'register')) {
        committed = true
        return { text: 'Plan submitted. Stop here. Only Planaria can verify results.' }
      }
      const row = actions.find(item => item.service === args.service)
      if (!row || !((name === 'register_account' && row.action === 'register') ||
          (name === 'connect_account' && row.action === 'login'))) return refuse()
      enqueue(row.service, row.action)
      actions = actions.filter(item => item !== row)
      return { text: 'Queued.' }
    } catch { return refuse() }
    finally { working = false }
  }
  return { tools, execute, committed: () => committed && !invalid && !signal.aborted }
}

export function setupPrompt(plan: EnrollmentPlan) {
  return [
    'Use only the planaria_accounts tools to set up the following accounts in Planaria: ' + plan.services.join(', ') + '.',
    plan.mode === 'practice' ? 'This is a local rehearsal with temporary identities.' : 'The owner approved a profile-specific plan.',
    'Call inspect_accounts once. In returned order, one call at a time, for action register call register_account,',
    'for login call connect_account, using the exact service id. Skip verified and review entries.',
    'Then call run_setup once. Stop on any tool error. End with a single short acknowledgment.',
    'Do not open websites, read files, run commands, request secrets, approve permissions or report success.'
  ].join('\n')
}

function runAgent(agent: BrowserAgent, base: NodeJS.ProcessEnv, cwd: string, args: string[], signal: AbortSignal) {
  const env = agentEnvironment(base)
  const app = agentProgram(agent, env)
  if (!app || signal.aborted) return Promise.resolve<AgentResult>('assistant')
  mkdirSync(cwd, { recursive: true, mode: 0o700 })
  return new Promise<AgentResult>(resolve => {
    // Direct argv, with no login shell, workspace, global auth or transcript forwarded to the window.
    const child = spawn(app.file, [...app.args, ...args], { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let needsLogin = false
    let kill: NodeJS.Timeout | undefined
    const stop = () => {
      child.kill()
      kill = setTimeout(() => { if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL') }, 2000)
      kill.unref()
    }
    signal.addEventListener('abort', stop, { once: true })
    for (const stream of [child.stdout, child.stderr]) {
      let tail = ''
      stream.on('data', data => {
        tail = stripVTControlCharacters((tail + data).slice(-4096))
        if (/not (?:logged|signed) in|(?:please run|use) (?:\/login|codex login|claude auth login)|authentication required|please sign in|missing bearer|unauthorized|needs? to log in/i.test(tail))
          needsLogin = true
      })
    }
    const finish = (code: number | null) => {
      clearTimeout(kill)
      signal.removeEventListener('abort', stop)
      resolve(needsLogin ? 'assistant-login' : code === 0 ? 'approved' : 'assistant')
    }
    child.once('error', () => finish(null))
    child.once('close', finish)
  })
}

export function enrollmentAgent(env: NodeJS.ProcessEnv, root: string): PlanAgent {
  return async (plan, inspect, enqueue, signal) => {
    const { agent } = plan
    if (agent === 'ollama') return ollamaPlan(plan, inspect, enqueue, signal)
    const task = setupTools(plan, inspect, enqueue, signal)
    if (agent === 'local' || signal.aborted) return 'assistant'
    const helper = await startScopedHelper(server, task.tools, task.execute, {})
    const stop = () => helper.close()
    signal.addEventListener('abort', stop, { once: true })
    try {
      if (signal.aborted) return 'assistant'
      const options = taskOptions(agent, helper.options(agent), task.tools.map(t => t.name), server)
      const flags = [...(agent === 'claude' ? ['--no-chrome'] : []), ...options.flags!]
      const args = launchArgv(agent, setupPrompt(plan), flags).slice(1)
      const result = await runAgent(agent, { ...env, ...options.env, PLANARIA_BROWSER_RESTRICTED: '1' },
        join(root, 'account-assist'), args, signal)
      return result === 'approved' && !task.committed() ? 'assistant' : result
    } finally {
      signal.removeEventListener('abort', stop)
      helper.close()
    }
  }
}

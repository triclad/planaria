/** Toolbar commands are fixed argv vectors. The renderer may request a key, never a command line. */
export const terminalChecks = {
  git: ['git', '--version'],
  node: ['node', '--version'],
  claude: ['claude', '--version'],
  codex: ['codex', '--version'],
  github: ['gh', '--version'],
  google: ['gcloud', '--version'],
  status: ['git', '--no-optional-locks', 'status', '--short', '--branch']
} as const

export type TerminalCheck = keyof typeof terminalChecks
/** Written at the prompt without pressing Enter: the owner reads it and runs it. The renderer names a key, never a text. */
export const terminalCommands = {
  claude: { text: 'claude' },
  codex: { text: 'codex' },
  githubAccount: { text: 'gh auth status' },
  clear: { text: 'clear' },
  changes: { text: 'git status', product: true },
  diff: { text: 'git diff --stat', product: true },
  history: { text: 'git log --oneline -15', product: true },
  install: { text: 'npm install', product: true },
  develop: { text: 'npm run dev', product: true },
  test: { text: 'npm test', product: true }
} as const satisfies Record<string, { text: string; product?: true }>

export type TerminalCommand = keyof typeof terminalCommands
export interface TerminalRequest {
  product?: string
  workspace?: string
  check?: TerminalCheck
}
export interface PanelTerminal extends TerminalRequest {
  /** Set by the main process only after the owner approves a reviewed command. */
  assistantLogin?: import('./model').BrowserAgent
  install?: import('./updates').ToolId
  /** Initial directory only. Interactive commands can change the working directory. */
  directory: string
  shell: string
}

/** What a sign-in terminal tells its owner. A finished one takes no more text, so it must say how it ended. */
export function signInState(session: { panel?: Pick<PanelTerminal, 'assistantLogin'>; endedAt?: string; status: string; exitCode?: number | null }) {
  if (!session.panel?.assistantLogin) return
  if (!session.endedAt) return 'waiting'
  return session.status === 'ended' && session.exitCode === 0 ? 'done' : 'failed'
}

export function terminalRequest(value: unknown): TerminalRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some(k => !['product', 'workspace', 'check'].includes(k))) throw new Error('Invalid terminal request.')
  const { product, workspace, check } = value as TerminalRequest
  if ([product, workspace].some(id => id !== undefined && (typeof id !== 'string' || !id)) ||
      (workspace && !product) || (check === 'status' && !product) ||
      (check !== undefined && (typeof check !== 'string' || !Object.hasOwn(terminalChecks, check))))
    throw new Error('Invalid terminal request.')
  return { product, workspace, check }
}

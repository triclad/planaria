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

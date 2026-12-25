// Where a person gets a coding agent. Only the makers' own pages and commands; Planaria installs nothing itself.
import type { BrowserAgent } from './model'

export const agentPages: Record<BrowserAgent, string> = {
  claude: 'https://code.claude.com/docs/en/setup',
  codex: 'https://developers.openai.com/codex/cli/'
}

/** The maker's one-line installer for Claude Code. It needs no administrator password and no other program. */
export const claudeInstaller = (windows: boolean) => windows
  ? 'irm https://claude.ai/install.ps1 | iex'
  : 'curl -fsSL https://claude.ai/install.sh | bash'

export function agentPage(agent: unknown): string {
  if (agent !== 'claude' && agent !== 'codex') throw new Error('Choose an available agent.')
  return agentPages[agent]
}

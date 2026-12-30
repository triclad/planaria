export const shells = ['zsh', 'bash', 'fish', 'powershell'] as const
export const terminals = ['Built-in', 'Ghostty', 'iTerm2'] as const
export type ShellName = typeof shells[number]
export type TerminalName = typeof terminals[number]
export interface Preferences {
  shell: ShellName
  terminal: TerminalName
  plugins: boolean
  servers: { name: string; url: string }[]
  /** MCP servers that run as a program on this computer. */
  programs?: { name: string; command: string[] }[]
  /** Other coding tools on this computer may call Planaria. Off until the owner turns it on. */
  bridge?: boolean
}
export interface ToolInfo {
  prefs: Preferences
  shells: ShellName[]
  terminals: TerminalName[]
  plugins: string[]
  /** The program other tools start to reach this profile. Missing where Planaria cannot offer it. */
  bridge?: string
}
export interface SkillEntry {
  id: string
  name: string
  source: string
  description?: string
  installed?: boolean
  update?: boolean
}

const quoted = (path: string) => /^[\w./-]+$/.test(path) ? path : "'" + path.replace(/'/g, "'\\''") + "'"
/** One line per tool, to run once in the owner's own terminal. Each adds the server for every project of that tool. */
export function bridgeCommands(launcher: string) {
  const path = quoted(launcher)
  return [
    { tool: 'Claude Code', command: 'claude mcp add --scope user planaria -- ' + path },
    { tool: 'Codex', command: 'codex mcp add planaria -- ' + path },
    { tool: 'Gemini CLI', command: 'gemini mcp add --scope user planaria ' + path },
    { tool: 'OpenCode', command: 'opencode mcp add planaria --global -- ' + path }
  ]
}

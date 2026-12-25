export const shells = ['zsh', 'bash', 'fish', 'powershell'] as const
export const terminals = ['Built-in', 'Ghostty', 'iTerm2'] as const
export type ShellName = typeof shells[number]
export type TerminalName = typeof terminals[number]
export interface Preferences {
  shell: ShellName
  terminal: TerminalName
  plugins: boolean
  servers: { name: string; url: string }[]
}
export interface ToolInfo {
  prefs: Preferences
  shells: ShellName[]
  terminals: TerminalName[]
  plugins: string[]
}
export interface SkillEntry {
  id: string
  name: string
  source: string
  installed?: boolean
}

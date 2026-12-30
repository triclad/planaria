// Native menus, the in-app menu and keyboard dispatch share IDs and keyboard assignments.
// Only these IDs cross IPC. Never accept a shell command, URL or profile ID from a menu.
export const commands = {
  commands: { group: 'View', icon: 'commands', label: 'Command menu', key: 'CmdOrCtrl+K' },
  filter: { group: 'View', icon: 'search', label: 'Search sidebar', key: 'CmdOrCtrl+Shift+F' },
  sidebar: { group: 'View', icon: 'panel', label: 'Toggle sidebar', key: 'CmdOrCtrl+B' },
  inspector: { group: 'View', icon: 'right', label: 'Toggle details', key: 'CmdOrCtrl+Shift+B' },
  browser: { group: 'View', icon: 'globe', label: 'Browser settings' },
  splitRight: { group: 'View', icon: 'splitRight', label: 'Split right', key: 'CmdOrCtrl+\\' },
  splitDown: { group: 'View', icon: 'splitDown', label: 'Split down', key: 'CmdOrCtrl+Shift+\\' },
  profiles: { group: 'File', icon: 'profiles', label: 'All profiles', key: 'CmdOrCtrl+Shift+H' },
  create: { group: 'File', icon: 'newProduct', label: 'New product…', key: 'CmdOrCtrl+N' },
  import: { group: 'File', icon: 'importFolder', label: 'Add existing product…', key: 'CmdOrCtrl+O' },
  checks: { group: 'Accounts', icon: 'scan', label: 'Local checks', key: 'CmdOrCtrl+1' },
  aiBrowser: { group: 'Accounts', icon: 'globe', label: 'AI & browser', key: 'CmdOrCtrl+6', needs: 'profile' },
  enroll: { group: 'Accounts', icon: 'agent', label: 'AI account setup', needs: 'profile' },
  openings: { group: 'Accounts', icon: 'user', label: 'Open new accounts', needs: 'profile' },
  workspace: { group: 'Accounts', icon: 'desk', label: 'Account workspace', key: 'CmdOrCtrl+2' },
  infra: { group: 'Accounts', icon: 'infra', label: 'Infrastructure profile', key: 'CmdOrCtrl+3' },
  connections: { group: 'Accounts', icon: 'connections', label: 'Accounts & connections', key: 'CmdOrCtrl+4', needs: 'profile' },
  mcp: { group: 'Accounts', icon: 'mcp', label: 'MCP servers', needs: 'profile' },
  plugins: { group: 'Accounts', icon: 'layers', label: 'Plugins', needs: 'profile' },
  skills: { group: 'Accounts', icon: 'skills', label: 'Skills library', needs: 'profile' },
  preferences: { group: 'Planaria', icon: 'setup', label: 'Settings…', key: 'CmdOrCtrl+,' },
  settings: { group: 'Planaria', icon: 'setup', label: 'Profile setup…', needs: 'profile' },
  updates: { group: 'Planaria', icon: 'updates', label: 'Update center', key: 'CmdOrCtrl+Shift+U' },
  journey: { group: 'Product', icon: 'journey', label: 'Product journey', key: 'CmdOrCtrl+5' },
  directions: { group: 'Product', icon: 'compass', label: 'Directions' },
  ideas: { group: 'Product', icon: 'bulb', label: 'Product ideas' },
  task: { group: 'Product', icon: 'edit', label: 'New task', key: 'CmdOrCtrl+Shift+N', needs: 'product' },
  guide: { group: 'Product', icon: 'up', label: 'Launch guide', needs: 'product' },
  resources: { group: 'Product', icon: 'resources', label: 'Resources', needs: 'linked' },
  analytics: { group: 'Product', icon: 'chart', label: 'Analytics', needs: 'linked' },
  release: { group: 'Product', icon: 'release', label: 'Release readiness', needs: 'linked' },
  taskList: { group: 'Product', icon: 'board', label: 'Task list', needs: 'linked' },
  workflow: { group: 'Terminal', icon: 'splitRight', label: 'Terminal Workbench' },
  terminal: { group: 'Terminal', icon: 'terminal', label: 'Toggle terminal', key: 'Ctrl+`' },
  newTerminal: { group: 'Terminal', icon: 'terminalPlus', label: 'New terminal', key: 'CmdOrCtrl+Shift+T' },
  expand: { group: 'Terminal', icon: 'maximize', label: 'Maximize or restore terminal', key: 'CmdOrCtrl+Shift+Enter', needs: 'terminal' },
  google: { group: 'Terminal', icon: 'cloud', label: 'Google Cloud CLI version' },
  github: { group: 'Terminal', icon: 'branch', label: 'GitHub CLI version' },
  claude: { group: 'Terminal', icon: 'claude', label: 'Claude Code version' },
  codex: { group: 'Terminal', icon: 'codex', label: 'Codex CLI version' },
  git: { group: 'Terminal', icon: 'git', label: 'Git version' },
  node: { group: 'Terminal', icon: 'node', label: 'Node.js version' },
  status: { group: 'Terminal', icon: 'status', label: 'Git status', needs: 'product' },
  keys: { group: 'Help', icon: 'keyboard', label: 'Keyboard shortcuts', key: 'CmdOrCtrl+/' },
} as const

export type CommandId = keyof typeof commands
export type ProductMenuAction = 'open' | 'toggle' | 'edit' | 'remove'
export type CommandGroup = (typeof commands)[CommandId]['group']
export const commandIds = Object.keys(commands) as CommandId[]
export const isCommand = (value: unknown): value is CommandId =>
  typeof value === 'string' && Object.hasOwn(commands, value)
export const commandsIn = (group: CommandGroup) => commandIds.filter(id => commands[id].group === group)
export const quickChecks = ['google', 'github', 'claude', 'codex', 'git', 'node', 'status'] as const

export function accelerator(id: CommandId, mac: boolean) {
  const entry = commands[id]
  if (!('key' in entry)) return
  if (!mac && id === 'commands') return 'Ctrl+Shift+P'
  return entry.key.replace('CmdOrCtrl', mac ? 'Cmd' : 'Ctrl')
}

export function keyCaps(accel: string) {
  return accel.split('+').map(key => ({ Cmd: '⌘', Shift: accel.includes('Cmd') ? '⇧' : 'Shift',
    Enter: '↵', Plus: '+', Minus: '−' } as Record<string, string>)[key] ?? key)
}

export function ariaShortcut(accel: string) {
  return accel.replace('Ctrl', 'Control').replace('Cmd', 'Meta')
}

interface KeyInput {
  code: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
  isComposing: boolean
}

/** Never consume plain text, composition keys or undocumented modifier combinations. */
export function pressedCommand(event: KeyInput, mac: boolean, inTerminal: boolean): CommandId | undefined {
  if (event.isComposing || event.altKey || event.ctrlKey === event.metaKey) return
  const key = ({ Slash: '/', Comma: ',', Backquote: '`', Backslash: '\\' } as Record<string, string>)[event.code]
    ?? event.code.replace(/^(Key|Digit)/, '')
  const input = (event.metaKey ? 'Cmd+' : 'Ctrl+') + (event.shiftKey ? 'Shift+' : '') + key
  if (inTerminal && !event.metaKey && input !== 'Ctrl+`' && input !== 'Ctrl+Shift+T') return
  return commandIds.find(id => accelerator(id, mac) === input)
}

export function unavailable(id: CommandId) {
  const command = commands[id]
  if (!('needs' in command)) return 'Unavailable here'
  return { profile: 'Choose a profile first', linked: 'Select a product in a profile',
    product: 'Select a product first', terminal: 'Open a terminal first' }[command.needs]
}

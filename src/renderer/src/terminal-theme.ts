import type { ITheme } from '@xterm/xterm'

// The sixteen terminal colours for each look of the app. Background, text and cursor come from the app's own colours.
type Ansi = Required<Pick<ITheme, 'black' | 'red' | 'green' | 'yellow' | 'blue' | 'magenta' | 'cyan' | 'white' | 'brightBlack' |
  'brightRed' | 'brightGreen' | 'brightYellow' | 'brightBlue' | 'brightMagenta' | 'brightCyan' | 'brightWhite'>>

export const terminalColors = {
  graphite: {
    black: '#303030', red: '#f48771', green: '#7dcc98', yellow: '#e3b764', blue: '#7aa8f0', magenta: '#c79bf2', cyan: '#6cc7d1', white: '#d4d4d4',
    brightBlack: '#8f8f8f', brightRed: '#ffaaa0', brightGreen: '#9be3b3', brightYellow: '#f5d08a', brightBlue: '#a5c4ff', brightMagenta: '#dcbcff', brightCyan: '#96e0e8', brightWhite: '#ffffff'
  },
  midnight: {
    black: '#2a3450', red: '#ff8f9c', green: '#86d9a8', yellow: '#f0c674', blue: '#8cb0ff', magenta: '#c5a3ff', cyan: '#7fd3e8', white: '#dbe4fb',
    brightBlack: '#8391b5', brightRed: '#ffb3bc', brightGreen: '#a9ebc3', brightYellow: '#ffdd9b', brightBlue: '#b5ccff', brightMagenta: '#dcc7ff', brightCyan: '#a8e6f5', brightWhite: '#ffffff'
  },
  forest: {
    black: '#29423b', red: '#ff9b8e', green: '#7bd6b0', yellow: '#e6c476', blue: '#88b8f2', magenta: '#cfa8ec', cyan: '#76d2cf', white: '#dcebe2',
    brightBlack: '#87a398', brightRed: '#ffb9af', brightGreen: '#a2ebcb', brightYellow: '#f7dc9c', brightBlue: '#b0d1ff', brightMagenta: '#e3c6fa', brightCyan: '#a0e8e5', brightWhite: '#ffffff'
  },
  light: {
    black: '#232733', red: '#b3261e', green: '#1a7346', yellow: '#7d5600', blue: '#2257c4', magenta: '#8a3ab9', cyan: '#0b6b78', white: '#596171',
    brightBlack: '#6b7280', brightRed: '#c4322a', brightGreen: '#1d7c4c', brightYellow: '#8a6100', brightBlue: '#2f66d8', brightMagenta: '#9747c7', brightCyan: '#0e7380', brightWhite: '#3a4150'
  }
} satisfies Record<string, Ansi>

export function terminalLook(theme: string | undefined, light: boolean): keyof typeof terminalColors {
  return light ? 'light' : theme === 'midnight' || theme === 'forest' ? theme : 'graphite'
}

// Prompts such as Starship draw icons from the private range of a Nerd Font. Letters keep the first font; an icon comes from
// whichever of these the owner has installed.
const icons = ['Symbols Nerd Font Mono', 'Symbols Nerd Font', 'MesloLGS NF', 'MesloLGS Nerd Font Mono', 'JetBrainsMono Nerd Font Mono', 'JetBrainsMonoNL Nerd Font Mono',
  'FiraCode Nerd Font Mono', 'Hack Nerd Font Mono', 'CaskaydiaCove Nerd Font Mono', 'CaskaydiaMono Nerd Font Mono', 'SauceCodePro Nerd Font Mono']
export const terminalFont = ['Menlo, Monaco, "Cascadia Mono", Consolas, "DejaVu Sans Mono", "Liberation Mono"', ...icons.map(name => '"' + name + '"'), 'monospace'].join(', ')

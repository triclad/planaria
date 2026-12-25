// Copy and paste keys in the terminal, as each system's own terminals have them. On a Mac ⌘C and ⌘V do it without help.
// Windows: Ctrl+C copies when text is selected and otherwise stops the program; Ctrl+V pastes. Linux: Ctrl+Shift+C and
// Ctrl+Shift+V, because Ctrl+V belongs to the program there.
export interface Key { type: string; key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }

export function clipboardKey(e: Key, system: { mac: boolean; windows: boolean }, selected: boolean): 'copy' | 'paste' | undefined {
  if (system.mac || e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return
  const key = e.key.toLowerCase()
  const plain = system.windows && !e.shiftKey
  if (key === 'c' && selected && (e.shiftKey || plain)) return 'copy'
  if (key === 'v' && (e.shiftKey || plain)) return 'paste'
}

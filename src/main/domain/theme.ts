export const THEMES = { system: 'System', dark: 'Graphite', light: 'Light', midnight: 'Midnight', forest: 'Forest' }
export type Theme = keyof typeof THEMES
export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && Object.hasOwn(THEMES, value)
}
export function nativeSource(theme: Theme) {
  return theme === 'system' || theme === 'light' ? theme : 'dark'
}

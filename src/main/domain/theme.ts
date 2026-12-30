import type { Background } from './background'

export const THEMES = { system: 'System', dark: 'Graphite', light: 'Light', midnight: 'Midnight', forest: 'Forest' }
export type Theme = keyof typeof THEMES
export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && Object.hasOwn(THEMES, value)
}
export function nativeSource(theme: Theme) {
  return theme === 'system' || theme === 'light' ? theme : 'dark'
}

/** Percent of the background visible through the surface. Text always stays opaque. */
export const defaultTransparency = { cards: 22, dialogs: 10 }
export const maxTransparency = { cards: 50, dialogs: 20 }
export type Transparency = typeof defaultTransparency
export interface Appearance { theme: Theme; transparency: Transparency; background?: Background }

export function validTransparency(value: unknown): value is Transparency {
  if (!value || typeof value !== 'object' || !('cards' in value) || !('dialogs' in value)) return false
  const within = (n: unknown, limit: number) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= limit
  return within(value.cards, maxTransparency.cards) && within(value.dialogs, maxTransparency.dialogs)
}

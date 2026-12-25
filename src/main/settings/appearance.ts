import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isTheme, type Theme } from '../domain/theme'

export function readTheme(root: string): Theme {
  try {
    const theme = JSON.parse(readFileSync(join(root, 'appearance.json'), 'utf8')).theme
    if (isTheme(theme)) return theme
  } catch { /* Fall back to the original colors on first launch or an invalid preference. */ }
  return 'dark'
}

export function saveTheme(root: string, theme: unknown): Theme {
  if (!isTheme(theme)) throw new Error('Unknown theme')
  const file = join(root, 'appearance.json')
  writeFileSync(file + '.tmp', JSON.stringify({ theme }), { mode: 0o600 })
  renameSync(file + '.tmp', file)
  return theme
}

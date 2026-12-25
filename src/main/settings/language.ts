import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isLanguageSetting, type LanguageSetting } from '../domain/language'

export function readLanguage(root: string): LanguageSetting {
  try {
    const { setting } = JSON.parse(readFileSync(join(root, 'language.json'), 'utf8'))
    if (isLanguageSetting(setting)) return setting
  } catch { /* First launch or invalid settings. */ }
  return 'system'
}

export function saveLanguage(root: string, setting: unknown): LanguageSetting {
  if (!isLanguageSetting(setting)) throw new Error('Unknown language')
  const tmp = join(root, randomUUID() + '.tmp')
  writeFileSync(tmp, JSON.stringify({ setting }), { flag: 'wx', mode: 0o600 })
  renameSync(tmp, join(root, 'language.json'))
  return setting
}

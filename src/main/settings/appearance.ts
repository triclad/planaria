import { randomUUID } from 'node:crypto'
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { animatedBackground, backgroundType, parseBackground, validIntensity, videoLimit, type Background } from '../domain/background'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultTransparency, isTheme, validTransparency, type Appearance, type Theme } from '../domain/theme'

export function readAppearance(root: string): Appearance {
  const result: Appearance = { theme: 'dark', transparency: { ...defaultTransparency } }
  try {
    const { theme, transparency, background } = JSON.parse(readFileSync(join(root, 'appearance.json'), 'utf8'))
    const media = parseBackground(background)
    if (media) result.background = media
    if (isTheme(theme)) result.theme = theme
    if (validTransparency(transparency)) result.transparency = { cards: transparency.cards, dialogs: transparency.dialogs }
  } catch { /* First launch or invalid preferences. */ }
  return result
}

function save(root: string, value: Appearance) {
  const file = join(root, 'appearance.json')
  writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
  renameSync(file + '.tmp', file)
}

export function readTheme(root: string): Theme {
  return readAppearance(root).theme
}

export function saveTheme(root: string, theme: unknown): Theme {
  if (!isTheme(theme)) throw new Error('Unknown theme')
  save(root, { ...readAppearance(root), theme })
  return theme
}

export function saveTransparency(root: string, value: unknown) {
  if (!validTransparency(value)) throw new Error('Invalid transparency')
  const transparency = { cards: value.cards, dialogs: value.dialogs }
  save(root, { ...readAppearance(root), transparency })
  return transparency
}

/** The app owns a single local copy. Original file paths never cross IPC or
 * enter preferences. Theme and transparency can change during the async write. */
export class BackgroundStore {
  private readonly file: string
  private saving = false
  constructor(private root: string) { this.file = join(root, 'desktop-background.bin') }

  async bytes(id: string) {
    const current = readAppearance(this.root).background
    if (!current || id !== current.id) return
    const file = await lstat(this.file)
    if (!file.isFile() || file.size > videoLimit) throw new Error('Background is unavailable.')
    const data = await readFile(this.file)
    if (backgroundType(data) !== current.type || readAppearance(this.root).background?.id !== id) return
    return data
  }

  async replace(bytes: Uint8Array | null) {
    if (this.saving) throw new Error('Background is being updated.')
    this.saving = true
    try {
      let background: Background | undefined
      if (bytes !== null) {
        const type = backgroundType(bytes)
        const next = this.file + '.' + randomUUID()
        await writeFile(next, bytes, { mode: 0o600, flag: 'wx' })
        await rename(next, this.file)
        background = { type, animated: animatedBackground(type, bytes), id: randomUUID(), intensity: readAppearance(this.root).background?.intensity ?? 24, paused: false }
      } else {
        // Only the explicit Remove background action clears our own cached copy.
        await unlink(this.file).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e })
      }
      save(this.root, { ...readAppearance(this.root), background })
      return background
    } finally { this.saving = false }
  }

  adjust(id: unknown, intensity: unknown, paused: unknown) {
    const settings = readAppearance(this.root)
    if (!settings.background || settings.background.id !== id || !validIntensity(intensity) || typeof paused !== 'boolean')
      throw new Error('Background is unavailable.')
    const background = { ...settings.background, intensity, paused }
    save(this.root, { ...settings, background })
    return background
  }
}

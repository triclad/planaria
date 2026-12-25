import type { SessionProfile } from './model'

export interface ProfileMarker {
  slot: number
  label: string
  initials: string
  current: boolean
}

/** The registry is append-only. A slot selects a window, never an environment
 * for a command. Keep Chrome identities, storage paths and profile IDs private. */
export function profileMarkers(list: readonly SessionProfile[], current?: string): ProfileMarker[] {
  const used = new Set<string>()
  const labels = new Set<string>()
  const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  const first = (word: string) => segments.segment(word)[Symbol.iterator]().next().value?.segment.toUpperCase() ?? ''
  return list.map(({ name, id }, slot) => {
    const safe = name.replace(/\S+@\S+/g, '').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim()
    const nameOrNumber = safe || '#' + (slot + 1)
    let label = nameOrNumber
    let number = 2
    while (labels.has(label.toLowerCase())) label = nameOrNumber + ' · ' + number++
    labels.add(label.toLowerCase())
    const words = safe.split(/\s+/)
    let initials = safe ? first(words[0]) + (words.length > 1 ? first(words.at(-1)!) : '') : String(slot + 1)
    if (used.has(initials)) {
      const base = first(initials)
      let suffix = 2
      do { initials = base + suffix++ } while (used.has(initials))
    }
    used.add(initials)
    return { slot, label, initials, current: id === current }
  })
}

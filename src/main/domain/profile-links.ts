import { AGENT_LABELS, type SessionInfo } from './model'
import type { ProfileMarker } from './profile-markers'

/** Every window and process belongs to one profile, like windows that share a colour group. Switching the profile changes
 * the window and the pages inside it. A running process keeps the accounts it started with and is only checked. */
export type LinkKind = 'window' | 'chrome' | 'page' | 'lane' | 'agent' | 'program' | 'terminal' | 'external'
export type LinkState = 'linked' | 'checking' | 'changed' | 'missing'
export interface LinkItem { id: string; kind: LinkKind; state: LinkState; name?: string; session?: string; since?: string }
export interface LinkGroup {
  /** Absent for Local. */
  slot?: number
  label: string
  initials: string
  current: boolean
  running: number
  items: LinkItem[]
}
export interface LinkSource {
  profileId?: string
  sessions: SessionInfo[]
  /** The origin of a provider page inside the window. */
  page?: string
  external: { pid: number; stale: boolean }[]
  /** Products whose separate task browser is open. */
  lanes?: string[]
}

function sessionLink(row: SessionInfo, owner?: string): LinkItem {
  const kind = row.program ? 'program' : row.agent === 'shell' ? 'terminal' : 'agent'
  return {
    id: row.id, session: row.id, kind, since: row.startedAt,
    name: row.program ?? (row.agent === 'shell' ? undefined : AGENT_LABELS[row.agent]),
    state: row.profileId !== owner || row.signInChanged ? 'changed' : row.chromeCheck === 'waiting' ? 'checking' : 'linked'
  }
}

/** Never include profile IDs, addresses or paths: another profile's page may show this list. */
export function profileLinks(markers: ProfileMarker[], profiles: { id: string; directory?: string }[], sources: LinkSource[]): LinkGroup[] {
  const local = !markers.some(m => m.current)
  const group = (owner: string | undefined, base: Pick<LinkGroup, 'slot' | 'label' | 'initials' | 'current'>, chrome?: boolean): LinkGroup => {
    const source = sources.find(s => s.profileId === owner)
    const live = (source?.sessions ?? []).filter(s => !s.endedAt).map(s => sessionLink(s, owner))
    const external = (source?.external ?? []).map(({ pid, stale }): LinkItem =>
      ({ id: 'external-' + pid, kind: 'external', state: stale ? 'changed' : 'linked' }))
    const lanes = (source?.lanes ?? []).map((name, i): LinkItem =>
      ({ id: 'lane-' + i, kind: 'lane', state: 'linked', ...(base.current ? { name } : {}) }))
    return { ...base, running: live.length + external.length + lanes.length, items: [
      ...(base.current ? [{ id: 'window', kind: 'window' as const, state: 'linked' as const }] : []),
      ...(source?.page ? [{ id: 'page', kind: 'page' as const, state: 'linked' as const, name: source.page }] : []),
      ...(chrome === undefined ? [] : [{ id: 'chrome', kind: 'chrome' as const, state: chrome ? 'linked' as const : 'missing' as const }]),
      ...lanes, ...live, ...external
    ] }
  }
  const named = profiles.map((p, slot) => {
    const { label, initials, current } = markers[slot]
    return group(p.id, { slot, label, initials, current }, !!p.directory)
  })
  const own = group(undefined, { label: 'Local', initials: '', current: local })
  return own.items.length ? [...named, own] : named
}

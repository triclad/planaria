import type { Place } from './layout'
import type { Tree } from './tiles'

export type Region = 'sidebar' | 'main' | 'inspector' | 'terminal'
export interface Panel { name: Region; id: number }
export type DesktopLayout = Tree<Panel>
export const panels: Record<Region, Panel> = {
  sidebar: { name: 'sidebar', id: 1 }, main: { name: 'main', id: 2 },
  inspector: { name: 'inspector', id: 3 }, terminal: { name: 'terminal', id: 4 }
}
// Zero is the responsive default. Explicit ratios belong to dividers, not content.
export const defaultDesktop: DesktopLayout = {
  id: 5, direction: 'row', ratio: 0, a: panels.sidebar,
  b: { id: 6, direction: 'row', ratio: 0, b: panels.inspector,
    a: { id: 7, direction: 'column', ratio: .58, a: panels.main, b: panels.terminal } }
}
export interface Divider {
  id: number; row: boolean; area: Place; offset: number; min: number; max: number; terminal: boolean
}

export function desktopPlaces(tree: DesktopLayout, width: number, height: number,
  visible: { inspector: boolean; terminal: boolean; collapsed: boolean }) {
  const areas: Partial<Record<Region, Place>> = {}
  const bars: Divider[] = []
  const small = width <= 1060
  const minimum = {
    sidebar: [small ? 218 : 234, 164], main: [340, 202], inspector: [214, 150], terminal: [300, 178]
  }
  const limits = (node: DesktopLayout): number[] => {
    if (!('a' in node)) {
      if (node.name === 'main' || (node.name === 'sidebar' ? !visible.collapsed : visible[node.name])) return minimum[node.name]
      return [0, 0]
    }
    const a = limits(node.a), b = limits(node.b)
    return a.map((n, i) => (node.direction === 'row') === (i === 0) ? n + b[i] : Math.max(n, b[i]))
  }
  const place = (node: DesktopLayout, area: Place) => {
    if (!('a' in node)) { areas[node.name] = area; return }
    const row = node.direction === 'row', axis = row ? 0 : 1
    const a = limits(node.a)[axis], b = limits(node.b)[axis]
    if (!a) { if (b) place(node.b, area); return }
    if (!b) { place(node.a, area); return }
    const size = row ? area.width : area.height
    // A small laptop may not fit the preferred minima for a four-way stack.
    const scale = Math.min(1, size / (a + b))
    const min = Math.round(a * scale), max = Math.max(min, size - Math.round(b * scale))
    const preferred = node.ratio ? size * node.ratio : node.id === 5 ? (small ? 234 : 268) : size - (small ? 222 : 278)
    const offset = Math.round(Math.max(min, Math.min(max, preferred)))
    bars.push({ id: node.id, row, area, offset, min, max, terminal: node.a === panels.terminal || node.b === panels.terminal })
    place(node.a, row ? { ...area, width: offset } : { ...area, height: offset })
    place(node.b, row ? { ...area, x: area.x + offset, width: area.width - offset }
      : { ...area, y: area.y + offset, height: area.height - offset })
  }
  const rail = visible.collapsed ? 52 : 0
  if (rail) areas.sidebar = { x: 0, y: 0, width: rail, height }
  place(tree, { x: rail, y: 0, width: Math.max(0, width - rail), height })
  return { areas, bars }
}

// How one Planaria window is divided. A pane shows one tab; the tab strip above stays shared. The focused pane always
// follows the active tab, so everything that asks for "the active session" means the pane the owner works in.
export type PaneView = 'session' | 'chat' | 'tasks' | 'empty'
export interface Pane { id: number; tab: string; view: PaneView }
export type Direction = 'row' | 'column'
export interface Split { id: number; direction: Direction; ratio: number; a: LayoutNode; b: LayoutNode }
export type LayoutNode = Pane | Split
export interface Layout {
  root: LayoutNode
  focused: number
  /** The active tab this layout last took in. */
  seen: string
  next: number
}
export interface Place { x: number; y: number; width: number; height: number }
export const mostPanes = 6

export const isHome = (tab: string) => tab === 'new' || tab === 'starter'
export const showsTab = (pane: Pane) => pane.view === 'session' || pane.view === 'chat'
export const startLayout = (tab: string): Layout => ({ root: { id: 1, tab, view: 'session' }, focused: 1, seen: tab, next: 2 })
export const panesOf = (node: LayoutNode): Pane[] => 'a' in node ? [...panesOf(node.a), ...panesOf(node.b)] : [node]
export const focusedPane = (layout: Layout): Pane => {
  const all = panesOf(layout.root)
  return all.find(pane => pane.id === layout.focused) ?? all[0]
}

function change(node: LayoutNode, id: number, to: (node: LayoutNode) => LayoutNode): LayoutNode {
  if (node.id === id) return to(node)
  return 'a' in node ? { ...node, a: change(node.a, id, to), b: change(node.b, id, to) } : node
}
export const setPane = (layout: Layout, id: number, patch: Partial<Omit<Pane, 'id'>>): Layout =>
  ({ ...layout, root: change(layout.root, id, node => 'a' in node ? node : { ...node, ...patch }) })

/** Puts an empty pane beside or below the focused one. */
export function splitPane(layout: Layout, direction: Direction): Layout {
  if (panesOf(layout.root).length >= mostPanes) return layout
  const id = layout.next
  return { ...layout, focused: id, next: id + 2, root: change(layout.root, focusedPane(layout).id, node =>
    ({ id: id + 1, direction, ratio: .5, a: node, b: { id, tab: '', view: 'empty' } })) }
}

/** Closes only the view. Its session goes on and keeps its tab. */
export function closePane(layout: Layout, id: number): Layout {
  let neighbour: LayoutNode | undefined
  const without = (node: LayoutNode): LayoutNode => {
    if (!('a' in node)) return node
    if (node.a.id === id || node.b.id === id) return neighbour = node.a.id === id ? node.b : node.a
    return { ...node, a: without(node.a), b: without(node.b) }
  }
  const root = without(layout.root)
  if (!neighbour) return layout
  return layout.focused === id ? focusPane({ ...layout, root }, panesOf(neighbour)[0].id) : { ...layout, root }
}

export function focusPane(layout: Layout, id: number): Layout {
  const pane = panesOf(layout.root).find(row => row.id === id)
  return pane ? { ...layout, focused: id, seen: showsTab(pane) ? pane.tab : layout.seen } : layout
}

/** Shows a tab where the owner works. One terminal cannot have two sizes, so a tab that is already open is focused instead. */
export function showTab(layout: Layout, tab: string): Layout {
  const all = panesOf(layout.root), here = focusedPane(layout), seen = { ...layout, seen: tab }
  if (showsTab(here) && here.tab === tab) return { ...seen, focused: here.id }
  const open = all.find(pane => pane.tab === tab && pane.view === 'session')
  if (open) return { ...seen, focused: open.id }
  // Work started from the task board opens next to it, so that the board stays in view.
  if (here.view === 'tasks' && !isHome(tab)) {
    const free = all.find(pane => pane.view === 'empty')
    if (free) return { ...setPane(seen, free.id, { tab, view: 'session' }), focused: free.id }
    const wider = splitPane(seen, 'row')
    if (wider !== seen) return setPane(wider, wider.focused, { tab, view: 'session' })
  }
  return setPane({ ...seen, focused: here.id }, here.id, { tab, view: 'session' })
}

/** Shows the conversation of a session, in the pane that already has it if there is one. */
export function showChat(layout: Layout, tab: string): Layout {
  const open = panesOf(layout.root).filter(pane => pane.tab === tab && showsTab(pane))
  const at = open.find(pane => pane.view === 'chat') ?? open[0]
  const next = at ? focusPane(layout, at.id) : showTab(layout, tab)
  return setPane(next, next.focused, { view: 'chat' })
}

export const settle = (layout: Layout, tab: string): Layout => layout.seen === tab ? layout : showTab(layout, tab)
export const resizeSplit = (layout: Layout, id: number, ratio: number): Layout =>
  ({ ...layout, root: change(layout.root, id, node => 'a' in node ? { ...node, ratio: Math.max(.15, Math.min(.85, ratio)) } : node) })

/** Flat positions in percent. Panes stay siblings, so splitting never restarts a terminal that is already shown. */
export function places(node: LayoutNode, area: Place = { x: 0, y: 0, width: 100, height: 100 }): { panes: { pane: Pane; place: Place }[]; bars: { split: Split; area: Place }[] } {
  if (!('a' in node)) return { panes: [{ pane: node, place: area }], bars: [] }
  const row = node.direction === 'row', size = (row ? area.width : area.height) * node.ratio
  const a = places(node.a, row ? { ...area, width: size } : { ...area, height: size })
  const b = places(node.b, row ? { ...area, x: area.x + size, width: area.width - size } : { ...area, y: area.y + size, height: area.height - size })
  return { panes: [...a.panes, ...b.panes], bars: [{ split: node, area }, ...a.bars, ...b.bars] }
}

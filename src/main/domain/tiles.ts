import type { Direction, Place } from './layout'

export interface Fork<T> { id: number; direction: Direction; ratio: number; a: Tree<T>; b: Tree<T> }
export type Tree<T> = T | Fork<T>
export type Edge = 'left' | 'right' | 'top' | 'bottom'
export type Zone = Edge | 'center'
export interface Drop { id: number; zone: Zone; box: Place }

export function dropAt(id: number, box: Place, x: number, y: number, edgeOnly = false): Drop | undefined {
  const u = (x - box.x) / box.width, v = (y - box.y) / box.height
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return
  const sides = [u, 1 - u, v, 1 - v]
  const distance = Math.min(...sides)
  const zone: Zone = distance < .25 ? (['left', 'right', 'top', 'bottom'] as const)[sides.indexOf(distance)] : 'center'
  if (edgeOnly && zone === 'center') return
  const preview = { ...box }
  if (zone === 'left' || zone === 'right') preview.width /= 2
  if (zone === 'top' || zone === 'bottom') preview.height /= 2
  if (zone === 'right') preview.x += preview.width
  if (zone === 'bottom') preview.y += preview.height
  return { id, zone, box: preview }
}

/** Keep each leaf and its id alive. A center drop exchanges leaves, an edge
 * drop reuses the source's parent divider beside the destination. */
export function moveTile<T extends { id: number }>(tree: Tree<T>, source: number, target: number, zone: Zone): Tree<T> {
  if (source === target || !('a' in tree)) return tree
  const find = (node: Tree<T>, id: number): T | undefined =>
    'a' in node ? find(node.a, id) ?? find(node.b, id) : node.id === id ? node : undefined
  const from = find(tree, source), to = find(tree, target)
  if (!from || !to) return tree
  const replace = (node: Tree<T>, leaf: (tile: T) => Tree<T>): Tree<T> =>
    'a' in node ? { ...node, a: replace(node.a, leaf), b: replace(node.b, leaf) } : leaf(node)
  if (zone === 'center') return replace(tree, node => node === from ? to : node === to ? from : node)
  let id = 0
  const detach = (node: Tree<T>): Tree<T> => {
    if (!('a' in node)) return node
    if (node.a === from || node.b === from) {
      id = node.id
      return node.a === from ? node.b : node.a
    }
    return { ...node, a: detach(node.a), b: detach(node.b) }
  }
  const rest = detach(tree)
  const first = zone === 'top' || zone === 'left'
  return replace(rest, node => node !== to ? node : {
    id, direction: zone === 'top' || zone === 'bottom' ? 'column' : 'row',
    ratio: .5, a: first ? from : to, b: first ? to : from
  })
}

export function resizeTile<T extends { id: number }>(node: Tree<T>, id: number, ratio: number): Tree<T> {
  if (!('a' in node)) return node
  if (node.id === id) return { ...node, ratio }
  return { ...node, a: resizeTile(node.a, id, ratio), b: resizeTile(node.b, id, ratio) }
}

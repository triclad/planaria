import { expect, it } from 'vitest'
import { defaultDesktop, desktopPlaces, type DesktopLayout, type Panel } from '../src/main/domain/desktop-layout'
import { panesOf, splitPane, startLayout, type Pane } from '../src/main/domain/layout'
import { dropAt, moveTile, resizeTile } from '../src/main/domain/tiles'
import { dialogBounds } from '../src/renderer/src/ui/dialog-bounds'

const all = { collapsed: false, inspector: true, terminal: true }
const box = { x: 200, y: 40, width: 480, height: 420 }
it('gives a precise preview for each edge, a swap in the middle and no external target', () => {
  expect(dropAt(2, box, 250, 200)).toEqual({ id: 2, zone: 'left', box: { ...box, width: 240 } })
  expect(dropAt(2, box, 660, 200)?.box).toEqual({ ...box, x: 440, width: 240 })
  expect(dropAt(2, box, 400, 50)?.zone).toBe('top')
  expect(dropAt(2, box, 400, 440)?.box).toEqual({ ...box, y: 250, height: 210 })
  expect(dropAt(2, box, 400, 200)?.zone).toBe('center')
  expect(dropAt(2, box, 100, 200)).toBeUndefined()
})
it('keeps the same leaf identities when moving a pane across nested splits', () => {
  const { root } = splitPane(splitPane(startLayout('a'), 'row'), 'column')
  const [a, b, c] = panesOf(root)
  const moved = moveTile<Pane>(root, c.id, a.id, 'left')
  expect(panesOf(moved)).toEqual([c, a, b])
  expect(panesOf(moved)[0]).toBe(c)
  expect(panesOf(moveTile<Pane>(moved, c.id, b.id, 'center'))).toEqual([b, a, c])
  expect(moveTile<Pane>(root, 50, a.id, 'left')).toBe(root)
})
it('keeps hidden areas in the tree and covers the desktop after repeated swaps, resizes and collapses', () => {
  let tree: DesktopLayout = defaultDesktop
  for (const zone of ['top','left','bottom','right','center'] as const) {
    for (let from = 1; from <= 4; from++) {
      tree = moveTile<Panel>(tree, from, from % 4 + 1, zone)
      tree = resizeTile<Panel>(tree, 6, .85)
      for (const visible of [all, { ...all, collapsed: true }, { ...all, terminal: false, inspector: false }]) {
        const { areas } = desktopPlaces(tree, 840, 514, visible)
        expect(!!areas.terminal).toBe(visible.terminal)
        expect(!!areas.inspector).toBe(visible.inspector)
        expect(areas.main).toBeDefined()
        expect(Object.values(areas).reduce((sum, box) => sum + box.width * box.height, 0)).toBe(840 * 514)
        if (visible.collapsed) expect(areas.sidebar?.width).toBe(52)
      }
    }
  }
})
it('clamps movable windows and keeps the opposite corner anchored during a resize', () => {
  expect(dialogBounds(box, 'move', -300, 600, 840, 580)).toEqual({ ...box, x: 8, y: 152 })
  expect(dialogBounds(box, 'nw', 20, 30, 840, 580)).toEqual({ x: 220, y: 70, width: 460, height: 390 })
  expect(dialogBounds(box, 'se', 500, 500, 840, 580)).toEqual({ ...box, width: 632, height: 532 })
})

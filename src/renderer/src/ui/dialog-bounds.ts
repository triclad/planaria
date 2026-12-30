import type { Place } from '../../../main/domain/layout'
import { drag } from './drag'

export const edges = ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'] as const
type Edge = typeof edges[number] | 'move'
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

export function dialogBounds(box: Place, edge: Edge, dx: number, dy: number, w: number, h: number): Place {
  const width = Math.min(box.width, w - 16), height = Math.min(box.height, h - 16)
  const left = clamp(box.x, 8, w - width - 8), top = clamp(box.y, 8, h - height - 8)
  if (edge === 'move') return { x: clamp(left + dx, 8, w - width - 8), y: clamp(top + dy, 8, h - height - 8), width, height }
  const right = left + width, bottom = top + height
  const minW = Math.min(440, width), minH = Math.min(250, height)
  const x = edge.includes('w') ? clamp(left + dx, 8, right - minW) : left
  const y = edge.includes('n') ? clamp(top + dy, 8, bottom - minH) : top
  return { x, y, width: (edge.includes('e') ? clamp(right + dx, left + minW, w - 8) : right) - x,
    height: (edge.includes('s') ? clamp(bottom + dy, top + minH, h - 8) : bottom) - y }
}

export function frameDialog(dialog: HTMLDialogElement) {
  const apply = (box: Place) => {
    dialog.dataset.positioned = 'true'
    for (const name of ['x', 'y', 'width', 'height'] as const) dialog.style.setProperty('--frame-' + name, box[name] + 'px')
  }
  const custom = () => dialog.open && dialog.dataset.maximized !== 'true'
  const part = (e: MouseEvent) => {
    const el = e.target
    if (!custom() || !(el instanceof Element) || el.closest('dialog') !== dialog ||
      el.closest('button, input, select, label, textarea, a, summary, [role=button], [contenteditable]')) return
    if (el.matches('[data-edge]')) return el.getAttribute('data-edge') as Edge
    if (el.closest('header, .command-help, .session-close h2')?.parentElement === dialog) return 'move'
  }
  const down = (e: PointerEvent) => {
    const edge = part(e)
    if (!edge) return
    const original = dialog.getBoundingClientRect(), positioned = dialog.dataset.positioned
    drag(e, p => {
      if (!custom()) return
      apply(dialogBounds(original, edge, p.clientX - e.clientX, p.clientY - e.clientY, innerWidth, innerHeight))
    }, commit => {
      if (commit) return
      if (positioned) apply(original)
      else delete dialog.dataset.positioned
    })
  }
  const reset = (e: MouseEvent) => { if (part(e)) delete dialog.dataset.positioned }
  const fit = () => {
    if (custom() && dialog.dataset.positioned) apply(dialogBounds(dialog.getBoundingClientRect(), 'move', 0, 0, innerWidth, innerHeight))
  }
  dialog.addEventListener('pointerdown', down)
  dialog.addEventListener('dblclick', reset)
  window.addEventListener('resize', fit)
  return () => {
    dialog.removeEventListener('pointerdown', down)
    dialog.removeEventListener('dblclick', reset)
    window.removeEventListener('resize', fit)
  }
}

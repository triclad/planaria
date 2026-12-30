import type { PointerEvent as ReactPointerEvent } from 'react'

/** Capture only our own pointer. Escape cancels without dismissing a surrounding dialog. */
export function drag(event: ReactPointerEvent | PointerEvent, move: (e: PointerEvent) => void,
  end: (commit: boolean) => void) {
  const el = event.currentTarget as HTMLElement
  if (!event.isPrimary || event.button !== 0) return
  event.preventDefault()
  const id = event.pointerId
  el.setPointerCapture(id)
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const finish = (commit: boolean) => {
    controller.abort()
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id)
    end(commit)
  }
  el.addEventListener('pointermove', e => { if (e.pointerId === id) move(e) }, options)
  el.addEventListener('pointerup', e => { if (e.pointerId === id) finish(true) }, options)
  el.addEventListener('lostpointercapture', e => { if (e.pointerId === id) finish(false) }, options)
  window.addEventListener('blur', () => finish(false), options)
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false) }
  }, { ...options, capture: true })
}

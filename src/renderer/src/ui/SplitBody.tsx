import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { dropAt, type Drop, type Edge, type Zone } from '../../../main/domain/tiles'
import { windowMessages } from '../../../main/domain/locales/windows'
import { Icon } from '../Icon'
import { useText } from '../i18n'
import { Separator } from './Dock'
import { drag } from './drag'

interface Split { side: Edge; ratio: number }
const opposite: Record<Edge, Edge> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }
const horizontal = (edge: Edge) => edge === 'left' || edge === 'right'
const first = (edge: Edge) => edge === 'left' || edge === 'top'
const bound = (ratio: number) => Math.max(.2, Math.min(.8, ratio))

/** Leave the page's responsive CSS in charge until the user moves its divider.
 * Only the grid tracks change, so forms, sessions and selection stay mounted. */
export function SplitBody({ className, children }: { className: string; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const [split, setSplit] = useState<Split>(), [hint, setHint] = useState<Drop>()
  const [size, measure] = useState({ width: 0, height: 0, offset: 0, row: true })
  const t = useText(windowMessages)
  const single = className.includes('single')
  useLayoutEffect(() => {
    const el = host.current!
    const a = el.children[0], b = el.children[1]
    if (single || !a || !b) return
    const update = () => {
      const rect = el.getBoundingClientRect(), left = a.getBoundingClientRect(), right = b.getBoundingClientRect()
      const row = Math.abs(left.x - right.x) > Math.abs(left.y - right.y)
      const offset = row ? (Math.min(left.right, right.right) + Math.max(left.left, right.left)) / 2 - rect.left
        : (Math.min(left.bottom, right.bottom) + Math.max(left.top, right.top)) / 2 - rect.top
      measure({ width: rect.width, height: rect.height, row, offset: left.width && right.width ? offset : 0 })
    }
    const observer = new ResizeObserver(update)
    for (const target of [el, a, b]) observer.observe(target)
    return () => observer.disconnect()
  }, [single, children])
  const { width, height, row, offset } = size
  const length = row ? width : height
  const active = !single && offset > 0 && length > 0
  const move = (zone: Zone) => {
    const side = split?.side ?? (row ? 'left' : 'top')
    const ratio = split?.ratio ?? offset / length
    setSplit(zone === 'center' ? { side: opposite[side], ratio: bound(1 - ratio) } :
      { side: zone, ratio: first(zone) ? .34 : .66 })
  }
  const tracks = split && 'minmax(0,' + split.ratio + 'fr) minmax(0,' + (1 - split.ratio) + 'fr)'
  const one = 'minmax(0,1fr)'
  const label = t('Drag to dock or swap. Use arrow keys to move. Double-click to reset.')
  return <div ref={host} className={className + ' split-body'} data-side={single ? undefined : split?.side}
    style={!single && split ? { display: 'grid', gridTemplateColumns: horizontal(split.side) ? tracks : one,
      gridTemplateRows: horizontal(split.side) ? one : tracks } : undefined}>
    {children}
    {active && <>
      <Separator bar={{ id: 1, row, terminal: false, area: { x: 0, y: 0, width, height }, offset, min: .2 * length, max: .8 * length }}
        update={ratio => setSplit({ side: split?.side ?? (row ? 'left' : 'top'), ratio })}/>
      <span role="button" tabIndex={0} title={label} aria-label={label} className="layout-grip split-grip"
        style={row ? { left: offset, top: '50%' } : { top: offset, left: '50%' }}
        onDoubleClick={() => setSplit(undefined)}
        onKeyDown={e => {
          const keys: Record<string, Zone> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom', Enter: 'center', ' ': 'center' }
          if (e.key === 'Home') { e.preventDefault(); setSplit(undefined) }
          else if (Object.hasOwn(keys, e.key)) { e.preventDefault(); move(keys[e.key]) }
        }}
        onPointerDown={e => {
          const box = host.current!.getBoundingClientRect()
          let target: Drop | undefined
          drag(e, p => {
            target = dropAt(1, { x: 0, y: 0, width, height }, p.clientX - box.x, p.clientY - box.y)
            setHint(target)
          }, commit => { if (commit && target) move(target.zone); setHint(undefined) })
        }}><Icon name="grip" size={13}/></span>
      {hint && <div className="layout-drop" style={{ position: 'absolute', left: hint.box.x, top: hint.box.y,
        width: hint.box.width, height: hint.box.height }}>{t(hint.zone === 'center' ? 'Swap panels' : 'Dock here')}</div>}
    </>}
  </div>
}

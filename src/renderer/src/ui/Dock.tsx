import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { defaultDesktop, desktopPlaces, panels, type DesktopLayout, type Divider, type Region } from '../../../main/domain/desktop-layout'
import { dropAt, moveTile, resizeTile, type Drop, type Zone } from '../../../main/domain/tiles'
import { windowMessages } from '../../../main/domain/locales/windows'
import { Icon } from '../Icon'
import { useText } from '../i18n'
import { drag } from './drag'
import './dock.css'

type Move = (source: number, target: number, zone: Zone) => void
const MoveContext = createContext<{ move: Move; reset(): void } | undefined>(undefined)

export function Grip({ id, move, reset }: { id: number; move: Move; reset(): void }) {
  const t = useText(windowMessages)
  const [hint, setHint] = useState<Drop>()
  const label = t('Drag to dock or swap. Use arrow keys to move. Double-click to reset.')
  return <>
    <span role="button" className="layout-grip" data-grip={id} tabIndex={0} title={label} aria-label={label}
      onDoubleClick={reset}
      onKeyDown={e => {
        if (e.key === 'Home') { e.preventDefault(); reset(); return }
        const arrows: Record<string, Zone> = { ArrowUp: 'top', ArrowDown: 'bottom', ArrowLeft: 'left', ArrowRight: 'right' }
        const side = arrows[e.key]
        if (!side) return
        e.preventDefault()
        const targets = tiles(e.currentTarget).filter(tile => tile.id !== id)
        const target = targets.sort((a, b) => side === 'left' ? a.box.left - b.box.left : side === 'right' ? b.box.right - a.box.right :
          side === 'top' ? a.box.top - b.box.top : b.box.bottom - a.box.bottom)[0]
        if (target) move(id, target.id, side)
      }}
      onPointerDown={e => {
        const targets = tiles(e.currentTarget).filter(tile => tile.id !== id)
        let next: Drop | undefined
        drag(e, pointer => {
          next = undefined
          for (const tile of targets) {
            next = dropAt(tile.id, tile.box, pointer.clientX, pointer.clientY)
            if (next) break
          }
          setHint(next)
        }, commit => {
          setHint(undefined)
          if (commit && next) move(id, next.id, next.zone)
        })
      }}><Icon name="grip" size={14}/></span>
    {hint && createPortal(<div className="layout-drop" data-zone={hint.zone}
      style={{ left: hint.box.x, top: hint.box.y, width: hint.box.width, height: hint.box.height }}>
      {t(hint.zone === 'center' ? 'Swap panels' : 'Dock here')}
    </div>, document.body)}
  </>
}

function tiles(grip: HTMLElement) {
  const box = grip.closest('[data-tile]')!.parentElement!
  return Array.from(box.querySelectorAll<HTMLElement>(':scope > [data-tile]'), el =>
    ({ id: Number(el.dataset.tile), box: el.getBoundingClientRect() })).filter(row => row.box.width && row.box.height)
}

export function PanelGrip({ name }: { name: Region }) {
  const controls = useContext(MoveContext)
  return controls && <Grip id={panels[name].id} {...controls}/>
}

export function Separator({ bar, update }: { bar: Divider; update(ratio: number): void }) {
  const t = useText(windowMessages)
  const { row, area, offset, min, max } = bar
  const length = row ? area.width : area.height
  const change = (px: number) => update(Math.max(min, Math.min(max, px)) / length)
  return <div role="separator" className={bar.terminal ? 'layout-line terminal-split' : 'layout-line'}
    tabIndex={0} aria-label={t('Resize panels')} aria-orientation={row ? 'vertical' : 'horizontal'}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={offset}
    style={row ? { left: area.x + offset, top: area.y, height: area.height } : { top: area.y + offset, left: area.x, width: area.width }}
    onDoubleClick={() => change(length / 2)}
    onKeyDown={e => {
      const step = (row ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']).indexOf(e.key)
      if (step < 0) return
      e.preventDefault()
      change(offset + (step ? 20 : -20))
    }}
    onPointerDown={e => {
      const start = row ? e.clientX : e.clientY
      drag(e, p => change(offset + (row ? p.clientX : p.clientY) - start), ok => { if (!ok) change(offset) })
    }}/>
}

/** Flat keyed siblings preserve focus, drafts and live terminals while the split tree changes. */
export function Desktop({ collapsed, expanded, sidebar, main, inspector, terminal }: {
  collapsed: boolean; expanded: boolean; sidebar: ReactNode; main: ReactNode; inspector: ReactNode; terminal: ReactNode
}) {
  const [tree, setTree] = useState<DesktopLayout>(defaultDesktop)
  const stage = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight - 26 })
  useLayoutEffect(() => {
    const host = stage.current!
    const observer = new ResizeObserver(() => setSize({ width: host.clientWidth, height: host.clientHeight }))
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  const { areas, bars } = desktopPlaces(tree, size.width, size.height, { collapsed, inspector: !!inspector, terminal: !!terminal })
  const views = { sidebar, main, inspector, terminal }
  return <MoveContext.Provider value={expanded ? undefined : {
    move: (from, to, zone) => setTree(current => moveTile(current, from, to, zone)),
    reset: () => setTree(defaultDesktop)
  }}>
    <div className="layout-stage" data-expanded={expanded} ref={stage}>
      {(Object.keys(views) as Region[]).map(name => {
        const box = areas[name]
        return box && <div key={name} className="layout-region" data-region={name}
          data-tile={collapsed && name === 'sidebar' ? undefined : panels[name].id}
          data-origin={box.y === 0 && box.x === (collapsed && name !== 'sidebar' ? 52 : 0)}
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
          {views[name]}
        </div>
      })}
      {!expanded && bars.map(bar => <Separator key={bar.id} bar={bar} update={ratio => setTree(current => resizeTile(current, bar.id, ratio))}/>)}
    </div>
  </MoveContext.Provider>
}

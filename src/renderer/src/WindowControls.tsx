import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import { accountConnected, accountVerified, services, type ServiceView } from '../../main/domain/infrastructure'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { windowMessages } from '../../main/domain/locales/windows'
import { useText } from './i18n'
import { Icon } from './Icon'
import { Button, useDialog } from './ui'
import './window-controls.css'

interface Controls {
  children: ReactNode
  maximized: boolean
  minimize(): void
  resize(): void
}

/** Close keeps each surface's own save, cancel and busy rules. */
export function WindowControls({ children, maximized, minimize, resize }: Controls) {
  const t = useText(windowMessages)
  const size = t(maximized ? 'Restore size' : 'Maximize')
  const hide = t('Minimize')
  const mac = typeof window !== 'undefined' && window.planaria?.mac
  return <span className="window-controls" role="group" aria-label={t('Window controls')}>
    {mac && children}
    <Button variant="icon" data-window="minimize" title={hide} aria-label={hide}
      onClick={minimize}><Icon name="minimize" size={15}/></Button>
    <Button variant="icon" data-window={maximized ? 'restore' : 'maximize'} title={size} aria-label={size} onClick={resize}><Icon name={maximized ? 'restore' : 'maximize'} size={15}/></Button>
    {!mac && children}
  </span>
}

export function minimizeDialogs() {
  for (const dialog of document.querySelectorAll('dialog[open]'))
    dialog.dispatchEvent(new Event('planaria-minimize'))
}

const minimized = new Map<string, () => void>()

/** A second invocation brings back the existing form with its draft instead of replacing it. */
export function restoreWindow(name: string) {
  const restore = minimized.get(name)
  if (!restore) return false
  restore()
  return true
}

export function useWindowState<T>(name: string, initial: T): [T, (value: SetStateAction<T>) => void]
export function useWindowState<T>(name: string): [T | undefined, (value: SetStateAction<T | undefined>) => void]
export function useWindowState<T>(name: string, initial?: T) {
  const [value, change] = useState<T | undefined>(initial)
  const set = useCallback((next: SetStateAction<T | undefined>) => {
    if (next && typeof next !== 'function' && restoreWindow(name)) return
    change(next)
  }, [name])
  return [value, set] as const
}

/** A minimized dialog stays mounted. Native close() removes modality so the workspace
 * is usable. Nested windows are parked together, with one restore button per window. */
export function DialogControls({ name, closeLabel, closeAction, embedded, service, full }: {
  service?: ServiceView
  /** The dialog opens with data-maximized="true" and fills the window. */
  full?: boolean
  name: string; closeLabel: string; closeAction?: string
  embedded?: (action: 'hide' | 'show' | 'compact' | 'maximize') => void
}) {
  const t = useText(windowMessages)
  const { onDismiss, dismissDisabled, label: dialogLabel } = useDialog()
  const anchor = useRef<HTMLSpanElement>(null)
  const [parked, park] = useState(false)
  const [maximized, maximize] = useState(!!embedded || !!full)
  const web = useRef(embedded)
  web.current = embedded
  useLayoutEffect(() => {
    const dialog = anchor.current!.closest('dialog')!
    const restore = () => {
      if (!dialog.isConnected || dialog.open) return
      delete dialog.dataset.minimized
      minimized.delete(name)
      park(false)
      dialog.showModal()
      web.current?.('show')
    }
    const hide = () => {
      if (!dialog.open) return
      web.current?.('hide')
      dialog.dataset.minimized = 'true'
      dialog.close()
      minimized.set(name, restore)
      park(true)
    }
    dialog.addEventListener('planaria-minimize', hide)
    return () => {
      dialog.removeEventListener('planaria-minimize', hide)
      if (minimized.get(name) === restore) minimized.delete(name)
    }
  }, [name])
  const resize = () => {
    const dialog = anchor.current!.closest('dialog')!
    dialog.dataset.maximized = String(!maximized)
    maximize(!maximized)
    embedded?.(maximized ? 'compact' : 'maximize')
  }
  const on = useText(onboardingMessages)
  const shelf = parked && document.getElementById('window-shelf')
  const verified = accountConnected(service, Date.now())
  const status = service?.signing ? 'Waiting for you' : service?.checking ? 'Checking…' :
    verified ? accountVerified(service, Date.now()) ? 'Verified' : 'Connected' : service?.trouble === 'signed-out' || service?.state === 'signed-out' ? 'Sign-in needed' : 'Needs attention'
  const title = service ? services[service.id].name + ' · ' + on(status) : dialogLabel ?? ''
  const label = t('Restore {name}', { name: title })
  return <span className="dialog-controls" ref={anchor}>
    <WindowControls minimize={minimizeDialogs} resize={resize} maximized={maximized}>
      <Button variant="icon" data-window="close" data-action={closeAction} aria-label={closeLabel}
        disabled={dismissDisabled} onClick={onDismiss}><Icon name="close"/></Button>
    </WindowControls>
    {shelf && createPortal(<Button data-restore-window={name} title={label} aria-label={label}
      onClick={() => restoreWindow(name)}>
      <Icon name={verified ? 'check' : embedded ? 'globe' : 'panel'} size={14}/>
      <span data-verified={verified} role="status">{title}</span><Icon name="up" size={13}/>
    </Button>, shelf)}
  </span>
}

export function WindowShelf() {
  const t = useText(windowMessages)
  return <section id="window-shelf" aria-label={t('Minimized windows')}/>
}

import { edges, frameDialog } from './dialog-bounds'
import { createContext, useContext, useImperativeHandle, useLayoutEffect, useRef, type ComponentPropsWithRef } from 'react'

type Dismissal = { onDismiss(): void; dismissDisabled?: boolean }
const DialogContext = createContext<(Dismissal & { label?: string }) | undefined>(undefined)
export function useDialog() {
  const value = useContext(DialogContext)
  if (!value) throw new Error('Dialog controls must be inside a Dialog')
  return value
}

/** A mounted dialog stays mounted when minimized. Only its owner decides when to
 * unmount, so Escape and requestClose cannot bypass pending work or unsaved edits. */
export function Dialog({ ref, onDismiss, dismissDisabled, children, onKeyDown, ...props }: Dismissal &
  Omit<ComponentPropsWithRef<'dialog'>, 'open' | 'onCancel' | 'onClose'>) {
  const node = useRef<HTMLDialogElement>(null)
  useImperativeHandle(ref, () => node.current!, [])
  useLayoutEffect(() => {
    const dialog = node.current!
    dialog.showModal()
    const cleanup = dialog.classList.contains('embedded-page') ? undefined : frameDialog(dialog)
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus()
    // Close before React detaches the node so Chromium returns focus to the opener.
    return () => { cleanup?.(); dialog.close() }
  }, [])
  return <dialog ref={node} {...props} onKeyDown={event => {
    onKeyDown?.(event)
    // A second native Escape may force a non-cancelable close in Chromium.
    // Handle it while the key is still cancelable, on the innermost dialog only.
    if (event.defaultPrevented || event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat && !dismissDisabled) onDismiss()
  }} onCancel={event => {
    event.preventDefault()
    event.stopPropagation()
    if (!dismissDisabled) onDismiss()
  }}>
    <DialogContext.Provider value={{ onDismiss, dismissDisabled, label: props['aria-label'] }}>{children}</DialogContext.Provider>
    {props.className !== 'embedded-page' && edges.map(edge => <span key={edge} aria-hidden="true" data-edge={edge}/>)}
  </dialog>
}

import type { ComponentPropsWithRef, KeyboardEvent, ReactNode } from 'react'

type ButtonProps = ComponentPropsWithRef<'button'> & {
  size?: 'compact' | 'regular' | 'large'
  variant?: 'primary' | 'ghost' | 'icon' | 'danger'
}

/** Ordinary actions must never implicitly submit a surrounding form. */
export function Button({ variant, size, type = 'button', className, ...props }: ButtonProps) {
  const classes = variant && className ? variant + ' ' + className : variant ?? className
  const icon = variant === 'icon'
  return <button type={type} className={classes} data-size={size} {...props}
    aria-label={props['aria-label'] ?? (icon ? props.title : undefined)}
    title={props.title ?? (icon ? props['aria-label'] : undefined)}/>
}

/** Equal actions share their longest label and the same focus geometry.
 * The isolated confirmation page uses the same markup without React. */
export function ButtonPair({ children }: { children: ReactNode }) {
  return <div className="button-pair">{children}</div>
}

/** Keep the native picker and its type-ahead and keyboard behavior. */
export function Choice<T extends string>({ options, value, onValue, ...props }: {
  options: Record<T, string>
  value: T
  onValue(value: T): void
} & Omit<ComponentPropsWithRef<'select'>, 'value' | 'onChange' | 'children' | 'multiple'>) {
  return <select {...props} value={value} onChange={e => {
    const key = e.currentTarget.value
    if (Object.hasOwn(options, key)) onValue(key as T)
  }}>
    {(Object.keys(options) as T[]).map(key => <option key={key} value={key}>{options[key]}</option>)}
  </select>
}

/** Single-select groups have one Tab stop. Moving the selection never submits a form. */
export function SegmentedControl({ label, children }: { label: string; children: ReactNode }) {
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
    const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
    const at = options.findIndex(el => el === event.target)
    if (at < 0) return
    const n = options.length
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? n - 1 :
      event.key === 'ArrowLeft' ? (at + n - 1) % n : event.key === 'ArrowRight' ? (at + 1) % n : undefined
    if (next === undefined) return
    event.preventDefault()
    options[next].focus()
    if (next !== at) options[next].click()
  }
  return <div className="segmented" role="group" aria-label={label} onKeyDown={move}>{children}</div>
}

export function Segment({ selected, ...props }: ButtonProps & { selected: boolean }) {
  return <Button {...props} aria-pressed={selected} tabIndex={selected ? 0 : -1}/>
}

/** Enter commits an IME candidate first. A held key must not repeat an action. */
type EnterKey = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'keyCode' | 'repeat' | 'preventDefault'> &
  { nativeEvent: { isComposing: boolean } }
export function onEnter(event: EnterKey, run: () => void) {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
  event.preventDefault()
  if (!event.repeat) run()
}

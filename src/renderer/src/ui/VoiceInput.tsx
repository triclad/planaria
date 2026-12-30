import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { appMessages } from '../../../main/domain/locales/app'
import { Icon } from '../Icon'
import { useText } from '../i18n'
import { Button } from './controls'
import { decodeVoice, insertVoice, recordVoice, voiceField } from './dictation'
import './voice.css'

export function VoiceFields({ onError }: { onError(message: string): void }) {
  const t = useText(appMessages)
  const [status, setStatus] = useState<{ available: boolean; model?: string }>()
  const error = () => onError(t('Choose a whisper.cpp GGML model (.bin).'))
  useEffect(() => { void window.planaria.voice.status().then(setStatus, error) }, [])
  const select = (reset: boolean) => {
    onError('')
    void (reset ? window.planaria.voice.reset() : window.planaria.voice.choose()).then(setStatus, error)
  }
  return <div className="voice-fields">
    <div className="preference-row">
      <Icon name="microphone" size={18}/><span>{t('Voice input')}</span>
      <div className="media-actions">
        {status?.model ? <Button size="compact" data-action="voice-reset" onClick={() => select(true)}>{t('Use system dictation')}</Button>
          : <span>{t('System dictation')}</span>}
        {status?.available && <Button size="compact" data-action="voice-model" onClick={() => select(false)}>{t('Local model…')}</Button>}
      </div>
    </div>
    <p>{status?.model ? status.model + ' · ' + t('Processed on this device. Tap again to finish, up to 60 seconds.')
      : status?.available ? t('Select a microphone in a text field. Choose a local model for offline input.')
        : t('Focus a text field and select its microphone. Install whisper-cli for offline input.')}</p>
  </div>
}

/** A single microphone follows focus, including dynamically mounted forms and
 * modal dialogs. Never wrap individual inputs or change their tab order. */
export function VoiceInput() {
  const [target, setTarget] = useState<{ field: HTMLElement; key: number }>()
  useLayoutEffect(() => {
    let key = 0
    const sync = () => {
      const field = document.activeElement
      setTarget(last => voiceField(field) ? (last?.field === field ? last : { field, key: ++key }) : undefined)
    }
    const clear = () => setTarget(undefined)
    sync()
    document.addEventListener('focusin', sync)
    document.addEventListener('focusout', clear)
    window.addEventListener('focus', sync)
    window.addEventListener('blur', clear)
    return () => {
      document.removeEventListener('focusin', sync)
      document.removeEventListener('focusout', clear)
      window.removeEventListener('focus', sync)
      window.removeEventListener('blur', clear)
    }
  }, [])
  return target && createPortal(<Microphone key={target.key} field={target.field}/>,
    target.field.closest('dialog') ?? document.body)
}

function Microphone({ field }: { field: HTMLElement }) {
  const t = useText(appMessages)
  const host = useRef<HTMLDivElement>(null)
  const task = useRef<AbortController | null>(null)
  const finish = useRef<(() => void) | null>(null)
  const [phase, setPhase] = useState<'ready' | 'starting' | 'recording' | 'converting'>('ready')
  const [note, setNote] = useState('')
  const shortcut = window.planaria.mac ? '⌘⇧M' : 'Ctrl+Shift+M'
  const hint = t(window.planaria.mac ? 'If dictation does not start, use the Dictation shortcut in System Settings → Keyboard.'
    : window.planaria.windows ? 'Press Win + H to start voice typing.' : 'Use your system voice input method or choose a local model in Settings.')
  const title = t(phase === 'recording' ? 'Stop and insert' : phase !== 'ready' ? 'Cancel' : 'Voice input')
  const cancel = () => {
    task.current?.abort()
    task.current = finish.current = null
    setPhase('ready')
    setNote('')
  }
  useLayoutEffect(() => {
    const node = host.current!
    const position = () => {
      const box = field.getBoundingClientRect()
      const compact = box.width < 106 || box.height < 25
      field.dataset.voiceField = compact ? 'compact' : 'inside'
      node.dataset.side = box.top < 90 ? 'below' : 'above'
      node.dataset.compact = String(compact)
      node.dataset.multiline = String(field instanceof HTMLTextAreaElement || field.isContentEditable)
      node.dataset.align = box.right < 310 ? 'left' : 'right'
    }
    position()
    node.showPopover()
    const observer = new ResizeObserver(position)
    observer.observe(field)
    document.addEventListener('scroll', position, true)
    const hide = () => setNote('')
    field.addEventListener('input', hide)
    return () => {
      task.current?.abort()
      observer.disconnect()
      document.removeEventListener('scroll', position, true)
      field.removeEventListener('input', hide)
      delete field.dataset.voiceField
    }
  }, [field])
  useEffect(() => {
    if (phase !== 'ready' || !note) return
    const timer = setTimeout(() => setNote(''), 6500)
    return () => clearTimeout(timer)
  }, [phase, note])

  async function activate() {
    if (finish.current) { finish.current(); finish.current = null; return }
    if (task.current) { cancel(); return }
    if (!voiceField(field) || document.activeElement !== field) return
    const controller = task.current = new AbortController()
    const signal = controller.signal
    setNote('')
    setPhase('starting')
    let microphone = false
    try {
      const status = await window.planaria.voice.status()
      signal.throwIfAborted()
      if (!status.model) {
        if (window.planaria.mac) await window.planaria.voice.system()
        if (!signal.aborted) setNote(hint)
        return
      }
      if (!status.available) { setNote(t('whisper-cli is missing. Check Settings.')); return }
      microphone = true
      const data = await recordVoice(signal, stop => {
        finish.current = stop
        setPhase('recording')
        setNote(t('Listening · Tap to finish · Esc to cancel'))
      })
      microphone = false
      finish.current = null
      setPhase('converting')
      setNote(t('Transcribing locally…'))
      const samples = await decodeVoice(data)
      signal.throwIfAborted()
      signal.addEventListener('abort', () => { void window.planaria.voice.cancel().catch(() => {}) }, { once: true })
      const text = await window.planaria.voice.transcribe(samples)
      if (!signal.aborted) setNote(insertVoice(field, text) ? '' : t('No text inserted. Try again.'))
    } catch {
      if (!signal.aborted) setNote(t(microphone ? 'Check microphone access and try again.' : 'No text inserted. Try again.'))
    } finally {
      if (task.current === controller) {
        task.current = finish.current = null
        setPhase('ready')
      }
    }
  }

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.isComposing || e.target !== field) return
      const trigger = e.shiftKey && !e.altKey && (window.planaria.mac ? e.metaKey : e.ctrlKey) && e.code === 'KeyM'
      if (!trigger && !(e.key === 'Escape' && task.current)) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) trigger ? void activate() : cancel()
    }
    const hide = () => { if (document.hidden) cancel() }
    window.addEventListener('keydown', keys, true)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('keydown', keys, true)
      document.removeEventListener('visibilitychange', hide)
    }
  })
  return <div ref={host} className="voice-anchor" popover="manual" data-phase={phase}>
    <Button variant="icon" tabIndex={-1} title={title + ' · ' + shortcut} aria-label={title}
      aria-keyshortcuts={(window.planaria.mac ? 'Meta' : 'Control') + '+Shift+M'}
      onPointerDown={event => event.preventDefault()} onClick={() => void activate()}>
      <Icon name={phase === 'recording' ? 'stop' : phase === 'ready' ? 'microphone' : 'close'} size={15}/>
    </Button>
    {note && <span role="status">{note}</span>}
  </div>
}

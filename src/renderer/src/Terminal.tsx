import { appMessages } from '../../main/domain/locales/app'
import { useText } from './i18n'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XTerm } from '@xterm/xterm'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, ButtonPair, Dialog } from './ui'
import { Icon } from './Icon'
import { terminalDraft } from './ui/dictation'
import { attachTerminal } from './terminal-stream'
import { composeInLine } from './terminal-composition'
import { linkActivation, terminalLinks } from './terminal-links'
import { clipboardKey } from './terminal-keys'
import { terminalColors, terminalFont, terminalLook } from './terminal-theme'

export function Terminal({ sessionId, onError, voice, readOnly = false, autoFocus = true }: { voice?: HTMLElement | null; sessionId: string; onError: (message: string) => void; readOnly?: boolean; autoFocus?: boolean }) {
  // Changing language must not detach a running shell or reset its scrollback.
  const t = useText(appMessages)
  const translator = useRef(t)
  useEffect(() => { translator.current = t }, [t])
  // Of several terminals that open together, only the one in use may take the keyboard.
  const focus = useRef(autoFocus)
  focus.current = autoFocus
  const instance = useRef<XTerm | null>(null)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = document.documentElement
    const palette = () => {
      // Custom properties may still contain light-dark(). Resolve them to
      // computed colors before handing the palette to xterm.
      const probe = document.createElement('span')
      probe.style.cssText = 'position:fixed;color:var(--text);background:var(--surface);border-color:var(--focus);outline-color:var(--active)'
      root.append(probe)
      const css = getComputedStyle(probe)
      const light = root.dataset.theme === 'system' ? matchMedia('(prefers-color-scheme: light)').matches : css.colorScheme === 'light'
      const colors = { ...terminalColors[terminalLook(root.dataset.theme, light)], background: css.backgroundColor,
        foreground: css.color, cursor: css.borderTopColor, cursorAccent: css.backgroundColor, selectionBackground: css.outlineColor }
      probe.remove()
      return colors
    }
    const open = (url: string) => {
      onError('')
      void window.planaria.profiles.openLink(url).catch(e => {
        onError(e instanceof Error ? e.message.replace(/^.*Error: /, '') : translator.current('Check the link and try again.'))
      })
    }
    const term = new XTerm({
      fontSize: 13, fontFamily: terminalFont, lineHeight: 1.2, cursorBlink: true, minimumContrastRatio: 4.5, theme: palette(),
      linkHandler: { activate: linkActivation(open, origin => window.confirm(translator.current('Open {origin} in Planaria?', { origin }))) }
    })
    term.attachCustomKeyEventHandler(event => {
      const action = clipboardKey(event, window.planaria, term.hasSelection())
      if (action === 'copy') {
        event.preventDefault()
        void navigator.clipboard.writeText(term.getSelection()).then(() => term.clearSelection(), () => {})
      }
      // For a paste the browser's own paste event follows, and the terminal reads the text from it.
      return !action
    })
    const links = term.registerLinkProvider(terminalLinks(term, linkActivation(open)))
    const repaint = () => { term.options.theme = palette() }
    const changes = new MutationObserver(repaint)
    changes.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    const system = matchMedia('(prefers-color-scheme: light)')
    system.addEventListener('change', repaint)
    const fit = new FitAddon()
    term.loadAddon(fit)
    const element = host.current!
    instance.current = term
    term.open(element)
    const composition = composeInLine(term, element)
    const api = window.planaria.terminal
    const resize = (): void => {
      if (!element.clientWidth || !element.clientHeight) return
      fit.fit()
      api.resize(sessionId, term.cols, term.rows)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    // Never send automatic responses to historical terminal control sequences back to a live process.
    let live = false
    const input = term.onData((data) => { if (live) api.write(sessionId, data) })
    const detach = attachTerminal(api, sessionId, (text, truncated) => {
      if (truncated) term.writeln(translator.current('[Earlier output omitted]'))
      term.write(text, () => {
        if (instance.current === term) { live = true; element.dataset.ready = 'true' }
      })
    }, (text) => term.write(text), () => term.writeln(translator.current('[Session unavailable]')))
    if (focus.current) term.focus()
    return () => {
      changes.disconnect()
      system.removeEventListener('change', repaint)
      observer.disconnect()
      input.dispose()
      links.dispose()
      composition()
      detach()
      instance.current = null
      delete element.dataset.ready
      term.dispose()
    }
  }, [sessionId, onError])
  useEffect(() => {
    const term = instance.current
    if (term) {
      term.options.disableStdin = readOnly
      term.options.cursorBlink = !readOnly
    }
  }, [sessionId, onError, readOnly])
  const [draft, setDraft] = useState<{ id: string; text: string }>()
  const refocus = useRef(false)
  const close = () => { refocus.current = true; setDraft(undefined) }
  useLayoutEffect(() => {
    if (!draft && refocus.current) {
      refocus.current = false
      instance.current?.focus()
    }
  }, [draft])
  const line = terminalDraft(draft?.text ?? '')
  return <>
    <div className="terminal" ref={host}/>
    {!readOnly && voice && createPortal(<Button variant="icon" className="terminal-voice" title={t('Dictate to terminal')}
      onClick={() => setDraft({ id: sessionId, text: '' })}><Icon name="microphone" size={15}/></Button>, voice)}
    {!readOnly && voice && draft?.id === sessionId && createPortal(
      <Dialog className="setup voice-draft" aria-label={t('Dictate to terminal')} onDismiss={close}>
        <header><strong>{t('Dictate to terminal')}</strong></header>
        <article>
          <input data-initial-focus aria-label={t('Dictate to terminal')} value={draft.text}
            onChange={e => setDraft({ id: sessionId, text: e.currentTarget.value })}/>
          <p>{t('Review this line before inserting it. Press Enter in the terminal to run it.')}</p>
          <ButtonPair>
            <Button onClick={close}>{t('Cancel')}</Button>
            <Button variant="primary" disabled={!line} onClick={() => {
              instance.current?.paste(line)
              close()
            }}>{t('Insert text')}</Button>
          </ButtonPair>
        </article>
      </Dialog>, document.body)}
  </>
}

import { appMessages } from '../../main/domain/locales/app'
import { useText } from './i18n'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XTerm } from '@xterm/xterm'
import { useEffect, useRef } from 'react'
import { attachTerminal } from './terminal-stream'
import { linkActivation, terminalLinks } from './terminal-links'
import { clipboardKey } from './terminal-keys'

export function Terminal({ sessionId, onError, readOnly = false }: { sessionId: string; onError: (message: string) => void; readOnly?: boolean }) {
  // Changing language must not detach a running shell or reset its scrollback.
  const t = useText(appMessages)
  const translator = useRef(t)
  useEffect(() => { translator.current = t }, [t])
  const instance = useRef<XTerm | null>(null)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = document.documentElement
    const palette = () => {
      const css = getComputedStyle(root)
      const color = (key: string) => css.getPropertyValue('--' + key).trim()
      return { background: color('surface'), foreground: color('text'), cursor: color('primary'),
        selectionBackground: color('active'), green: color('success'), red: color('danger'), yellow: color('wait') }
    }
    const open = (url: string) => {
      onError('')
      void window.planaria.profiles.openLink(url).catch(e => {
        onError(e instanceof Error ? e.message.replace(/^.*Error: /, '') : translator.current('Check the link and try again.'))
      })
    }
    const term = new XTerm({
      fontSize: 13, cursorBlink: true, minimumContrastRatio: 4.5, theme: palette(),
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
    term.focus()
    return () => {
      changes.disconnect()
      system.removeEventListener('change', repaint)
      observer.disconnect()
      input.dispose()
      links.dispose()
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
  return <div className="terminal" ref={host} />
}

import { Button } from './ui'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { previewMessages } from '../../main/domain/locales/preview'
import type { SessionInfo } from '../../main/domain/model'
import type { PreviewState } from '../../main/domain/preview'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'
import { Terminal } from './Terminal'
import './preview.css'

export const isPreview = (s: SessionInfo) => !s.endedAt && !s.panel && !!s.program?.endsWith(' · preview')

/** The page is a separate view above this one, so it follows this box and makes way for every dialog and menu. */
function Page({ id }: { id: string }) {
  const t = useText(previewMessages), box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!, api = window.planaria.preview
    let frame = 0, last = ''
    const place = () => {
      frame = 0
      const { x, y, width, height } = el.getBoundingClientRect()
      const behind = !!document.querySelector('dialog[open], [popover]:popover-open')
      const next = behind || !width || !height ? null : { x, y, width, height }
      const text = JSON.stringify(next)
      if (text !== last) { last = text; void api.place(id, next) }
    }
    const soon = () => { frame ||= requestAnimationFrame(place) }
    const size = new ResizeObserver(soon), tree = new MutationObserver(soon)
    size.observe(el)
    tree.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'class', 'style', 'hidden', 'data-maximized', 'data-expanded'] })
    window.addEventListener('resize', soon)
    document.addEventListener('toggle', soon, true)
    document.addEventListener('scroll', soon, true)
    place()
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect(); tree.disconnect()
      window.removeEventListener('resize', soon)
      document.removeEventListener('toggle', soon, true)
      document.removeEventListener('scroll', soon, true)
      void api.place(id, null)
    }
  }, [id])
  return <div className="preview-page" ref={box} data-preview-page={id}><p>{t('The preview is hidden while another window is open.')}</p></div>
}

interface Props { current: SessionInfo; focused: boolean; busy: boolean; stop(): void; goLive?(): void; openChrome(url: string): void; onError(message: string): void }
/** A running local preview: its state, the page itself, and the two ways on. */
export function Preview({ current, focused, busy, stop, goLive, openChrome, onError }: Props) {
  const t = useText(previewMessages), language = useLanguage()
  const [voice, setVoice] = useState<HTMLSpanElement | null>(null)
  const [phone, setPhone] = useState(false), [log, setLog] = useState(false), [page, setPage] = useState<PreviewState | null>(null)
  const { id, preview: address } = current
  useEffect(() => {
    let live = true
    const off = window.planaria.preview.subscribe(next => { if (next.id === id) setPage(next) })
    void window.planaria.preview.get(id).then(next => { if (live && next) setPage(next) })
    return () => { live = false; off() }
  }, [id])
  const act = (action: 'reload' | 'back' | 'home') => void window.planaria.preview.action(id, action)
  const stopping = current.status === 'stopping'
  return <div className="preview" data-preview={address ? 'running' : 'starting'}>
    <header className="preview-status">
      <i data-on={!!address && !stopping}/>
      <div role="status"><b>{t(stopping ? 'Stopping…' : address ? 'Local preview is running' : 'Starting the preview…')}</b>
        <small>{t('Only this computer can see it · started {time}', { time: new Date(current.startedAt).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' }) })}</small></div>
      <Button data-action="stop-preview" disabled={busy || stopping} onClick={stop}><Icon name="stop" size={13}/>{t('Stop')}</Button>
      {goLive && <Button variant="primary" data-action="go-live" disabled={!address || stopping} onClick={goLive}
        title={t('Saves and merges this version, then publishes it. Each step asks you first.')}><Icon name="up"/>{t('Put it online')}</Button>}
    </header>
    <div className="preview-bar">
      <Button variant="icon" title={t('Back')} aria-label={t('Back')} disabled={log || !page?.back} onClick={() => act('back')}><Icon name="arrow" size={15}/></Button>
      <Button variant="icon" data-action="reload-preview" title={t('Reload')} aria-label={t('Reload')} disabled={log || !address} onClick={() => act('reload')}><Icon name="updates" size={15}/></Button>
      <Button className="preview-address" title={t('First page')} disabled={log || !address} onClick={() => act('home')}><bdi>{address ? address.replace(/^http:\/\/|\/$/g, '') + (page?.path ?? '/') : '…'}</bdi></Button>
      <span className="preview-choice" role="group" aria-label={t('Page width')}>
        {[false, true].map(value => <Button key={String(value)} data-width={value ? 'phone' : 'desktop'} aria-pressed={phone === value} disabled={log} onClick={() => setPhone(value)}>{t(value ? 'Phone' : 'Desktop')}</Button>)}</span>
      {log && <span key="terminal-voice" ref={setVoice}/>}
      <Button data-action="preview-log" aria-pressed={log} onClick={() => setLog(!log)}><Icon name={log ? 'globe' : 'terminal'} size={14}/>{t(log ? 'Page' : 'Log')}</Button>
      <Button variant="icon" data-action="open-preview" title={t('Open in the linked Chrome')} aria-label={t('Open in the linked Chrome')} disabled={!address} onClick={() => openChrome(address!)}><Icon name="external" size={15}/></Button>
    </div>
    {!log && page?.trouble && <p className="preview-trouble" role="alert">{t(page.trouble === 'outside' ? 'This link leaves the preview, so it was not opened.' : 'The page did not load. Reload it, or look at the log.')}</p>}
    {log ? <Terminal voice={voice} sessionId={id} autoFocus={focused} onError={onError}/> :
      <div className="preview-stage" data-phone={phone}>{address ? <Page id={id}/> : <p role="status">{t('Starting the preview…')}</p>}</div>}
  </div>
}

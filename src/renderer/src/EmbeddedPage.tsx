import { DialogControls } from './WindowControls'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toCanvas } from 'qrcode'
import type { EmbeddedAction, EmbeddedState } from '../../main/domain/embedded-page'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { useText } from './i18n'
import { Icon } from './Icon'
import './embedded-page.css'

const problems = {
  blocked: 'Page blocked. Stay on the provider’s website.',
  google: 'Google needs a separate device for authorization.',
  offline: 'Could not load the page. Check the connection and try again.',
  download: 'Downloads are disabled on this page.'
}
const purpose = { signup: 'Sign up', login: 'Sign in', help: 'Help', site: 'Web page' }

function Toolbar({ page }: { page: EmbeddedState }) {
  const t = useText(onboardingMessages)
  const dialog = useRef<HTMLDialogElement>(null)
  const [copied, setCopied] = useState(false)
  const action = (name: EmbeddedAction) => void window.planaria.embedded.action(page.key, name)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    void window.planaria.embedded.action(page.key, 'show')
    return () => el.close()
  }, [page.key])
  return <dialog className="embedded-page" ref={dialog} aria-label={t(purpose[page.purpose])}
    onCancel={event => { event.preventDefault(); action('close') }}>
    <header>
      <button className="line" title={t('Back')} aria-label={t('Back')} disabled={!page.back} onClick={() => action('back')}><Icon name="arrow"/></button>
      <button className="line" title={t('Forward')} aria-label={t('Forward')} disabled={!page.forward} onClick={() => action('forward')}><Icon name="arrow"/></button>
      <button className="line" onClick={() => action('reload')}>{t('Reload')}</button>
      <div className="embedded-address">
        <strong dir="ltr">{page.origin}</strong>
        <small role="status" className={page.trouble ? 'warn' : ''}>{
            t(page.trouble ? problems[page.trouble] : page.loading ? 'Loading…' : purpose[page.purpose])}</small>
      </div>
      {page.code && <button onClick={() => void navigator.clipboard.writeText(page.code!).then(() => setCopied(true), () => setCopied(false))}>
        <b>{page.code}</b><Icon name={copied ? 'check' : 'copy'}/>{t(copied ? 'Copied' : 'Copy code')}</button>}
      <DialogControls name="browser" embedded={action}>
        <button className="icon" data-window="close" data-action="embedded-close" title={t('Back to Planaria')}
          aria-label={t('Back to Planaria')} onClick={() => action('close')}><Icon name="close"/></button>
      </DialogControls>
    </header>
  </dialog>
}

/** Only the origin and safe controls come from main. No provider HTML runs in this renderer. */
export function EmbeddedPage() {
  const [page, setPage] = useState<EmbeddedState | null>(null)
  useEffect(() => {
    const api = window.planaria.embedded
    let changed = false
    const off = api.subscribe(next => { changed = true; setPage(next) })
    void api.get().then(next => { if (!changed) setPage(next) })
    return () => { changed = true; off() }
  }, [])
  return page && <Toolbar key={page.key} page={page}/>
}

/** Encode only in memory. An authorization URL must never reach a QR service or the application logs. */
export function DeviceLink({ url }: { url: string }) {
  const t = useText(onboardingMessages)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let live = true
    setCopied(false)
    setReady(false)
    void toCanvas(canvas.current!, url, { margin: 4, scale: 4, errorCorrectionLevel: 'L' })
      .then(() => { if (live) setReady(true) }, () => {})
    return () => { live = false }
  }, [url])
  return <div className="device-link">
    <canvas ref={canvas} hidden={!ready} aria-label={t('Scan on another device')}/>
    <div>
      <small>{t('Generated on this computer. Keep this link and code private.')}</small>
      <button type="button" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))}>
        <Icon name={copied ? 'check' : 'copy'}/>{t(copied ? 'Copied' : 'Copy link')}</button>
      <details><summary>{t('Show address')}</summary><code className="infra-address">{url}</code></details>
    </div>
  </div>
}

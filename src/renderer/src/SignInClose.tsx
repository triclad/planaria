import { Button, Dialog } from './ui'
import { useLayoutEffect, useRef, useState } from 'react'
import { services, type ServiceId } from '../../main/domain/infrastructure'
import { windowMessages } from '../../main/domain/locales/windows'
import { useText } from './i18n'
import { minimizeDialogs } from './WindowControls'

/** The sign-in belongs to the profile. Only an explicit cancellation may stop it.
 * A sign-in that finishes while the prompt is open simply shows its result. */
export function useSignInClose(active: ServiceId | undefined, close: () => void, error: (message: string) => void, busy = false) {
  const t = useText(windowMessages)
  const [asking, ask] = useState<ServiceId>()
  const [cancelled, setCancelled] = useState<ServiceId>()
  const pending = useRef(false)
  useLayoutEffect(() => {
    if (asking && asking !== active) ask(undefined)
  }, [asking, active])
  useLayoutEffect(() => {
    // The CLI can still be exiting after cancellation. Wait until the panel
    // has observed its end before saving the checklist and closing the form.
    if (!cancelled || active === cancelled || busy) return
    setCancelled(undefined)
    if (!active) close()
  }, [cancelled, active, busy, close])
  const cancel = async () => {
    if (pending.current || !asking || active !== asking) return
    pending.current = true
    ask(undefined)
    try {
      await window.planaria.infrastructure.cancel(asking)
      setCancelled(asking)
    } catch (e) { error(String(e)) }
    finally { pending.current = false }
  }
  const request = () => {
    if (pending.current || cancelled) return
    if (active) ask(active)
    else close()
  }
  const title = asking && t('Cancel sign-in to {service}?', { service: services[asking].name })
  const prompt = asking && asking === active && <Dialog className="session-close signin-close" aria-label={title}
    onDismiss={() => ask(undefined)}>
    <h2>{title}</h2>
    <p>{t('Minimize to keep waiting for authorization. Canceling stops the check in Planaria.')}</p>
    <div className="actions">
      <Button data-action="keep-signin" onClick={() => ask(undefined)}>{t('Keep open')}</Button>
      <Button data-action="minimize-signin" onClick={() => { ask(undefined); minimizeDialogs() }}>{t('Minimize')}</Button>
      <Button variant="danger" data-action="cancel-signin-close" onClick={() => void cancel()}>{t('Cancel sign-in and close')}</Button>
    </div>
  </Dialog>
  return { request, prompt }
}

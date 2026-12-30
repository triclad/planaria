import { Button } from './ui'
import { ErrorText } from './ErrorText'
import { appMessages } from '../../main/domain/locales/app'
import { workbenchMessages } from '../../main/domain/locales/workbench'
import type { ResourceId } from '../../main/domain/resources'
import { useText } from './i18n'
import { useEffect, useRef, useState } from 'react'
import type { TabRequest } from '../../main/browser/tab-share'

type Props = {
  live: boolean
  setLive: (live: boolean) => void
  url: string
  saved: boolean
  busy: boolean
  canStart: boolean
  start: (code: string) => Promise<void>
} & ({ productId: string; review?: never } | { productId?: never; review: { id: ResourceId; revision: string } })

export function ShareTab({ live, setLive, productId, review, url, saved, busy, canStart, start }: Props) {
  const t = useText(appMessages)
  const work = useText(workbenchMessages)
  const channel = review ? window.planaria.workbench : window.planaria.tab
  const [request, setRequest] = useState<TabRequest>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!request) return
    let current = true
    const interval = setInterval(async () => {
      try {
        const ok = await channel.ready(request.code)
        if (current) setReady(ok)
      } catch (e) { if (current) { setError(String(e)); setRequest(undefined) } }
    }, 800)
    const expiry = setTimeout(() => {
      setRequest(undefined)
      setError('Code expired. Create a new one.')
    }, 300000)
    return () => {
      current = false
      clearInterval(interval)
      clearTimeout(expiry)
      void channel.cancel(request.code).catch(() => {})
    }
  }, [request, channel])

  async function prepare() {
    setLoading(true)
    setError('')
    setReady(false)
    try {
      const next = await (review ? window.planaria.workbench.request(review.id, review.revision)
        : window.planaria.tab.request(productId, url, live))
      if (mounted.current) setRequest(next)
      else await channel.cancel(next.code)
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="share-tab">
      <details>
        <summary>{t('Set up the Chrome extension')}</summary>
        <p>{t('Open the profile you use for this site. In chrome://extensions, enable Developer mode and choose Load unpacked. Select the extension folder below.')}</p>
        <Button onClick={() => window.planaria.profiles.extension().catch((e) => setError(String(e)))}>{t('Show extension folder')}</Button>
      </details>
      {!saved ? <p>{t('Save the expected email in Browser settings to continue.')}</p> : !request ? <>
        {!review && <select aria-label={t('Tab permission')} disabled={loading || busy} value={live ? 'live' : 'selection'} onChange={(e) => setLive(e.target.value === 'live')}>
          <option value="live">{t('Let the agent operate this tab')}</option>
          <option value="selection">{t('Share selected text only')}</option>
        </select>}
        <p>{review ? work('The agent can read page labels and scroll. Approve each click in the extension. Text entry is disabled.') :
          live ? t('The agent can inspect headings and controls and scroll. Review each click or text entry in the extension.')
          : t('Select the text to share in the signed-in tab.')}</p>
        <Button onClick={prepare} disabled={!url || busy || loading}>{t('Create one-time code')}</Button>
      </> : <>
        <p>{request.origin} · {t('Verify {account} in the site before sharing.', { account: request.account })}</p>
        {ready ? <>
          <p>{live ? t('Tab connected. Leave the extension window open. The agent can send page labels to your AI provider.')
            : t('Selection received. Starting shares the approved text with the selected AI provider.')}</p>
          <Button disabled={!canStart || busy} onClick={async () => {
            await start(request.code)
            setRequest(undefined)
          }}>{live ? t('Start agent on this tab') : t('Start with selection')}</Button>
        </> : <>
          {request.checkingProfile && <p>{t('Keep the verification page open. Use the signed-in site in that same Chrome profile.')}</p>}
          <p>{t('Open the Planaria extension on that tab and paste this code within 5 minutes.')} {live ? t('Verify the account and connect.') : t('Preview and confirm the selected text.')}</p>
          <input aria-label={t('One-time code')} readOnly onFocus={(e) => e.target.select()} value={request.code} />
        </>}
        <Button onClick={() => setRequest(undefined)} disabled={busy}>{t('Cancel')}</Button>
      </>}
      {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
    </div>
  )
}

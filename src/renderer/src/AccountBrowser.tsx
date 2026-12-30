import { Button } from './ui'
import { useEffect, useState } from 'react'
import { accountBrowserMessages } from '../../main/domain/locales/account-browser'
import { linkChromeFirst } from '../../main/domain/account-browser'
import type { SessionProfile } from '../../main/domain/model'
import { useText } from './i18n'
import { ErrorText } from './ErrorText'
import { ChromeLogo } from './ChromeLogo'
import { Icon } from './Icon'
import './account-browser.css'

/** The profile of this window: undefined while it is read, null in the Local window. */
export function useProfile() {
  const [profile, setProfile] = useState<SessionProfile | null>()
  useEffect(() => {
    let current = true
    void window.planaria.desktop?.current().then(value => { if (current) setProfile(value) }, () => {})
    return () => { current = false }
  }, [])
  return profile
}

/** Says which Chrome takes the sign-in pages, or how to link one. Nothing opens anywhere else. */
export function AccountBrowser({ profile }: { profile: SessionProfile | null | undefined }) {
  const t = useText(accountBrowserMessages)
  const [error, setError] = useState('')
  if (profile === undefined) return null
  if (profile?.directory) return <small className="account-browser" data-account-browser="linked"><ChromeLogo size={13}/>
    {t('Opens in the linked Chrome: {name}', { name: profile.email || profile.name })}</small>
  return <div className="account-browser-link" data-account-browser={profile ? 'unlinked' : 'local'} role="status">
    <strong>{t(profile ? 'Link Chrome first' : 'The Local window has no Chrome of its own')}</strong>
    <p>{t(profile ? linkChromeFirst : 'Open a profile that is linked to Chrome and add this product there. Sign-in, sign-up and payment pages open only in a linked Chrome.')}</p>
    {profile && <>
      <Button variant="primary" data-action="link-chrome" onClick={() => {
        setError('')
        void window.planaria.profiles.manage().catch(e => setError(String(e)))
      }}><Icon name="link"/>{t('Link Chrome')}</Button>
      <small>{t('Your progress is kept. After linking, come back here and go on.')}</small>
    </>}
    {error && <p role="alert" className="error"><ErrorText message={error}/></p>}
  </div>
}

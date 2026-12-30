import { Button, Segment, SegmentedControl, onEnter } from './ui'
import { ErrorText } from './ErrorText'
import { appMessages } from '../../main/domain/locales/app'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { useText } from './i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import type { SessionProfile } from '../../main/domain/model'
import type { ChromeProfile } from '../../main/browser/profiles'
import { ChromeLogo } from './ChromeLogo'
import { Icon } from './Icon'

export function ChromeProfiles({ onSave }: { onSave: (list: SessionProfile[]) => void }) {
  const t = useText(appMessages)
  const on = useText(onboardingMessages)
  const [name, setName] = useState('')
  const [list, setList] = useState<ChromeProfile[] | null>(null)
  const [directory, setDirectory] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [named, setNamed] = useState(true)
  const firstField = useRef<HTMLInputElement>(null)
  // Switching back with the arrow keys should leave focus on the segment.
  useLayoutEffect(() => { firstField.current?.focus() }, [])
  const selected = list?.find((profile) => profile.directory === directory)

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await work() } catch (e) { setError(e instanceof Error ? e.message.replace(/^.*Error: /, '') : String(e)) }
    finally { setBusy(false) }
  }

  const load = (choose = false) => run(async () => {
    const profiles = await window.planaria.profiles.list(choose)
    if (!profiles) return
    setList(profiles)
    if (!profiles.some((p) => p.directory === directory)) setDirectory('')
  })
  const create = () => run(async () => {
    onSave(await (named ? window.planaria.desktop.create(name)
      : window.planaria.desktop.create(selected!.name, directory, selected!.email ?? '')))
    setName('')
  })

  return (
    <section className="profiles">
      <SegmentedControl label={t('Profile type')}>
        <Segment data-kind="named" selected={named} disabled={busy} onClick={() => { setNamed(true); setError('') }}><Icon name="user" />{t('Named profile')}</Segment>
        <Segment data-kind="chrome" selected={!named} disabled={busy} onClick={() => { setNamed(false); setError('') }}><ChromeLogo/>{t('Chrome profile')}</Segment>
      </SegmentedControl>
      {named ? <>
        <p>{on('Name the profile. Next, review tools and sign-ins in this window.')}</p>
        <input ref={firstField} aria-label={t('Profile name')} placeholder={t('Profile name')} disabled={busy} maxLength={100}
          value={name} onChange={e => setName(e.target.value)}
          onKeyDown={e => onEnter(e, () => { if (!busy && name.trim()) void create() })}/>
        <Button variant="primary" disabled={!name.trim() || busy} onClick={create}>{t('Create and open')}<Icon name="arrow" /></Button>
      </> : <>
        <p>{on('Link a Chrome profile. Sign-in, sign-up and payment pages open there.')}</p>
        {list && (list.length ? <>
          <select aria-label={t('Chrome profile')} value={directory} disabled={busy} onChange={(e) => setDirectory(e.target.value)}>
            <option value="">{t('Choose profile ({count})', { count: list.length })}</option>
            {list.map((p) => (
              <option key={p.directory} value={p.directory}>
                {p.name}{p.email && ' · ' + p.email}{p.name !== p.directory && ' · ' + p.directory}
              </option>
            ))}
          </select>
          <div className="actions">
            <Button variant="primary" disabled={!selected || busy} onClick={create}>{t('Open session profile')}<Icon name="arrow" /></Button>
            <Button disabled={!selected || busy} onClick={() => run(() => window.planaria.profiles.open(directory, selected?.email))}>{t('Open Chrome')}<Icon name="external" /></Button>
          </div>
        </> : <p>{t('No profiles found. Open Chrome once, then refresh.')}</p>)}
        <Button variant={list ? 'ghost' : 'primary'} disabled={busy} onClick={() => load()}>
          {busy ? t('Loading…') : list ? t('Refresh profiles') : t('Load Chrome profiles')}<Icon name="arrow" />
        </Button>
      </>}
      {error && <div className="error" role="alert"><ErrorText message={error}/>
        {!named && <Button onClick={() => load(true)}>{t('Choose Chrome folder…')}</Button>}
      </div>}
    </section>
  )
}

import { ErrorText } from './ErrorText'
import { useEffect, useRef, useState } from 'react'
import type { AgentKind, SessionProfile } from '../../main/domain/model'
import type { ReleaseScope } from '../../main/domain/release'
import type { CloudChoices } from '../../main/domain/cloud'
import type { CloudRequest, CloudView } from '../../main/domain/cloud-run'
import { releaseMessages } from '../../main/domain/locales/release'
import { useText } from './i18n'
import { Icon } from './Icon'
import { CloudOptions } from './CloudOptions'
import { CloudPlan } from './CloudPlan'
import './cloud.css'

interface Props {
  expectedLogin?: string
  scope: ReleaseScope
  profile: SessionProfile
  agents: Record<AgentKind, boolean>
  busy: boolean
  activate(id: string): Promise<void>
  readiness(): void
  organization(): void
  starter: boolean
}

const message = (e: unknown) => String(e).replace(/^.*Error: /, '')

export function CloudSetup({ expectedLogin, scope, profile, agents, busy, activate, readiness, organization, starter }: Props) {
  const t = useText(releaseMessages)
  const [view, setView] = useState<CloudView>()
  const [draft, setDraft] = useState<CloudChoices>()
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
  const revision = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const polling = !!view && ['terminal', 'pairing', 'running'].includes(view.phase)
  const editing = view && (draft !== undefined || !view.steps.length)

  useEffect(() => {
    const refresh = () => {
      const current = ++revision.current
      void window.planaria.cloud.view(scope).then(data => {
        if (current === revision.current) setView(data)
      }, e => { if (current === revision.current) setError(message(e)) })
    }
    refresh()
    const unsub = window.planaria.release.subscribe(refresh)
    const poll = polling ? window.setInterval(refresh, 1200) : undefined
    window.addEventListener('focus', refresh)
    return () => {
      revision.current++
      window.removeEventListener('focus', refresh)
      window.clearInterval(poll)
      unsub()
    }
  }, [scope.product, scope.workspace, polling])

  useEffect(() => {
    root.current?.closest('article')?.scrollTo(0, 0)
  }, [editing, view?.phase, view?.cursor, error])

  const send = async (input: Omit<CloudRequest, 'product' | 'workspace'>) => {
    setWaiting(true)
    setError('')
    try {
      const next = await window.planaria.cloud.command({ ...scope, ...input })
      revision.current++
      setView(next)
      setDraft(undefined)
    } catch (e) { setError(message(e)) }
    finally { setWaiting(false) }
  }

  return <div className="cloud" ref={root}>
    <div className="cloud-profile">
      <Icon name="globe" size={15}/>
      <span>{profile.directory ? [profile.name, profile.directory, profile.email].filter(Boolean).join(' · ') :
        t('No linked Chrome profile. Open a Chrome session profile for browser steps.')}</span>
    </div>
    {error && <div className="error" role="alert"><ErrorText message={error} release/></div>}
    {view && !view.steps.length && <small>{t(view.message)}</small>}
    {!view ? !error && <small role="status">{t('Loading plan…')}</small> :
      editing ? <CloudOptions value={draft ?? view.choices} change={setDraft} busy={busy || waiting}
        save={() => send({ op: 'plan', choices: draft ?? view.choices })}
        cancel={view.steps.length ? () => setDraft(undefined) : undefined} /> :
      <CloudPlan expectedLogin={expectedLogin} view={view} agents={agents} email={profile.email} busy={busy} waiting={waiting}
        edit={() => setDraft(view.choices)} send={send} readiness={readiness} organization={organization}
        reveal={starter && scope.workspace ? () => {
          void window.planaria.products.reveal(scope.workspace!).catch(e => setError(message(e)))
        } : undefined}
        showSession={id => { void activate(id).catch(e => setError(message(e))) }} />}
  </div>
}

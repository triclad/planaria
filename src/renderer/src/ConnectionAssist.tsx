import { Button } from './ui'
import { useState } from 'react'
import { services, type ServiceId } from '../../main/domain/infrastructure'
import { AGENT_LABELS, type BrowserAgent, type SessionInfo } from '../../main/domain/model'
import type { AccountAction } from '../../main/domain/workbench'
import { workbenchMessages } from '../../main/domain/locales/workbench'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { useText } from './i18n'
import { Icon } from './Icon'
import { ServiceIcon } from './ServiceIcon'
import { Terminal } from './Terminal'
import './connection-assist.css'

export interface Assistance {
  agents: Record<BrowserAgent, boolean>
  start(id: ServiceId, agent: BrowserAgent, action?: AccountAction): Promise<void>
  signIn(agent: BrowserAgent): Promise<SessionInfo>
  manual(id: ServiceId): void
  back(): void
}

/** A helper may request a panel, but it cannot tell us if provider sign-in succeeded. */
export function ConnectionAssist({ current, service, agent, action, assistance, sessions, onError, backToTask }: {
  current: SessionInfo; service: ServiceId; agent: BrowserAgent; action?: AccountAction; backToTask(): void
  assistance: Assistance; sessions: SessionInfo[]; onError(message: string): void
}) {
  const t = useText(onboardingMessages)
  const work = useText(workbenchMessages)
  const [busy, setBusy] = useState(false)
  const [details, setDetails] = useState(false)
  const login = current.assistantNeedsLogin ? sessions.filter(row =>
    row.startedAt >= current.startedAt && row.panel?.assistantLogin === agent).at(-1) : undefined
  const waiting = login && !login.endedAt
  const signedIn = login?.status === 'ended' && login.exitCode === 0
  const progress = current.connectionProgress
  const opened = progress === 'opened'
  const done = !!current.endedAt || opened || progress === 'blocked' || progress === 'revoked'
  const needsLogin = !!current.assistantNeedsLogin && !signedIn
  const other = agent === 'claude' ? 'codex' : 'claude'
  const words = { agent: AGENT_LABELS[agent], service: services[service].name }
  const name = !action ? work('Check an account') : t(action === 'signup' ? 'Help me sign up' : action === 'verify' ? 'Help me verify' : 'Help me sign in')
  const title = t(waiting ? 'Finish signing in to {agent}' : signedIn ? '{agent} sign-in completed' :
    needsLogin ? '{agent} needs a sign-in' : opened ? 'Review {service} in Planaria' :
      done ? 'The assistant stopped before opening {service}' :
        progress === 'inspected' ? 'Preparing {service} setup…' : 'Connecting to {agent}…', words)
  const note = t(waiting ? 'Follow the instructions in the profile terminal below. You can retry this task when it finishes.' :
    signedIn ? 'Retry the assistant or continue directly. Planaria will still ask before connecting {service}.' :
      needsLogin ? '{agent} is installed, but this profile needs its own sign-in. You can connect {service} without AI.' :
        opened ? 'Use the service panel to check the account and finish any remaining steps.' :
          done ? 'Open the service directly or retry with an available assistant.' :
            'The assistant can request this step. Only you can enter codes or approve access.', words)

  const run = async (work: () => void | Promise<void>, stop = false) => {
    if (busy) return
    setBusy(true)
    try {
      // Revoke the foreground helper before handing the same service to the owner.
      if (stop && !current.endedAt && !opened) await window.planaria.sessions.stop(current.id)
      await work()
    } catch (error) { onError(String(error)) }
    finally { setBusy(false) }
  }
  return <div className="connection-assist" data-progress={progress} data-assist={waiting ? 'signing' :
    signedIn ? 'signed-in' : needsLogin ? 'needs-login' : opened ? 'opened' : done ? 'stopped' : 'working'}>
    <div className="assist-content">
      <div className="assist-identity"><ServiceIcon id={service} size={38}/>
        <div><b>{words.service}</b><small>{name}</small></div>
        <span className="assist-agent"><ServiceIcon id={agent} size={21}/>{words.agent}</span>
      </div>
      <section className="surface-card assist-status">
        <div role="status" aria-live="polite">
          <h1>{(!done || waiting) && <i aria-hidden="true" className="assist-spin"/>}
            {signedIn && <Icon name="check" size={20}/>}{title}</h1>
          <p>{note}</p>
          {login && login.endedAt && !signedIn && <p className="assist-warning">{t('Assistant sign-in did not finish. Retry in this profile.')}</p>}
        </div>
        <div className="assist-buttons">
          <Button variant="primary" data-action="assist-manual" disabled={busy}
            onClick={() => void run(() => assistance.manual(service), true)}>
            {t(opened ? 'Open {service} settings' : done ? 'Continue with {service} directly' : 'Stop AI and continue directly', words)}<Icon name="arrow"/></Button>
          {needsLogin && <Button data-action="assist-sign-in" disabled={busy}
            onClick={() => void run(async () => { await assistance.signIn(agent) })}>
            <Icon name="terminal"/>{t(waiting ? 'Show sign-in terminal' : 'Sign in to {agent}', words)}</Button>}
          {done && !opened && !waiting && !needsLogin && <Button data-action="assist-retry" disabled={busy}
            onClick={() => void run(() => assistance.start(service, agent, action), true)}>{t('Retry with {agent}', words)}</Button>}
          {done && !opened && assistance.agents[other] && <Button data-action="assist-switch" disabled={busy}
            onClick={() => void run(() => assistance.start(service, other, action), true)}>
            <ServiceIcon id={other} size={18}/>{t('Use {agent}', { agent: AGENT_LABELS[other] })}</Button>}
        </div>
      </section>
      <div className="assist-footer">
        <Button className="line" disabled={busy} data-action="assist-back"
          onClick={() => void run(action ? assistance.back : backToTask, true)}>
          {action ? t(done ? 'Return to local checks' : 'Stop and return to local checks') : work('Back to workspace')}</Button>
        <Button variant="ghost" data-action="assist-details" aria-expanded={details}
          onClick={() => setDetails(value => !value)}><Icon name="terminal"/>{t(details ? 'Hide details' : 'Show details')}</Button>
      </div>
      {details && <div className="assist-output"><Terminal sessionId={current.id} readOnly onError={onError}/></div>}
    </div>
  </div>
}

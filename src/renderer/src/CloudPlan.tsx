import { Button } from './ui'
import { useState } from 'react'
import type { CloudRequest, CloudView } from '../../main/domain/cloud-run'
import { AGENT_LABELS, type AgentKind, type BrowserAgent } from '../../main/domain/model'
import { cloudDetail, cloudMessage, releaseMessages } from '../../main/domain/locales/release'
import { useText } from './i18n'
import { Icon } from './Icon'

const phases = {
  draft: 'Saved plan', running: 'Running', pairing: 'Connect a tab', terminal: 'Session active',
  review: 'Review the result', paused: 'Paused', complete: 'Plan complete'
}

interface Props {
  expectedLogin?: string
  view: CloudView
  agents: Record<AgentKind, boolean>
  email?: string
  busy: boolean
  waiting: boolean
  edit(): void
  send(input: Omit<CloudRequest, 'product' | 'workspace'>): void
  showSession(id: string): void
  readiness(): void
  organization(): void
  reveal?: () => void
}

export function CloudPlan({ expectedLogin, view, agents, email, busy, waiting, edit, send, showSession, readiness, organization, reveal }: Props) {
  const t = useText(releaseMessages)
  const [agent, setAgent] = useState<BrowserAgent>(view.agent ?? (agents.codex ? 'codex' : 'claude'))
  const [account, setAccount] = useState(email ?? '')
  const [enteredLogin, setLogin] = useState('')
  const login = expectedLogin ?? enteredLogin
  const { phase, steps, cursor, session, pairing } = view
  const current = steps[cursor]
  const blocked = steps.filter(step => step.blocker)
  const tab = steps.some(step => step.action === 'tab')
  const ai = tab || steps.some(step => ['integrate', 'instrument'].includes(step.action))
  const github = steps.some(step => ['preview', 'create', 'status', 'push', 'checks', 'deploy', 'ios', 'android'].includes(step.action))
  const inputs = !view.authorized && (phase === 'draft' || phase === 'paused')
  const run = (op: 'start' | 'continue' | 'confirm') => send(inputs ? {
    op, ...(ai && { agent }), ...(github && { login: login.trim() }), ...(tab && { account: account.trim() })
  } : { op })
  const disabled = waiting || busy || !!blocked.length || (inputs && ((ai && !agents[agent]) ||
    (tab && !account.trim()) || (github && !login.trim())))
  const agentSelector = (label: string) => <select aria-label={t(label)} value={agent} disabled={waiting || busy}
    onChange={e => setAgent(e.target.value as BrowserAgent)}>
    {(['codex', 'claude'] as const).map(id => <option key={id} value={id} disabled={!agents[id]}>
      {AGENT_LABELS[id]}{agents[id] ? '' : ' · ' + t('unavailable')}
    </option>)}
  </select>

  return <>
    <div className="cloud-status" data-phase={phase} role="status">
      <div><strong>{t(view.preparing ? 'Preparing launch.yaml' : phases[phase])}
        {!view.preparing && current && phase !== 'draft' && phase !== 'running' && ' · ' + t(current.title)}</strong>
        <small>{t('{done} of {total} steps complete', { done: cursor, total: steps.length })}</small>
      </div>
      <progress max={steps.length} value={cursor} aria-label={t('Setup progress')} />
      <p>{cloudMessage(t, view.message)}</p>
    </div>
    {inputs && !blocked.length && (ai || github) && <>
      <div className="cloud-fields">
        {ai && <label>{t('Setup agent')}{agentSelector('Setup agent')}</label>}
        {tab && <label>{t('Expected site email')}<input autoComplete="off" type="email" maxLength={254} placeholder={t('Account to verify')}
          disabled={waiting} value={account} onChange={e => setAccount(e.target.value)} /></label>}
        {github && <label>{t('Expected GitHub login')}<input autoComplete="off" maxLength={39} placeholder={t('GitHub username')}
          disabled={waiting} value={login} readOnly={!!expectedLogin} onChange={e => setLogin(e.target.value)} /></label>}
      </div>
      {ai && <small>{t(tab ? 'Agent sessions may send project context and approved page labels to the AI provider and incur charges.' :
        'Agent sessions may send project context to the AI provider and incur charges.')}</small>}
    </>}
    {(tab || github) && !blocked.length && phase !== 'complete' && <small>
      {t('Your selected accounts stay fixed in memory until you stop setup or review a new plan.')}
    </small>}
    {phase === 'pairing' && pairing && <section className="cloud-share">
      <strong>{pairing.origin} · {pairing.account}</strong>
      {view.ready ? <p>{t('Connected. Keep the extension open and review each click or text entry.')}</p> : <>
        {pairing.checkingProfile && <small>{t('Keep the verification page open in this Chrome profile.')}</small>}
        <label>{t('Use this code in the Planaria extension on the signed-in tab within five minutes.')}
          <input value={pairing.code} aria-label={t('One-time code')} readOnly onFocus={e => e.target.select()} />
        </label>
        <small>{t('Verify the site account and team before choosing Connect.')}</small>
      </>}
    </section>}
    {phase === 'terminal' && <small>{t(view.preparing
      ? 'View the session and check the local launch.yaml changes. After the agent exits, return to Release → Cloud setup and review the plan again.'
      : 'When the session ends, return to Release → Cloud setup for the next step.')}</small>}
    {phase === 'review' && <small>{t('Check the terminal output and provider state before continuing. Retry can repeat a prior action.')}</small>}
    {!!blocked.length && !view.preparing && <>
      <small className="cloud-note">{t('Resolve the highlighted requirements and review the plan again.')}</small>
      {phase === 'draft' && !view.authorized && <section className="cloud-share" aria-label={t('Prepare launch.yaml')}>
        <strong>{t('Fill in missing project settings')}</strong>
        <small>{t('The agent is asked to edit only the local launch.yaml. Configure organization settings and credentials separately. Your AI provider receives project context and may charge credits.')}</small>
        <div className="release-buttons">
          <label style={{ flex: '1 1 160px', minWidth: 0 }}>{agentSelector('Preparation agent')}</label>
          <Button disabled={waiting || busy || !agents[agent]} onClick={() => send({ op: 'prepare', agent })}>
            <Icon name="agent" size={14}/>{t('Prepare with AI')}
          </Button>
        </div>
      </section>}
      <div className="release-buttons">
        {blocked.some(s => s.id === 'offline') && <Button onClick={readiness}>{t('View readiness')}</Button>}
        {blocked.some(s => ['analytics', 'plan'].includes(s.id)) && <Button onClick={organization}>{t('Open Organization')}</Button>}
        {reveal && <Button onClick={reveal}><Icon name="folder" size={14}/>{t('Show launch.yaml')}</Button>}
      </div>
    </>}
    <ol className="cloud-steps" aria-label={t('Setup steps')}>
      {steps.map((step, i) => <li key={step.id} aria-current={step === current ? 'step' : undefined}
        data-done={i < cursor} data-blocked={!!step.blocker}>
        <span>{i < cursor ? '✓' : i + 1}</span>
        <div>
          <strong>{t(step.title)}</strong>
          {step.url && <small className="cloud-origin"><Icon name="globe" size={12}/>{new URL(step.url).hostname}</small>}
          <small>{cloudDetail(t, step)}</small>
          {step.blocker && <small className="cloud-note">{cloudMessage(t, step.blocker)}</small>}
        </div>
      </li>)}
    </ol>
    <div className="cloud-actions">
      {['draft', 'paused', 'complete'].includes(phase) && <Button disabled={busy || waiting} onClick={edit}>
        <Icon name="setup" size={14}/>{t('Edit choices')}
      </Button>}
      {(['terminal', 'pairing', 'review'].includes(phase) || (phase === 'paused' && view.authorized)) &&
        <Button disabled={waiting} onClick={() => send({ op: 'stop' })}
        title={t('Stop this setup. Earlier changes remain in place.')}><Icon name="stop" size={14}/>{t('Stop setup')}</Button>}
      {session && <Button variant={phase === 'terminal' ? 'primary' : undefined} onClick={() => showSession(session)}>
        <Icon name="terminal" size={14}/>{t('View session')}
      </Button>}
      {phase === 'draft' && <Button variant={blocked.length ? undefined : 'primary'} disabled={disabled}
        onClick={() => run('start')}>{t('Start setup')}<Icon name="arrow"/></Button>}
      {phase === 'draft' && !!blocked.length && <Button variant="primary" disabled={waiting || busy}
        onClick={() => send({ op: 'plan', choices: view.choices })}>{t('Review again')}</Button>}
      {phase === 'pairing' && <Button variant="primary" disabled={waiting || busy || !view.ready}
        onClick={() => run('continue')}>{t('Start agent on this tab')}</Button>}
      {(phase === 'paused' || phase === 'review') && <Button disabled={disabled} variant={phase === 'paused' ? 'primary' : undefined}
        onClick={() => run('continue')}>{t(current?.action === 'status' || current?.action === 'checks' ? 'Check again' :
          phase === 'review' ? 'Retry step' : 'Continue')}</Button>}
      {phase === 'review' && <Button disabled={disabled} variant="primary" onClick={() => run('confirm')}>{t('Confirm & continue')}</Button>}
      {phase === 'complete' && <Button variant="primary" onClick={readiness}>{t('View readiness')}<Icon name="arrow"/></Button>}
      {phase === 'running' && <small>{t('Waiting for the current operation…')}</small>}
    </div>
  </>
}

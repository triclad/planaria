import { Button } from './ui'
import { useState } from 'react'
import { appMessages } from '../../main/domain/locales/app'
import { claudeInstaller } from '../../main/domain/agent-install'
import { Icon } from './Icon'
import { useText } from './i18n'

/** Shown wherever writing code needs an agent and this computer has none: what it is, where to get it, and what next. */
export function AgentSetup({ recheck }: { recheck(): Promise<boolean> }) {
  const t = useText(appMessages)
  const [state, setState] = useState<'' | 'checking' | 'none'>('')
  const [copied, setCopied] = useState(false)
  const command = claudeInstaller(!!window.planaria?.windows)
  const open = (agent: 'claude' | 'codex') => void window.planaria.agents.page(agent)
  return <div className="agent-setup" role="note">
    <b>{t('This computer has no AI coding tool yet')}</b>
    <p>{t('Planaria lets Claude Code or Codex write the code. Install one of them. Each needs an account with its maker, who may charge for use.')}</p>
    <div className="actions">
      <Button variant="primary" data-action="install-claude" onClick={() => open('claude')}><Icon name="external"/>{t('How to install Claude Code')}</Button>
      <Button data-action="install-codex" onClick={() => open('codex')}><Icon name="external"/>{t('How to install Codex')}</Button>
    </div>
    <p>{t(window.planaria?.windows ? 'Or install Claude Code with this line in PowerShell:' : 'Or install Claude Code with this line in a terminal:')}</p>
    <div className="agent-command"><code>{command}</code>
      <Button onClick={() => void navigator.clipboard.writeText(command).then(() => setCopied(true), () => {})}>{t(copied ? 'Copied' : 'Copy')}</Button></div>
    <div className="actions">
      <Button data-action="recheck-agents" disabled={state === 'checking'} onClick={() => { setState('checking'); void recheck().then(found => setState(found ? '' : 'none'), () => setState('none')) }}>
        <Icon name="search"/>{t(state === 'checking' ? 'Checking…' : 'I have installed it, check again')}</Button>
      {state === 'none' && <small role="status">{t('Not found yet. Wait until the installer has finished, then check again.')}</small>}
    </div>
  </div>
}

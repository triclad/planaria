import { Button } from './ui'
import { useState } from 'react'
import { bridgeCommands } from '../../main/domain/setup'
import { toolsMessages } from '../../main/domain/locales/tools'
import { useText } from './i18n'

/** The switch for calls from other coding tools, and the one line each of them needs. */
export function BridgeSetup({ name, launcher, on, busy, change }: { name: string; launcher: string; on: boolean; busy: boolean; change(on: boolean): void }) {
  const t = useText(toolsMessages)
  const [copied, setCopied] = useState('')
  return <section data-part="bridge">
    <h2>{t('Let other coding tools call Planaria')}</h2>
    <p>{t('Claude Code, Codex, Gemini CLI, OpenCode and other MCP clients on this computer can see this profile’s products and worktrees, hand tasks to each other and read the dashboards. Planaria asks you before each task and each reading. Account names and keys are never handed out.')}</p>
    <label><input type="checkbox" data-action="bridge" checked={on} disabled={busy} onChange={e => change(e.target.checked)}/> {t('Allow calls to {name}', { name })}</label>
    {on && <>
      <p>{t('New Claude Code and Codex sessions in this profile get it by themselves. For a tool in your own terminal, run its line once:')}</p>
      {bridgeCommands(launcher).map(({ tool, command }) => <div key={tool}>
        <small>{tool}</small>
        <div className="agent-command"><code>{command}</code>
          <Button aria-label={t('Copy the line for {tool}', { tool })} onClick={() => void navigator.clipboard.writeText(command).then(() => setCopied(tool), () => {})}>{t(copied === tool ? 'Copied' : 'Copy')}</Button></div>
      </div>)}
      <small>{t('Gemini CLI and OpenCode sessions in this profile need their line run once in a Planaria terminal. Planaria must be open to answer.')}</small>
    </>}
  </section>
}

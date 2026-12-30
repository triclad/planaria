import { Button, onEnter } from './ui'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { quoteFor, type ChatItem, type ChatView } from '../../main/domain/chat'
import { paneMessages } from '../../main/domain/locales/panes'
import { AGENT_LABELS, isBrowserAgent, type AgentKind, type BrowserAgent, type SessionInfo } from '../../main/domain/model'
import { useText } from './i18n'
import { Icon } from './Icon'

interface Props {
  session: SessionInfo
  /** Other running assistants, for passing an answer along. */
  others: { id: string; label: string }[]
  agents: Record<AgentKind, boolean>
  draft: string
  setDraft(text: string): void
  quote(target: string, text: string): void
  handOver(agent: BrowserAgent): Promise<void>
  onError(message: string): void
}

/** Code stays code. Everything else is shown as written; nothing here is ever run as HTML. */
function Words({ text }: { text: string }) {
  return <>{text.split(/(```[\s\S]*?(?:```|$))/).map((part, i): ReactNode => part.startsWith('```')
    ? <pre key={i}><code>{part.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '')}</code></pre>
    : part.trim() && <p key={i}>{part.trim().split(/(`[^`\n]+`)/).map((bit, n) => /^`[^`]+`$/.test(bit) ? <code key={n}>{bit.slice(1, -1)}</code> : bit)}</p>)}</>
}

export function Chat({ session, others, agents, draft, setDraft, quote, handOver, onError }: Props) {
  const t = useText(paneMessages), api = window.planaria.chat
  const [view, setView] = useState<ChatView>(), [busy, setBusy] = useState(false)
  const list = useRef<HTMLDivElement>(null), follow = useRef(true), agent = session.agent as BrowserAgent, name = AGENT_LABELS[agent]
  useEffect(() => {
    let live = true, version: string | undefined, timer: ReturnType<typeof setTimeout>
    const look = async () => {
      try {
        const next = await api.read(session.id, version)
        if (live && next) { version = next.version; setView(next) }
      } catch (e) { if (live) onError(String(e)) }
      if (live) timer = setTimeout(look, 1000)
    }
    void look()
    return () => { live = false; clearTimeout(timer) }
  }, [session.id, session.endedAt, onError])
  // Stay at the newest message, unless the owner has scrolled up to read.
  useEffect(() => { const box = list.current; if (box && follow.current) box.scrollTop = box.scrollHeight }, [view])
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true); onError('')
    try { await work() } catch (e) { onError(String(e)) } finally { setBusy(false) }
  }
  const working = view?.turn === 'working', ready = view?.found === 'yes' && !working && !session.endedAt
  const send = () => { if (ready && draft.trim()) void act(async () => { await api.send(session.id, draft); setDraft(''); follow.current = true }) }
  const last = view?.items.filter(item => item.role === 'assistant').at(-1)
  const next = (['claude', 'codex'] as const).filter(id => id !== agent && isBrowserAgent(id) && agents[id])
  const row = (item: ChatItem) => item.role === 'tool' ? <details key={item.id} className="chat-tool" data-state={item.state}>
    <summary><i className={'dot ' + (item.state === 'running' ? 'running' : item.state === 'failed' ? 'failed' : 'ended')}/>{item.title}</summary>{item.text && <pre>{item.text}</pre>}</details>
    : item.role === 'note' ? <small key={item.id} className="chat-note">{t(item.text)}</small>
    : <div key={item.id} className={'chat-item ' + item.role}><small>{item.role === 'user' ? t('You') : name}</small><Words text={item.text}/></div>
  return <div className="chat" data-turn={view?.turn} data-found={view?.found}>
    <div className="chat-list" ref={list} tabIndex={0} aria-label={t('Conversation')} onScroll={e => { const box = e.currentTarget; follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60 }}>
      <small className="chat-note">{t('Shows the same session as the terminal, from the record {agent} keeps on this computer.', { agent: name })}</small>
      {view?.shortened && <small className="chat-note">{t('Earlier messages are in the terminal.')}</small>}
      {view?.found === 'none' && <p role="status">{t('No messages yet. Send the first one in the terminal; the conversation then appears here.')}</p>}
      {view?.found === 'shared' && <p role="status">{t('Several Codex sessions started in this worktree, so Planaria cannot tell which record is this one. Use the terminal.')}</p>}
      {view?.items.map(row)}
    </div>
    <div className="chat-composer">
      {working && <small role="status">{t('Working. If it asks for a permission, answer in the terminal.')}</small>}
      {session.endedAt && <small role="status">{t('This session has ended.')}</small>}
      <textarea rows={3} value={draft} disabled={!!session.endedAt} placeholder={t('Message {agent}…', { agent: name })} aria-label={t('Message {agent}…', { agent: name })}
        onChange={e => setDraft(e.target.value)} onKeyDown={e => onEnter(e, send)}/>
      <div className="actions">
        {last && others.length > 0 && <select value="" data-action="quote" aria-label={t('Send to another window…')} onChange={e => { if (e.target.value) quote(e.target.value, quoteFor(agent, last.text)) }}>
          <option value="">{t('Send to another window…')}</option>{others.map(other => <option key={other.id} value={other.id}>{other.label}</option>)}</select>}
        {view?.found === 'yes' && session.workspaceId !== 'profile' && next.map(id => <Button key={id} data-action={'hand-over-' + id} disabled={busy || working}
          title={t('Opens {agent} beside this window, in the same worktree, with the task and the last exchange. It uses that account’s plan.', { agent: AGENT_LABELS[id] })}
          onClick={() => void act(() => handOver(id))}><Icon name="arrow"/>{t('Hand over to {agent}', { agent: AGENT_LABELS[id] })}</Button>)}
        {working && !session.endedAt && <Button data-action="chat-stop" onClick={() => void act(() => api.stop(session.id))}><Icon name="stop"/>{t('Stop')}</Button>}
        <Button variant="primary" data-action="chat-send" disabled={busy || !ready || !draft.trim()} onClick={send}><Icon name="up"/>{t('Send')}</Button>
      </div>
    </div>
  </div>
}

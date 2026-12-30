import { appendFileSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chatText, claudeConversation, codexConversation, handOverPrompt } from '../src/main/domain/chat'
import { closePane, focusedPane, focusPane, mostPanes, panesOf, places, resizeSplit, setPane, settle, showChat, showTab, splitPane, startLayout, type Split } from '../src/main/domain/layout'
import { errorMessages } from '../src/main/domain/locales/errors'
import { firstLaunchMessages } from '../src/main/domain/locales/first-launch'
import { onlineMessages } from '../src/main/domain/locales/online'
import { paneMessages } from '../src/main/domain/locales/panes'
import type { SessionInfo } from '../src/main/domain/model'
import { Conversations } from '../src/main/integrations/conversations'

const tabs = (layout: Parameters<typeof focusedPane>[0]) => panesOf(layout.root).map(pane => pane.view + ':' + pane.tab)

describe('split windows', () => {
  it('divides right and down, keeps the first window as it is and stops at the limit', () => {
    let layout = splitPane(startLayout('a'), 'row')
    expect(tabs(layout)).toEqual(['session:a', 'empty:'])
    layout = splitPane(showTab(layout, 'b'), 'column')
    const { panes, bars } = places(layout.root)
    expect(panes.map(row => row.place)).toEqual([{ x: 0, y: 0, width: 50, height: 100 }, { x: 50, y: 0, width: 50, height: 50 }, { x: 50, y: 50, width: 50, height: 50 }])
    expect(bars).toHaveLength(2)
    expect(panes[0].pane.id).toBe(1)
    for (let n = 0; n < 10; n++) layout = splitPane(layout, 'row')
    expect(panesOf(layout.root)).toHaveLength(mostPanes)
    expect(new Set(panesOf(layout.root).map(pane => pane.id)).size).toBe(mostPanes)
  })
  it('never shows one terminal twice, and focuses it where it is', () => {
    const layout = showTab(splitPane(startLayout('a'), 'row'), 'b')
    const back = showTab(layout, 'a')
    expect(tabs(back)).toEqual(['session:a', 'session:b'])
    expect(focusedPane(back).tab).toBe('a')
    expect(settle(back, 'a')).toBe(back)
    expect(focusedPane(settle(back, 'c')).tab).toBe('c')
  })
  it('opens work beside the task board and a conversation beside its terminal', () => {
    const board = setPane(splitPane(startLayout('new'), 'row'), 2, { view: 'tasks' })
    expect(tabs(showTab(board, 'a'))).toEqual(['session:new', 'tasks:', 'session:a'])
    const chat = setPane(splitPane(startLayout('a'), 'row'), 2, { tab: 'a', view: 'chat' })
    expect(focusedPane(showChat(focusPane(chat, 1), 'a')).view).toBe('chat')
    expect(tabs(showChat(startLayout('a'), 'a'))).toEqual(['chat:a'])
  })
  it('closes a window without its session and keeps sizes in bounds', () => {
    const layout = showTab(splitPane(startLayout('a'), 'row'), 'b')
    const closed = closePane(layout, 2)
    expect(tabs(closed)).toEqual(['session:a'])
    expect(closed.seen).toBe('a')
    expect(closePane(closed, 1)).toBe(closed)
    expect((resizeSplit(layout, layout.root.id, 4).root as Split).ratio).toBe(.85)
  })
})

const row = (value: unknown) => JSON.stringify(value)
const claude = [
  row({ type: 'user', uuid: '1', message: { role: 'user', content: 'Add a price table' } }),
  row({ type: 'user', uuid: 'm', isMeta: true, message: { role: 'user', content: 'hidden' } }),
  row({ type: 'user', uuid: 'c', message: { role: 'user', content: '<local-command-stdout>x</local-command-stdout>' } }),
  row({ type: 'assistant', uuid: '2', message: { stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: 'private' }, { type: 'text', text: 'I will look.' }, { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'ls  -a' } }] } }),
  row({ type: 'assistant', uuid: 's', isSidechain: true, message: { content: [{ type: 'text', text: 'helper' }] } }),
  '{ broken'
]
const result = row({ type: 'user', uuid: '3', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'index.html' }] } })
const end = row({ type: 'assistant', uuid: '4', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] } })

describe('conversation records', () => {
  it('reads what Claude Code wrote, without hidden rows or thoughts', () => {
    expect(claudeConversation(claude)).toMatchObject({ turn: 'working', items: [{ role: 'user', text: 'Add a price table' }, { role: 'assistant', text: 'I will look.' }, { role: 'tool', title: 'Bash · ls -a', state: 'running' }] })
    const all = claudeConversation([...claude, result, end])
    expect(all.turn).toBe('idle')
    expect(all.items[2]).toMatchObject({ state: 'done', text: 'index.html' })
    expect(claudeConversation([row({ type: 'user', message: { content: '[Request interrupted by user]' } })])).toMatchObject({ turn: 'idle', items: [{ role: 'note' }] })
  })
  it('reads what Codex wrote and shows words once', () => {
    const event = (payload: unknown) => row({ type: 'event_msg', payload })
    const { items, turn } = codexConversation([event({ type: 'task_started' }), event({ type: 'user_message', message: 'Fix it' }),
      event({ type: 'item_completed', item: { type: 'UserMessage', id: 'u', content: [{ type: 'text', text: 'Fix it' }] } }),
      event({ type: 'item_completed', item: { type: 'CommandExecution', id: 'x', command: ['npm', 'test'], exit_code: 1, aggregated_output: 'red' } }),
      event({ type: 'item_completed', item: { type: 'AgentMessage', id: 'a', content: [{ type: 'Text', text: 'Fixed.' }] } }), event({ type: 'task_complete' })])
    expect(turn).toBe('idle')
    expect(items.map(item => item.role + ':' + (item.title ?? item.text))).toEqual(['user:Fix it', 'tool:Shell · npm test', 'assistant:Fixed.'])
    expect(items[1].state).toBe('failed')
  })
  it('takes terminal control characters out of a message', () => {
    expect(chatText(' a\x1b[201~\rb\x03 ')).toBe('a[201~\nb')
    expect(() => chatText(' ')).toThrow()
    expect(() => chatText('x'.repeat(20_001))).toThrow()
  })
  it('hands over the task and the last exchange as data', () => {
    const text = handOverPrompt({ from: 'claude', language: 'English', task: { title: 'Prices', detail: 'd', issue: 'garden/site#4' }, items: claudeConversation([...claude, result, end]).items })
    expect(text).toContain('garden/site#4'); expect(text).toContain('Done.'); expect(text).toContain('wait for the owner')
  })
})

describe('the same session as terminal and conversation', () => {
  const setup = (agent: 'claude' | 'codex' = 'claude') => {
    const home = mkdtempSync(join(tmpdir(), 'chat-')), cwd = mkdtempSync(join(tmpdir(), 'chat-work-')), written: string[] = []
    const session = { id: 'one', workspaceId: 'w', agent, status: 'running', startedAt: new Date(Date.now() - 1000).toISOString(), ...(agent === 'claude' ? { conversation: 'one' } : {}) } as SessionInfo
    const sessions = [session]
    const chats = new Conversations({ env: () => ({ HOME: home }), sessions: () => sessions, directory: () => cwd, write: (_, data) => { written.push(data) } }, async () => {})
    return { home, cwd, written, session, sessions, chats }
  }
  it('sends only when the turn is over, as one paste and one Enter', async () => {
    const { home, chats, written, session } = setup(), folder = join(home, '.claude/projects/-work'), file = join(folder, 'one.jsonl')
    expect(await chats.read('one')).toMatchObject({ found: 'none' })
    await expect(chats.send('one', 'hi')).rejects.toThrow('first message')
    mkdirSync(folder, { recursive: true }); writeFileSync(file, claude.join('\n') + '\n')
    // An open permission question looks like this too, and Enter would say yes to it.
    await expect(chats.send('one', 'hi')).rejects.toThrow('still working')
    expect(written).toEqual([])
    appendFileSync(file, result + '\n' + end + '\n'); utimesSync(file, new Date(), new Date(Date.now() + 5000))
    const view = await chats.read('one')
    expect(view).toMatchObject({ found: 'yes', turn: 'idle' })
    expect(await chats.read('one', view!.version)).toBeNull()
    await chats.send('one', 'Now\nblue')
    expect(written).toEqual(['\x1b[200~Now\nblue\x1b[201~', '\r'])
    await expect(chats.send('one', 'again')).rejects.toThrow('on its way')
    expect(await chats.recorded('one')).toBe(true)
    chats.stop('one')
    expect(written.at(-1)).toBe('\x1b')
    session.endedAt = new Date().toISOString()
    await expect(chats.send('one', 'x')).rejects.toThrow('ended')
  })
  it('finds a Codex record by folder and time, and does not guess between two', async () => {
    const { home, cwd, chats, sessions, session } = setup('codex'), day = new Date(), pad = (n: number) => String(n).padStart(2, '0')
    const folder = join(home, '.codex/sessions', String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate()))
    mkdirSync(folder, { recursive: true })
    const meta = (id: string, more = {}) => row({ type: 'session_meta', payload: { id, cwd, timestamp: new Date().toISOString(), source: 'cli', ...more } }) + '\n'
    writeFileSync(join(folder, 'rollout-0.jsonl'), meta('helper', { source: { subagent: 'review' } }))
    writeFileSync(join(folder, 'rollout-1.jsonl'), meta('other', { cwd: '/elsewhere' }))
    expect(await chats.read('one')).toMatchObject({ found: 'none' })
    writeFileSync(join(folder, 'rollout-2.jsonl'), meta('mine'))
    sessions.push({ ...session, id: 'two' })
    expect(await chats.read('one')).toMatchObject({ found: 'shared' })
    sessions.pop()
    expect(await chats.read('one')).toMatchObject({ found: 'yes' })
    expect(session.conversation).toBe('mine')
  })
})

it('has both Chinese texts with the same placeholders', () => {
  const tokens = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const catalog of [paneMessages, firstLaunchMessages, onlineMessages]) for (const [key, pair] of Object.entries(catalog)) for (const text of pair) expect(tokens(text), key).toEqual(tokens(key))
  expect(Object.keys(errorMessages)).toEqual(expect.arrayContaining(Object.keys(firstLaunchMessages)))
})

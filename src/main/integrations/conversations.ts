import { open, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chatText, claudeConversation, codexConversation, type ChatView } from '../domain/chat'
import { isBrowserAgent, type SessionInfo } from '../domain/model'

export interface ConversationHost {
  env(): NodeJS.ProcessEnv
  sessions(): SessionInfo[]
  directory(session: string): string | undefined
  write(session: string, data: string): void
}
const tailBytes = 4 * 1024 * 1024, most = 300
const names = async (folder: string) => { try { return await readdir(folder) } catch { return [] } }

/** Reads what the assistants write about their own sessions in this profile. Nothing is copied or kept on disk. */
export class Conversations {
  private readonly records = new Map<string, string>()
  private readonly sent = new Map<string, { version: string; at: number }>()
  constructor(private readonly host: ConversationHost, private readonly wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms))) {}

  private session(id: unknown): SessionInfo {
    const session = this.host.sessions().find(row => row.id === id)
    if (!session || !isBrowserAgent(session.agent)) throw new Error('This session has no conversation view.')
    return session
  }

  private async claudeFile(session: SessionInfo): Promise<string | undefined> {
    if (!session.conversation) return
    const env = this.host.env(), root = join(env.CLAUDE_CONFIG_DIR ?? join(env.HOME ?? homedir(), '.claude'), 'projects')
    for (const folder of await names(root)) {
      const file = join(root, folder, session.conversation + '.jsonl')
      if (await stat(file).then(info => info.isFile(), () => false)) return file
    }
  }

  /** Codex names its own records, so match the folder and the time. Two that fit equally well are never guessed. */
  private async codexFile(session: SessionInfo): Promise<string | undefined | 'shared'> {
    const env = this.host.env(), root = join(env.CODEX_HOME ?? join(env.HOME ?? homedir(), '.codex'), 'sessions')
    const real = (path: string) => realpath(path).catch(() => path), directory = this.host.directory(session.id)
    if (!directory) return
    const cwd = await real(directory), started = Date.parse(session.startedAt), taken = new Set(this.records.values()), found: { file: string; id: string }[] = []
    const day = new Date(started), last = new Date(session.endedAt ?? Date.now())
    day.setHours(0, 0, 0, 0)
    for (let n = 0; n < 31 && day <= last; n++, day.setDate(day.getDate() + 1)) {
      const folder = join(root, String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'))
      for (const name of (await names(folder)).sort()) {
        const file = join(folder, name)
        if (!name.endsWith('.jsonl') || taken.has(file)) continue
        const meta = await this.firstRow(file), at = Date.parse(String(meta?.timestamp))
        // A helper that Codex starts by itself has its own record, with an object as its source.
        if (typeof meta?.id !== 'string' || typeof meta.source === 'object' || !(at >= started - 2000) || (session.endedAt && at > Date.parse(session.endedAt))) continue
        if (typeof meta.cwd === 'string' && await real(meta.cwd) === cwd) found.push({ file, id: meta.id })
      }
    }
    if (!found.length) return
    const rivals = this.host.sessions().filter(row => row.id !== session.id && row.agent === 'codex' && !this.records.has(row.id) && this.host.directory(row.id) === directory &&
      (!row.endedAt || Date.parse(row.endedAt) > started))
    if (rivals.length) return 'shared'
    session.conversation = found[0].id
    return found[0].file
  }

  private async firstRow(file: string): Promise<Record<string, unknown> | undefined> {
    try {
      const handle = await open(file)
      try {
        const { buffer, bytesRead } = await handle.read(new Uint8Array(512 * 1024), 0, 512 * 1024, 0)
        const row = JSON.parse(new TextDecoder().decode(buffer.subarray(0, bytesRead)).split('\n', 1)[0])
        return row?.type === 'session_meta' && row.payload && typeof row.payload === 'object' ? row.payload : undefined
      } finally { await handle.close() }
    } catch { return }
  }

  /** Whether a finished session can be opened again by name. */
  async recorded(id: unknown): Promise<boolean> {
    const session = this.host.sessions().find(row => row.id === id)
    if (!session || !isBrowserAgent(session.agent)) return false
    const file = await this.file(session)
    return !!file && file !== 'shared' && !!session.conversation
  }

  private async file(session: SessionInfo): Promise<string | undefined | 'shared'> {
    const known = this.records.get(session.id)
    if (known) return known
    const file = await (session.agent === 'claude' ? this.claudeFile(session) : this.codexFile(session))
    if (file && file !== 'shared') this.records.set(session.id, file)
    return file
  }

  /** Nothing comes back when the record is the one the window already shows. */
  async read(id: unknown, version?: unknown): Promise<ChatView | null> {
    const session = this.session(id), file = await this.file(session)
    if (!file || file === 'shared') {
      const found = file === 'shared' ? 'shared' as const : 'none' as const
      return version === found ? null : { version: found, found, turn: 'idle', items: [], shortened: false }
    }
    const handle = await open(file)
    try {
      const { size, mtimeMs } = await handle.stat(), now = size + '-' + mtimeMs
      if (version === now) return null
      const from = Math.max(0, size - tailBytes)
      const { buffer, bytesRead } = await handle.read(new Uint8Array(size - from), 0, size - from, from)
      const lines = new TextDecoder().decode(buffer.subarray(0, bytesRead)).split('\n')
      if (from) lines.shift()
      const { items, turn } = session.agent === 'claude' ? claudeConversation(lines) : codexConversation(lines)
      return { version: now, found: 'yes', turn: session.endedAt ? 'idle' : turn, items: items.slice(-most), shortened: from > 0 || items.length > most }
    } finally { await handle.close() }
  }

  /** Types the message into the running terminal. While the assistant works it may be asking for a permission, and there
   * Enter would mean yes. So a message goes out only when the last turn is over. */
  async send(id: unknown, message: unknown): Promise<void> {
    const session = this.session(id), text = chatText(message)
    if (session.endedAt || session.status === 'stopping') throw new Error('This session has ended. Resume it first.')
    const view = await this.read(id), before = this.sent.get(session.id)
    if (view?.found !== 'yes') throw new Error('Send the first message in the terminal. The conversation then appears here.')
    if (view.turn !== 'idle') throw new Error('The assistant is still working. If it asks for a permission, answer in the terminal.')
    if (before?.version === view.version && Date.now() - before.at < 5000) throw new Error('The last message is still on its way.')
    this.sent.set(session.id, { version: view.version, at: Date.now() })
    this.host.write(session.id, '\x1b[200~' + text + '\x1b[201~')
    // Give the program time to take in the paste. An Enter in the same write would become part of the text.
    await this.wait(200)
    this.host.write(session.id, '\r')
  }

  /** Escape stops the answer, and says no to an open permission question. */
  stop(id: unknown): void {
    const session = this.session(id)
    if (!session.endedAt) this.host.write(session.id, '\x1b')
  }
}

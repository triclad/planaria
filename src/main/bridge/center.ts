// The Planaria end of the MCP bridge: one private socket per profile, open only while the owner has it switched on.
// Another tool can look at names, hand over a task and read numbers. Every start and every reading is the owner's decision,
// made in this window. Nothing here publishes, buys, deletes, changes an account or returns a credential.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { chmodSync, lstatSync, mkdirSync, unlinkSync } from 'node:fs'
import { createConnection, createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import { cards, type Board, type Source } from '../domain/dashboard'
import { AGENT_KINDS, AGENT_LABELS, type AgentKind, type Product, type SessionInfo, type Workspace } from '../domain/model'
import { callerName, parseBridgeArgs, type BridgeCall, type BridgeReply } from './tools'

export interface BridgeHost {
  profile: string
  products(): Product[]
  workspaces(product: string): Workspace[]
  sessions(): SessionInfo[]
  agents(): Promise<Record<AgentKind, boolean>>
  services(): { id: string; status: string }[]
  start(product: string, options: { worktree?: string; name: string; agent: AgentKind; prompt: string; env: Record<string, string> }): Promise<{ workspace: Workspace; session: SessionInfo }>
  read(product: string, source: Source, from: string): Promise<Board>
  tasks(product: string): Promise<object[]>
  addTask(product: string, task: { title: string; detail: string; follows?: string }): Promise<unknown>
  /** When versions went online, newest first. */
  versions(product: string): { at: number; label: string }[]
  /** False while no window can show the question. */
  ready(): boolean
  approve(title: string, detail: string): Promise<boolean>
  text(key: string, params?: Record<string, string | number>): string
}
interface Task {
  id: string
  code: string
  agent: AgentKind
  product: string
  depth: number
  state: 'waiting for the owner' | 'declined by the owner' | 'could not start' | 'working' | 'done'
  worktree?: { id: string; branch: string; path: string }
  session?: string
  result?: string
}
export class BridgeError extends Error {}
const need: (ok: unknown, message: string) => asserts ok = (ok, message) => { if (!ok) throw new BridgeError(message) }
const running = 4, kept = 50, chain = 2

/** Short on purpose: macOS cuts socket paths at 104 bytes. */
export function socketPath(dir: string, profile: string) {
  return join(dir, createHash('sha256').update(profile).digest('hex').slice(0, 12) + '.sock')
}

export class AgentBridge {
  private server?: Server
  private readonly open = new Set<Socket>()
  private readonly tasks = new Map<string, Task>()
  private readonly readings = new Map<string, Promise<string>>()
  private readonly waiting = new Set<() => void>()
  private asking = false
  constructor(readonly path: string, private readonly host: BridgeHost, private readonly patience = 40_000) {}
  get on() { return !!this.server }

  async start(): Promise<void> {
    if (this.server) return
    need(Buffer.byteLength(this.path) <= 100, 'The folder for the connection has too long a path.')
    const dir = join(this.path, '..')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700)
    const server = createServer({ allowHalfOpen: true }, socket => { this.serve(socket) })
    this.server = server
    try {
      // A crash leaves the file behind. A second Planaria must not take the connection from the first.
      need(!await answers(this.path), 'Another open Planaria already answers for this profile.')
      try { if (lstatSync(this.path).isSocket()) unlinkSync(this.path) } catch { /* nothing left behind */ }
      await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(this.path, resolve) })
      chmodSync(this.path, 0o600)
    } catch (error) { this.server = undefined; server.close(); throw error }
  }
  stop() {
    this.server?.close()
    this.server = undefined
    for (const socket of this.open) socket.destroy()
    this.news()
  }
  /** A session started, changed or ended. */
  sessionsChanged() { this.news() }
  private news() { for (const wake of [...this.waiting]) wake() }

  private serve(socket: Socket) {
    let body = '', asked = false
    this.open.add(socket)
    const gone = new AbortController()
    socket.setEncoding('utf8')
    socket.on('error', () => socket.destroy())
    socket.on('close', () => { this.open.delete(socket); gone.abort() })
    socket.on('data', chunk => {
      if (asked) return
      body += chunk
      if (body.length > 64 * 1024) { socket.destroy(); return }
      const end = body.indexOf('\n')
      if (end < 0) return
      asked = true
      void this.reply(body.slice(0, end), gone.signal).then(reply => { if (!socket.destroyed) socket.end(JSON.stringify(reply)) })
    })
  }
  private async reply(line: string, gone: AbortSignal): Promise<BridgeReply> {
    try {
      const { tool, args, from, code } = JSON.parse(line)
      const asked = parseBridgeArgs(tool, args)
      need(asked, 'Unknown tool or arguments.')
      return { text: await this.call({ ...asked, from: callerName(from), code: typeof code === 'string' ? code : '' }, gone) }
    } catch (error) {
      // Messages written for the owner's window can name an account or a folder. Only the ones written here go out.
      return { isError: true, text: error instanceof BridgeError ? error.message : 'Planaria could not do this. The owner sees more in the Planaria window.' }
    }
  }

  private async call({ tool, args, from, code }: BridgeCall, gone: AbortSignal): Promise<string> {
    const own = code ? [...this.tasks.values()].find(task => task.code === code) : undefined
    if (tool === 'status') return this.status()
    if (tool === 'read_task') return this.readTask(args.task, gone)
    if (tool === 'read_dashboard') return this.dashboard(args.product, args.source as Source, own ? AGENT_LABELS[own.agent] : from, gone)
    if (tool === 'list_tasks' || tool === 'add_task') {
      need(this.host.products().some(row => row.id === args.product), 'Unknown product. Take the id from status.')
      if (tool === 'list_tasks') return JSON.stringify({ tasks: await this.host.tasks(args.product) }, null, 1)
      await this.host.addTask(args.product, { title: args.title, detail: args.detail, follows: args.follows }).catch(() => { throw new BridgeError('Not written down. Use one plain line as the title, a task id from list_tasks, and do not fill the list: at most 20 open tasks may come from assistants.') })
      return 'Written down. The owner decides about it in Planaria.'
    }
    if (tool === 'report_result') {
      need(own, 'This session has no task from Planaria. Answer in your own conversation.')
      own.result = args.result
      own.state = 'done'
      this.news()
      return 'Delivered. The one who asked can read it now.'
    }
    return this.startTask(args, own ? AGENT_LABELS[own.agent] : from, own)
  }

  private async status() {
    const agents = await this.host.agents()
    return JSON.stringify({
      profile: this.host.profile,
      products: this.host.products().map(({ id, name }) => ({ id, name, worktrees: this.host.workspaces(id).map(w => ({ id: w.id, name: w.name, branch: w.branch })) })),
      codingTools: AGENT_KINDS.filter(agent => agents[agent]),
      services: this.host.services().map(({ id, status }) => ({ id, status })),
      tasks: [...this.tasks.values()].map(task => ({ task: task.id, product: task.product, agent: task.agent, state: this.state(task) }))
    }, null, 1)
  }

  private state(task: Task): string {
    if (task.state !== 'working') return task.state
    const session = this.host.sessions().find(row => row.id === task.session)
    if (!session || session.endedAt) return 'ended without a result'
    return session.status === 'waiting' ? 'waiting for an answer in its window' : 'working'
  }
  private live(task: Task) { return task.state === 'waiting for the owner' || (task.state === 'working' && this.state(task) !== 'ended without a result') }

  private async startTask(args: Record<string, string>, from: string, parent?: Task) {
    const agent = args.agent as AgentKind
    const agents = await this.host.agents()
    const product = this.host.products().find(row => row.id === args.product)
    need(product, 'Unknown product. Take the id from status.')
    need(agents[agent], AGENT_LABELS[agent] + ' is not installed here.')
    const worktree = args.worktree ? this.host.workspaces(product.id).find(row => row.id === args.worktree) : undefined
    need(!args.worktree || worktree, 'Unknown worktree of this product. Take the id from status.')
    // Control characters could hide part of the task from the owner, or act in the terminal.
    need(!/[\x00-\x08\x0b-\x1f\x7f-\x9f]|\p{Bidi_Control}/u.test(args.task + (args.name ?? '')), 'Use plain text for the task.')
    const depth = (parent?.depth ?? 0) + 1
    need(depth <= chain, 'This task was itself handed over twice. Do the work here, or report what is missing.')
    need([...this.tasks.values()].filter(row => this.live(row)).length < running, 'Four handed tasks are open. Wait for one to end.')
    need(this.host.ready(), 'No Planaria window of this profile is open to ask the owner. Ask them to open it.')
    need(!this.asking, 'The owner is still deciding about another task. Try again in a minute.')
    const task: Task = { id: randomUUID().slice(0, 8), code: randomBytes(18).toString('base64url'), agent, product: product.id, depth, state: 'waiting for the owner' }
    this.tasks.set(task.id, task)
    for (const old of this.tasks.values()) { if (this.tasks.size <= kept) break; if (!this.live(old)) this.tasks.delete(old.id) }
    this.asking = true
    void this.decide(task, args, product, from, worktree).catch(() => { task.state = 'could not start' }).finally(() => { this.asking = false; this.news() })
    return JSON.stringify({ task: task.id, state: 'waiting for the owner', next: 'The owner sees the question in Planaria. Call read_task with this id.' })
  }
  private async decide(task: Task, args: Record<string, string>, product: Product, from: string, worktree?: Workspace) {
    const t = this.host.text
    const yes = await this.host.approve(t('Let {from} hand a task to {agent}?', { from, agent: AGENT_LABELS[task.agent] }), [
      this.host.profile + ' · ' + product.name + ' · ' + (worktree ? worktree.name + ' (' + worktree.branch + ')' : t('new worktree')), '',
      args.task, '', t('A new session starts and uses your {agent} plan. You can watch it and stop it at any time.', { agent: AGENT_LABELS[task.agent] })].join('\n'))
    if (!yes) { task.state = 'declined by the owner'; return }
    // The switch, the product or the worktree can be gone after a long look at the question.
    const same = this.host.products().some(row => row.id === product.id && row.repoPath === product.repoPath) &&
      (!worktree || this.host.workspaces(product.id).some(row => row.id === worktree.id && row.path === worktree.path))
    if (!this.server || !same) { task.state = 'could not start'; return }
    const { workspace, session } = await this.host.start(product.id, {
      worktree: worktree?.id, name: args.name ?? 'handed-task', agent: task.agent, env: { PLANARIA_TASK_CODE: task.code },
      prompt: args.task + '\n\nThis task was handed over through Planaria by ' + from + ', which cannot see this session. ' +
        'Do not commit credentials, publish, buy or delete anything on its behalf. When you are finished, call report_result of the planaria MCP server once with what changed, what you checked and what is open.'
    })
    task.worktree = { id: workspace.id, branch: workspace.branch, path: workspace.path }
    task.session = session.id
    if (task.state === 'waiting for the owner') task.state = 'working'
  }

  private async readTask(id: string, gone: AbortSignal) {
    const task = this.tasks.get(id)
    need(task, 'Unknown task. Tasks are kept until Planaria closes.')
    await this.until(() => !this.live(task), gone)
    const state = this.state(task)
    return JSON.stringify({ task: task.id, agent: task.agent, product: task.product, state, worktree: task.worktree, result: task.result,
      ...(state === 'ended without a result' ? { next: 'Look at the branch for changes, or ask the owner.' } : this.live(task) ? { next: 'Call read_task again.' } : {}) })
  }

  /** The owner may take longer than the caller's patience. The same call then picks the same reading up again. */
  private async dashboard(id: string, source: Source, from: string, gone: AbortSignal) {
    need(this.host.products().some(row => row.id === id), 'Unknown product. Take the id from status.')
    // Each caller asks for itself: what the owner allowed for one tool is not handed to another.
    const key = [id, source, from].join(' ')
    let reading = this.readings.get(key)
    if (!reading) {
      need(this.host.ready(), 'No Planaria window of this profile is open to ask the owner. Ask them to open it.')
      const started = this.host.read(id, source, from).then(board => boardText(board, this.host.versions(id)), () => { throw new BridgeError('No numbers. The owner declined, or the source is not set up under Analytics in Planaria.') })
      reading = started
      this.readings.set(key, started)
      // Numbers nobody came back for are not kept as if they were fresh.
      const forget = () => { setTimeout(() => { if (this.readings.get(key) === started) this.readings.delete(key) }, 300_000).unref() }
      started.then(forget, forget)
    }
    let settled = false
    const done = () => { settled = true; this.news() }
    reading.then(done, done)
    await this.until(() => settled, gone)
    if (!settled) return 'The owner has not answered yet, or the numbers are still loading. Call read_dashboard again.'
    this.readings.delete(key)
    return reading
  }

  private until(settled: () => boolean, gone: AbortSignal): Promise<void> {
    if (settled() || gone.aborted) return Promise.resolve()
    return new Promise(resolve => {
      const end = () => { clearTimeout(timer); this.waiting.delete(wake); gone.removeEventListener('abort', end); resolve() }
      const wake = () => { if (settled() || !this.server) end() }
      const timer = setTimeout(end, this.patience)
      this.waiting.add(wake)
      gone.addEventListener('abort', end)
    })
  }
}

const answers = (path: string) => new Promise<boolean>(done => {
  const probe = createConnection(path, () => { probe.destroy(); done(true) })
  probe.on('error', () => done(false))
})

export function boardText(board: Board, versions?: { at: number; label: string }[]): string {
  return JSON.stringify({ source: board.source, days: board.days, readAt: new Date(board.at).toISOString(), notes: board.notes, ...(board.timeZone ? { timeZone: board.timeZone } : {}),
    ...(versions ? { versions: versions.slice(0, 10).map(({ at, label }) => ({ online: new Date(at).toISOString(), label })) } : {}),
    totals: board.totals.map(({ metric, value, before }) => ({ metric, value, periodBefore: before })),
    ...(board.until ? { numbersUpTo: board.until } : {}),
    cards: board.cards.map(card => ({ card: cards[card.id].title, columns: card.metrics, rows: card.rows.map(row => [row.label, ...row.values]), cut: card.more })) })
}

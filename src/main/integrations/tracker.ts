import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkTaskText } from '../domain/task-editor'
import type { Finding } from '../domain/insights'
import { languageNames, translate, type Language, type Parameters } from '../domain/language'
import { trackerMessages } from '../domain/locales/tracker'
import type { Marker } from '../domain/loop'
import { AGENT_KINDS, type AgentKind, type Product, type SessionInfo, type Workspace } from '../domain/model'
import { findingTask, fresh, outcomes, parseDraft, parseTracker, stageOf, workPrompt, type Origin, type Row, type Task, type Trace, type TrackerFile, type TrackerView } from '../domain/tracker'
import { boundedFile, digest, ReleaseError, requireRelease } from '../release/manifest'
import type { Git } from '../workspaces/worktrees'
import { createIssue, findIssue, readIssue, readPull, readRepo, type GitHubCall } from './issues'

export interface TrackerHost {
  language(): Language
  product(id: string): Product | undefined
  workspaces(product: string): Workspace[]
  sessions(): SessionInfo[]
  versions(product: string): Marker[]
  repo(product: string): string | undefined
  start(product: string, options: { worktree?: string; name: string; agent: AgentKind; prompt: string }): Promise<{ workspace: Workspace; session: SessionInfo }>
  approve(title: string, detail: string): Promise<boolean>
  open(url: string): Promise<void>
  changed(): void
  git: Git
  github: GitHubCall
}
const kept = 300, fromAssistants = 20, atOnce = 5

/** Tasks of each product, and what holds them together. The file has titles and links, and for a problem in the
 * numbers the one or two figures it rests on. Whole readings are never kept. */
export class TrackerCenter {
  private queue: Promise<unknown> = Promise.resolve()
  constructor(private root: string, private host: TrackerHost, private now: () => number = Date.now) {}
  private text(key: string, params?: Parameters) { return translate(this.host.language(), trackerMessages, key, params) }

  private product(id: string): Product {
    const product = this.host.product(id)
    requireRelease(product, 'Unknown product in this profile.')
    return product
  }
  // The same rule as for dashboards: a product added again under an old name starts empty.
  private path({ id, repoPath, addedAt }: Product) { return join(this.root, 'tasks', digest(JSON.stringify([id, repoPath, addedAt])) + '.json') }
  private file(product: Product): TrackerFile {
    const path = this.path(product)
    if (!existsSync(path)) return { tasks: [] }
    try { return parseTracker(JSON.parse(boundedFile(path, 2 * 1024 ** 2))) } catch { throw new ReleaseError('Invalid task list. Check the product’s file in the profile tasks folder.') }
  }
  private save(product: Product, file: TrackerFile) {
    const path = this.path(product), temp = path + '.' + randomUUID()
    mkdirSync(join(this.root, 'tasks'), { recursive: true, mode: 0o700 })
    writeFileSync(temp, JSON.stringify(file), { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  }
  private patch(product: Product, id: string, change: Partial<Task>) {
    const file = this.file(product)
    this.save(product, { ...file, tasks: file.tasks.map(row => row.id === id ? { ...row, ...change } : row) })
  }
  private task(product: Product, id: unknown): Task {
    const task = this.file(product).tasks.find(row => row.id === id)
    requireRelease(task, 'Unknown task.')
    return task
  }
  /** GitHub is asked for one thing after another, so that two clicks cannot file the same task twice. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.catch(() => {})
    return next
  }

  private async trace(task: Task, workspaces: Workspace[], sessions: SessionInfo[]): Promise<Trace | undefined> {
    if (!task.worktree) return undefined
    const workspace = workspaces.find(row => row.id === task.worktree!.id)
    if (!workspace || !existsSync(workspace.path)) return { exists: false, ahead: 0, changed: 0 }
    const live = sessions.filter(row => row.workspaceId === workspace.id && row.agent !== 'shell' && !row.endedAt)
    const [ahead, status] = await Promise.all([this.host.git(['rev-list', '--count', workspace.baseRef + '..HEAD'], workspace.path).catch(() => '0'), this.host.git(['status', '--porcelain'], workspace.path).catch(() => '')])
    return { exists: true, ahead: Number(ahead.trim()) || 0, changed: status.split('\n').filter(Boolean).length, ...(live.length ? { session: live.some(row => row.status === 'waiting') ? 'waiting' : 'working' } : {}) }
  }
  async view(id: string): Promise<TrackerView> {
    const product = this.product(id), { tasks, repo, auto } = this.file(product)
    const workspaces = this.host.workspaces(id), sessions = this.host.sessions(), suggested = this.host.repo(id)
    const traces = await Promise.all(tasks.map(task => task.outcome ? undefined : this.trace(task, workspaces, sessions)))
    const worked = tasks.filter((task, i) => !task.worked && traces[i]?.ahead).map(task => task.id)
    if (worked.length) { const file = this.file(product); this.save(product, { ...file, tasks: file.tasks.map(row => worked.includes(row.id) ? { ...row, worked: true } : row) }) }
    const held = new Set(tasks.map(task => task.worktree?.id))
    return { repo, auto: !!auto, ...(suggested ? { suggested } : {}), loose: workspaces.filter(row => !held.has(row.id) && !row.starter).map(({ id, name, branch }) => ({ id, name, branch })),
      tasks: tasks.map((task, i): Row => ({ ...task, stage: stageOf(task, traces[i]), ...(traces[i] ? { trace: traces[i] } : {}) })) }
  }
  private done(id: string) { this.host.changed(); return this.view(id) }

  private insert(product: Product, drafts: (Pick<Task, 'title' | 'detail' | 'origin'> & Partial<Task>)[]): Task[] {
    const file = this.file(product)
    const added = drafts.map((draft): Task => ({ ...draft, id: randomUUID(), at: this.now() }))
    // Old finished work makes room. Open work never disappears by itself.
    const tasks = [...added, ...file.tasks]
    for (let i = tasks.length - 1; i >= 0 && tasks.length > kept; i--) if (tasks[i].outcome) tasks.splice(i, 1)
    requireRelease(tasks.length <= kept, 'Finish or drop some tasks first.')
    this.save(product, { ...file, tasks })
    return added
  }
  private draft(input: unknown) {
    try {
      const draft = parseDraft(input)
      checkTaskText(draft.title + '\n' + draft.detail)
      return draft
    } catch (error) { throw new ReleaseError((error as Error).message) }
  }
  async add(id: string, input: unknown, parent?: unknown, origin: Origin = 'owner'): Promise<TrackerView> {
    const product = this.product(id), draft = this.draft(input)
    if (origin === 'assistant') requireRelease(this.file(product).tasks.filter(row => row.origin === origin && !row.outcome).length < fromAssistants, 'Too many open tasks came from assistants. The owner must look at them first.')
    this.insert(product, [{ ...draft, origin, ...(parent === undefined ? {} : { parent: this.task(product, parent).id }) }])
    return this.done(id)
  }
  /** Edits stay local. They do not post to an issue or send keystrokes to a running session. */
  async edit(id: string, task: unknown, input: unknown): Promise<TrackerView> {
    const product = this.product(id), row = this.task(product, task)
    this.patch(product, row.id, this.draft(input))
    return this.done(id)
  }
  /** A task workflow is tied to its product and branch. Recheck after an
   * approval or async Git operation, before attaching or launching anything. */
  workflowTarget(id: string, task: unknown, work: string | null) {
    const row = this.task(this.product(id), task)
    requireRelease(!row.outcome, 'This task is closed. Open it again first.')
    requireRelease((row.worktree?.id ?? null) === work, 'Choose a worktree that no task holds.')
  }

  bindWorkflow(id: string, task: unknown, workspace: Workspace) {
    this.workflowTarget(id, task, null)
    const product = this.product(id)
    requireRelease(workspace.productId === id && this.host.workspaces(id).some(w => w.id === workspace.id) &&
      !this.file(product).tasks.some(row => row.worktree?.id === workspace.id), 'Choose a worktree that no task holds.')
    this.patch(product, this.task(product, task).id, { worktree: { id: workspace.id, branch: workspace.branch } })
    this.host.changed()
  }

  /** Take a worktree that was started another way into the list. */
  async adopt(id: string, worktree: unknown): Promise<TrackerView> {
    const product = this.product(id), found = this.host.workspaces(id).find(row => row.id === worktree)
    requireRelease(found && !this.file(product).tasks.some(row => row.worktree?.id === found.id), 'Choose a worktree that no task holds.')
    this.insert(product, [{ title: found.name.slice(0, 120), detail: '', origin: 'owner', worktree: { id: found.id, branch: found.branch } }])
    return this.done(id)
  }

  // ── GitHub ──────────────────────────────────────────────────────────────────────────────────────────────────
  /** Where issues go, and whether findings go there by themselves. The one lasting permission here, so the dialog says all of it. */
  settings(id: string, repo: unknown, auto: unknown): Promise<TrackerView> {
    return this.inTurn(async () => {
      const product = this.product(id), before = this.file(product)
      const { repo: _repo, auto: _auto, ...rest } = before
      if (repo === null || repo === '') { this.save(product, { ...rest, ...(auto === true ? { auto: true } : {}) }); return this.done(id) }
      const facts = await readRepo(this.host.github, String(repo))
      if (auto === true && !(before.auto && before.repo === facts.repo)) requireRelease(await this.host.approve(this.text('Create issues by themselves in {repo}?', { repo: facts.repo }), [
        product.name + ' · ' + facts.repo + ' · ' + this.text(facts.private ? 'Private repository' : 'Public repository'), '',
        this.text('After each reading of the numbers, Planaria creates one issue for each new problem, at most {count} at a time, without asking again.', { count: atOnce }),
        this.text(facts.private ? 'The issue names the figures it rests on. Everyone with access to the repository can read them.' : 'Everyone can read this repository, so the figures are left out of the issue.'),
        this.text('You can switch this off here at any time.')].join('\n')), 'Cancelled. Nothing was changed.')
      this.save(product, { ...this.file(product), repo: facts.repo, auto: auto === true ? true : undefined })
      return this.done(id)
    })
  }
  private async send(product: Product, task: Task, repo: string, text: { title: string; detail: string }) {
    const known = task.filing ? await findIssue(this.host.github, repo, task.id) : undefined
    this.patch(product, task.id, { filing: true })
    this.patch(product, task.id, { issue: known ?? await createIssue(this.host.github, repo, { id: task.id, ...text }), filing: undefined })
  }
  /** One issue, after the owner has seen its whole text. */
  issue(id: string, task: unknown): Promise<TrackerView> {
    return this.inTurn(async () => {
      const product = this.product(id), row = this.task(product, task), { repo } = this.file(product)
      requireRelease(repo, 'Choose the GitHub repository first.')
      requireRelease(!row.issue, 'This task has an issue already.')
      const facts = await readRepo(this.host.github, repo)
      requireRelease(await this.host.approve(this.text('Create an issue in {repo}?', { repo: facts.repo }), [this.text(facts.private ? 'Private repository' : 'Public repository: everyone can read this.'), '', row.title, '', row.detail].join('\n')), 'Cancelled. Nothing was changed.')
      await this.send(product, this.task(product, task), facts.repo, row)
      return this.done(id)
    })
  }
  /** After a reading in the window. Problems become tasks when the owner switched that on, and issues where a repository is chosen. */
  found(id: string, list: Finding[]): Promise<number> {
    return this.inTurn(async () => {
      const product = this.product(id), { auto, repo, tasks } = this.file(product)
      const wanted = auto ? fresh(list, tasks, this.now()).slice(0, atOnce) : []
      if (!wanted.length) return 0
      const added = this.insert(product, wanted.map(row => ({ ...findingTask(row, (key, params) => this.text(key, params)), origin: 'numbers' as const, key: row.key })))
      try {
        if (repo) {
          const facts = await readRepo(this.host.github, repo)
          for (const [i, task] of added.entries()) await this.send(product, task, facts.repo, findingTask(wanted[i], (key, params) => this.text(key, params), facts.private))
        }
      } finally { this.host.changed() }
      return added.length
    })
  }
  /** Turn one finding into a task by hand. */
  async take(id: string, finding: Finding): Promise<TrackerView> {
    const product = this.product(id)
    requireRelease(!this.file(product).tasks.some(row => row.key === finding.key && !row.outcome), 'This is on the list already.')
    this.insert(product, [{ ...findingTask(finding, (key, params) => this.text(key, params)), origin: 'numbers', key: finding.key }])
    return this.done(id)
  }
  /** Read what became of the issues and pull requests. A closed issue finishes a task without a worktree. With one, the change may still have to go online. */
  sync(id: string): Promise<TrackerView> {
    return this.inTurn(async () => {
      const product = this.product(id), { tasks, repo } = this.file(product)
      for (const task of tasks.filter(row => !row.outcome && (row.issue || (repo && row.worktree))).slice(0, 40)) {
        const issue = task.issue && await readIssue(this.host.github, task.issue)
        const home = task.issue?.repo ?? repo
        const pull = home && task.worktree ? await readPull(this.host.github, home, task.worktree.branch) : undefined
        const ended = issue?.state === 'closed' && !task.worktree && !task.marker
        this.patch(product, task.id, { ...(issue ? { issue } : {}), ...(pull ? { pull } : {}), ...(ended ? { outcome: 'done', ended: this.now() } : {}) })
      }
      return this.done(id)
    })
  }

  // ── Work ────────────────────────────────────────────────────────────────────────────────────────────────────
  /** An assistant starts on it, in the task's own worktree if it has one, otherwise in a new one. */
  async start(id: string, task: unknown, agent: unknown): Promise<{ view: TrackerView; session: string }> {
    const product = this.product(id), row = this.task(product, task), kind = AGENT_KINDS.find(value => value === agent)
    requireRelease(kind, 'Choose an assistant.')
    requireRelease(!row.outcome, 'This task is closed. Open it again first.')
    const own = row.worktree && this.host.workspaces(id).find(entry => entry.id === row.worktree!.id && existsSync(entry.path))
    requireRelease(!own || !this.host.sessions().some(entry => entry.workspaceId === own.id && entry.agent !== 'shell' && !entry.endedAt), 'An assistant already works on this task.')
    const parent = row.parent && this.file(product).tasks.find(entry => entry.id === row.parent)?.title
    const { workspace, session } = await this.host.start(id, { worktree: own?.id, name: (row.issue ? 'issue-' + row.issue.number + '-' : 'task-') + row.title, agent: kind,
      prompt: workPrompt({ ...row, parent: parent || undefined, language: languageNames[this.host.language()] }) })
    this.patch(product, row.id, { worktree: { id: workspace.id, branch: workspace.branch } })
    return { view: await this.done(id), session: session.id }
  }
  async update(id: string, task: unknown, input: unknown): Promise<TrackerView> {
    const product = this.product(id), row = this.task(product, task)
    const { marker, outcome } = (input && typeof input === 'object' ? input : {}) as { marker?: unknown; outcome?: unknown }
    if (marker !== undefined) {
      const chosen = marker === null ? undefined : this.host.versions(id).find(entry => entry.id === marker && entry.at >= row.at)?.id
      requireRelease(marker === null || chosen, 'Choose a version that went online after this task was written down.')
      this.patch(product, row.id, { marker: chosen })
    }
    if (outcome !== undefined) {
      const end = outcome === null ? undefined : outcomes.find(value => value === outcome)
      requireRelease(outcome === null || end, 'Choose what became of this task.')
      this.patch(product, row.id, { outcome: end, ended: end && this.now() })
    }
    return this.done(id)
  }
  open(id: string, task: unknown, what: unknown): Promise<void> {
    const product = this.product(id), { issue, pull } = this.task(product, task), repo = issue?.repo ?? this.file(product).repo
    const number = what === 'pull' ? pull?.number : issue?.number
    requireRelease(repo && number, 'This task has no page on GitHub yet.')
    return this.host.open('https://github.com/' + repo + (what === 'pull' ? '/pull/' : '/issues/') + number)
  }
  /** For other coding tools: open work, without anything about accounts. */
  async list(id: string) {
    const { tasks } = await this.view(id)
    return tasks.filter(row => !row.outcome).slice(0, 50).map(row => ({ task: row.id, title: row.title, ...(row.origin === 'numbers' ? { detail: 'The owner sees the figures in Planaria. Ask for them with read_dashboard.' } : { detail: row.detail }), stage: row.stage, writtenBy: row.origin, ...(row.parent ? { follows: row.parent } : {}),
      ...(row.issue ? { issue: row.issue.repo + '#' + row.issue.number } : {}), ...(row.worktree ? { worktree: row.worktree.id, branch: row.worktree.branch } : {}) }))
  }
}

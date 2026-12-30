import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boardText } from '../bridge/center'
import { quickSources, type Board, type QuickSource } from '../domain/dashboard'
import { translate, type Language } from '../domain/language'
import { dashboardMessages } from '../domain/locales/dashboard'
import { changePrompt, endings, parseGoal, parseLoop, parseMarker, plainLine, type Comparison, type Ending, type Goal, type LoopFile, type LoopView, type Marker } from '../domain/loop'
import { AGENT_KINDS, AGENT_LABELS, type AgentKind, type Product, type SessionInfo, type Workspace } from '../domain/model'
import { boundedFile, digest, ReleaseError, requireRelease } from '../release/manifest'

export interface LoopHost {
  language(): Language
  product(id: string): Product | undefined
  /** Versions the launch guide put online and checked there, with their exact times. */
  published(product: Product): Marker[]
  read(product: string, source: QuickSource, reader: string, also: string): Promise<Board>
  compare(product: string, source: QuickSource, goal: Goal, marker: Marker, markers: Marker[], now: number): Promise<Comparison>
  start(product: string, name: string, agent: AgentKind, prompt: string): Promise<{ workspace: Workspace; session: SessionInfo }>
  changed(): void
}
const kept = 100
const languages: Record<Language, string> = { en: 'English', 'zh-CN': 'Simplified Chinese', 'zh-TW': 'Traditional Chinese' }

/** Versions, the changes asked for because of the numbers, and what became of them. No numbers are stored. */
export class LoopCenter {
  constructor(private root: string, private host: LoopHost, private now: () => number = Date.now) {}

  private product(id: string): Product {
    const product = this.host.product(id)
    requireRelease(product, 'Unknown product in this profile.')
    return product
  }
  // The same rule as for dashboards: a product added again under an old name starts empty.
  private path({ id, repoPath, addedAt }: Product) { return join(this.root, 'loops', digest(JSON.stringify([id, repoPath, addedAt])) + '.json') }
  private file(product: Product): LoopFile {
    const path = this.path(product)
    if (!existsSync(path)) return { markers: [], changes: [] }
    try { return parseLoop(JSON.parse(boundedFile(path, 262_144))) } catch { throw new ReleaseError('Invalid version notes. Check the product’s file in the profile loops folder.') }
  }
  private save(product: Product, file: LoopFile): LoopView {
    const path = this.path(product), temp = path + '.' + randomUUID()
    mkdirSync(join(this.root, 'loops'), { recursive: true, mode: 0o700 })
    writeFileSync(temp, JSON.stringify(file), { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
    this.host.changed()
    return this.show(product, file)
  }
  private show(product: Product, file: LoopFile): LoopView {
    return { changes: file.changes, markers: [...file.markers, ...this.host.published(product)].sort((a, b) => b.at - a.at) }
  }
  view(id: string): LoopView { const product = this.product(id); return this.show(product, this.file(product)) }

  /** A version that went online without the launch guide. */
  mark(id: string, input: unknown): LoopView {
    const product = this.product(id), file = this.file(product)
    let marker: Pick<Marker, 'at' | 'label'>
    try { marker = parseMarker(input, this.now()) } catch (error) { throw new ReleaseError((error as Error).message) }
    requireRelease(file.markers.length < kept, 'Remove an old version first.')
    return this.save(product, { ...file, markers: [...file.markers, { ...marker, id: randomUUID(), from: 'owner' }] })
  }
  unmark(id: string, marker: unknown): LoopView {
    const product = this.product(id), file = this.file(product)
    requireRelease(file.markers.some(row => row.id === marker), 'Only versions you added can be removed.')
    return this.save(product, { markers: file.markers.filter(row => row.id !== marker), changes: file.changes.map(({ marker: used, ...change }) => ({ ...change, ...(used && used !== marker ? { marker: used } : {}) })) })
  }

  private aim(source: unknown, goal: unknown): { source: QuickSource; goal: Goal } {
    const from = quickSources.find(value => value === source)
    requireRelease(from, 'Choose Google Analytics or PostHog.')
    try { return { source: from, goal: parseGoal(goal) } } catch (error) { throw new ReleaseError((error as Error).message) }
  }
  compare(id: string, source: unknown, goal: unknown, marker: unknown): Promise<Comparison> {
    const { markers } = this.view(id), chosen = markers.find(row => row.id === marker)
    requireRelease(chosen, 'Choose a version first.')
    const aim = this.aim(source, goal)
    return this.host.compare(id, aim.source, aim.goal, chosen, markers, this.now())
  }

  /** One yes covers what the dialog lists: this reading goes to this assistant, which starts in a new worktree. */
  async propose(id: string, source: unknown, goal: unknown, agent: unknown, text: unknown): Promise<{ view: LoopView; session: string }> {
    const product = this.product(id), aim = this.aim(source, goal), idea = plainLine(text, 300)
    const kind = AGENT_KINDS.find(value => value === agent)
    requireRelease(kind, 'Choose an assistant.')
    requireRelease(idea !== undefined, 'Keep your idea to one line of up to 300 characters.')
    requireRelease(this.file(product).changes.length < kept, 'Too many changes are listed for this product.')
    const t = (key: string, params?: Record<string, string>) => translate(this.host.language(), dashboardMessages, key, params)
    const board = await this.host.read(id, aim.source, AGENT_LABELS[kind], '\n' + t('{agent} then starts in a new worktree and gets these numbers and your version list. They go to the AI provider behind it, and it uses your plan.', { agent: AGENT_LABELS[kind] }) +
      ' ' + t('It proposes one change and waits for your yes. Nothing is published.'))
    const versions = JSON.stringify(this.view(id).markers.slice(0, 10).map(({ at, label }) => [new Date(at).toISOString(), label]))
    const { workspace, session } = await this.host.start(id, 'next-change', kind, changePrompt({ goal: aim.goal, idea, versions, numbers: boardText(board), language: languages[this.host.language()] }))
    // The session runs whatever happens to the list, so it is read again: a version can have been added meanwhile.
    const file = this.file(product)
    const view = this.save(product, { ...file, changes: [{ id: randomUUID(), at: this.now(), ...aim, idea, workspace: workspace.id, branch: workspace.branch }, ...file.changes] })
    return { view, session: session.id }
  }

  /** The owner says with which version a change went online, and later what became of it. */
  update(id: string, change: unknown, input: unknown): LoopView {
    const product = this.product(id), file = this.file(product)
    const { marker, ending } = (input && typeof input === 'object' ? input : {}) as { marker?: unknown; ending?: unknown }
    const row = file.changes.find(entry => entry.id === change)
    requireRelease(row, 'Unknown change.')
    const { marker: before, ending: last, ...rest } = row
    const chosen = marker === undefined ? before : marker === null ? undefined : this.show(product, file).markers.find(entry => entry.id === marker && entry.at >= row.at)?.id
    requireRelease(marker === undefined || marker === null || chosen, 'Choose a version that went online after this change was started.')
    const end = ending === undefined ? last : ending === null ? undefined : endings.find(value => value === ending)
    requireRelease(ending === undefined || ending === null || end, 'Choose what became of this change.')
    requireRelease(!end || end === 'dropped' || chosen, 'Say first with which version it went online.')
    return this.save(product, { ...file, changes: file.changes.map(entry => entry === row ? { ...rest, ...(chosen ? { marker: chosen } : {}), ...(end ? { ending: end as Ending } : {}) } : entry) })
  }

  /** For the journey: versions known, and changes that were carried through to a decision. */
  progress(product: Product): { versions: number; open: number; closed: number } | undefined {
    try {
      const { markers, changes } = this.view(product.id)
      const closed = changes.filter(row => row.ending && row.ending !== 'dropped').length
      return { versions: markers.length, open: changes.filter(row => !row.ending).length, closed }
    } catch { return undefined }
  }
}

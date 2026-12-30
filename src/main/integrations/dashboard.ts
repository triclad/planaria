import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cards, changeKey, defaultBoard, describeReport, liveEvery, liveMinutes, parseBoard, parseChange, parsePlace, parseQuestion, parseReports, parseSaved, posthogSite, questionLimit, quickSources, sameplace, sources,
  type Answer, type Board, type BoardSettings, type BoardView, type CardId, type Ga4Catalog, type Ga4Change, type Ga4Setup, type Live, type OwnResult, type PosthogPlace, type QuickSource, type Source } from '../domain/dashboard'
import type { NativeIdentity } from '../domain/accounts'
import type { Ga4Binding } from '../domain/ga4'
import { findings, reportText, type Finding } from '../domain/insights'
import { translate, type Language, type Parameters } from '../domain/language'
import { dashboardMessages } from '../domain/locales/dashboard'
import { compareVersion, oldest, type Comparison, type Goal, type Marker } from '../domain/loop'
import type { Product } from '../domain/model'
import { boundedFile, digest, ReleaseError, requireRelease } from '../release/manifest'
import type { ProfileRuntime } from '../terminals/profile-env'
import { askQuestion, prepareBoard, prepareQuestion, readBigquery, type BigqueryAccess } from './bigquery'
import { applyGa4Setup, bigqueryToken, ga4Loop, readerOutside, readGa4Board, readGa4Catalog, readGa4Live, readGa4Reports, readGa4Setup } from './ga4'
import { buildPosthog, posthogLoop, readPosthog, readPosthogLive, type PosthogAccess } from './posthog'

export interface DashboardHost {
  language(): Language
  product(id: string): Product | undefined
  binding(product: string): Ga4Binding | undefined
  suggested(product: string): Partial<PosthogPlace> | undefined
  /** The Google sign-in saved for this product, for BigQuery. */
  google(product: string): { identity: NativeIdentity; project?: string } | undefined
  /** The owner read the numbers in the window. What stands out can become work. */
  found?(product: string, found: Finding[]): void
  /** The personal key from the keychain. It goes to PostHog only. */
  key(): string | undefined
  fetch: PosthogAccess['fetch']
  approve(title: string, detail: string): Promise<boolean>
  /** Google's own consent page for changing Analytics, in the Chrome of this profile. */
  allowChanges(): Promise<void>
  open(url: string): Promise<void>
  changed(): void
}
const real = { readGa4Board, readGa4Catalog, readGa4Reports, readGa4Setup, applyGa4Setup, readPosthog, buildPosthog, ga4Loop, posthogLoop, readGa4Live, readPosthogLive, bigqueryToken, prepareBoard, readBigquery, prepareQuestion, askQuestion }
export interface Report { findings: Finding[]; text: string }

/** Every read and every change is listed to the owner first, and stops when the product or its accounts changed meanwhile. */
export class DashboardCenter {
  private working = false
  /** The last reading of each source, for the report. In memory only, like the window's own copy. */
  private readonly boards = new Map<string, Board>()
  private readonly live = new Map<string, { until: number; next: number; read(): Promise<Live> }>()
  constructor(private runtime: ProfileRuntime, private host: DashboardHost, private api = real) {}
  get busy() { return this.working }

  private text(key: string, params?: Parameters) { return translate(this.host.language(), dashboardMessages, key, params) }

  // The same rule as for Resources: a product added again under an old name starts empty.
  private path(product: string) {
    const p = this.host.product(product)
    requireRelease(p, 'Unknown product in this profile.')
    return join(this.runtime.root, 'dashboards', digest(JSON.stringify([p.id, p.repoPath, p.addedAt])) + '.json')
  }
  private settings(product: string): BoardSettings {
    const path = this.path(product)
    if (!existsSync(path)) return structuredClone(defaultBoard)
    try { return parseSaved(JSON.parse(boundedFile(path))) } catch { throw new ReleaseError('Invalid dashboard settings. Check the product’s file in the profile dashboards folder.') }
  }
  private write(path: string, settings: BoardSettings) {
    const dir = join(this.runtime.root, 'dashboards')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const temp = join(dir, randomUUID())
    writeFileSync(temp, JSON.stringify(settings), { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  }

  view(product: string): BoardView {
    const binding = this.host.binding(product), google = this.host.google(product)
    const { proof, ...settings } = this.settings(product)
    return { settings, ...(binding && proof === digest(JSON.stringify(binding)) ? { proven: true } : {}), binding, key: !!this.host.key(), suggested: this.host.suggested(product),
      ...(google ? { google: { account: google.identity.serviceAccount ?? google.identity.account, ...(google.project ? { project: google.project } : {}), ...(binding ? { dataset: 'analytics_' + binding.propertyId } : {}) } } : {}) }
  }

  save(product: string, input: unknown): BoardView {
    requireRelease(!this.working, 'Wait for the current analytics operation.')
    let next: BoardSettings
    try { next = parseBoard(input) } catch (error) { throw new ReleaseError((error as Error).message) }
    // A dashboard belongs to its PostHog project. Choosing another project leaves it there and forgets it here.
    const { online, questions, reports, proof } = this.settings(product)
    this.write(this.path(product), { ...next, ...(questions ? { questions } : {}), ...(reports ? { reports } : {}), ...(proof ? { proof } : {}), ...(online && sameplace(online, next.place) ? { online } : {}) })
    this.forget(product)
    this.host.changed()
    return this.view(product)
  }

  private async once<T>(work: () => Promise<T>): Promise<T> {
    requireRelease(!this.working, 'Wait for the current analytics operation.')
    this.working = true
    try { return await work() } finally { this.working = false }
  }
  private async confirm(title: string, lines: (string | undefined | false)[]) {
    requireRelease(await this.host.approve(this.text(title, { name: this.runtime.profile.name }), lines.filter(Boolean).join('\n')), 'Cancelled. Nothing was sent.')
  }
  /** What the owner approved must still be what is bound. */
  private pin<T>(product: string, read: () => T | undefined, missing: string): { value: T; check(): void } {
    const path = this.path(product), value = read()
    requireRelease(value, missing)
    const key = JSON.stringify(value)
    return { value, check: () => requireRelease(this.path(product) === path && JSON.stringify(read()) === key, 'The connected account or project changed. Review again.') }
  }
  private ga4(product: string) { return this.pin(product, () => this.host.binding(product), 'Bind a GA4 property with the GA4 Data API in Resources first.') }
  private posthog(product: string) {
    return this.pin(product, () => {
      const { place } = this.settings(product), key = this.host.key()
      return place && key ? { ...place, key } : undefined
    }, 'Save the PostHog project and a personal key first.')
  }
  private who(binding: Ga4Binding, product: string) {
    return [this.text('Product · {name}', { name: this.host.product(product)?.name ?? product }), this.text('Property · {id}', { id: binding.propertyId }), this.text('Google user · {account}', { account: binding.account }),
      binding.serviceAccount && this.text('Service account · {account}', { account: binding.serviceAccount }),
      binding.quotaProject && this.text('Quota project · {project}', { project: binding.quotaProject })]
  }
  private bigquery(product: string) {
    return this.pin(product, () => {
      const { warehouse } = this.settings(product), google = this.host.google(product)
      return warehouse && google ? { ...warehouse, identity: google.identity } : undefined
    }, 'Save the BigQuery project and dataset, and connect Google Cloud in Resources first.')
  }
  private async warehouse(product: string): Promise<{ access: BigqueryAccess; check(): void; who: string[] }> {
    const { value, check } = this.bigquery(product)
    return { check, access: { ...value, fetch: this.host.fetch, token: await this.api.bigqueryToken(this.runtime.env, value.identity) },
      who: [this.text('Product · {name}', { name: this.host.product(product)?.name ?? product }), 'BigQuery · ' + value.project + '.' + value.dataset, this.text('Google user · {account}', { account: value.identity.account }),
        ...(value.identity.serviceAccount ? [this.text('Service account · {account}', { account: value.identity.serviceAccount })] : [])] }
  }
  private size(bytes: number) { return bytes < 1e9 ? Math.max(.1, Math.round(bytes / 1e5) / 10) + ' MB' : Math.round(bytes / 1e8) / 10 + ' GB' }
  private cost({ bytes, limit }: { bytes: number; limit: number }) {
    return this.text('Reads about {size}, and never more than {limit}. BigQuery bills the project for what it reads.', { size: this.size(bytes), limit: this.size(limit) })
  }
  /** Numbers that arrived are the best evidence that reading works. The product list shows it, also after a restart. */
  private prove(product: string, binding?: Ga4Binding) {
    const { proof: before, ...settings } = this.settings(product), proof = binding && digest(JSON.stringify(binding))
    if (proof === before) return
    this.write(this.path(product), { ...settings, ...(proof ? { proof } : {}) })
    this.host.changed()
  }
  private forget(product: string) { for (const source of sources) { this.boards.delete(product + ' ' + source); this.live.delete(product + ' ' + source) } }
  private where({ region, project }: PosthogPlace, product: string) { return product + ' · PostHog ' + region.toUpperCase() + ' · ' + this.text('Project {id}', { id: project }) }
  private names(ids: CardId[]) { return ids.map(id => this.text(cards[id].title)).join(', ') }

  /** With a reader, the numbers leave this window: another coding tool asked for them, or `also` says what else the yes starts. */
  read(product: string, source: unknown, reader?: string, also?: string): Promise<Board> {
    const goes = also ?? (reader ? this.text('{reader} asked for these numbers. They go to that tool and to the AI provider behind it.', { reader }) : this.text('The numbers stay in this window.'))
    return this.once(async () => {
      requireRelease(sources.includes(source as Source), 'Choose Google Analytics, PostHog or BigQuery.')
      const { days, ga4, posthog, bigquery, reports = [] } = this.settings(product)
      const keep = (board: Board) => {
        this.boards.set(product + ' ' + board.source, board)
        if (!reader && !also) this.host.found?.(product, findings(board, this.others(product, board)))
        return board
      }
      const span = this.text('Last {days} full days, compared with the {days} days before', { days })
      if (source === 'bigquery') {
        // The trial run is free and reads no rows. It gives the size that the owner is asked about.
        const { access, check, who } = await this.warehouse(product)
        const plan = await this.api.prepareBoard(access, days, bigquery)
        await this.confirm('Read BigQuery · {name}', [...who, span + ' · ' + this.text('Numbers up to {day}', { day: plan.until }), this.names(bigquery), this.text('Read only.') + ' ' + this.cost(plan) + ' ' + goes])
        check()
        const board = await this.api.readBigquery(access, plan, days, bigquery)
        check()
        return keep(board)
      }
      if (source === 'ga4') {
        const { value, check } = this.ga4(product)
        // The owner's own reports stay in the window. Another tool gets the fixed cards only.
        const mine = reader || also ? [] : reports
        await this.confirm('Read the GA4 dashboard · {name}', [...this.who(value, product), span, this.names(ga4), ...(mine.length ? ['', this.text('Your reports'), ...mine.map(row => row.name + ' · ' + describeReport(row, days, (key, params) => this.text(key, params))), ''] : []),
          this.text('Read only. Uses Data API quota.') + ' ' + goes])
        check()
        const board = await this.api.readGa4Board(this.runtime.env, value, days, ga4).catch(error => {
          if (error instanceof Error && error.message === readerOutside) this.prove(product)
          throw error
        })
        check()
        this.prove(product, value)
        const own = mine.length ? await this.api.readGa4Reports(this.runtime.env, value, mine, days) : []
        check()
        return { ...keep(board), ...(own.length ? { own } : {}) }
      }
      const { value, check } = this.posthog(product)
      await this.confirm('Read PostHog · {name}', [this.where(value, product), span, this.names(posthog),
        this.text('Read only. Runs {count} queries with your personal key.', { count: posthog.length + 1 }) + ' ' + goes])
      check()
      const board = await this.api.readPosthog({ ...value, fetch: this.host.fetch }, days, posthog)
      check()
      return keep(board)
    })
  }
  private others(product: string, board: Board) { return sources.filter(id => id !== board.source).flatMap(id => this.boards.get(product + ' ' + id) ?? []) }

  /** The last reading in words. It asks nothing online. */
  report(product: string, source: unknown): Report {
    const board = this.boards.get(product + ' ' + source)
    requireRelease(board, 'Read the numbers first.')
    const found = findings(board, this.others(product, board))
    return { findings: found, text: reportText(this.host.product(product)!.name, board, found, (key, params) => this.text(key, params as Parameters)) }
  }

  /** One yes for an open page: the last 30 minutes, again each minute, for an hour at most. */
  watch(product: string, source: unknown): Promise<Live> {
    return this.once(async () => {
      const from = quickSources.find(id => id === source)
      requireRelease(from, 'Only Google Analytics and PostHog show the last minutes.')
      const { value, check } = from === 'ga4' ? this.ga4(product) : this.posthog(product)
      await this.confirm('Watch the last 30 minutes · {name}', [from === 'ga4' ? this.who(value as Ga4Binding, product).filter(Boolean).join('\n') : this.where(value as PosthogPlace, product),
        this.text('Reads again every minute while the page is open, for at most {minutes} minutes. Read only. Uses the quota of the source.', { minutes: liveMinutes }) + ' ' + this.text('The numbers stay in this window.')])
      check()
      const read = async () => {
        check()
        const live = from === 'ga4' ? await this.api.readGa4Live(this.runtime.env, value as Ga4Binding) : await this.api.readPosthogLive({ ...value as PosthogPlace & { key: string }, fetch: this.host.fetch })
        check()
        return live
      }
      const first = await read()
      if (from === 'ga4') this.prove(product, value as Ga4Binding)
      this.live.set(product + ' ' + from, { until: Date.now() + liveMinutes * 60_000, next: Date.now() + liveEvery * .8, read })
      return first
    })
  }
  /** Runs beside other readings. Without a yes that still holds, or too soon, it reads nothing. */
  async refresh(product: string, source: QuickSource): Promise<Live | undefined> {
    const key = product + ' ' + source, watched = this.live.get(key), now = Date.now()
    if (!watched || now > watched.until) { this.live.delete(key); return undefined }
    requireRelease(now >= watched.next, 'Wait for the current analytics operation.')
    watched.next = now + liveEvery * .8
    try { return await watched.read() } catch (error) { this.live.delete(key); throw error }
  }
  unwatch(product: string, source: QuickSource) { this.live.delete(product + ' ' + source) }

  // ── The owner's own questions to BigQuery ──────────────────────────────────────────────────────────────────
  question(product: string, input: unknown): BoardView {
    const settings = this.settings(product), known = settings.questions ?? []
    let next: ReturnType<typeof parseQuestion>
    try { next = parseQuestion(input) } catch (error) { throw new ReleaseError((error as Error).message) }
    requireRelease(known.length < questionLimit, 'Remove an old question first.')
    this.write(this.path(product), { ...settings, questions: [...known, { id: randomUUID(), ...next }] })
    return this.view(product)
  }
  unquestion(product: string, id: unknown): BoardView {
    const settings = this.settings(product)
    this.write(this.path(product), { ...settings, questions: (settings.questions ?? []).filter(row => row.id !== id) })
    return this.view(product)
  }
  ask(product: string, id: unknown): Promise<Answer> {
    return this.once(async () => {
      const question = this.settings(product).questions?.find(row => row.id === id)
      requireRelease(question, 'Unknown question.')
      const { access, check, who } = await this.warehouse(product)
      const plan = await this.api.prepareQuestion(access, question)
      await this.confirm('Ask BigQuery · {name}', [...who, question.name, '', question.sql, '', this.text('Read only.') + ' ' + this.cost(plan) + ' ' + this.text('The numbers stay in this window.')])
      check()
      const answer = await this.api.askQuestion(access, question, plan)
      check()
      return answer
    })
  }

  // ── Reports the owner puts together ────────────────────────────────────────────────────────────────────────
  /** The whole list at once: adding, changing, ordering and removing are the same step. Nothing goes online. */
  reports(product: string, input: unknown): BoardView {
    requireRelease(!this.working, 'Wait for the current analytics operation.')
    const { reports: _old, ...settings } = this.settings(product)
    let reports: ReturnType<typeof parseReports>
    try { reports = parseReports(input, randomUUID) } catch (error) { throw new ReleaseError((error as Error).message) }
    this.write(this.path(product), { ...settings, ...(reports.length ? { reports } : {}) })
    return this.view(product)
  }
  fields(product: string): Promise<Ga4Catalog> {
    return this.once(async () => {
      const { value, check } = this.ga4(product)
      await this.confirm('Read GA4 fields · {name}', [...this.who(value, product), this.text('Read only. Lists the fields reports can use, with your custom ones. No numbers are read.')])
      check()
      const catalog = await this.api.readGa4Catalog(this.runtime.env, value)
      check()
      return catalog
    })
  }
  runReport(product: string, id: unknown): Promise<OwnResult> {
    return this.once(async () => {
      const { days, reports } = this.settings(product), report = reports?.find(row => row.id === id)
      requireRelease(report, 'Unknown report.')
      const { value, check } = this.ga4(product)
      await this.confirm('Read a GA4 report · {name}', [...this.who(value, product), report.name, describeReport(report, days, (key, params) => this.text(key, params)),
        this.text('Read only. Uses Data API quota.') + ' ' + this.text('The numbers stay in this window.')])
      check()
      const [result] = await this.api.readGa4Reports(this.runtime.env, value, [report], days)
      check()
      if (!result.error) this.prove(product, value)
      return result
    })
  }

  /** The days before and after one version, read again each time. */
  compare(product: string, source: QuickSource, goal: Goal, marker: Marker, markers: Marker[], now: number): Promise<Comparison> {
    return this.once(async () => {
      requireRelease(now - marker.at <= oldest * 86_400_000, 'Choose a version of the last 60 days.')
      const { value, check } = source === 'ga4' ? this.ga4(product) : this.posthog(product)
      await this.confirm('Compare before and after a version · {name}', [source === 'ga4' ? this.who(value as Ga4Binding, product).filter(Boolean).join('\n') : this.where(value as PosthogPlace, product),
        this.text('Version · {version}', { version: marker.label }),
        goal.kind === 'event' ? this.text('Visitors by day, and how many of them had the event {event}', { event: goal.event }) : this.text('Visitors by day'),
        this.text('Read only. At most two requests.') + ' ' + this.text('The numbers stay in this window.')])
      check()
      const reader = source === 'ga4' ? this.api.ga4Loop(this.runtime.env, value as Ga4Binding) : this.api.posthogLoop({ ...value as PosthogPlace & { key: string }, fetch: this.host.fetch })
      const found = await compareVersion(reader, { source, goal, marker, markers, now })
      check()
      return found
    })
  }

  setup(product: string): Promise<Ga4Setup> {
    return this.once(async () => {
      const { value, check } = this.ga4(product)
      await this.confirm('Read GA4 settings · {name}', [...this.who(value, product), this.text('Read only. Lists key events and custom dimensions.')])
      check()
      return this.api.readGa4Setup(this.runtime.env, value)
    })
  }

  apply(product: string, input: unknown): Promise<Ga4Setup> {
    return this.once(async () => {
      requireRelease(Array.isArray(input) && input.length > 0 && input.length <= 20, 'Add one to twenty changes.')
      let changes: Ga4Change[]
      try { changes = input.map(parseChange) } catch (error) { throw new ReleaseError((error as Error).message) }
      requireRelease(new Set(changes.map(changeKey)).size === changes.length, 'The same entry is listed twice.')
      const { value, check } = this.ga4(product)
      await this.confirm('Change GA4 settings · {name}', [...this.who(value, product), '',
        ...changes.map(change => change.kind === 'keyEvent'
          ? '+ ' + this.text('Key event · {event}', { event: change.event }) + ' · ' + this.text(change.counting === 'ONCE_PER_EVENT' ? 'Every time' : 'Once per session')
          : '+ ' + this.text('Custom dimension · {name}', { name: change.name }) + ' · ' + change.parameter + ' · ' + this.text(change.scope === 'EVENT' ? 'Event' : 'User')), '',
        this.text('This changes the property for everyone who uses it. It counts from now on, not for the past. A custom dimension can only be archived later, not deleted. Entries that exist are left alone.')])
      check()
      return this.api.applyGa4Setup(this.runtime.env, value, changes)
    })
  }

  allowChanges(product: string): Promise<void> {
    return this.once(async () => {
      const { value } = this.ga4(product)
      requireRelease(!value.serviceAccount, 'This property uses a service account. Give that account the Editor role in Google Analytics instead.')
      await this.confirm('Allow changes to Google Analytics · {name}', [...this.who(value, product),
        this.text('Google’s consent page opens in the linked Chrome. It replaces this profile’s saved Google application sign-in with one that may also edit Analytics.')])
      await this.host.allowChanges()
    })
  }

  build(product: string): Promise<BoardView> {
    return this.once(async () => {
      const { value, check } = this.posthog(product)
      const { days, posthog, online } = this.settings(product)
      requireRelease(posthog.length, 'Choose at least one card.')
      const name = 'Planaria · ' + this.host.product(product)!.name
      await this.confirm(online ? 'Update the PostHog dashboard · {name}' : 'Create a PostHog dashboard · {name}', [this.where(value, product), name, this.names(posthog), '',
        this.text(online ? 'Adds the charts that are missing. Charts you changed or added stay as they are. If the dashboard was deleted, a new one is created.'
          : 'Creates one dashboard and {count} charts in your project. Your team can see them. Nothing else is changed.', { count: posthog.length })])
      check()
      const path = this.path(product)
      const titles = Object.fromEntries(Object.entries(cards).map(([id, card]) => [id, this.text(card.title)])) as Record<CardId, string>
      await this.api.buildPosthog({ ...value, fetch: this.host.fetch }, { name, days, cards: posthog, titles, known: online,
        saved: board => this.write(path, { ...this.settings(product), online: board }) })
      this.host.changed()
      return this.view(product)
    })
  }

  open(product: string, page: unknown, input?: unknown) {
    const { place, online } = this.settings(product)
    if (page === 'dashboard') {
      requireRelease(online, 'Create the PostHog dashboard first.')
      return this.host.open(posthogSite(online.region) + '/project/' + online.project + '/dashboard/' + online.id)
    }
    if (page === 'analytics') {
      const { value } = this.ga4(product)
      return this.host.open('https://analytics.google.com/analytics/web/#/p' + value.propertyId + '/reports/intelligenthome')
    }
    const region = place?.region ?? parsePlace({ region: input, project: '1' }).region
    requireRelease(page === 'key' || page === 'project', 'Choose a supported page.')
    return this.host.open(posthogSite(region) + (page === 'key' ? '/settings/user-api-keys' : '/settings/project'))
  }
}

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cards, changeKey, defaultBoard, parseBoard, parseChange, parsePlace, parseSaved, posthogSite, sameplace, sources,
  type Board, type BoardSettings, type BoardView, type CardId, type Ga4Change, type Ga4Setup, type PosthogPlace, type Source } from '../domain/dashboard'
import type { Ga4Binding } from '../domain/ga4'
import { translate, type Language, type Parameters } from '../domain/language'
import { dashboardMessages } from '../domain/locales/dashboard'
import type { Product } from '../domain/model'
import { boundedFile, digest, ReleaseError, requireRelease } from '../release/manifest'
import type { ProfileRuntime } from '../terminals/profile-env'
import { applyGa4Setup, readGa4Board, readGa4Setup } from './ga4'
import { buildPosthog, readPosthog, type PosthogAccess } from './posthog'

export interface DashboardHost {
  language(): Language
  product(id: string): Product | undefined
  binding(product: string): Ga4Binding | undefined
  suggested(product: string): Partial<PosthogPlace> | undefined
  /** The personal key from the keychain. It goes to PostHog only. */
  key(): string | undefined
  fetch: PosthogAccess['fetch']
  approve(title: string, detail: string): Promise<boolean>
  /** Google's own consent page for changing Analytics, in the Chrome of this profile. */
  allowChanges(): Promise<void>
  open(url: string): Promise<void>
  changed(): void
}
const real = { readGa4Board, readGa4Setup, applyGa4Setup, readPosthog, buildPosthog }

/** Every read and every change is listed to the owner first, and stops when the product or its accounts changed meanwhile. */
export class DashboardCenter {
  private working = false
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
    try { return parseSaved(JSON.parse(boundedFile(path, 16384))) } catch { throw new ReleaseError('Invalid dashboard settings. Check the product’s file in the profile dashboards folder.') }
  }
  private write(path: string, settings: BoardSettings) {
    const dir = join(this.runtime.root, 'dashboards')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const temp = join(dir, randomUUID())
    writeFileSync(temp, JSON.stringify(settings), { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  }

  view(product: string): BoardView {
    return { settings: this.settings(product), binding: this.host.binding(product), key: !!this.host.key(), suggested: this.host.suggested(product) }
  }

  save(product: string, input: unknown): BoardView {
    requireRelease(!this.working, 'Wait for the current analytics operation.')
    let next: BoardSettings
    try { next = parseBoard(input) } catch (error) { throw new ReleaseError((error as Error).message) }
    // A dashboard belongs to its PostHog project. Choosing another project leaves it there and forgets it here.
    const { online } = this.settings(product)
    this.write(this.path(product), { ...next, ...(online && sameplace(online, next.place) ? { online } : {}) })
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
    return [product + ' · ' + this.text('Property {id}', { id: binding.propertyId }), this.text('Google user · {account}', { account: binding.account }),
      binding.serviceAccount && this.text('Service account · {account}', { account: binding.serviceAccount }),
      binding.quotaProject && this.text('Quota project · {project}', { project: binding.quotaProject })]
  }
  private where({ region, project }: PosthogPlace, product: string) { return product + ' · PostHog ' + region.toUpperCase() + ' · ' + this.text('Project {id}', { id: project }) }
  private names(ids: CardId[]) { return ids.map(id => this.text(cards[id].title)).join(', ') }

  /** With a reader, the numbers leave this window: another coding tool asked for them. */
  read(product: string, source: unknown, reader?: string): Promise<Board> {
    const goes = reader ? this.text('{reader} asked for these numbers. They go to that tool and to the AI provider behind it.', { reader }) : this.text('The numbers stay in this window.')
    return this.once(async () => {
      requireRelease(sources.includes(source as Source), 'Choose Google Analytics or PostHog.')
      const { days, ga4, posthog } = this.settings(product)
      const span = this.text('Last {days} full days, compared with the {days} days before', { days })
      if (source === 'ga4') {
        const { value, check } = this.ga4(product)
        await this.confirm('Read the GA4 dashboard · {name}', [...this.who(value, product), span, this.names(ga4),
          this.text('Read only. Uses Data API quota.') + ' ' + goes])
        check()
        const board = await this.api.readGa4Board(this.runtime.env, value, days, ga4)
        check()
        return board
      }
      const { value, check } = this.posthog(product)
      await this.confirm('Read PostHog · {name}', [this.where(value, product), span, this.names(posthog),
        this.text('Read only. Runs {count} queries with your personal key.', { count: posthog.length + 1 }) + ' ' + goes])
      check()
      const board = await this.api.readPosthog({ ...value, fetch: this.host.fetch }, days, posthog)
      check()
      return board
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

import type { BrowserIdentity } from '../main/domain/claude-browser'
import { isCommand, type CommandId } from '../main/domain/app-menu'
import type { AccountsView, Connection } from '../main/domain/accounts'
import type { TrialView } from '../main/domain/account-trial'
import type { EnrollmentCommand, EnrollmentPlan, EnrollmentView } from '../main/domain/enrollment'
import type { OpeningsView } from '../main/domain/openings'
import type { AccountAction, PanelRequest, TaskScope, WorkbenchData } from '../main/domain/workbench'
import type { BootstrapInput, BootstrapResult } from '../main/domain/bootstrap'
import type { GuideId, GuideView, StepId as GuideStep } from '../main/domain/guided'
import type { Checklist, ConnectOptions, InfrastructureView, Offer, PageId, ServiceId } from '../main/domain/infrastructure'
import type { Idea, IdeaRef, IdeaDraft, SignalSource, Signal } from '../main/domain/ideas'
import type { Ga4Binding, Ga4Config, Ga4Report } from '../main/domain/ga4'
import type { Board, BoardSettings, BoardView, Ga4Change, Ga4Setup, Source } from '../main/domain/dashboard'
import type { JourneyPlan, JourneySummary, JourneyView } from '../main/domain/journey'
import type { Direction, DirectionDraft, DirectionRef, DirectionReport } from '../main/domain/directions'
import type { Binding, ResourceId, ResourcesView } from '../main/domain/resources'
import type { BrowserAgent } from '../main/domain/model'
import type { CloudRequest, CloudView } from '../main/domain/cloud-run'
import type { Organization, ReleaseScope, ReleaseView, ReleaseRequest } from '../main/domain/release'
import type { ToolInfo, Preferences, SkillEntry } from '../main/domain/setup'
import type { Theme } from '../main/domain/theme'
import type { LanguageSetting, LanguageState } from '../main/domain/language'
import type { Channel, LinkId, PublishChoices, PublishView, StepId } from '../main/domain/publish'
import type { DomainLink, DomainPlan, DomainView } from '../main/domain/own-domain'
import { contextBridge, ipcRenderer } from 'electron'
import type { TabRequest } from '../main/browser/tab-share'
import type { ChromeProfile } from '../main/browser/profiles'
import type { ToolId, ToolPlan, UpdateSnapshot } from '../main/domain/updates'
import type { TerminalRequest } from '../main/domain/terminal'
import type { AgentKind, Product, SessionInfo, SessionProfile, TerminalSnapshot, Workspace } from '../main/domain/model'
import type { ProfileMarker } from '../main/domain/profile-markers'
import type { LinkGroup } from '../main/domain/profile-links'

export interface BrowserLaneView {
  productId: string
  userDataDir: string
  expectedAccount?: string
  port?: number // set once the lane's Chrome is running
}

import type { LocalIdentity, LocalSetup } from '../main/integrations/local-setup'
import type { EmbeddedAction, EmbeddedState } from '../main/domain/embedded-page'

const api = {
  menu: {
    available: (ids: CommandId[], surface: boolean) => ipcRenderer.send('app-menu:available', ids, surface),
    onClose: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('app-menu:close', listener)
      return () => { ipcRenderer.removeListener('app-menu:close', listener) }
    },
    subscribe: (callback: (id: CommandId) => void) => {
      const listener = (_: unknown, id: unknown) => { if (isCommand(id)) callback(id) }
      ipcRenderer.on('app-menu:run', listener)
      return () => { ipcRenderer.removeListener('app-menu:run', listener) }
    }
  },
  embedded: {
    get: (): Promise<EmbeddedState | null> => ipcRenderer.invoke('embedded:get'),
    action: (key: number, action: EmbeddedAction): Promise<void> => ipcRenderer.invoke('embedded:action', key, action),
    subscribe: (callback: (page: EmbeddedState | null) => void) => {
      const listener = (_: unknown, page: EmbeddedState | null) => callback(page)
      ipcRenderer.on('embedded:changed', listener)
      return () => { ipcRenderer.removeListener('embedded:changed', listener) }
    }
  },
  trial: {
    active: process.argv.includes('--planaria-trial-window'),
    ready: () => { if (process.argv.includes('--planaria-trial-startup')) ipcRenderer.send('trial:ready') },
    view: (): Promise<TrialView> => ipcRenderer.invoke('trial:view'),
    submit: (): Promise<boolean> => ipcRenderer.invoke('trial:submit'),
    exit: (): Promise<void> => ipcRenderer.invoke('trial:exit')
  },
  linux: process.platform === 'linux',
  mac: process.platform === 'darwin',
  windows: process.platform === 'win32',
  enrollment: {
    models: (): Promise<string[]> => ipcRenderer.invoke('enrollment:models'),
    start: (plan: EnrollmentPlan): Promise<boolean> => ipcRenderer.invoke('enrollment:start', plan),
    act: (key: string, turn: number, command: EnrollmentCommand): Promise<boolean> =>
      ipcRenderer.invoke('enrollment:act', key, turn, command),
    subscribe: (fn: (view: EnrollmentView) => void) => {
      const listener = (_: Electron.IpcRendererEvent, view: EnrollmentView) => fn(view)
      ipcRenderer.on('enrollment:changed', listener)
      return () => { ipcRenderer.removeListener('enrollment:changed', listener) }
    }
  },
  openings: {
    view: (): Promise<OpeningsView> => ipcRenderer.invoke('openings:view'),
    open: (id: ResourceId, choice: number): Promise<OpeningsView> => ipcRenderer.invoke('openings:open', id, choice),
    mail: (id: ResourceId): Promise<void> => ipcRenderer.invoke('openings:mail', id),
    review: (id: ResourceId): Promise<OpeningsView> => ipcRenderer.invoke('openings:review', id),
    reset: (id: ResourceId): Promise<OpeningsView> => ipcRenderer.invoke('openings:reset', id),
    finish: (id: ResourceId, account: string): Promise<OpeningsView> => ipcRenderer.invoke('openings:finish', id, account)
  },
  workbench: {
    view: (): Promise<WorkbenchData> => ipcRenderer.invoke('workbench:view'),
    start: (scope: TaskScope, agent: BrowserAgent, action?: AccountAction): Promise<SessionInfo> => ipcRenderer.invoke('workbench:start', scope, agent, action),
    focus: (session?: string): Promise<void> => ipcRenderer.invoke('workbench:focus', session),
    acknowledge: (request: string, shown: boolean): Promise<void> => ipcRenderer.invoke('workbench:ack', request, shown),
    subscribe: (fn: (request: PanelRequest) => void) => {
      const listener = (_: unknown, request: PanelRequest) => fn(request)
      ipcRenderer.on('workbench:panel', listener)
      return () => { ipcRenderer.removeListener('workbench:panel', listener) }
    },
    request: (id: ResourceId, revision: string): Promise<TabRequest> => ipcRenderer.invoke('workbench:request', id, revision),
    ready: (code: string): Promise<boolean> => ipcRenderer.invoke('workbench:ready', code),
    cancel: (code: string): Promise<void> => ipcRenderer.invoke('workbench:cancel', code),
    tab: (id: ResourceId, code: string, agent: BrowserAgent): Promise<SessionInfo> => ipcRenderer.invoke('workbench:tab', id, code, agent)
  },
  accounts: {
    view: (): Promise<AccountsView> => ipcRenderer.invoke('accounts:view'),
    save: (input: Connection, revision?: string): Promise<AccountsView> => ipcRenderer.invoke('accounts:save', input, revision),
    forget: (id: ResourceId, revision: string): Promise<AccountsView> => ipcRenderer.invoke('accounts:forget', id, revision),
    login: (id: ResourceId): Promise<string | undefined> => ipcRenderer.invoke('accounts:login', id),
    discover: (id: ResourceId, revision: string): Promise<AccountsView> => ipcRenderer.invoke('accounts:discover', id, revision),
    bind: (product: string, id: ResourceId, revision: string, target: string): Promise<ResourcesView> =>
      ipcRenderer.invoke('accounts:bind', product, id, revision, target)
  },
  guided: {
    view: (id: GuideId): Promise<GuideView> => ipcRenderer.invoke('guided:view', id),
    /** Ask the tools where this account really is. With a product, the guide also sets that product up. */
    start: (id: GuideId, product?: string): Promise<GuideView> => ipcRenderer.invoke('guided:start', id, product),
    confirm: (id: GuideId, step: GuideStep, key: string): Promise<GuideView> => ipcRenderer.invoke('guided:confirm', id, step, key),
    choose: (id: GuideId, step: GuideStep, field: string, value: string): Promise<GuideView> => ipcRenderer.invoke('guided:choose', id, step, field, value),
    signIn: (id: GuideId, step: GuideStep): Promise<GuideView> => ipcRenderer.invoke('guided:signIn', id, step),
    reopen: (id: GuideId): Promise<GuideView> => ipcRenderer.invoke('guided:reopen', id),
    open: (id: GuideId, step: GuideStep, agent?: BrowserAgent): Promise<GuideView> => ipcRenderer.invoke('guided:open', id, step, agent),
    answer: (id: GuideId, question: string, yes: boolean): Promise<GuideView> => ipcRenderer.invoke('guided:answer', id, question, yes),
    done: (id: GuideId, step: GuideStep): Promise<GuideView> => ipcRenderer.invoke('guided:done', id, step),
    refresh: (id: GuideId): Promise<GuideView> => ipcRenderer.invoke('guided:refresh', id),
    leaveOut: (id: GuideId, step: GuideStep): Promise<GuideView> => ipcRenderer.invoke('guided:leaveOut', id, step),
    resume: (id: GuideId, step: GuideStep): Promise<GuideView> => ipcRenderer.invoke('guided:resume', id, step),
    cancel: (id: GuideId): Promise<GuideView> => ipcRenderer.invoke('guided:cancel', id),
    subscribe: (cb: () => void) => {
      const listener = () => cb()
      ipcRenderer.on('guided:changed', listener)
      return () => { ipcRenderer.removeListener('guided:changed', listener) }
    }
  },
  infrastructure: {
    inspectLocal: (ids: ServiceId[]): Promise<boolean | null> => ipcRenderer.invoke('infrastructure:inspectLocal', ids),
    view: (): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:view'),
    plan: (): Promise<InfrastructureView['services']> => ipcRenderer.invoke('infrastructure:plan'),
    savePlan: (plan: Checklist | null): Promise<void> => ipcRenderer.invoke('infrastructure:savePlan', plan),
    verifyService: (id: ServiceId): Promise<void> => ipcRenderer.invoke('infrastructure:verifyService', id),
    verifySaved: (): Promise<void> => ipcRenderer.invoke('infrastructure:verifySaved'),
    locate: (id: 'github' | 'gcp'): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:locate', id),
    /** Opens the provider's page and resolves when the owner has finished there. `replace` makes that account the profile's. */
    signIn: (id: ServiceId, options: ConnectOptions = {}): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:signIn', id, options),
    cancel: (id: ServiceId): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:cancel', id),
    bring: (id: ServiceId, code: string): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:bring', id, code),
    useAccount: (id: ServiceId, account: string): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:useAccount', id, account),
    choose: (id: ServiceId, target: string | null): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:choose', id, target),
    readThrough: (serviceAccount: string | null, quotaProject?: string): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:readThrough', serviceAccount, quotaProject),
    fix: (id: ServiceId): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:fix', id),
    page: (id: PageId): Promise<void> => ipcRenderer.invoke('infrastructure:page', id),
    /** What a new product with this folder slug would use. */
    offer: (slug: string): Promise<Offer> => ipcRenderer.invoke('infrastructure:offer', slug),
    adopt: (product: string): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:adopt', product),
    /** null gives the product the profile's default again. */
    assign: (product: string, id: ServiceId, target: string | null): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:assign', product, id, target),
    subscribe: (fn: () => void) => {
      const listener = () => fn()
      ipcRenderer.on('infrastructure:changed', listener)
      return () => { ipcRenderer.removeListener('infrastructure:changed', listener) }
    }
  },
  language: {
    current: (): Promise<LanguageState> => ipcRenderer.invoke('language:get'),
    set: (setting: LanguageSetting): Promise<void> => ipcRenderer.invoke('language:set', setting),
    subscribe: (fn: (state: LanguageState) => void) => {
      const listener = (_: Electron.IpcRendererEvent, state: LanguageState) => fn(state)
      ipcRenderer.on('language:changed', listener)
      return () => { ipcRenderer.removeListener('language:changed', listener) }
    }
  },
  directions: {
    list: (): Promise<Direction[]> => ipcRenderer.invoke('directions:list'),
    save: (draft: DirectionDraft, ref?: DirectionRef): Promise<Direction> => ipcRenderer.invoke('directions:save', draft, ref),
    addCandidate: (ref: DirectionRef, input: { title: string; note: string }): Promise<Direction> => ipcRenderer.invoke('directions:candidate', ref, input),
    removeCandidate: (ref: DirectionRef, id: string): Promise<Direction> => ipcRenderer.invoke('directions:removeCandidate', ref, id),
    importFile: (ref: DirectionRef, candidate: string): Promise<{ direction: Direction; skipped: number } | undefined> =>
      ipcRenderer.invoke('directions:import', ref, candidate),
    addSample: (ref: DirectionRef, candidate: string): Promise<Direction> => ipcRenderer.invoke('directions:sample', ref, candidate),
    removeDataset: (ref: DirectionRef, id: string): Promise<Direction> => ipcRenderer.invoke('directions:removeDataset', ref, id),
    report: (ref: DirectionRef): Promise<{ direction: Direction; report: DirectionReport; markdown: string }> => ipcRenderer.invoke('directions:report', ref),
    choose: (ref: DirectionRef, candidate: string): Promise<{ direction: Direction; idea: string }> => ipcRenderer.invoke('directions:choose', ref, candidate),
    servers: (): Promise<{ name: string; capped: boolean }[]> => ipcRenderer.invoke('directions:servers'),
    research: (ref: DirectionRef, candidate: string, server: string, agent: string, cap: number, options: { estimates: boolean; uncapped: boolean }): Promise<Direction | undefined> =>
      ipcRenderer.invoke('directions:research', ref, candidate, server, agent, cap, options),
    spend: (ref: DirectionRef, candidate: string): Promise<{ running: boolean; loaded: boolean; capUsd: number; committedUsd?: number; refused?: number; refusals?: { reason: string; count: number }[]; frozen?: string } | undefined> =>
      ipcRenderer.invoke('directions:spend', ref, candidate),
    addPreset: (id: 'aisa'): Promise<{ name: string; capped: boolean }[]> => ipcRenderer.invoke('directions:addPreset', id),
    signInStatus: (server: string): Promise<'signed-in' | 'expired' | 'signed-out'> => ipcRenderer.invoke('directions:signInStatus', server),
    /** Opens the sign-in page in the browser and resolves when the owner has finished there. */
    signIn: (server: string): Promise<'signed-in' | 'expired' | 'signed-out'> => ipcRenderer.invoke('directions:signIn', server),
    signOut: (server: string): Promise<'signed-in' | 'expired' | 'signed-out'> => ipcRenderer.invoke('directions:signOut', server),
    reopenSignIn: (server: string): Promise<boolean> => ipcRenderer.invoke('directions:reopenSignIn', server),
    cancelSignIn: (server: string): Promise<boolean> => ipcRenderer.invoke('directions:cancelSignIn', server),
    hasKey: (server: string): Promise<boolean> => ipcRenderer.invoke('directions:hasKey', server),
    /** Save a key for a server (null removes it). The key is never sent back to this window. */
    setKey: (server: string, key: string | null): Promise<boolean> => ipcRenderer.invoke('directions:setKey', server, key),
    loadResearch: (ref: DirectionRef, candidate: string): Promise<{ direction: Direction; rows: number; overCap: boolean; estimated: string[]; spentUsd: number; guard?: NonNullable<import('../main/domain/market').ResearchCost['guard']> }> =>
      ipcRenderer.invoke('directions:loadResearch', ref, candidate)
  },
  domains: {
    view: (scope: ReleaseScope): Promise<DomainView> => ipcRenderer.invoke('domains:view', scope),
    /** Save the Cloudflare key (null forgets it). It never comes back to this window. */
    plan: (scope: ReleaseScope, value: DomainPlan): Promise<DomainView> => ipcRenderer.invoke('domains:plan', scope, value),
    key: (scope: ReleaseScope, value: string | null): Promise<DomainView> => ipcRenderer.invoke('domains:key', scope, value),
    search: (scope: ReleaseScope, text: string): Promise<DomainView> => ipcRenderer.invoke('domains:search', scope, text),
    choose: (scope: ReleaseScope, domain: string): Promise<DomainView> => ipcRenderer.invoke('domains:choose', scope, domain),
    /** Spends money after the system's own question. `quote` names the figures the owner has on screen. */
    buy: (scope: ReleaseScope, order: { quote: string; renew: boolean; agreed: boolean }): Promise<DomainView> => ipcRenderer.invoke('domains:buy', scope, order),
    /** Look up an order or finish connecting. Never buys. */
    check: (scope: ReleaseScope): Promise<DomainView> => ipcRenderer.invoke('domains:check', scope),
    use: (scope: ReleaseScope, domain: string): Promise<DomainView> => ipcRenderer.invoke('domains:use', scope, domain),
    stop: (scope: ReleaseScope): Promise<void> => ipcRenderer.invoke('domains:stop', scope),
    link: (scope: ReleaseScope, id: DomainLink): Promise<void> => ipcRenderer.invoke('domains:link', scope, id),
    subscribe: (changed: () => void) => {
      const listener = () => changed()
      ipcRenderer.on('domains:changed', listener)
      return () => { ipcRenderer.removeListener('domains:changed', listener) }
    }
  },
  publish: {
    view: (scope: ReleaseScope, channel: Channel): Promise<PublishView> => ipcRenderer.invoke('publish:view', scope, channel),
    choose: (scope: ReleaseScope, channel: Channel, value: PublishChoices): Promise<PublishView> => ipcRenderer.invoke('publish:choose', scope, channel, value),
    start: (scope: ReleaseScope, channel: Channel, done?: StepId): Promise<PublishView> => ipcRenderer.invoke('publish:start', scope, channel, done),
    stop: (scope: ReleaseScope): Promise<void> => ipcRenderer.invoke('publish:stop', scope),
    /** `elsewhere` signs in with a code, for a browser on another computer or phone. */
    signIn: (scope: ReleaseScope, elsewhere = false): Promise<PublishView> => ipcRenderer.invoke('publish:signIn', scope, elsewhere),
    rollback: (scope: ReleaseScope, channel: Channel, id: string): Promise<PublishView> => ipcRenderer.invoke('publish:rollback', scope, channel, id),
    link: (scope: ReleaseScope, id: LinkId): Promise<void> => ipcRenderer.invoke('publish:link', scope, id),
    /** Save a PostHog personal key (null removes it). The key never comes back to this window. */
    posthogKey: (value: string | null): Promise<boolean> => ipcRenderer.invoke('publish:posthogKey', value),
    /** Choose a service account's key file for Google Play. False when the owner chose none; `remove` forgets the key. */
    playKey: (remove = false): Promise<boolean> => ipcRenderer.invoke('publish:playKey', remove),
    open: (scope: ReleaseScope, channel: Channel): Promise<void> => ipcRenderer.invoke('publish:open', scope, channel),
    reveal: (scope: ReleaseScope, what: 'files' | 'log'): Promise<void> => ipcRenderer.invoke('publish:reveal', scope, what),
    repair: (scope: ReleaseScope, channel: Channel, agent: BrowserAgent): Promise<string> => ipcRenderer.invoke('publish:repair', scope, channel, agent),
    subscribe: (fn: () => void) => {
      const listener = () => fn()
      ipcRenderer.on('publish:changed', listener)
      return () => { ipcRenderer.removeListener('publish:changed', listener) }
    }
  },
  journey: {
    list: (): Promise<JourneySummary[]> => ipcRenderer.invoke('journey:list'),
    view: (key: string): Promise<JourneyView> => ipcRenderer.invoke('journey:view', key),
    choose: (key: string, plan: Pick<JourneyPlan, 'platforms' | 'hosting'>): Promise<JourneyView> => ipcRenderer.invoke('journey:choose', key, plan),
    confirm: (key: string, step: string, done: boolean): Promise<JourneyView> => ipcRenderer.invoke('journey:confirm', key, step, done)
  },
  ideas: {
    list: (): Promise<Idea[]> => ipcRenderer.invoke('ideas:list'),
    save: (draft: IdeaDraft, ref?: IdeaRef): Promise<Idea> => ipcRenderer.invoke('ideas:save', draft, ref),
    search: (source: SignalSource, query: string): Promise<Signal[]> => ipcRenderer.invoke('ideas:search', source, query),
    research: (ref: IdeaRef, agent: BrowserAgent, evidence: boolean): Promise<string | undefined> =>
      ipcRenderer.invoke('ideas:research', ref, agent, evidence),
    read: (ref: IdeaRef): Promise<string> => ipcRenderer.invoke('ideas:read', ref),
    export: (ref: IdeaRef, include: boolean): Promise<boolean> => ipcRenderer.invoke('ideas:export', ref, include),
    create: (ref: IdeaRef, input: BootstrapInput): Promise<BootstrapResult> => ipcRenderer.invoke('ideas:create', ref, input)
  },
  theme: {
    current: (): Promise<Theme> => ipcRenderer.invoke('theme:get'),
    set: (theme: Theme): Promise<void> => ipcRenderer.invoke('theme:set', theme),
    subscribe: (fn: (value: Theme) => void) => {
      const listener = (_: Electron.IpcRendererEvent, value: Theme) => fn(value)
      ipcRenderer.on('theme:changed', listener)
      return () => { ipcRenderer.removeListener('theme:changed', listener) }
    }
  },
  resources: {
    view: (product: string): Promise<ResourcesView> => ipcRenderer.invoke('resources:view', product),
    save: (product: string, binding: Binding): Promise<ResourcesView> => ipcRenderer.invoke('resources:save', product, binding),
    unlink: (product: string, id: ResourceId): Promise<ResourcesView> => ipcRenderer.invoke('resources:unlink', product, id),
    open: (product: string, id: ResourceId): Promise<void> => ipcRenderer.invoke('resources:open', product, id),
    review: (scope: ReleaseScope, id: ResourceId, agent: BrowserAgent): Promise<string | undefined> =>
      ipcRenderer.invoke('resources:review', scope, id, agent)
  },
  ga4: {
    view: (product: string): Promise<{binding?: Ga4Binding; config: Ga4Config}> => ipcRenderer.invoke('ga4:view', product),
    save: (product: string, config: Ga4Config): Promise<Ga4Config> => ipcRenderer.invoke('ga4:save', product, config),
    run: (product: string, config: Ga4Config, binding: Ga4Binding): Promise<Ga4Report> =>
      ipcRenderer.invoke('ga4:run', product, config, binding)
  },
  dashboard: {
    view: (product: string): Promise<BoardView> => ipcRenderer.invoke('dashboard:view', product),
    save: (product: string, settings: BoardSettings): Promise<BoardView> => ipcRenderer.invoke('dashboard:save', product, settings),
    read: (product: string, source: Source): Promise<Board> => ipcRenderer.invoke('dashboard:read', product, source),
    setup: (product: string): Promise<Ga4Setup> => ipcRenderer.invoke('dashboard:setup', product),
    apply: (product: string, changes: Ga4Change[]): Promise<Ga4Setup> => ipcRenderer.invoke('dashboard:apply', product, changes),
    allowChanges: (product: string): Promise<void> => ipcRenderer.invoke('dashboard:allowChanges', product),
    build: (product: string): Promise<BoardView> => ipcRenderer.invoke('dashboard:build', product),
    open: (product: string, page: 'dashboard' | 'analytics' | 'key' | 'project', region?: string): Promise<void> => ipcRenderer.invoke('dashboard:open', product, page, region)
  },
  cloud: {
    view: (scope: ReleaseScope): Promise<CloudView> => ipcRenderer.invoke('cloud:view', scope),
    command: (request: CloudRequest): Promise<CloudView> => ipcRenderer.invoke('cloud:command', request)
  },
  release: {
    view: (scope: ReleaseScope): Promise<ReleaseView> => ipcRenderer.invoke('release:view', scope),
    perform: (request: ReleaseRequest): Promise<string | undefined> => ipcRenderer.invoke('release:perform', request),
    configure: (value: Organization): Promise<void> => ipcRenderer.invoke('release:configure', value),
    choose: (): Promise<void> => ipcRenderer.invoke('release:choose'),
    subscribe: (fn: () => void) => {
      const listener = () => fn()
      ipcRenderer.on('release:changed', listener)
      return () => { ipcRenderer.removeListener('release:changed', listener) }
    }
  },
  setup: {
    get: (): Promise<ToolInfo> => ipcRenderer.invoke('setup:get'),
    save: (value: Preferences): Promise<ToolInfo> => ipcRenderer.invoke('setup:save', value),
    external: (id: string): Promise<void> => ipcRenderer.invoke('setup:external', id),
    skills: (source: string, repo?: string): Promise<SkillEntry[]> => ipcRenderer.invoke('setup:skills', source, repo),
    install: (id: string): Promise<void> => ipcRenderer.invoke('setup:install', id)
  },
  desktop: {
    localSetup: (): Promise<LocalSetup> => ipcRenderer.invoke('desktop:localSetup'),
    localIdentity: (id: LocalIdentity): Promise<string | null | undefined> => ipcRenderer.invoke('desktop:localIdentity', id),
    current: (): Promise<SessionProfile | null> => ipcRenderer.invoke('desktop:current'),
    list: (): Promise<SessionProfile[]> => ipcRenderer.invoke('desktop:list'),
    markers: (): Promise<ProfileMarker[]> => ipcRenderer.invoke('desktop:markers'),
    collapsed: process.argv.includes('--planaria-sidebar-collapsed'),
    switchTo: (slot: number, collapsed = false, session?: string): Promise<boolean> =>
      ipcRenderer.invoke('desktop:switch', slot, collapsed, session),
    /** The session to show first, after a jump from another profile. */
    session: process.argv.find(arg => arg.startsWith('--planaria-session='))?.split('=')[1],
    follow: (enabled?: boolean): Promise<boolean> => ipcRenderer.invoke('desktop:follow', enabled),
    showChrome: (): Promise<void> => ipcRenderer.invoke('desktop:chrome'),
    links: (): Promise<LinkGroup[]> => ipcRenderer.invoke('desktop:links'),
    onLinks: (fn: () => void) => {
      const listener = () => fn()
      ipcRenderer.on('links:changed', listener)
      return () => { ipcRenderer.removeListener('links:changed', listener) }
    },
    create: (name: string, directory?: string, expectedEmail?: string): Promise<SessionProfile[]> =>
      ipcRenderer.invoke('desktop:create', name, directory, expectedEmail),
    browserSetup: process.argv.includes('--planaria-browser-setup'),
    show: (id?: string, browserSetup = false): Promise<boolean> => ipcRenderer.invoke('desktop:show', id, browserSetup)
  },
  products: {
    root: (): Promise<string> => ipcRenderer.invoke('products:root'),
    bootstrap: (input: BootstrapInput): Promise<BootstrapResult> => ipcRenderer.invoke('products:bootstrap', input),
    build: (id: string, agent: AgentKind): Promise<SessionInfo> => ipcRenderer.invoke('products:build', id, agent),
    run: (id: string, action: 'preview' | 'test'): Promise<SessionInfo> => ipcRenderer.invoke('products:run', id, action),
    reveal: (id: string): Promise<void> => ipcRenderer.invoke('products:reveal', id),
    list: (): Promise<Product[]> => ipcRenderer.invoke('products:list'),
    add: (): Promise<Product | null> => ipcRenderer.invoke('products:add'),
    /** Asks first. False when the owner keeps it. */
    remove: (id: string): Promise<boolean> => ipcRenderer.invoke('products:remove', id)
  },
  workspaces: { list: (productId: string): Promise<Workspace[]> => ipcRenderer.invoke('workspaces:list', productId) },
  agents: { detect: (): Promise<Record<AgentKind, boolean>> => ipcRenderer.invoke('agents:detect'),
    /** Open the maker's own install page. */
    signIn: (agent: BrowserAgent): Promise<SessionInfo> => ipcRenderer.invoke('agents:signIn', agent),
    page: (agent: BrowserAgent): Promise<void> => ipcRenderer.invoke('agents:page', agent) },
  tasks: {
    start: (productId: string, name: string, agent: AgentKind, prompt: string): Promise<{ workspace: Workspace; session: SessionInfo }> =>
      ipcRenderer.invoke('tasks:start', productId, name, agent, prompt),
    startBrowser: (productId: string, name: string, agent: AgentKind, url: string, task: string): Promise<{ workspace: Workspace; session: SessionInfo }> =>
      ipcRenderer.invoke('tasks:startBrowser', productId, name, agent, url, task)
  },
  claudeBrowser: {
    inspect: (): Promise<BrowserIdentity> => ipcRenderer.invoke('claudeBrowser:inspect'),
    launch: (review: string, replace = false): Promise<SessionInfo | undefined> => ipcRenderer.invoke('claudeBrowser:launch', review, replace)
  },
  profiles: {
    manage: (): Promise<void> => ipcRenderer.invoke('profiles:manage'),
    link: (id: string, directory: string, email: string): Promise<SessionProfile[]> =>
      ipcRenderer.invoke('profiles:link', id, directory, email),
    onEdit: (callback: (profile: SessionProfile) => void) => {
      const listener = (_event: unknown, profile: SessionProfile) => callback(profile)
      ipcRenderer.on('profiles:edit', listener)
      return () => { ipcRenderer.removeListener('profiles:edit', listener) }
    },
    list: (choose?: boolean): Promise<ChromeProfile[] | null> => ipcRenderer.invoke('profiles:list', choose),
    store: (provider: 'codex' | 'claude' | 'planaria' | 'claude-settings'): Promise<void> => ipcRenderer.invoke('profiles:store', provider),
    extension: (): Promise<void> => ipcRenderer.invoke('profiles:extension'),
    open: (directory?: string, email?: string): Promise<void> => ipcRenderer.invoke('profiles:open', directory, email),
    openLink: (url: string): Promise<void> => ipcRenderer.invoke('profiles:openLink', url),
    onLinkError: (fn: () => void) => {
      const listener = () => fn()
      ipcRenderer.on('profiles:linkError', listener)
      return () => { ipcRenderer.removeListener('profiles:linkError', listener) }
    }
  },
  tab: {
    request: (product: string, url: string, live: boolean): Promise<TabRequest> => ipcRenderer.invoke('tab:request', product, url, live),
    ready: (code: string): Promise<boolean> => ipcRenderer.invoke('tab:ready', code),
    cancel: (code: string): Promise<void> => ipcRenderer.invoke('tab:cancel', code),
    start: (product: string, code: string, name: string, agent: AgentKind, task: string): Promise<{ workspace: Workspace; session: SessionInfo }> =>
      ipcRenderer.invoke('tab:start', product, code, name, agent, task)
  },
  lanes: {
    get: (productId: string): Promise<BrowserLaneView> => ipcRenderer.invoke('lanes:get', productId),
    setAccount: (productId: string, account: string): Promise<BrowserLaneView> => ipcRenderer.invoke('lanes:setAccount', productId, account),
    open: (productId: string): Promise<BrowserLaneView> => ipcRenderer.invoke('lanes:open', productId)
  },
  updates: {
    get: (): Promise<UpdateSnapshot> => ipcRenderer.invoke('updates:get'),
    check: (manual = true): Promise<void> => ipcRenderer.invoke('updates:check', manual),
    automatic: (value: boolean): Promise<void> => ipcRenderer.invoke('updates:automatic', value),
    download: (): Promise<void> => ipcRenderer.invoke('updates:download'),
    cancel: (): Promise<void> => ipcRenderer.invoke('updates:cancel'),
    restart: (): Promise<void> => ipcRenderer.invoke('updates:restart'),
    guide: (id: ToolId | 'planaria'): Promise<void> => ipcRenderer.invoke('updates:guide', id),
    prepare: (id: ToolId): Promise<ToolPlan> => ipcRenderer.invoke('updates:prepare', id),
    execute: (token: string, product?: string): Promise<SessionInfo> => ipcRenderer.invoke('updates:execute', token, product),
    onChanged: (cb: (value: UpdateSnapshot) => void) => {
      const listener = (_e: unknown, value: UpdateSnapshot) => cb(value)
      ipcRenderer.on('updates:changed', listener)
      return () => ipcRenderer.removeListener('updates:changed', listener)
    }
  },
  sessions: {
    startSetup: (agent: AgentKind, text: string): Promise<SessionInfo> => ipcRenderer.invoke('setup:agent', agent, text),
    list: (): Promise<SessionInfo[]> => ipcRenderer.invoke('sessions:list'),
    stop: (id: string): Promise<void> => ipcRenderer.invoke('sessions:stop', id),
    resume: (id: string): Promise<SessionInfo> => ipcRenderer.invoke('sessions:resume', id),
    dismiss: (id: string): Promise<void> => ipcRenderer.invoke('sessions:dismiss', id),
    onChanged: (cb: (sessions: SessionInfo[]) => void): (() => void) => {
      const listener = (_e: unknown, sessions: SessionInfo[]): void => cb(sessions)
      ipcRenderer.on('sessions:changed', listener)
      return () => ipcRenderer.removeListener('sessions:changed', listener)
    },
    start: (workspaceId: string, agent: AgentKind | 'shell', cols?: number, rows?: number): Promise<SessionInfo> =>
      ipcRenderer.invoke('sessions:start', workspaceId, agent, cols, rows)
  },
  terminal: {
    open: (request: TerminalRequest): Promise<SessionInfo> => ipcRenderer.invoke('terminal:open', request),
    write: (id: string, data: string): void => ipcRenderer.send('terminal:write', id, data),
    resize: (id: string, cols: number, rows: number): void => ipcRenderer.send('terminal:resize', id, cols, rows),
    snapshot: (id: string): Promise<TerminalSnapshot> => ipcRenderer.invoke('terminal:snapshot', id),
    onData: (cb: (id: string, chunk: string, sequence: number) => void): (() => void) => {
      const listener = (_e: unknown, id: string, chunk: string, sequence: number): void => cb(id, chunk, sequence)
      ipcRenderer.on('terminal:data', listener)
      return () => ipcRenderer.removeListener('terminal:data', listener)
    }
  }
}

export type PlanariaApi = typeof api
contextBridge.exposeInMainWorld('planaria', api)

import type { Workflow } from '../main/domain/workflow'
import type { TaskDraft } from '../main/domain/task-editor'
import type { BrowserIdentity } from '../main/domain/claude-browser'
import { isCommand, type CommandId, type ProductMenuAction } from '../main/domain/app-menu'
import type { AccountsView, Connection } from '../main/domain/accounts'
import type { TrialView } from '../main/domain/account-trial'
import type { EnrollmentCommand, EnrollmentPlan, EnrollmentView } from '../main/domain/enrollment'
import type { OpeningsView } from '../main/domain/openings'
import type { CliView, GitIdentity } from '../main/domain/cli'
import type { PrepareView, SiteId } from '../main/domain/prepare'
import type { AccountAction, PanelRequest, TaskScope, WorkbenchData } from '../main/domain/workbench'
import type { BootstrapInput, BootstrapResult } from '../main/domain/bootstrap'
import type { GuideId, GuideView, StepId as GuideStep } from '../main/domain/guided'
import type { Checklist, ConnectOptions, InfrastructureView, Offer, PageId, ServiceId } from '../main/domain/infrastructure'
import type { Idea, IdeaRef, IdeaDraft, SignalSource, Signal } from '../main/domain/ideas'
import type { Ga4Binding, Ga4Config, Ga4Report } from '../main/domain/ga4'
import type { Comparison, Ending, Goal, LoopView } from '../main/domain/loop'
import type { Report } from '../main/integrations/dashboard'
import type { ChatView } from '../main/domain/chat'
import type { Outcome, TrackerView } from '../main/domain/tracker'
import type { Answer, Board, BoardSettings, BoardView, Ga4Catalog, Ga4Change, Ga4Setup, Live, OwnReport, OwnResult, Source } from '../main/domain/dashboard'
import type { JourneyPlan, JourneySummary, JourneyView } from '../main/domain/journey'
import type { Direction, DirectionDraft, DirectionRef, DirectionReport } from '../main/domain/directions'
import type { Binding, ResourceId, ResourcesView } from '../main/domain/resources'
import type { BrowserAgent } from '../main/domain/model'
import type { CloudRequest, CloudView } from '../main/domain/cloud-run'
import type { Organization, ReleaseScope, ReleaseView, ReleaseRequest } from '../main/domain/release'
import type { ExtensionView, PluginList, RegistryPage, RepoView } from '../main/domain/extensions'
import type { ToolInfo, Preferences, SkillEntry } from '../main/domain/setup'
import type { Appearance, Theme, Transparency } from '../main/domain/theme'
import type { LanguageSetting, LanguageState } from '../main/domain/language'
import type { ProductLook, ProductStatus } from '../main/domain/product-nav'
import type { PreviewAction, PreviewPlace, PreviewState } from '../main/domain/preview'
import type { Channel, LinkId, OnlineProduct, PublishChoices, PublishView, StepId } from '../main/domain/publish'
import type { AdAccount, AdPage, AdPlatform, GrowthService, GrowthView, MakeModel, MakeOption, NetworkId, SignedIn } from '../main/domain/growth'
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
    product: (expanded: boolean): Promise<ProductMenuAction | undefined> => ipcRenderer.invoke('app-menu:product', expanded),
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
  preview: {
    get: (id: string): Promise<PreviewState | null> => ipcRenderer.invoke('preview:get', id),
    /** Where the page of a running preview goes, or null to hide it. */
    place: (id: string, place: PreviewPlace | null): Promise<void> => ipcRenderer.invoke('preview:place', id, place),
    action: (id: string, action: PreviewAction): Promise<void> => ipcRenderer.invoke('preview:action', id, action),
    subscribe: (fn: (state: PreviewState) => void) => {
      const listener = (_e: unknown, state: PreviewState) => fn(state)
      ipcRenderer.on('preview:changed', listener)
      return () => { ipcRenderer.removeListener('preview:changed', listener) }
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
  cli: {
    view: (): Promise<CliView> => ipcRenderer.invoke('cli:view'),
    saveGit: (identity: GitIdentity): Promise<CliView> => ipcRenderer.invoke('cli:git', identity),
    suggest: (): Promise<GitIdentity> => ipcRenderer.invoke('cli:suggest')
  },
  prepare: {
    view: (): Promise<PrepareView> => ipcRenderer.invoke('prepare:view'),
    open: (id: SiteId): Promise<PrepareView> => ipcRenderer.invoke('prepare:open', id),
    openRest: (): Promise<PrepareView> => ipcRenderer.invoke('prepare:rest'),
    confirm: (id: SiteId, signedIn: boolean): Promise<PrepareView> => ipcRenderer.invoke('prepare:confirm', id, signedIn),
    need: (id: SiteId, needed: boolean): Promise<PrepareView> => ipcRenderer.invoke('prepare:need', id, needed),
    check: (): Promise<PrepareView> => ipcRenderer.invoke('prepare:check')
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
    /** Makes the service account that reads Analytics, after a native confirmation. */
    setUpReader: (quotaProject: string): Promise<InfrastructureView> => ipcRenderer.invoke('infrastructure:setUpReader', quotaProject),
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
    /** The products of this profile whose website is up. */
    online: (): Promise<OnlineProduct[]> => ipcRenderer.invoke('publish:online'),
    choose: (scope: ReleaseScope, channel: Channel, value: PublishChoices): Promise<PublishView> => ipcRenderer.invoke('publish:choose', scope, channel, value),
    start: (scope: ReleaseScope, channel: Channel, done?: StepId): Promise<PublishView> => ipcRenderer.invoke('publish:start', scope, channel, done),
    /** Make a measurement ID for this website in the owner's Firebase project, after a yes. */
    count: (scope: ReleaseScope, channel: Channel, site: string): Promise<PublishView> => ipcRenderer.invoke('publish:count', scope, channel, site),
    /** Merge a worktree into the main copy, after a yes. False when the owner said no. */
    merge: (scope: ReleaseScope): Promise<boolean> => ipcRenderer.invoke('publish:merge', scope),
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
  voice: {
    system: (): Promise<void> => ipcRenderer.invoke('voice:system'),
    status: (): Promise<{ available: boolean; model?: string }> => ipcRenderer.invoke('voice:status'),
    choose: (): Promise<{ available: boolean; model?: string }> => ipcRenderer.invoke('voice:choose'),
    reset: (): Promise<{ available: boolean; model?: string }> => ipcRenderer.invoke('voice:reset'),
    transcribe: (samples: Int16Array): Promise<string> => ipcRenderer.invoke('voice:transcribe', samples),
    cancel: (): Promise<void> => ipcRenderer.invoke('voice:cancel')
  },
  theme: {
    current: async (): Promise<Theme> => (await ipcRenderer.invoke('theme:get')).theme,
    appearance: (): Promise<Appearance> => ipcRenderer.invoke('theme:get'),
    setTransparency: (value: Transparency): Promise<void> => ipcRenderer.invoke('theme:transparency', value),
    set: (theme: Theme): Promise<void> => ipcRenderer.invoke('theme:set', theme),
    media: (id: string): Promise<Uint8Array | undefined> => ipcRenderer.invoke('theme:media', id),
    replace: (data: Uint8Array | null): Promise<void> => ipcRenderer.invoke('theme:replace', data),
    adjust: (id: string, intensity: number, paused: boolean): Promise<void> => ipcRenderer.invoke('theme:adjust', id, intensity, paused),
    subscribe: (fn: (theme: Theme, transparency: Transparency, background?: Appearance['background']) => void) => {
      const listener = (_: Electron.IpcRendererEvent, value: Appearance) => fn(value.theme, value.transparency, value.background)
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
  loop: {
    view: (product: string): Promise<LoopView> => ipcRenderer.invoke('loop:view', product),
    mark: (product: string, marker: { at: number; label: string }): Promise<LoopView> => ipcRenderer.invoke('loop:mark', product, marker),
    unmark: (product: string, marker: string): Promise<LoopView> => ipcRenderer.invoke('loop:unmark', product, marker),
    compare: (product: string, source: Source, goal: Goal, marker: string): Promise<Comparison> => ipcRenderer.invoke('loop:compare', product, source, goal, marker),
    propose: (product: string, source: Source, goal: Goal, agent: AgentKind, idea: string): Promise<{ view: LoopView; session: string }> => ipcRenderer.invoke('loop:propose', product, source, goal, agent, idea),
    update: (product: string, change: string, input: { marker?: string | null; ending?: Ending | null }): Promise<LoopView> => ipcRenderer.invoke('loop:update', product, change, input)
  },
  workflow: {
    read: (id: string): Promise<Workflow | null> => ipcRenderer.invoke('workflow:read', id),
    duet: (id: string): Promise<void> => ipcRenderer.invoke('workflow:duet', id),
    review: (id: string, work: string): Promise<string> => ipcRenderer.invoke('workflow:review', id, work),
    start: (id: string, work: string | null, tool: 'shell' | 'claude', prompt: string, task?: string): Promise<{ workspace: Workspace; session: SessionInfo } | undefined> =>
      ipcRenderer.invoke('workflow:start', id, work, tool, prompt, task)
  },
  tracker: {
    refine: (product: string, draft: TaskDraft & { context: string }): Promise<TaskDraft | undefined> => ipcRenderer.invoke('tracker:refine', product, draft),
    edit: (product: string, task: string, draft: TaskDraft): Promise<TrackerView> => ipcRenderer.invoke('tracker:edit', product, task, draft),
    view: (product: string): Promise<TrackerView> => ipcRenderer.invoke('tracker:view', product),
    add: (product: string, draft: { title: string; detail: string }, parent?: string): Promise<TrackerView> => ipcRenderer.invoke('tracker:add', product, draft, parent),
    adopt: (product: string, worktree: string): Promise<TrackerView> => ipcRenderer.invoke('tracker:adopt', product, worktree),
    take: (product: string, source: Source, key: string): Promise<TrackerView> => ipcRenderer.invoke('tracker:take', product, source, key),
    settings: (product: string, repo: string | null, auto: boolean): Promise<TrackerView> => ipcRenderer.invoke('tracker:settings', product, repo, auto),
    issue: (product: string, task: string): Promise<TrackerView> => ipcRenderer.invoke('tracker:issue', product, task),
    sync: (product: string): Promise<TrackerView> => ipcRenderer.invoke('tracker:sync', product),
    start: (product: string, task: string, agent: AgentKind): Promise<{ view: TrackerView; session: string }> => ipcRenderer.invoke('tracker:start', product, task, agent),
    update: (product: string, task: string, input: { marker?: string | null; outcome?: Outcome | null }): Promise<TrackerView> => ipcRenderer.invoke('tracker:update', product, task, input),
    open: (product: string, task: string, what: 'issue' | 'pull'): Promise<void> => ipcRenderer.invoke('tracker:open', product, task, what)
  },
  dashboard: {
    report: (product: string, source: Source): Promise<Report> => ipcRenderer.invoke('dashboard:report', product, source),
    saveReport: (product: string, source: Source): Promise<boolean> => ipcRenderer.invoke('dashboard:saveReport', product, source),
    watch: (product: string, source: Source): Promise<Live> => ipcRenderer.invoke('dashboard:watch', product, source),
    refresh: (product: string, source: Source): Promise<Live | undefined> => ipcRenderer.invoke('dashboard:refresh', product, source),
    unwatch: (product: string, source: Source): Promise<void> => ipcRenderer.invoke('dashboard:unwatch', product, source),
    question: (product: string, question: { name: string; sql: string }): Promise<BoardView> => ipcRenderer.invoke('dashboard:question', product, question),
    unquestion: (product: string, id: string): Promise<BoardView> => ipcRenderer.invoke('dashboard:unquestion', product, id),
    ask: (product: string, id: string): Promise<Answer> => ipcRenderer.invoke('dashboard:ask', product, id),
    reports: (product: string, reports: (Omit<OwnReport, 'id'> & { id?: string })[]): Promise<BoardView> => ipcRenderer.invoke('dashboard:reports', product, reports),
    fields: (product: string): Promise<Ga4Catalog> => ipcRenderer.invoke('dashboard:fields', product),
    runReport: (product: string, id: string): Promise<OwnResult> => ipcRenderer.invoke('dashboard:runReport', product, id),
    view: (product: string): Promise<BoardView> => ipcRenderer.invoke('dashboard:view', product),
    save: (product: string, settings: BoardSettings): Promise<BoardView> => ipcRenderer.invoke('dashboard:save', product, settings),
    read: (product: string, source: Source): Promise<Board> => ipcRenderer.invoke('dashboard:read', product, source),
    setup: (product: string): Promise<Ga4Setup> => ipcRenderer.invoke('dashboard:setup', product),
    apply: (product: string, changes: Ga4Change[]): Promise<Ga4Setup> => ipcRenderer.invoke('dashboard:apply', product, changes),
    allowChanges: (product: string): Promise<void> => ipcRenderer.invoke('dashboard:allowChanges', product),
    build: (product: string): Promise<BoardView> => ipcRenderer.invoke('dashboard:build', product),
    open: (product: string, page: 'dashboard' | 'analytics' | 'key' | 'project', region?: string): Promise<void> => ipcRenderer.invoke('dashboard:open', product, page, region)
  },
  growth: {
    view: (product: string): Promise<GrowthView> => ipcRenderer.invoke('growth:view', product),
    models: (product: string, kind: 'image' | 'video', reference: boolean): Promise<MakeModel[]> => ipcRenderer.invoke('growth:models', product, kind, reference),
    options: (product: string, model: string): Promise<MakeOption[]> => ipcRenderer.invoke('growth:options', product, model),
    make: (product: string, request: unknown): Promise<GrowthView> => ipcRenderer.invoke('growth:make', product, request),
    collect: (product: string, task: string): Promise<GrowthView> => ipcRenderer.invoke('growth:collect', product, task),
    add: (product: string): Promise<GrowthView | null> => ipcRenderer.invoke('growth:add', product),
    remove: (product: string, creative: string): Promise<GrowthView> => ipcRenderer.invoke('growth:remove', product, creative),
    media: (product: string, creative: string): Promise<Uint8Array> => ipcRenderer.invoke('growth:media', product, creative),
    reveal: (product: string, creative: string): Promise<void> => ipcRenderer.invoke('growth:reveal', product, creative),
    signIn: (service: GrowthService): Promise<SignedIn> => ipcRenderer.invoke('growth:signIn', service),
    reopen: (service: GrowthService): Promise<boolean> => ipcRenderer.invoke('growth:reopen', service),
    cancel: (service: GrowthService): Promise<boolean> => ipcRenderer.invoke('growth:cancel', service),
    signOut: (service: GrowthService): Promise<SignedIn> => ipcRenderer.invoke('growth:signOut', service),
    /** Write only: what signs an account in goes to the keychain and is never read back. */
    connect: (product: string, network: NetworkId): Promise<GrowthView> => ipcRenderer.invoke('growth:connect', product, network),
    networks: (): Promise<NetworkId[]> => ipcRenderer.invoke('growth:networks'),
    connecting: (): Promise<NetworkId | null> => ipcRenderer.invoke('growth:connecting'),
    reopenConnect: (): Promise<boolean> => ipcRenderer.invoke('growth:reopenConnect'),
    cancelConnect: (): Promise<boolean> => ipcRenderer.invoke('growth:cancelConnect'),
    disconnect: (product: string, account: string): Promise<GrowthView> => ipcRenderer.invoke('growth:disconnect', product, account),
    link: (product: string, accounts: string[]): Promise<GrowthView> => ipcRenderer.invoke('growth:link', product, accounts),
    suggest: (product: string, note: string): Promise<GrowthView> => ipcRenderer.invoke('growth:suggest', product, note),
    post: (product: string, request: unknown): Promise<GrowthView> => ipcRenderer.invoke('growth:post', product, request),
    saveDraft: (product: string, draft: unknown, id?: string): Promise<GrowthView> => ipcRenderer.invoke('growth:saveDraft', product, draft, id),
    removeDraft: (product: string, id: string): Promise<GrowthView> => ipcRenderer.invoke('growth:removeDraft', product, id),
    resend: (product: string, post: string): Promise<GrowthView> => ipcRenderer.invoke('growth:resend', product, post),
    unschedule: (product: string, post: string): Promise<GrowthView> => ipcRenderer.invoke('growth:unschedule', product, post),
    adPlaces: (product: string, platform: AdPlatform): Promise<{ accounts: AdAccount[]; pages: AdPage[] }> => ipcRenderer.invoke('growth:adPlaces', product, platform),
    linkAds: (product: string, platform: AdPlatform, account: string, page: string): Promise<GrowthView> => ipcRenderer.invoke('growth:linkAds', product, platform, account, page),
    createTest: (product: string, request: unknown): Promise<GrowthView> => ipcRenderer.invoke('growth:createTest', product, request),
    finishTest: (product: string, test: string): Promise<GrowthView> => ipcRenderer.invoke('growth:finishTest', product, test),
    startTest: (product: string, test: string): Promise<GrowthView> => ipcRenderer.invoke('growth:startTest', product, test),
    pauseTest: (product: string, test: string): Promise<GrowthView> => ipcRenderer.invoke('growth:pauseTest', product, test),
    readTest: (product: string, test: string): Promise<GrowthView> => ipcRenderer.invoke('growth:readTest', product, test),
    /** A service, a network's page for apps, or the id of a post that was sent. */
    open: (product: string, page: string): Promise<void> => ipcRenderer.invoke('growth:open', product, page),
    subscribe: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('growth:changed', listener)
      return () => { ipcRenderer.removeListener('growth:changed', listener) }
    }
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
  extensions: {
    view: (): Promise<ExtensionView> => ipcRenderer.invoke('extensions:view'),
    repo: (address: string): Promise<RepoView> => ipcRenderer.invoke('extensions:repo', address),
    keep: (repo: string, keep: boolean): Promise<ExtensionView> => ipcRenderer.invoke('extensions:keep', repo, keep),
    read: (id: string): Promise<{ name: string; source: string; text: string; files: string[] }> => ipcRenderer.invoke('extensions:read', id),
    install: (id: string): Promise<ExtensionView> => ipcRenderer.invoke('extensions:install', id),
    removeSkill: (name: string): Promise<ExtensionView> => ipcRenderer.invoke('extensions:removeSkill', name),
    plugins: (): Promise<PluginList> => ipcRenderer.invoke('extensions:plugins'),
    plugin: (id: string, action: 'install' | 'update' | 'remove' | 'on' | 'off'): Promise<PluginList> => ipcRenderer.invoke('extensions:plugin', id, action),
    market: (name: string, action: 'add' | 'update' | 'remove'): Promise<PluginList> => ipcRenderer.invoke('extensions:market', name, action),
    registry: (query: string, cursor?: string): Promise<RegistryPage> => ipcRenderer.invoke('extensions:registry', query, cursor),
    addServer: (server: { name: string; url?: string; command?: string[] | string }): Promise<ExtensionView> => ipcRenderer.invoke('extensions:addServer', server),
    removeServer: (name: string): Promise<ExtensionView> => ipcRenderer.invoke('extensions:removeServer', name),
    subscribe: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('extensions:changed', listener)
      return () => { ipcRenderer.removeListener('extensions:changed', listener) }
    }
  },
  setup: {
    get: (): Promise<ToolInfo> => ipcRenderer.invoke('setup:get'),
    save: (value: Preferences): Promise<ToolInfo> => ipcRenderer.invoke('setup:save', value),
    external: (id: string): Promise<void> => ipcRenderer.invoke('setup:external', id),
    skills: (source: 'industry' | 'local'): Promise<SkillEntry[]> => ipcRenderer.invoke('setup:skills', source),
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
    status: (id: string): Promise<ProductStatus> => ipcRenderer.invoke('products:status', id),
    look: (id: string, look: ProductLook): Promise<Product> => ipcRenderer.invoke('products:look', id, look),
    fold: (id: string, open: boolean): Promise<Product> => ipcRenderer.invoke('products:fold', id, open),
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
    launch: (review: string, replace = false, session?: string): Promise<SessionInfo | undefined> => ipcRenderer.invoke('claudeBrowser:launch', review, replace, session)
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
    postpone: (reason: 'typing' | 'later'): Promise<void> => ipcRenderer.invoke('updates:postpone', reason),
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
  chat: {
    /** null: the window already shows this version. */
    read: (id: string, version?: string): Promise<ChatView | null> => ipcRenderer.invoke('chat:read', id, version),
    send: (id: string, text: string): Promise<void> => ipcRenderer.invoke('chat:send', id, text),
    stop: (id: string): Promise<void> => ipcRenderer.invoke('chat:stop', id),
    handOver: (id: string, agent: BrowserAgent): Promise<SessionInfo> => ipcRenderer.invoke('chat:handOver', id, agent)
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

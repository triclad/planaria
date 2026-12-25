import { restoreWindow, useWindowState } from './WindowControls'
import { ServiceIcon } from './ServiceIcon'
import { useCommandMenu } from './CommandMenu'
import type { TerminalCheck } from '../../main/domain/terminal'
import { Accounts } from './Accounts'
import { Infrastructure } from './Infrastructure'
import type { GuideId } from '../../main/domain/guided'
import { Guided } from './Guided'
import { EnrollmentDialog } from './Enrollment'
import { enrollmentMessages } from '../../main/domain/locales/enrollment'
import { LocalSummary, ProfileStart } from './ProfileStart'
import { ConnectionPlan } from './ConnectionPlan'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import { isService, serviceIds, type Checklist, type ServiceId } from '../../main/domain/infrastructure'
import { infrastructureMessages } from '../../main/domain/locales/infrastructure'
import type { ResourceId } from '../../main/domain/resources'
import { accountsMessages } from '../../main/domain/locales/accounts'
import { ErrorText } from './ErrorText'
import { appMessages } from '../../main/domain/locales/app'
import { useText, SettingContext } from './i18n'
import { languageNames, type LanguageSetting } from '../../main/domain/language'
import { UpdateCenter, useUpdates } from './UpdateCenter'
import { updateMessages } from '../../main/domain/locales/updates'
import { version } from '../../../package.json'
import { ideasMessages } from '../../main/domain/locales/ideas'
import { NewProduct } from './NewProduct'
import { Ideas } from './Ideas'
import { Journey, type JourneyTarget } from './Journey'
import { Publish } from './Publish'
import { publishMessages } from '../../main/domain/locales/publish'
import { Directions } from './Directions'
import { directionsMessages } from '../../main/domain/locales/directions'
import { journeyMessages } from '../../main/domain/locales/journey'
import type { Idea } from '../../main/domain/ideas'
import { templates, type BootstrapResult } from '../../main/domain/bootstrap'
import { Release } from './Release'
import { Setup, type SetupPage } from './Setup'
import { Workbench } from './Workbench'
import { WorkbenchPanel } from './WorkbenchPanels'
import { workbenchMessages } from '../../main/domain/locales/workbench'
import { keyServices, takesKey, type AccountAction, type Filters, type PanelRequest, type TaskScope } from '../../main/domain/workbench'
import { isRegistrar, registrars, type Registrar } from '../../main/domain/enrollment'
import type { ProfileMarker } from '../../main/domain/profile-markers'
import type { ToolInfo } from '../../main/domain/setup'
import { useContext, useCallback, useEffect, useLayoutEffect, useState, useRef } from 'react'
import { THEMES, type Theme } from '../../main/domain/theme'
import { AGENT_LABELS as LABELS, AGENT_KINDS, isBrowserAgent, type AgentKind, type BrowserAgent, type Product, type SessionProfile, type Workspace } from '../../main/domain/model'
import type { BrowserLaneView } from '../../preload/index'
import mark from './planaria-mark.svg'
import { Avatar, Icon, ProfileGlyph } from './Icon'
import { BrowserCenter, ChromeLink } from './BrowserCenter'
import { ProfileLinks } from './ProfileLinks'
import { Openings } from './Openings'
import { openingMessages } from '../../main/domain/locales/openings'
import type { LinkGroup } from '../../main/domain/profile-links'
import { linkMessages } from '../../main/domain/locales/profile-links'
import { browserMessages } from '../../main/domain/locales/claude-browser'
import { ChromeProfiles } from './ChromeProfiles'
import { ShareTab } from './ShareTab'
import { Sessions } from './Sessions'
import { TerminalPanel, TerminalToggle, useTerminalPanel } from './TerminalPanel'
import { AgentSetup } from './AgentSetup'
import { launchTask, type BrowserMode } from './task-routing'


export function App() {
  const t = useText(appMessages)
  const work = useText(workbenchMessages)
  const on = useText(onboardingMessages)
  const enroll = useText(enrollmentMessages)
  const [enrollment, setEnrollment] = useWindowState('enrollment', false)
  const [batch, setBatch] = useState<{ services?: Registrar[]; live?: boolean }>({})
  const beginEnrollment = (services?: Registrar[], live = false) => {
    if (!enrollment) setBatch({ services, live })
    setEnrollment(true)
  }
  const openingText = useText(openingMessages)
  const [opening, setOpening] = useWindowState<{ id?: ResourceId }>('openings')
  const openAccounts = (id?: ResourceId) => {
    restoreWindow('openings')
    setOpening(current => ({ id: id ?? current?.id }))
  }
  const browserText = useText(browserMessages)
  const [start, setStart] = useState<boolean | 'browser'>(window.planaria.desktop.browserSetup ? 'browser' : true)
  const [editChrome, setEditChrome] = useWindowState<{ profile: SessionProfile; returnTo?: boolean }>('chrome-link')
  const [checklist, selectChecks] = useState<ServiceId[]>([...serviceIds])
  const [setupService, selectSetupService] = useState<ServiceId>('github')
  const [expand, setExpand] = useState(0)
  const [quick, setQuick] = useState<{ plan: Checklist; request?: PanelRequest }>()
  const languageSetting = useContext(SettingContext)
  const ideaText = useText(ideasMessages)
  const [theme, setTheme] = useState<Theme>('dark')
  useEffect(() => {
    const apply = (value: Theme) => {
      document.documentElement.dataset.theme = value
      setTheme(value)
    }
    let changed = false
    const unsubscribe = window.planaria.theme.subscribe((value) => { changed = true; apply(value) })
    void window.planaria.theme.current().then(value => { if (!changed) apply(value) })
    return unsubscribe
  }, [])
  const [profile, setProfile] = useState<SessionProfile | null>()
  const [tools, setTools] = useState<ToolInfo>()
  // Directions can add an MCP server to Profile setup; reload so the setup panel never saves an older list over it.
  const refreshTools = (then?: () => void) => {
    if (!profile) return then?.()
    void window.planaria.setup.get().then(info => { setTools(info); then?.() }).catch(e => setError(String(e)))
  }
  const [newProduct, setNewProduct] = useWindowState('create', false)
  const [ideas, setIdeas] = useWindowState<{id?: string}>('ideas')
  const [fromIdea, setFromIdea] = useState<Idea>()
  const [journey, setJourney] = useWindowState<{ key?: string }>('journey')
  const journeyText = useText(journeyMessages)
  const publishText = useText(publishMessages)
  const [publishing, setPublishing] = useWindowState('publish', false)
  const [domainSite, setDomainSite] = useState<{ product: Product; workspaces: Workspace[] }>()
  const [directions, setDirections] = useWindowState<{ id?: string }>('directions')
  const directionText = useText(directionsMessages)
  const justCreated = useRef<BootstrapResult | null>(null)
  const [release, setRelease] = useWindowState<'Readiness' | 'Resources' | 'Analytics'>('release')
  const accountText = useText(accountsMessages)
  const [accounts, setAccounts] = useWindowState<{ id?: ResourceId; mcp?: boolean; returnWeb?: boolean }>('accounts')
  const [panel, setPanel] = useWindowState<TaskScope>('panel')
  const [workspaceMethod, setWorkspaceMethod] = useState<Filters['method']>('all')
  const [workspaceVisit, setWorkspaceVisit] = useState(0)
  const [choice, choose] = useState<TaskScope>({ id: 'github', task: 'account' })
  const [preferred, prefer] = useState<BrowserAgent>()
  const [pendingMcp, setPendingMcp] = useState<ResourceId>()
  const infrastructureText = useText(infrastructureMessages)
  const [infrastructure, setInfrastructure] = useWindowState<{ id?: ServiceId }>('infra')
  const [guide, setGuide] = useWindowState<{ id: GuideId; product?: string }>('guide')
  const [setup, setSetup] = useWindowState<SetupPage>('setup')
  useEffect(() => {
    if (profile) void window.planaria.setup.get().then(setTools).catch(e=>setError(String(e)))
  }, [profile])
  const [profiles, setProfiles] = useState<SessionProfile[]>([])
  const chooseChrome = useCallback((p: SessionProfile, returnTo = false) => {
    restoreWindow('chrome-link')
    setEditChrome(() => ({ profile: p, returnTo }))
  }, [setEditChrome])
  useEffect(() => window.planaria.profiles.onEdit(p => {
    chooseChrome(p, true)
    void window.planaria.desktop.list().then(setProfiles)
  }), [chooseChrome])
  const [markers, setMarkers] = useState<ProfileMarker[]>([])
  const activeProfile = markers.find(marker => marker.current)
  const linkText = useText(linkMessages)
  const [showLinks, setShowLinks] = useWindowState('links', false)
  const [links, setLinks] = useState<LinkGroup[]>([])
  useEffect(() => {
    const read = () => { void window.planaria.desktop.links().then(setLinks).catch(() => {}) }
    read()
    window.addEventListener('focus', read)
    const off = window.planaria.desktop.onLinks(read)
    return () => { off(); window.removeEventListener('focus', read) }
  }, [showLinks])
  const pendingSession = useRef<string>(undefined)
  const jumped = useRef(false)
  const activeMarker = useRef<HTMLButtonElement>(null)
  const [search, setSearch] = useState('')
  const searchField = useRef<HTMLInputElement>(null)
  const [focusWorkspace, setFocusWorkspace] = useState<string>()
  const [collapsed, setCollapsed] = useState(window.planaria.desktop.collapsed)
  const [inspector, setInspector] = useState<'context' | 'workspaces' | 'browser' | null>(null)

  const [products, setProducts] = useState<Product[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [detected, setDetected] = useState(false)
  const [agents, setAgents] = useState<Record<AgentKind, boolean>>({ claude: false, codex: false, gemini: false, opencode: false })
  const [browserMode, setBrowserMode] = useState<BrowserMode>('linked')
  const shareTab = browserMode === 'tab'
  const separate = browserMode === 'separate'
  const [liveTab, setLiveTab] = useState(true)
  const [starting, setStarting] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', agent: 'claude' as AgentKind, prompt: '', url: '' })
  const [lane, setLane] = useState<BrowserLaneView | null>(null)
  const [accountDraft, setAccountDraft] = useState('')
  useEffect(() => window.planaria.profiles.onLinkError(() => {
    setError('Could not open this link in Planaria. Check the address and try again.')
  }), [])
  const refresh = useCallback(async (selectFirst = true) => {
    const list = await window.planaria.products.list()
    setProducts(list)
    if (selectFirst) setSelected((s) => s ?? list[0]?.id ?? null)
  }, [])

  const detection = useRef(0)
  const findAgents = useCallback(async () => {
    const request = ++detection.current
    const found = await window.planaria.agents.detect().catch(e => {
      if (request === detection.current) { setError(String(e)); setDetected(true) }
      return undefined
    })
    if (!found || request !== detection.current) return false
    setDetected(true)
    setAgents(found)
    const first = AGENT_KINDS.find((a) => found[a])
    if (first) setForm((f) => found[f.agent] ? f : { ...f, agent: first })
    return !!first
  }, [])

  useEffect(() => {
    void window.planaria.desktop.current().then(current => {
      setProfile(current)
      if (current) setInspector(null)
      void refresh(false)
    })
    const sync = () => {
      void window.planaria.desktop.list().then(setProfiles)
      void window.planaria.desktop.markers().then(setMarkers)
    }
    sync()
    window.addEventListener('focus', sync)
    void findAgents()
    return () => window.removeEventListener('focus', sync)
  }, [refresh, findAgents])
  useLayoutEffect(() => {
    const button = activeMarker.current
    const strip = button?.parentElement
    if (!button || !strip) return
    // Regaining window focus refreshes the list before a click lands. Keep the
    // user's scroll position when that refresh still selects the same slot.
    const reveal = () => button.scrollIntoView({ block: 'nearest' })
    reveal()
    let height = strip.clientHeight
    const observer = new ResizeObserver(() => {
      const next = strip.clientHeight
      if (next < height) {
        // A resize notification can arrive after the user has already scrolled.
        // Only recover a marker clipped by the new lower edge.
        const bottom = button.getBoundingClientRect().bottom - strip.getBoundingClientRect().top
        if (bottom > next && bottom <= height + 1) reveal()
      }
      height = next
    })
    observer.observe(strip)
    return () => observer.disconnect()
  }, [activeProfile?.slot, collapsed])
  const noAgent = detected && !AGENT_KINDS.some(a => agents[a])
  // Someone who went away to install an agent finds it here on return.
  useEffect(() => {
    if (!noAgent) return
    const look = () => { void findAgents() }
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [noAgent, findAgents])

  useEffect(() => {
    let ignore = false
    setWorkspaces([])
    setFocusWorkspace(undefined)
    setLane(null)
    setBrowserMode('linked')
    setForm((f) => ({ ...f, name: '', prompt: '', url: '' }))
    const result = justCreated.current?.product.id === selected ? justCreated.current : null
    justCreated.current = null
    const wanted = pendingSession.current
    pendingSession.current = undefined
    setActive(wanted ?? result?.session?.id ?? (result ? 'starter' : selected ? null : 'new'))
    setError(result?.warning ?? null)
    if (result) {
      setWorkspaces([result.workspace])
      setFocusWorkspace(result.workspace.id)
    }
    if (selected) {
      void window.planaria.workspaces.list(selected).then((list) => {
        if (!ignore) setWorkspaces(list)
      }, (e) => { if (!ignore) setError(String(e)) })
      void window.planaria.lanes.get(selected).then((lane) => {
        if (ignore) return
        setLane(lane)
        setAccountDraft(lane.expectedAccount ?? profile?.email ?? '')
      }, (e) => { if (!ignore) setError(String(e)) })
    }
    return () => { ignore = true }
  }, [selected, profile])

  useEffect(() => {
    if (focusWorkspace && inspector === 'workspaces') {
      document.getElementById('work-' + focusWorkspace)?.scrollIntoView({ block: 'nearest' })
    }
  }, [focusWorkspace, inspector])

  const guard = async (work: () => Promise<void>): Promise<void> => {
    setError(null)
    setStarting(true)
    try {
      await work()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setStarting(false)
    }
  }

  const createProduct = () => { setFromIdea(undefined); setNewProduct(true) }
  const created = async (result: BootstrapResult) => {
    justCreated.current = result
    setProducts(list => [...list.filter(p => p.id !== result.product.id), result.product])
    setSearch('')
    setInspector('workspaces')
    setSelected(result.product.id)
    setFromIdea(undefined)
    setNewProduct(false)
  }

  const addProduct = (): Promise<void> => guard(async () => {
    const product = await window.planaria.products.add()
    if (product) {
      await refresh()
      setSelected(product.id)
    }
  })

  const removeProduct = (): Promise<void> => guard(async () => {
    if (!selected || !await window.planaria.products.remove(selected)) return
    const list = await window.planaria.products.list()
    setProducts(list)
    setSelected(list[0]?.id ?? null)
  })

  const startTask = (code?: string): Promise<void> => guard(async () => {
    if (!selected) return
    const { workspace, session } = await launchTask(window.planaria, selected, browserMode, form, code)
    setWorkspaces((w) => [...w, workspace])
    setActive(session.id)
    setBrowserMode('linked')
    setInspector('workspaces')
    setForm((f) => ({ ...f, name: '', prompt: '', url: '' }))
  })

  const saveAccount = (): Promise<void> => guard(async () => {
    if (!selected) return
    const saved = await window.planaria.lanes.setAccount(selected, accountDraft)
    setLane((l) => ({ ...saved, ...(l?.port ? { port: l.port } : {}) }))
  })

  const openLane = (): Promise<void> => guard(async () => {
    if (selected) setLane(await window.planaria.lanes.open(selected))
  })

  const openShell = (workspaceId: string, agent: AgentKind | 'shell'): Promise<void> => guard(async () => {
    if (agent === 'shell' && tools && tools.prefs.terminal !== 'Built-in') {
      return window.planaria.setup.external(workspaceId)
    }
    const session = await window.planaria.sessions.start(workspaceId, agent)
    setActive(session.id)
  })

  const product = products.find((p) => p.id === selected)
  const terminalPanel = useTerminalPanel(profile, product, setError)
  // Another coding tool can hand over a task: its worktree then exists before this page knows it.
  const unknownWork = terminalPanel.sessions.filter(s => !s.panel && s.workspaceId !== 'profile' && !workspaces.some(w => w.id === s.workspaceId)).map(s => s.workspaceId).sort().join()
  useEffect(() => {
    if (!selected || !unknownWork) return
    let ignore = false
    void window.planaria.workspaces.list(selected).then(list => {
      if (!ignore && list.some(w => unknownWork.includes(w.id))) setWorkspaces(list)
    }, () => {})
    return () => { ignore = true }
  }, [selected, unknownWork])
  const updates = useUpdates(findAgents)
  const updateText = useText(updateMessages)
  useEffect(() => { terminalPanel.setExpanded(false) }, [active, start])
  const guideProduct = domainSite?.product ?? (publishing ? product : undefined)
  const visibleWorkspaces = workspaces.filter((w) => w.productId === selected)
  const first = visibleWorkspaces.find(w => w.starter)
  const starter = templates.find(t => t.id === first?.starter)
  const runStarter = (action: 'preview' | 'test' | 'build') => guard(async () => {
    if (!first) return
    const session = action === 'build' ? await window.planaria.products.build(first.id, form.agent)
      : await window.planaria.products.run(first.id, action)
    setActive(session.id)
  })
  const match = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase())
  const showStarter = first && starter && active !== 'new'
  const title = product ? t('New task') : profile ? start === 'browser' ? browserText('AI & browser') : start ? on('Local checks') : work('Account workspace') : t('New profile')
  const goHome = () => { setWorkspaceMethod('all'); terminalPanel.setExpanded(false); setStart(true); setSelected(null); setActive('new'); setInspector(null) }
  const openBrowserCenter = () => { goHome(); terminalPanel.hide(); setStart('browser') }
  const openWorkspace = (method: Filters['method'] = 'all') => {
    goHome()
    if (!profile) return
    setStart(false)
    setWorkspaceMethod(method)
    setWorkspaceVisit(n => n + 1)
    if (method !== 'all') choose({ id: method === 'api' && !takesKey(choice.id) ? keyServices[0] : choice.id,
      task: method === 'api' ? 'key' : method === 'mcp' ? 'mcp' : 'account' })
  }
  const checkLocal = () => { goHome(); setExpand(n => n + 1) }
  const quickService = useCallback((id: ServiceId, request?: PanelRequest) => {
    if (restoreWindow('quick')) {
      if (request) void window.planaria.workbench.acknowledge(request.request, false).catch(e => setError(String(e)))
      return
    }
    setQuick({ plan: { selected: [id], skipped: [], page: id,
      ...(request?.action === 'signup' ? { registering: true } : {}) }, request })
  }, [])
  const assist = (id: ServiceId, agent: BrowserAgent, action?: AccountAction) => guard(async () => {
    selectSetupService(id)
    terminalPanel.hide()
    const session = await window.planaria.workbench.start({ id, task: 'account' }, agent, action)
    prefer(agent)
    setActive(session.id)
  })
  const leaveQuick = () => { setQuick(undefined); checkLocal() }
  const openPanel = useCallback(({ id, task }: TaskScope, servers = false) => {
    if (task === 'mcp' && servers) {
      if (!tools?.prefs.servers.length) setPendingMcp(id)
      setSetup('mcp')
    } else if (task === 'account' || task === 'mcp') setAccounts({ id, mcp: task === 'mcp' })
    else setPanel({ id, task })
  }, [tools])
  useEffect(() => {
    if (!profile) return
    const api = window.planaria.workbench
    return api.subscribe(request => {
      const shown = !terminalPanel.expanded && request.session === active && !document.querySelector('dialog[open]') && (!request.servers || !!tools)
      if (shown && request.action && request.task === 'account' && isService(request.id)) {
        quickService(request.id, request)
        return
      }
      if (shown && request.connect && request.task === 'account' && isService(request.id))
        setInfrastructure({ id: request.id })
      else if (shown) openPanel(request, request.servers)
      void api.acknowledge(request.request, shown).catch(e => setError(String(e)))
    })
  }, [profile, active, tools, openPanel, quickService, terminalPanel.expanded])
  const openBrowser = () => guard(() => window.planaria.profiles.open())
  const chooseBrowser = (mode: BrowserMode) => {
    setBrowserMode(mode)
    setForm(f => ({ ...f, url: '' }))
    if (mode === 'tab') setInspector('browser')
  }
  const newTask = () => {
    chooseBrowser('linked')
    setActive('new')
  }
  const agentNames = AGENT_KINDS
  const unsupported = (shareTab || separate) && !isBrowserAgent(form.agent)
  const needsAccount = separate && (!lane || accountDraft.trim() !== (lane.expectedAccount ?? ''))
  const runtimeButtons = (id: string) => (
    <div className="launchers">
      <button disabled={starting} onClick={() => openShell(id, 'shell')}><Icon name="terminal" />{tools && tools.prefs.terminal !== 'Built-in' ? tools.prefs.terminal : id === 'profile' ? t('Terminal') : t('Shell')}</button>
      {agentNames.map((a) => <button key={a} disabled={!agents[a] || starting} onClick={() => openShell(id, a)}>
        <ServiceIcon id={a} size={22}/>{LABELS[a]}
      </button>)}
    </div>
  )
  const details = {
    context: { title: t('Session'), icon: 'layers' },
    workspaces: { title: t('Workspaces'), icon: 'branch' },
    browser: { title: t('Browser'), icon: 'globe' }
  } as const
  /** A session of this window, wherever it is shown: the terminal panel, the profile or a product's worktree. */
  const openSession = async (id: string) => {
    const session = (await window.planaria.sessions.list()).find(s => s.id === id)
    if (!session) return
    let target = session.panel?.product ?? null
    if (!session.panel && session.workspaceId !== 'profile') for (const p of await window.planaria.products.list())
      if ((await window.planaria.workspaces.list(p.id)).some(w => w.id === session.workspaceId)) { target = p.id; break }
    if (!session.panel) { terminalPanel.hide(); terminalPanel.setExpanded(false); pendingSession.current = id }
    if (selected === target) { pendingSession.current = undefined; if (!session.panel) setActive(id) }
    else setSelected(target)
    if (session.panel) terminalPanel.showSession(id)
  }
  useEffect(() => {
    const id = window.planaria.desktop.session
    if (!profile || !id || jumped.current) return
    jumped.current = true
    void guard(() => openSession(id))
  }, [profile])
  const openLink = (group: LinkGroup, session?: string) => {
    setShowLinks(false)
    if (group.current) { if (session) void guard(() => openSession(session)) }
    else void navigateProfile(group.slot, session)
  }
  const navigateProfile = (target?: string | number, session?: string) => guard(async () => {
    const switched = typeof target === 'number' ? await window.planaria.desktop.switchTo(target, collapsed, session)
      : await window.planaria.desktop.show(target)
    if (!switched) setError(on('Finish or stop the current sign-in or setup before switching profiles.'))
  })
  const finishChromeLink = (updated?: SessionProfile[]) => {
    if (!editChrome) return
    setEditChrome(undefined)
    if (updated) {
      setProfiles(updated)
      void window.planaria.desktop.markers().then(setMarkers)
    }
    if (updated || editChrome.returnTo) void guard(async () => {
      if (!await window.planaria.desktop.show(editChrome.profile.id, true))
        setError(on('Finish or stop the current sign-in or setup before switching profiles.'))
    })
  }
  const showProfiles = () => profile ? void navigateProfile() : goHome()
  // The journey only routes; each panel keeps its own checks and approvals.
  const goJourney = (target: JourneyTarget) => guard(async () => {
    setJourney(undefined)
    if (target.product) { setSelected(target.product); setInspector('workspaces') }
    if (target.panel === 'ideas') setIdeas({ id: target.idea })
    else if (target.panel === 'newProduct') {
      const idea = (await window.planaria.ideas.list()).find(row => row.id === target.idea)
      if (idea) { setFromIdea(idea); setNewProduct(true) } else setIdeas({ id: target.idea })
    }
    else if (target.panel === 'accounts' && isService(target.resource)) setInfrastructure({ id: target.resource })
    else if (target.panel === 'accounts') setAccounts({ id: target.resource })
    else if (target.panel === 'resources') setRelease('Resources')
    else if (target.panel === 'release') setRelease('Readiness')
    else if (target.panel === 'ga4') setRelease('Analytics')
    else if (target.panel === 'profiles') showProfiles()
    else if (target.panel === 'directions') setDirections({})
    else if (target.panel === 'publish') setPublishing(true)
  })
  const ready = profile !== undefined && !starting
  const canStart = terminalPanel.ready && !terminalPanel.busy
  const versionCheck = (check: TerminalCheck) => canStart ? () => void terminalPanel.start(check) : undefined
  const menu = useCommandMenu({
    profiles: ready ? showProfiles : undefined,
    create: ready ? createProduct : undefined,
    import: ready ? addProduct : undefined,
    checks: ready ? checkLocal : undefined,
    aiBrowser: profile && ready ? openBrowserCenter : undefined,
    enroll: profile && ready ? () => beginEnrollment() : undefined,
    openings: profile && ready ? () => openAccounts() : undefined,
    workspace: ready ? () => openWorkspace() : undefined,
    infra: ready ? () => setInfrastructure({}) : undefined,
    connections: profile ? () => setAccounts({}) : undefined,
    settings: tools ? () => setSetup('terminal') : undefined,
    skills: tools ? () => setSetup('local') : undefined,
    mcp: tools ? () => setSetup('mcp') : undefined,
    updates: updates.state ? updates.show : undefined,
    sidebar: () => setCollapsed(value => !value),
    inspector: () => setInspector(inspector ? null : 'context'),
    filter: () => {
      setCollapsed(false)
      requestAnimationFrame(() => { const input = searchField.current; input?.focus(); input?.select() })
    },
    browser: () => setInspector('browser'),
    ideas: ready ? () => setIdeas({}) : undefined,
    directions: ready ? () => setDirections({}) : undefined,
    journey: ready ? () => setJourney(product ? { key: 'product:' + product.id } : {}) : undefined,
    task: product && ready ? () => { terminalPanel.setExpanded(false); newTask() } : undefined,
    guide: product && ready ? () => setPublishing(true) : undefined,
    resources: product && profile ? () => setRelease('Resources') : undefined,
    analytics: product && profile ? () => setRelease('Analytics') : undefined,
    release: product && profile ? () => setRelease('Readiness') : undefined,
    terminal: terminalPanel.ready ? terminalPanel.toggle : undefined,
    newTerminal: canStart ? () => void terminalPanel.start() : undefined,
    expand: terminalPanel.visible ? () => terminalPanel.setExpanded(!terminalPanel.expanded) : undefined,
    google: versionCheck('google'),
    github: versionCheck('github'),
    claude: versionCheck('claude'),
    codex: versionCheck('codex'),
    git: versionCheck('git'),
    node: versionCheck('node'),
    status: product ? versionCheck('status') : undefined,
  })

  return (
    <div className={['app', window.planaria.mac ? 'mac' : '', collapsed ? 'collapsed' : '', inspector ? '' : 'wide'].join(' ')}>
      <aside className="sidebar">
        <header className="brand">
          {!collapsed && <button className="brand-menu" {...menu.trigger}>
            <img src={mark} width={20} height={20} alt=""/><strong>Planaria</strong><Icon name="collapse" size={13}/><kbd aria-hidden="true">{window.planaria.mac ? '⌘K' : 'Ctrl⇧P'}</kbd>
          </button>}
          <button className="icon" title={t('Toggle sidebar')} onClick={() => setCollapsed(!collapsed)}><Icon name="panel" /></button>
        </header>
        <div className="rail">
          {collapsed && <button title={t('Show sidebar')} className="icon" onClick={() => setCollapsed(false)}><Icon name="panel"/></button>}
          {collapsed && <button className="icon" {...menu.trigger}><Icon name="menu" size={18}/></button>}
          <button title={t('All profiles')} aria-label={t('All profiles')} className="icon rail-home" aria-current={profile === null || undefined}
            onClick={showProfiles}><Icon name="profiles" size={19}/></button>
          <nav className="profile-strip" aria-label={on('Switch profile')}>
            {markers.map(({ slot, label, initials, current }) => {
              const group = links.find(g => g.slot === slot)
              const attention = group?.items.filter(item => item.state === 'changed').length ?? 0
              return <button key={slot} data-profile-slot={slot} ref={current ? activeMarker : undefined}
                aria-label={(current ? on('Current profile') : on('Switch profile')) + ' · ' + label}
                aria-current={current || undefined} disabled={starting && !current}
                title={[label, group?.running && linkText('{count} running', { count: group.running }),
                  attention && linkText('{count} need attention', { count: attention })].filter(Boolean).join(' · ')}
                onClick={() => { if (!current) void navigateProfile(slot) }}>
                <ProfileGlyph slot={slot} initials={initials}/>
                {!!group?.running && <span className="profile-count" data-attention={attention || undefined} aria-hidden="true">{group.running}</span>}
              </button>
            })}
          </nav>
          <button className="icon" data-action="profile-links" title={linkText('Windows & processes')} aria-label={linkText('Windows & processes')}
            onClick={() => setShowLinks(true)}><Icon name="link" size={18}/></button>
          {collapsed && <>
            <TerminalToggle panel={terminalPanel} compact/>
            <button title={t('New product')} disabled={starting || profile === undefined} className="icon" onClick={createProduct}><Icon name="newProduct" size={18}/></button>
            <button title={t('Add product')} disabled={starting} className="icon" onClick={addProduct}><Icon name="importFolder" size={18}/></button>
          </>}
          <button title={t('Session details')} className="icon rail-bottom" onClick={() => setInspector(inspector === 'context' ? null : 'context')}>
            <Icon name="right" size={17}/>
          </button>
        </div>
        <div className="tree">
          {profile && <div className="profile-context">
            <button className="item" data-action="all-profiles" title={on('Switch profile') + ' · ' + profile.name} onClick={showProfiles}>
              <small>{on('Current profile')}</small>
              <span className="switch-label">{on('Switch profile')}<Icon name="collapse" size={13}/></span>
              <b>{profile.name}</b>
            </button>
          </div>}
          <label className="search"><Icon name="search" /><input ref={searchField} type="search" aria-label={t('Search')}
            placeholder={on(profile ? 'Search products' : 'Search profiles and products')} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          {search.trim() && !products.some(p => match(p.name)) && (profile || !profiles.some(p => match(p.name + ' ' + (p.email || '')))) &&
            <small className="nav-empty" role="status">{on('No matching profiles or products')}</small>}
          {!profile && <div className="group">
            <div className="section">{t('Profiles')}</div>
            <button className="subitem" data-action="new-profile" onClick={() => {
              goHome()
              requestAnimationFrame(() => (document.querySelector<HTMLElement>('.profiles input') ??
                document.querySelector<HTMLElement>('.profiles button[aria-pressed=true]'))?.focus())
            }}><Icon name="add"/>{on('Create profile')}</button>
            {profiles.map((p, slot) => match(p.name + ' ' + (p.email || '')) && (
              <div key={p.id} className="profile-row">
                <button className="item" title={p.directory} data-action="switch-profile" onClick={() => navigateProfile(p.id)}>
                  <Avatar name={p.name} marker={markers[slot]}/><span className="label"><b>{p.name}</b><small>{p.email || p.directory || t('Named profile')}</small></span>
                </button>
                <button className="icon" data-action="edit-chrome"
                  aria-label={browserText('Link Chrome to {name}', { name: p.name })}
                  title={browserText('Link Chrome to {name}', { name: p.name })}
                  onClick={() => chooseChrome(p)}><Icon name="link" size={15}/></button>
              </div>
            ))}
          </div>}
          <div className="group nav-accounts">
            <div className="section">{profile ? on('Service accounts') : t('Local')}</div>
            {profile !== undefined && <button className="subitem" data-action="local-setup" aria-current={!product && start === true && active === 'new' ? 'page' : undefined} onClick={checkLocal}>
              <Icon name="scan"/>{on('Local checks')}</button>}
            {profile && <button className="subitem" data-action="browser-center" onClick={openBrowserCenter}
              aria-keyshortcuts={window.planaria.mac ? 'Meta+6' : 'Control+6'}
              aria-current={!product && start === 'browser' && active === 'new' ? 'page' : undefined}>
              <Icon name="globe"/>{browserText('AI & browser')}<kbd>{window.planaria.mac ? '⌘6' : 'Ctrl + 6'}</kbd></button>}
            {profile && <button className="subitem" data-action="workbench" aria-current={!product && !start && active === 'new' ? 'page' : undefined} onClick={() => openWorkspace()}>
              <Icon name="desk" />{work('Account workspace')}</button>}
            {profile && <button className="subitem" data-action="enroll" onClick={() => beginEnrollment()}>
              <Icon name="agent"/>{enroll('AI account setup')}</button>}
            {profile && <button className="subitem" data-action="openings" onClick={() => openAccounts()}>
              <Icon name="user"/>{openingText('Open new accounts')}</button>}
          </div>
          <div className="group nav-products">
            <div className="section">{t('Products')}<button title={t('New product')} disabled={starting || profile === undefined} className="icon" onClick={createProduct}><Icon name="add" /></button></div>
            {products.filter((p) => match(p.name) || p.id === selected).map((p) => (
              <div key={p.id}>
                <button disabled={starting} className={p.id === selected ? 'item active' : 'item'} onClick={() => {
                  setSelected(p.id)
                  if (p.id === selected && first) setActive('starter')
                  else newTask()
                  setInspector('workspaces')
                }}><Icon name="folder" /><b>{p.name}</b></button>
                {p.id === selected && <button className="subitem" onClick={() => setJourney({ key: 'product:' + p.id })}>
                  <Icon name="journey" />{journeyText('Product journey')}</button>}
                {p.id === selected && <button className="subitem" data-action="launch-guide" onClick={() => setPublishing(true)}>
                  <Icon name="up" />{publishText('Launch guide')}</button>}
                {p.id === selected && profile && <>
                  <button className="subitem" onClick={() => setRelease('Resources')}><Icon name="resources" />{t('Resources')}</button>
                  <button className="subitem" onClick={() => setRelease('Analytics')}><Icon name="chart" />{t('Analytics')}</button>
                  <button className="subitem" onClick={() => setRelease('Readiness')}><Icon name="release" />{t('Release')}</button>
                </>}
                {p.id === selected && visibleWorkspaces.filter((w) => match(w.name)).map((w) =>
                  <button key={w.id} className="subitem" title={w.branch} onClick={() => { setInspector('workspaces'); setFocusWorkspace(w.id); if (w.starter) setActive('starter') }}>
                    <Icon name="branch" size={14} />{w.name}
                  </button>)}
              </div>
            ))}
            <button className="subitem" disabled={starting || profile === undefined} onClick={createProduct}><Icon name="newProduct" />{t('New product')}</button>
            <button className="subitem" disabled={starting} onClick={addProduct}><Icon name="importFolder" />{t('Add product')}</button>
            <details className="nav-more">
              <summary><Icon name="compass"/>{on('Explore ideas')}<Icon name="collapse" size={14}/></summary>
              <button className="subitem" disabled={starting || profile === undefined} onClick={() => setJourney({})}><Icon name="journey" />{journeyText('Product journey')}</button>
              <button className="subitem" disabled={starting || profile === undefined} onClick={() => setDirections({})}><Icon name="compass" />{directionText('Directions')}</button>
              <button className="subitem" disabled={starting || profile === undefined} onClick={() => setIdeas({})}><Icon name="bulb" />{t('Product ideas')}</button>
            </details>
          </div>
          <div className="group nav-tools">
            <div className="section">{on('Tools and settings')}</div>
            {profile !== undefined && <TerminalToggle panel={terminalPanel}/>}
            <button className="subitem" data-action="updates" onClick={updates.show} disabled={!updates.state}>
              <Icon name="updates"/>{updateText('Update center')}{updates.count > 0 && <b className="update-badge">{updates.count}</b>}
            </button>
            <details className="nav-more" data-nav="settings" onToggle={e => {
              if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' })
            }}>
              <summary><Icon name="setup"/>{on('More settings')}<Icon name="collapse" size={14}/></summary>
              {profile && <button className="subitem" data-action="accounts" onClick={() => setAccounts({})}>
                <Icon name="connections" />{accountText('Accounts & connections')}</button>}
              <button className="subitem" data-action="infrastructure" disabled={profile === undefined} onClick={() => setInfrastructure({})}>
                <Icon name="infra" />{infrastructureText('Infrastructure profile')}</button>
              {tools && <button className="subitem" title={t('Profile setup')} onClick={() => setSetup('terminal')}><Icon name="setup" />{t('Profile setup')}</button>}
              <button className="subitem" onClick={() => setInspector('browser')}><Icon name="globe"/>{t('Browser settings')}</button>
            </details>
          </div>
        </div>
      </aside>

      <main className="main">
        {error && <div className="error notice" role="alert"><ErrorText message={error}/><button className="icon" aria-label={t('Dismiss error')} onClick={() => setError(null)}><Icon name="close"/></button></div>}
        <Sessions browserCenter={openBrowserCenter} sessions={terminalPanel.sessions} covered={terminalPanel.expanded} workspaces={visibleWorkspaces} profile={profile} active={active} activate={id => id === 'new' ? newTask() : setActive(id)}
          minimize={() => setActive('new')} assistance={{ agents, start: assist, back: checkLocal, manual: id => { selectSetupService(id); quickService(id) },
            signIn: async agent => {
              const login = await window.planaria.agents.signIn(agent)
              terminalPanel.showSession(login.id)
              return login
            } }}
          backToTask={scope => { choose(scope); openWorkspace() }}
          title={title} inspector={!!inspector} toggleInspector={() => setInspector(inspector ? null : 'context')}>
          {product && showStarter && first && starter ? <div className="welcome">
            <div className="intro starter-home">
              <div className="identity"><Icon name="layers"/>{ideaText(starter.title)} · {profile?.name ?? t('Local')}</div>
              <h1>{product.name}</h1>
              <button className="line" title={first.path} disabled={starting} onClick={() => guard(() => window.planaria.products.reveal(first.id))}>
                <Icon name="folder" /><span className="path">{first.path}</span><Icon name="external" />
              </button>
              <section>
                <h2>{t('Build from brief')}</h2>
                <p>{t('The agent reads')} <code>.planaria/brief.md</code> {t('in this worktree. It may send the brief to its provider and incur charges.')}</p>
                {noAgent ? <AgentSetup recheck={findAgents}/> : <div className="actions">
                  <select value={form.agent} aria-label={t('Build agent')} onChange={e => setForm({...form, agent:e.target.value as AgentKind})}>
                    {agentNames.map(a => <option key={a} value={a} disabled={!agents[a]}>{LABELS[a]}{agents[a] ? '' : t(' · unavailable')}</option>)}
                  </select>
                  <button className="primary" disabled={starting || !agents[form.agent]} onClick={() => runStarter('build')}>
                    <Icon name="agent"/>{t('Build from brief')}
                  </button>
                </div>}
              </section>
              <section>
                <h2>{t('Test & preview')}</h2>
                <p>{t('Run the starter on this device.')} {profile?.directory
                  ? t('{key}-click the terminal URL to open it in {directory}.', { key: window.planaria.mac ? '⌘' : 'Ctrl', directory: profile.directory })
                  : t('When the preview is ready, press “Open the preview” above the terminal.')}</p>
                <div className="actions">
                  <button disabled={starting} title={t('Run server.mjs')} onClick={() => runStarter('preview')}><Icon name="globe" />{t('Run locally')}</button>
                  <button disabled={starting} title={t('Run test.mjs')} onClick={() => runStarter('test')}><Icon name="code" />{t('Run tests')}</button>
                </div>
              </section>
              <section>
                <h2>{t('Launch')}</h2>
                <p>{publishText('Planaria does the technical steps and stops only for what must be you: signing up, signing in, paying and submitting.')}</p>
                <div className="actions">
                  <button className="primary" data-action="publish" onClick={() => setPublishing(true)}><Icon name="up" />{publishText('Launch guide')}</button>
                  {profile && <button onClick={() => setRelease('Readiness')}><Icon name="setup" />{t('Review release')}</button>}
                  <button className="ghost" onClick={newTask}><Icon name="add" />{t('New task')}</button>
                </div>
              </section>
            </div>
          </div> : product ? <div className="task-view">
            <header className="task-header">
              <Icon name="folder" /><b>{product.name}</b><span className="path" title={product.repoPath}>{product.repoPath}</span>
            </header>
            <div className="task-body">
              <h1>{t('New task')}</h1>
              <p>{t('Start the agent in a new worktree for {product}.', { product: product.name })}</p>
              <input placeholder={t('Task name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <label className="share-toggle"><input type="checkbox" checked={shareTab} disabled={starting}
                onChange={e => chooseBrowser(e.target.checked ? 'tab' : 'linked')} /> {t('Use a signed-in Chrome tab')}</label>
              {!shareTab && <label className="share-toggle"><input type="checkbox" checked={separate} disabled={starting}
                onChange={e => chooseBrowser(e.target.checked ? 'separate' : 'linked')} /> {t('Use separate agent Chrome')}</label>}
              <input className="site-url" aria-label={t('Site URL')} disabled={starting || (browserMode === 'linked' && !profile?.directory)}
                placeholder={shareTab ? t('HTTPS site in the selected tab') : separate ? t('Site URL for separate agent Chrome') : t('Site URL (optional)')}
                value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
              {browserMode === 'linked' && <p>{profile?.directory
                ? t('Opens in {profile} · {directory}. Opening a link does not grant the agent tab access.', { profile: profile.name, directory: profile.directory })
                : profile ? <button type="button" className="ghost" onClick={openBrowserCenter}>
                  <Icon name="link"/>{browserText('Link Chrome')}<Icon name="arrow"/></button>
                  : t('To open URLs in a linked browser, start a session from Load Chrome profiles.')}</p>}
              {unsupported && <p>{t('Choose Claude Code or Codex for browser tasks.')}</p>}
              {separate && !form.url.trim() && <p>{t('Enter the site’s address first. The agent’s own Chrome opens there.')}</p>}
              {noAgent && <AgentSetup recheck={findAgents}/>}
              {needsAccount &&
                <button className="line" onClick={() => setInspector('browser')}><Icon name="globe"/>{t('Review and save the site account')}<Icon name="arrow"/></button>}
            </div>
            <div className="composer">
              <textarea placeholder={t('What should the agent do?')} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} />
              <div className="composer-bar">
                <Icon name={form.agent === 'claude' ? 'agent' : 'code'} />
                <select aria-label={t('Agent')} value={form.agent} onChange={(e) => setForm({ ...form, agent: e.target.value as AgentKind })}>
                  {agentNames.map((a) => <option key={a} value={a}>{LABELS[a]}{agents[a] ? '' : t(' · unavailable')}</option>)}
                </select>
                {!shareTab && <button className="send" title={t('Start in a new worktree')} aria-label={t('Start in a new worktree')} onClick={() => startTask()}
                  disabled={starting || unsupported || !agents[form.agent] || needsAccount || (separate && !form.url.trim())}><Icon name="up" size={18} /></button>}
              </div>
              {shareTab && !unsupported && <ShareTab live={liveTab} setLive={setLiveTab} key={JSON.stringify([selected, form.url, accountDraft, lane?.expectedAccount])}
                productId={product.id} url={form.url.trim()} busy={starting} canStart={agents[form.agent]}
                saved={!!lane?.expectedAccount && lane.expectedAccount === accountDraft.trim()} start={startTask} />}
            </div>
          </div> : profile && start === 'browser' ? <BrowserCenter profile={profile} sessions={terminalPanel.sessions}
            login={terminalPanel.showSession} updates={updates.state ? updates.show : undefined}
            activate={id => { terminalPanel.hide(); setActive(id) }} workspace={() => openWorkspace()}/>
          : profile && start ? <ProfileStart name={profile.name} agents={agents} detected={detected} recheck={findAgents} starting={starting}
            selected={checklist} setSelected={selectChecks} service={setupService} setService={selectSetupService} preferred={preferred} prefer={prefer}
            workspace={openWorkspace} open={quickService} enroll={ids => beginEnrollment(ids)} assist={assist} create={createProduct} add={addProduct}/>
          : profile ? <Workbench key={workspaceVisit} initialMethod={workspaceMethod} enroll={ids => beginEnrollment(ids)} register={openAccounts}
            name={profile.name} agents={agents} recheck={findAgents} activate={setActive}
            choice={choice} choose={choose} preferred={preferred} prefer={prefer}
            reload={!!(accounts || setup || infrastructure || panel || guide || directions || domainSite || enrollment || opening)}
            open={openPanel} infrastructure={id => setInfrastructure({ id })} guide={id => setGuide({ id: id === 'gcp' ? 'google' : id })}
            library={() => setSetup('industry')} manageServers={() => setSetup('mcp')}>
            {runtimeButtons('profile')}
          </Workbench> : <div className="welcome local-welcome">
            {profile === null && <div className="intro">
              <div className="welcome-title">
                <img src={mark} alt="" width={40} height={40}/>
                <div><h1>{on(profiles.length ? 'Choose or create a profile' : 'Create profile')}</h1>
                  <p>{on('Keep accounts, tools and projects separate for each team or personal workspace.')}</p></div>
              </div>
              <div className="welcome-form">
                {profiles.length > 0 && <section className="welcome-existing">
                  <h2>{on('Open an existing profile')}</h2>
                  {profiles.slice(0, 3).map((p, slot) => <button key={p.id} className="item" data-action="open-existing-profile"
                    onClick={() => navigateProfile(p.id)}>
                    <Avatar name={p.name} marker={markers[slot]}/><span className="label"><b>{p.name}</b>
                      <small>{p.email || p.directory || t('Named profile')}</small></span><Icon name="arrow"/>
                  </button>)}
                  {profiles.length > 3 && <small>{on('More profiles are available in the sidebar.')}</small>}
                </section>}
                <h2>{profiles.length ? on('Create profile') : on('Profile')}</h2>
                <ChromeProfiles onSave={list => {
                  setProfiles(list)
                  void window.planaria.desktop.markers().then(setMarkers)
                }}/>
              </div>
              <LocalSummary agents={agents} detected={detected} recheck={findAgents} expand={expand}/>
            </div>}
          </div>}
        </Sessions>
        <TerminalPanel panel={terminalPanel}/>
      </main>

      {inspector && <aside className="inspector">
        <nav>{(Object.keys(details) as (keyof typeof details)[]).map((key) => (
          <button className={'icon ' + (inspector === key ? 'active' : '')} key={key} title={details[key].title}
            aria-label={details[key].title} onClick={() => setInspector(key)}><Icon name={details[key].icon}/></button>
        ))}</nav>
        <div className="details">
          {inspector === 'context' && <>
            <section><h2>{t('Session')}</h2>
              <div className="identity"><Avatar name={profile?.name ?? t('Local')} marker={activeProfile}/><span className="label"><b>{profile?.name || t('Local')}</b>
                <small>{profile?.email || profile?.directory || (profile ? t('Named profile') : t('System environment'))}</small></span></div>
              {profile && <p>{t('Sign in to each CLI here. Check the active account before deploying.')}</p>}
              {tools && <button className="line" onClick={()=>setSetup('terminal')}><Icon name="setup" />{t(tools.prefs.terminal)} · {tools.prefs.shell}<Icon name="arrow"/></button>}
            </section>
            <section><h2>{t('Agents')}</h2>
              {agentNames.map((a) => <div className="agent" key={a}>
                <ServiceIcon id={a} size={22}/>
                {LABELS[a]}<small><i className={'dot ' + (agents[a] ? 'running' : '')} />{!detected ? t('Checking…') : agents[a] ? t('Detected') : t('Unavailable')}</small>
              </div>)}
              {noAgent && !product && <AgentSetup recheck={findAgents}/>}
              {profile && (product || (active && active !== 'new')) && runtimeButtons('profile')}
            </section>
            <section><h2>{t('Browser')}</h2>
              <button className="line" onClick={() => setInspector('browser')}><Icon name="globe" />{profile?.directory || t('Chrome settings')}<Icon name="arrow" /></button>
            </section>
          </>}
          {inspector === 'browser' && <>
            <section><h2>{t('Chrome profile')}</h2>
              {profile && <button className="line" onClick={openBrowserCenter}><Icon name="agent"/>{browserText('AI & browser')}<Icon name="arrow"/></button>}
              {profile?.directory ? <button className="line" onClick={openBrowser}><Icon name="globe" />{t('Open linked Chrome')}<Icon name="external" /></button>
                : <p>{t('Open your signed-in tab and connect it from the Planaria extension.')}</p>}
              {profile?.directory && <>
                <div className="identity"><Avatar name={profile.name} marker={activeProfile}/><span className="label"><b>{profile.name}</b><small>{profile.directory}</small></span></div>
                <p>{t('Claude Code and Codex can use open_in_profile here. For page access, connect a tab in a task.')}</p>
              </>}
            </section>
            <section className="extensions"><h2>{t('Chrome extensions')}</h2>
              {profile?.directory ? <>
                <p>{t('Review permissions and confirm installation in this Chrome profile.')}</p>
                {(['claude', 'codex', 'planaria'] as const).map(provider =>
                  <button key={provider} disabled={starting} className="line" onClick={() => guard(() => window.planaria.profiles.store(provider))}>
                    <Icon name={provider === 'claude' ? 'agent' : provider === 'codex' ? 'code' : 'globe'} />
                    {provider === 'claude' ? 'Claude in Chrome' : provider === 'codex' ? 'ChatGPT for Codex' : t('Manage extensions')}<Icon name="external" />
                  </button>)}
                <p>{t('Vendor extensions choose their own connection. Use Planaria’s extension to pair one tab, even if multiple profiles share a login.')}</p>
              </> : <p>{t('Link a Chrome profile to open its store. For manual pairing, load Planaria in your chosen profile.')}</p>}
              <button className="ghost" onClick={() => guard(() => window.planaria.profiles.extension())}><Icon name="folder" />{t('Show extension folder')}</button>
            </section>
            {lane && lane.productId === selected && <section className="lane"><h2>{t('Site account')}</h2>
              <input placeholder={t('Expected account email')} value={accountDraft} onChange={(e) => setAccountDraft(e.target.value)} />
              <button disabled={starting || accountDraft.trim() === (lane.expectedAccount ?? '')} onClick={saveAccount}>{t('Save email')}</button>
              <h2>{t('Separate agent Chrome')}</h2>
              <p>{t('Uses a dedicated browser for {product}.', { product: product?.name ?? '' })}{lane.port ? ' ' + t('Port') + ' ' + lane.port : ''}</p>
              <p>{t('Open it once and sign in yourself. When a task starts, Planaria closes this window and opens it again for the agent. Your sign-ins stay.')}</p>
              <button disabled={starting} data-action="open-lane" onClick={openLane}>{t('Open agent Chrome')}<Icon name="external" /></button>
            </section>}
          </>}
          {inspector === 'workspaces' && <section className="workspaces">
            <h2>{t('Workspaces')} · {visibleWorkspaces.length}</h2>
            {!product ? <p>{t('Choose a product to see its worktrees.')}</p> : <>
              <button className="line" onClick={newTask}><Icon name="add" />{t('New task')}</button>
              {visibleWorkspaces.map((w) => <div className={focusWorkspace === w.id ? 'workspace focused' : 'workspace'} id={'work-' + w.id} key={w.id} title={w.path}>
                <b>{w.name}</b><code><Icon name="branch" size={13}/>{w.branch}</code>{runtimeButtons(w.id)}
              </div>)}
              <button className="ghost" data-action="remove-product" disabled={starting} onClick={removeProduct}>{t('Remove this product from the list…')}</button>
            </>}
          </section>}
        </div>
      </aside>}
      {showLinks && <ProfileLinks groups={links} close={() => setShowLinks(false)} open={openLink}
        openChrome={() => { setShowLinks(false); void guard(() => window.planaria.desktop.showChrome()) }}/>}
      {profile === null && editChrome && <ChromeLink key={editChrome.profile.id} profile={editChrome.profile}
        profiles={profiles} close={() => finishChromeLink()} save={finishChromeLink}/>}
      {directions && profile !== undefined && <Directions profile={profile} initial={directions.id}
        close={() => { setDirections(undefined); refreshTools() }} openIdea={id => { setDirections(undefined); refreshTools(); setIdeas({ id }) }}
        openSetup={tools ? () => { setDirections(undefined); refreshTools(() => setSetup('terminal')) } : undefined}/>}
      {guideProduct && <Publish key={guideProduct.id} product={guideProduct} workspaces={domainSite?.workspaces ?? visibleWorkspaces}
        initial={domainSite ? 'cloudflare' : undefined} agents={agents} recheck={findAgents}
        close={() => { setPublishing(false); setDomainSite(undefined) }} activate={setActive}/>}
      {journey && profile !== undefined && <Journey profile={profile} initial={journey.key}
        close={() => setJourney(undefined)} go={goJourney}/>}
      {ideas && profile !== undefined && <Ideas profile={profile} agents={agents} products={products} initial={ideas.id}
        close={() => setIdeas(undefined)} activate={id => { setIdeas(undefined); setActive(id) }}
        select={id => { setIdeas(undefined); setSelected(id); setSearch(''); setInspector('workspaces') }}
        launch={idea => { setFromIdea(idea); setIdeas(undefined); setNewProduct(true) }}/>}
      {newProduct && profile !== undefined && <NewProduct profile={profile} agents={agents} idea={fromIdea}
        close={() => { setNewProduct(false); if (fromIdea) setIdeas({ id: fromIdea.id }); setFromIdea(undefined) }} created={created} />}
      {profile && product && release && <Release key={product.id} profile={profile} product={product} workspaces={visibleWorkspaces}
        initial={release} agents={agents} onAccounts={id => setAccounts({ id })} onGuide={id => setGuide({ id, product: product.id })} close={() => setRelease(undefined)} activate={async id => {
          setWorkspaces(await window.planaria.workspaces.list(product.id))
          setActive(id)
          setRelease(undefined)
        }} />}
      {profile && enrollment && <EnrollmentDialog name={profile.name} agents={agents} preferred={preferred} initialServices={batch.services ?? registrars}
        initialMode={batch.live ? 'live' : undefined} others={() => { setEnrollment(false); openAccounts('aws') }}
        close={() => setEnrollment(false)} signIn={async agent => {
          const login = await window.planaria.agents.signIn(agent)
          terminalPanel.showSession(login.id)
        }}
        showResults={id => {
          setEnrollment(false)
          openWorkspace('resources')
          choose({ id, task: 'account' })
        }}/>}
      {profile && opening && <Openings name={profile.name} initial={opening.id} close={() => setOpening(undefined)}
        assist={id => { if (isRegistrar(id)) { setOpening(undefined); beginEnrollment([id], true) } }}
        connect={id => { if (isService(id)) { setOpening(undefined); setInfrastructure({ id }) } }}
        access={id => { setOpening(undefined); openPanel({ id, task: takesKey(id) ? 'key' : 'web' }) }}/>}
      {profile && quick && <ConnectionPlan name={profile.name} temporary plan={quick.plan}
        change={plan => setQuick(current => current && { ...current, plan })}
        onReady={quick.request ? ok => {
          const request = quick.request!
          const shown = ok && active === request.session && quick.plan.page === request.id
          void window.planaria.workbench.acknowledge(request.request, shown).catch(e => setError(String(e)))
        } : undefined}
        pause={leaveQuick} finish={leaveQuick}/>}
      {profile && panel && <WorkbenchPanel scope={panel} agents={agents} recheck={findAgents} preferred={preferred} prefer={prefer}
        products={products} openSite={(product, workspaces) => { setPanel(undefined); setDomainSite({ product, workspaces }) }}
        close={() => setPanel(undefined)} edit={() => { setPanel(undefined); setAccounts({ id: panel.id, returnWeb: true }) }}
        activate={id => { setPanel(undefined); setActive(id) }}/>}
      {profile && accounts && <Accounts profile={profile} initial={accounts.id} initialMcp={accounts.mcp} returnWeb={accounts.returnWeb}
        close={() => {
          if (accounts.returnWeb && accounts.id) setPanel({ id: accounts.id, task: 'web' })
          setAccounts(undefined)
        }}
        activate={id => { setAccounts(undefined); setRelease(undefined); setActive(id) }}
        infrastructure={id => { setInfrastructure({ id: isService(id) ? id : undefined }); setAccounts(undefined) }}
        setup={() => { setAccounts(undefined); setSetup('mcp') }}/>}
      {infrastructure && profile !== undefined && <Infrastructure profile={profile} initial={infrastructure.id} close={() => setInfrastructure(undefined)}
        profiles={() => { setInfrastructure(undefined); showProfiles() }} accounts={() => { setInfrastructure(undefined); setAccounts({}) }} guide={id => setGuide({ id })}/>}
      {profile && guide && <Guided guide={guide.id} product={guide.product} agents={agents} close={() => setGuide(undefined)}
        watch={id => { setGuide(undefined); setInfrastructure(undefined); setRelease(undefined); setActive(id) }}
        newProduct={() => { setGuide(undefined); setInfrastructure(undefined); setNewProduct(true) }}/>}
      {profile && tools && setup && <Setup name={profile.name} initial={setup} tools={tools} agents={agents} update={setTools}
        close={() => {
          if (pendingMcp && tools.prefs.servers.length) setAccounts({ id: pendingMcp, mcp: true })
          setPendingMcp(undefined)
          setSetup(undefined)
        }} prompt={async (agent, text) => {
          const session = await window.planaria.sessions.startSetup(agent, text)
          setActive(session.id)
        }}/>}
      {updates.open && updates.state && <UpdateCenter state={updates.state} product={product?.id} close={updates.close}
        terminal={terminalPanel.showSession}/>}
      {menu.panel}
      <footer>
        <button className="app-version ghost" title={updateText('Update center')} data-action="version"
          onClick={updates.show} disabled={!updates.state}>Planaria {version}{updates.count > 0 && <i className="dot waiting"/>}</button>
        <span><Icon name="laptop" size={13} />{profile?.name ?? t('Local')}</span>
        {agentNames.filter(a => agents[a]).map((a) =>
          <span key={a} title={LABELS[a] + ' · ' + on('Installed')} data-installed-agent={a}>
            <ServiceIcon id={a} size={16}/>{LABELS[a]}
          </span>)}
        {product && <span><Icon name="folder" size={13}/>{product.name}</span>}
        <label className="theme-switch language-switch"><Icon name="globe" size={14}/>
          <select id="language" aria-label={t('Language')} title={t('Language for all windows')} value={languageSetting}
            onChange={e => void window.planaria.language.set(e.target.value as LanguageSetting).catch(e => setError(String(e)))}>
            <option value="system">{t('System language')}</option>
            {Object.entries(languageNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="theme-switch"><Icon name="palette" size={14}/>
          <select aria-label={t('Theme')} title={t('Theme for all windows')} value={theme} onChange={(e) => {
            void window.planaria.theme.set(e.target.value as Theme).catch(e => setError(String(e)))
          }}>
            {Object.entries(THEMES).map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
          </select>
        </label>
      </footer>
    </div>
  )
}

import { readWorkflow } from './products/workflow'
import { implementationPrompt } from './domain/workflow'
import { duetPage } from './domain/embedded-page'
import { signInAssistant } from './terminals/panel'
import { applicationMenu } from './application-menu'
import { desktopUpdates } from './updates/desktop'
import { AccountCenter, inspect } from './integrations/accounts'
import { startAccountTrial } from './account-trial'
import { backgroundCheck } from './qa-window'
import { Enrollment } from './integrations/enrollment'
import { localModels } from './integrations/enrollment-ollama'
import { AccountOpenings } from './integrations/openings'
import { CliIdentity } from './integrations/cli-identity'
import { Preparation } from './integrations/prepare'
import { enrollmentAgent } from './integrations/enrollment-agent'
import { pages, registrationPage, services } from './domain/infrastructure'
import { enrollmentMessages } from './domain/locales/enrollment'
import { Workbench } from './integrations/workbench'
import { mountProfile } from './profile-view'
import { localIdentity, localSetup } from './integrations/local-setup'
import { createInfrastructure } from './integrations/infrastructure-host'
import { gcloudCommand, profileProgram } from './integrations/tool-folders'
import type { InfrastructureCenter } from './integrations/infrastructure'
import { GuideCenter } from './guided/center'
import { openAccountPage } from './browser/account-page'
import { accountSite, linkChromeFirst } from './domain/account-browser'
import { ChromeWindow, setupLane } from './browser/chrome-window'
import { GitHubSetup, GoogleSetup, guideProduct } from './guided/tools'
import { infrastructureMessages } from './domain/locales/infrastructure'
import { refineTask, type TaskDraft } from './domain/task-editor'
import { nativeText } from './domain/locales/native'
import type { BootstrapInput, BootstrapResult } from './domain/bootstrap'
import { IdeaBook } from './products/ideas'
import { searchSignals } from './integrations/signals'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { ReleaseCenter } from './release/center'
import { ownLaunchkit, terraformTool } from './release/launchkit'
import { CloudSetup } from './release/cloud-run'
import type { CloudRequest } from './domain/cloud-run'
import { createTabShare } from './browser/tab-share'
import { verifyChromeProfile } from './browser/profiles'
import type { ReleaseScope, ReleaseRequest } from './domain/release'
import { SkillCatalog } from './integrations/skills'
import { ExtensionCenter, agentCommand, savedExtensions } from './integrations/extensions'
import { ResourceCenter } from './integrations/resources'
import { bridgeLauncher, openExternalTerminal, saveSetup, toolInfo, writeBridgeLauncher } from './terminals/setup'
import { AgentBridge, socketPath } from './bridge/center'
import { toolsMessages } from './domain/locales/tools'
import { agentPage } from './domain/agent-install'
import { unfinished } from './domain/leaving'
import { ask } from './question'
import { onboardingMessages } from './domain/locales/onboarding'
import { EmbeddedBrowser } from './browser/embedded'
import type { ProductStatus } from './domain/product-nav'
import { PreviewViews } from './browser/preview'
import type { PagePurpose } from './domain/embedded-page'
import { keyringSwitch } from './settings/key-storage'
import { nativeSource, type Appearance } from './domain/theme'
import { languageNames, resolveLanguage, type LanguageState } from './domain/language'
import { readLanguage, saveLanguage } from './settings/language'
import { LocalVoice } from './settings/voice'
import { BackgroundStore, readAppearance, saveTheme, saveTransparency } from './settings/appearance'
import { BrowserWindow, Menu, app, dialog, ipcMain, nativeImage, nativeTheme, net, safeStorage, shell, type WebContents } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as pty from 'node-pty'
import { powerMonitor } from 'electron'
import { defaultChromeDataDirs, probeLane } from './browser/lanes'
import { listChromeProfiles, openChromeProfile, openExtensionPage, openProfileCheck, openProfileTab } from './browser/profiles'
import { ChromeFollow } from './browser/chrome-follow'
import { AGENT_LABELS, isBrowserAgent, type SessionProfile } from './domain/model'
import { JourneyCenter } from './journey/center'
import { GrowthCenter } from './growth/center'
import { assistant } from './growth/writer'
import { networkPages, networks, type GrowthService } from './domain/growth'
import { DirectionBook } from './products/directions'
import { ResearchGuards } from './market/guards'
import { McpSignIns } from './market/sign-ins'
import { claudeOnboarded, serverPresets } from './products/market-research'
import { SecretStore } from './settings/secrets'
import { translate } from './domain/language'
import { directionsMessages } from './domain/locales/directions'
import { PlanariaService } from './service'
import { PublishGuide, type PublishTarget } from './publish/guide'
import { renderPicture, systemFetch, systemVault, toolEnvironment, visitSite } from './publish/desktop'
import { everyWatch, ga4Watch, posthogWatch } from './publish/arrival'
import { DashboardCenter } from './integrations/dashboard'
import { LoopCenter } from './integrations/loop'
import { githubCall } from './integrations/issues'
import { TrackerCenter } from './integrations/tracker'
import { Conversations } from './integrations/conversations'
import { handOverPrompt } from './domain/chat'
import { allowAnalyticsChanges } from './integrations/infrastructure-tools'
import { keyAccess, packKey, playScope, serviceKey, unpackKey } from './publish/play'
import { DomainDesk } from './publish/domain-desk'
import { transport } from './publish/registrar'
import { ownDomainMessages } from './domain/locales/own-domain'
import { ga4RealtimeCount, serviceAccountToken } from './integrations/ga4'
import { posthogOf, testEvent } from './domain/analytics'
import { publishMessages } from './domain/locales/publish'
import { ProfileRegistry } from './settings/profiles'
import { profileMarkers } from './domain/profile-markers'
import { profileLinks } from './domain/profile-links'
import { StateStore } from './settings/store'
import { PtyManager } from './terminals/pty-manager'
import { profileRuntime, updateBrowserRouting } from './terminals/profile-env'
import { openProfileKeychain } from './terminals/profile-keychain'
import { verificationMail } from './domain/enrollment'
import { browserMessages } from './domain/locales/claude-browser'
import { ClaudeBrowser } from './browser/claude-browser'
import { gitWithEnv } from './workspaces/worktrees'

app.setName('Planaria')
const mac = process.platform === 'darwin'
const accountTest = app.commandLine.hasSwitch('planaria-trial')
const hiddenCheck = backgroundCheck(app.commandLine)
if (mac && hiddenCheck) app.setActivationPolicy('accessory')
// macOS brings the running app forward by itself. Windows and Linux start a second one, and two would write the same
// files. The second hands over and ends before it has read anything.
const second = !mac && !app.requestSingleInstanceLock()
if (second) app.exit(0)
app.on('second-instance', () => { if (!accountTest) void app.whenReady().then(() => showDesktop()) })
// Windows groups the window with the installed shortcut by this name; it is the appId in electron-builder.yml.
if (process.platform === 'win32') app.setAppUserModelId('com.ngmob.planaria')
/**
 * Isolated account trials have no desktop commands. Keep their limited View shortcuts.
 */
const keysOnlyMenu = () => Menu.buildFromTemplate([{ label: 'View', submenu: [
  { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }
] }])
/** Makes a picture fit a network: first as a JPEG of the same size, then smaller. Undefined when it cannot be read. */
function fitPicture(bytes: Buffer, max: number, jpeg: boolean): Buffer | undefined {
  const picture = nativeImage.createFromBuffer(bytes)
  if (picture.isEmpty()) return
  if (!jpeg && bytes.length <= max) return bytes
  for (let width = picture.getSize().width; width >= 320; width = Math.round(width * .8)) {
    const made = picture.resize({ width, quality: 'best' }).toJPEG(90)
    if (made.length <= max) return made
  }
}
const posthogKeyName = 'posthog-personal'
const playKeyName = 'google-play'
const domainKeyName = 'cloudflare-domain'
const keyring = keyringSwitch(process.platform, process.env.XDG_CURRENT_DESKTOP, app.commandLine.hasSwitch('password-store'))
if (keyring) app.commandLine.appendSwitch('password-store', keyring)

interface Desktop {
  confirmWork(name: string, branch: string, prompt: string): Promise<boolean>
  refine(product: string, draft: unknown): Promise<TaskDraft | undefined>
  claudeBrowser?: ClaudeBrowser
  browser?: EmbeddedBrowser
  previews?: PreviewViews
  showIdentity?(id: unknown): Promise<string | null | undefined>
  workbench?: Workbench
  enrollment?: Enrollment
  openings?: AccountOpenings
  preparation?: Preparation
  cli?: CliIdentity
  publish?: PublishGuide
  domains?: DomainDesk
  ideas: IdeaBook
  journey?: JourneyCenter
  directions?: DirectionBook
  guards?: ResearchGuards
  signIns?: McpSignIns
  secrets?: SecretStore
  profile?: SessionProfile
  window?: BrowserWindow
  contents?: WebContents
  release?: ReleaseCenter
  resources?: ResourceCenter
  dashboard?: DashboardCenter
  growth?: GrowthCenter
  loop?: LoopCenter
  tracker?: TrackerCenter
  bridge?: AgentBridge
  accounts?: AccountCenter
  infrastructure?: InfrastructureCenter
  cloud?: CloudSetup
  guided?: GuideCenter
  skills?: SkillCatalog
  extensions?: ExtensionCenter
  terminals: PtyManager
  /** Shells opened in another terminal app, with the Chrome link they started with. */
  external?: { pid: number; binding?: string }[]
  service: PlanariaService
  /** The assistants' own records of their sessions in this window. */
  conversations: Conversations
}

const desktops = new Map<string, Desktop>()
const owners = new Map<WebContents, Desktop>()
let menu: ReturnType<typeof applicationMenu> | undefined
let inline: ReturnType<typeof mountProfile> | undefined
let registry: ProfileRegistry
let chromeFollow: ChromeFollow
let appearance: Appearance
let languageState: LanguageState
const language = () => languageState.language
const t = (key: string) => nativeText(language())(key)
function systemLocales() {
  const preferences = app.getPreferredSystemLanguages?.()
  return preferences?.length ? preferences : [app.getSystemLocale?.() || app.getLocale?.() || 'en']
}
function refreshLanguage(setting = languageState.setting) {
  const next = setting === 'system' ? resolveLanguage(setting, systemLocales()) : setting
  if (setting === languageState.setting && next === languageState.language) return
  const rebuildMenu = next !== languageState.language
  languageState = { setting, language: next }
  if (rebuildMenu) menu?.install()
  // Picking the current language explicitly also changes the setting on the other pages.
  for (const contents of owners.keys()) {
    if (!contents.isDestroyed()) contents.send('language:changed', languageState)
  }
}
let linksPending = false
/** Every page shows how many processes each profile runs. */
function linksChanged() {
  if (linksPending) return
  linksPending = true
  setImmediate(() => {
    linksPending = false
    for (const page of owners.keys()) if (!page.isDestroyed()) page.send('links:changed')
  })
}
/** Raise the linked Chrome window of a profile. After a switch it belongs right behind Planaria, so take the focus back. */
async function showChrome(profile: SessionProfile, host?: BrowserWindow) {
  const markers = profileMarkers(registry.list(), profile.id)
  const marker = markers.find(m => m.current)
  if (!marker) throw new Error('Unknown profile')
  const until = Date.now() + 5000
  const page = await chromeFollow.page(marker, () => setTimeout(() => {
    if (!host || host.isDestroyed() || Date.now() > until) return
    app.focus({ steal: true })
    host.focus()
  }, 250))
  await openProfileTab(profile, page)
}
function followChrome(profile: SessionProfile, host?: BrowserWindow) {
  if (!chromeFollow.enabled || !profile.directory) return
  // A switch never waits for Chrome. The AI & browser page explains a missing or changed profile.
  void showChrome(profile, host?.isFocused() ? host : undefined).catch(() => {})
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
// The Dock shows this picture as it is, so the Mac one carries its rounded shape and margin itself.
const iconFile = () => join(app.getAppPath(), 'resources', process.platform === 'darwin' ? 'icon-mac.png' : 'icon.png')

/** Resolve by the calling window, never by a profile ID supplied with a task or terminal message. */
function owner(event: { sender: WebContents }): Desktop {
  const desktop = owners.get(event.sender)
  if (!desktop) throw new Error('Window is not attached to a profile')
  return desktop
}

/** An unbound window never inherits the frontmost browser or another window's profile. */
async function openProfileLink(profile: SessionProfile | undefined, url: string) {
  if (!profile?.directory) throw new Error('Open a session from Load Chrome profiles to follow links in its Chrome window.')
  if (typeof url !== 'string' || !url) throw new Error('Choose an HTTPS or local preview URL.')
  await openChromeProfile(profile.directory, undefined, undefined, profile.email ?? '', url)
}


/** The caller owns this panel. A remote document has no access to the owner's IPC channels. */
async function openInApp(desktop: Desktop, url: string, purpose: PagePurpose = 'site', code?: string) {
  if (!desktop.browser || (!desktop.profile && inline)) throw new Error('Window is not attached to a profile')
  return desktop.browser.open(url, purpose, code)
}

/** Pages of a service open where this profile is signed in to it. Everything else is only read, inside this window. */
async function openPage(desktop: Desktop, url: string) {
  const site = typeof url === 'string' ? accountSite(url) : undefined
  if (!site || (site === 'shared' && !desktop.profile?.directory)) return openInApp(desktop, url)
  if (!desktop.browser) throw new Error('Window is not attached to a profile')
  await openAccountPage(desktop.profile, url, openProfileLink)
}

/** Make a product with the accounts of this window's infrastructure profile. Its creation never fails because of them. */
async function bootstrap(desktop: Desktop, input: BootstrapInput): Promise<BootstrapResult> {
  const { infrastructure, service } = desktop
  if (!infrastructure || input?.infrastructure === false) return service.bootstrapProduct(input)
  const result = await service.bootstrapProduct(infrastructure.fill(input))
  try { await infrastructure.adopt(result.product.id) } catch {
    result.warning = [result.warning, 'Product created. Give it its accounts in the infrastructure profile.'].filter(Boolean).join(' ')
  }
  return result
}

function createDesktop(profile?: SessionProfile): Desktop {
  const root = profile ? join(app.getPath('userData'), 'profiles', profile.id) : app.getPath('userData')
  const runtime = profile && profileRuntime(root, profile)
  const send = (channel: string, ...args: unknown[]) => {
    const page = desktop.contents
    if (page && !page.isDestroyed()) page.send(channel, ...args)
  }
  const terminals = new PtyManager(pty, {
    data: (id, chunk, sequence) => send('terminal:data', id, chunk, sequence),
    changed: (sessions) => {
      send('sessions:changed', sessions)
      linksChanged()
      desktop.cloud?.sessionsChanged()
      desktop.guided?.sessionsChanged()
      desktop.bridge?.sessionsChanged()
    }
  }, undefined, runtime)
  const service = new PlanariaService(
    new StateStore(join(root, 'planaria.json')), terminals,
    profile ? join(root, 'workspaces') : join(homedir(), 'planaria', 'workspaces'),
    runtime ? gitWithEnv(runtime.env) : undefined, undefined, {
      lanesRoot: join(root, 'browser-lanes'),
      filesRoot: profile ? join(root, 'files') : undefined,
      approve: (message, detail) => approve(t(message), t(detail), t('Continue')),
      firstPairCheck: () => profile?.directory && !registry.paired(profile.id)
        ? (port, marker) => openProfileCheck(profile, port, marker)
        : undefined,
      bindProfile: profile ? (installation) => registry.bind(profile.id, installation) : undefined,
      filesLauncher: { command: process.execPath, script: join(__dirname, 'planaria-files.js'), env: { ELECTRON_RUN_AS_NODE: '1' } }
    }
  )
  async function approve(message: string, detail: string, accept = t('Approve once')): Promise<boolean> {
    const win = desktop.window
    const page = desktop.contents
    if (!win || win.isDestroyed() || !page || (!desktop.profile && inline)) return false
    const yes = await ask(win, { title: message, detail, cancel: t('Cancel'), accept, place: profile?.name }, { ...appearance, language: language() })
    return yes && desktop.contents === page && desktop.window === win && !win.isDestroyed() && (!!profile || !inline)
  }
  const ideas = new IdeaBook(root, {
    language,
    approve: (message, detail) => approve(message, (profile?.name ?? t('Local')) + '\n' + detail),
    running: id => terminals.list().some(s => s.id === id && !s.endedAt),
    research: runtime ? (agent, job) =>
      terminals.start('profile', job.cwd, agent, job.prompt, 100, 30, { ideaResearch: true }).id : undefined,
    create: input => bootstrap(desktop, input)
  })
  const conversations = new Conversations({ env: () => runtime?.env ?? process.env, sessions: () => terminals.list(),
    directory: id => terminals.directory(id), write: (id, data) => terminals.write(id, data) })
  const desktop: Desktop = { profile, terminals, service, conversations, ideas,
    confirmWork: (name, branch, prompt) => approve(t('Start Claude Code in this worktree?'),
      [name, branch, t('The assistant can edit files here and use your plan. Review the instructions before continuing.'), prompt].join('\n\n')),
    refine: async (id, draft) => {
      const product = service.listProducts().find(row => row.id === id)
      if (!product) throw new Error('Unknown product.')
      const lang = language()
      return refineTask(draft, languageNames[lang], text => approve(t('Refine this task with AI?'),
        [product.name, t('Claude Code or Codex will receive the text below and use your plan. No task will start.'), text].join('\n\n')),
        assistant(runtime?.env ?? process.env, join(root, 'task-writing')))
    },
    skills: runtime && new SkillCatalog(runtime.env.HOME!, undefined, () => savedExtensions(root).origins) }
  // Keys and sign-in tokens for paid MCP servers stay encrypted by the system keychain; the spend guard alone sends them upstream.
  const cipher = {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text: string) => safeStorage.encryptString(text),
    decrypt: (data: Buffer) => safeStorage.decryptString(data)
  }
  desktop.secrets = new SecretStore(root, cipher)
  // Running CLIs read their sign-in from here. Hidden checks use simulated accounts and must not touch a keychain.
  if (runtime && !hiddenCheck && !accountTest) openProfileKeychain(runtime, desktop.secrets)
  const tokens = new SecretStore(root, cipher, 'oauth')
  // Only the initiating desktop may host a provider page.
  desktop.signIns = new McpSignIns({ get: k => tokens.get(k), set: (k, v) => tokens.set(k, v), remove: k => tokens.remove(k) }, {
    open: url => openAccountPage(profile, url, openProfileLink)
  })
  const guards = desktop.guards = new ResearchGuards(root, server => {
    const key = desktop.secrets?.get(server.name)
    return key ? { headers: async () => ({ authorization: 'Bearer ' + key }) } : desktop.signIns!.auth(server)
  })
  desktop.directions = new DirectionBook(root, {
    saveIdea: draft => ideas.save(draft).id,
    ideaIds: () => ideas.list().map(idea => idea.id),
    text: (key, params) => translate(language(), directionsMessages, key, params),
    language,
    servers: () => runtime?.prefs.servers ?? [],
    approve: (message, detail) => approve(message, (profile?.name ?? t('Local')) + '\n' + detail),
    running: id => terminals.list().some(s => s.id === id && !s.endedAt),
    capped: server => guards.capped(server),
    reachable: server => guards.check(server),
    agentReady: agent => agent !== 'claude' || claudeOnboarded(runtime?.env.CLAUDE_CONFIG_DIR),
    ledger: job => guards.ledger(job),
    // The agent's only MCP server is the local spend guard; the real address and key stay in this process.
    research: runtime ? async (agent, job, server, guard) => {
      const proxy = await guards.start({ job: job.job, server, ...guard })
      try {
        return terminals.start('profile', job.cwd, agent, job.prompt, 100, 30, {
          marketServer: { name: server.name, url: proxy.url }, onEnd: () => void guards.stop(job.job)
        }).id
      } catch (error) { await guards.stop(job.job); throw error }
    } : undefined
  })
  // The journey only reads the other centres, so it is created before them and reads them lazily.
  desktop.journey = new JourneyCenter(root, {
    named: !!runtime && !!profile,
    get chrome() { return !!profile && (!!profile.directory || registry.paired(profile.id)) },
    ideas: () => ideas.list(),
    products: () => service.listProducts(),
    workspaces: id => service.listWorkspaces(id),
    sessions: () => terminals.list(),
    bindings: id => {
      const view = desktop.resources?.view(id)
      return view && { ids: view.bindings.map(b => b.id), ga4Read: view.lastGa4Read }
    },
    accounts: () => Object.fromEntries((desktop.accounts?.view().connections ?? []).map(c => [c.id, c.status])),
    market: idea => desktop.directions?.forIdea(idea),
    published: product => {
      const live = desktop.publish?.live({ product: product.id, addedAt: product.addedAt })
      return live && (desktop.domains?.address({ product: product.id, addedAt: product.addedAt }) ?? live)
    },
    measured: product => desktop.publish?.measured({ product: product.id, addedAt: product.addedAt }),
    loop: product => desktop.loop?.progress(product),
    tested: product => desktop.publish?.tested({ product: product.id, addedAt: product.addedAt }),
    readiness: product => desktop.release?.view({ product: product.id, cwd: product.repoPath }).report
  })
  // The launch guide also works in Local: a first launch should not need a named profile.
  const publishEnv = runtime?.env ?? toolEnvironment(process.env)
  desktop.publish = new PublishGuide({
    env: publishEnv, node: process.execPath, root: join(root, 'publish'), git: gitWithEnv(publishEnv),
    fetch: systemFetch((input, init) => net.fetch(input as string, init)),
    vault: systemVault, render: renderPicture, visit: visitSite,
    posthogKey: () => !!desktop.secrets?.has(posthogKeyName),
    // Google Play is reached as a service account the owner invited: with its key from the keychain, or with a short
    // token that this profile's own gcloud sign-in mints for it.
    play: choice => {
      if (choice.play === 'gcloud') {
        const { playAccount } = choice
        return runtime && playAccount ? { email: playAccount, token: () => serviceAccountToken(runtime.env, playAccount, playScope) } : undefined
      }
      const key = unpackKey(desktop.secrets?.get(playKeyName))
      return key && keyAccess(key, systemFetch((input, init) => net.fetch(input as string, init)))
    },
    playWays: () => ({ key: unpackKey(desktop.secrets?.get(playKeyName))?.email, gcloud: !!runtime }),
    // Read-only looks into the owner's own service: GA4 through the product's bound property and sign-in, PostHog
    // through a personal key in the keychain. Without them the owner looks at the live view instead.
    arrival: async (target, choice) => {
      const project = posthogOf(choice), key = project && desktop.secrets?.get(posthogKeyName)
      const posthog = project && key ? posthogWatch(systemFetch((input, init) => net.fetch(input as string, init)), project, key) : undefined
      if (choice.provider === 'posthog') return posthog
      // With two services, Planaria says a visit arrived only when it can read both.
      if (choice.provider === 'none' || !runtime || (project && !posthog)) return undefined
      const bound = desktop.resources?.reportView(target.product).binding
      const propertyId = choice.propertyId ?? bound?.propertyId
      if (!bound || !propertyId) return undefined
      const google = await ga4Watch(() => ga4RealtimeCount(runtime.env, { ...bound, propertyId }, testEvent))
      return posthog ? everyWatch([google, posthog]) : google
    },
    approve: (title, detail) => approve(title, detail, t('Continue')),
    open: url => openAccountPage(profile, url, openProfileLink),
    browse: url => openInApp(desktop, url, 'help'), linked: () => !!profile?.directory,
    text: (key, params) => translate(language(), publishMessages, key, params),
    changed: () => send('publish:changed'),
    // What the owner decided once in the infrastructure profile is not asked again here.
    bound: product => desktop.infrastructure?.hosting(product),
    counting: product => desktop.infrastructure?.counting(product),
    counter: product => desktop.infrastructure?.counter(product)
  })
  // Buying a domain: reached only through the domains: messages of this window. Agents get no way in.
  desktop.domains = new DomainDesk({
    root: join(root, 'publish'), net: transport((input, init) => fetch(input, init), (input, init) => net.fetch(input as string, init)),
    home: target => desktop.publish?.home(target), seen: async (target, url, signal) => desktop.publish?.seen(target, url, signal),
    key: {
      has: () => !!desktop.secrets?.get(domainKeyName), get: () => desktop.secrets?.get(domainKeyName),
      set: value => { if (!desktop.secrets) throw new Error('Open Planaria again to save the key.'); desktop.secrets.set(domainKeyName, value) }, remove: () => desktop.secrets?.remove(domainKeyName)
    },
    approve: (title, detail, accept) => approve(title, detail, accept),
    open: url => openAccountPage(profile, url, openProfileLink),
    text: (key, params) => translate(language(), ownDomainMessages, key, params),
    changed: () => send('domains:changed')
  })
  if (!runtime || !profile) return desktop
  desktop.claudeBrowser = new ClaudeBrowser({
    runtime, registry, terminals, language,
    directory: workspace => desktop.service.sessionDirectory(workspace),
    confirm: restart => approve(translate(language(), browserMessages, 'Send one Chrome check to Claude?'),
      profile.name + ' · ' + profile.directory + '\n' + (restart ? translate(language(), browserMessages, 'This session restarts and the conversation goes on. Work that is running right now stops.') + '\n' : '') + translate(language(), browserMessages,
        'One request to Claude will open a local check page and may use your plan. The session stops if the window differs or the check times out in ten minutes.'),
      translate(language(), browserMessages, 'Start and check window')),
    verify: () => verifyChromeProfile(profile.directory ?? '', undefined, profile.email ?? ''),
    open: url => openProfileLink(profile, url)
  })
  let readingIdentity = false
  desktop.showIdentity = async id => {
    if (id !== 'github' && id !== 'gcp') throw new Error('Choose a service.')
    const page = desktop.contents
    const hint = localSetup(runtime).services[id]
    if (!page || !hint.installed || !hint.systemConfig || readingIdentity || desktop.infrastructure?.busy) return
    readingIdentity = true
    try {
      const label = id === 'github' ? 'GitHub' : 'Google Cloud'
      if (!await approve(translate(language(), onboardingMessages, 'Show the active {service} account on this computer?', { service: label }),
        translate(language(), onboardingMessages, 'The installed CLI will check your system configuration and may contact the service. Only the account name will be displayed. This will not connect or switch accounts.')))
        return null
      if (page !== desktop.contents || page.isDestroyed()) return
      const name = await localIdentity(id, runtime)
      return page === desktop.contents && !page.isDestroyed() ? name : undefined
    } finally { readingIdentity = false }
  }
  const changed = () => send('release:changed')
  const working = () => !!desktop.cloud?.busy || !!desktop.release?.running
  desktop.accounts = new AccountCenter(runtime, {
    language, approve, changed: () => { changed(); desktop.workbench?.accountsChanged() },
    invalidate: (id, edited) => desktop.infrastructure?.invalidate(id, edited),
    busy: () => working() || !!desktop.infrastructure?.busy || !!desktop.guided?.busy || !!desktop.enrollment?.live,
    verifyBrowser: () => verifyChromeProfile(profile.directory ?? '', undefined, profile.email ?? ''),
    login: (id, done) => {
      const file = profileProgram(id === 'github' ? 'gh' : 'gcloud', runtime.env)
      if (!file) throw new Error('Account sign-in failed. Check that the CLI is installed.')
      const program = id === 'github' ? { file, args: [] } : gcloudCommand(runtime.env)
      const args = id === 'github' ? ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'] :
        [...program.args, 'auth', 'login', '--no-launch-browser']
      return terminals.start('profile', runtime.directory, 'shell', undefined, 100, 30, {
        program: { file: program.file, args, label: id === 'github' ? 'gh auth login' : 'gcloud auth login', onExit: done }
      }).id
    }
  }, (env, connection) => connection.id === 'cloudflare' ? desktop.infrastructure!.inventory('cloudflare') : inspect(env, connection))
  const providerBrowser = async (url: string) => {
    if (!desktop.profile || !desktop.window || desktop.window.isDestroyed() || !desktop.contents || desktop.contents.isDestroyed())
      throw new Error('Window is not attached to a profile')
    await openAccountPage(desktop.profile, url, openProfileLink)
  }
  desktop.infrastructure = createInfrastructure({
    pickTool: async name => {
      const win = desktop.window
      if (!win || win.isDestroyed()) return
      const executable = process.platform === 'win32' ? (name === 'gh' ? 'gh.exe' : 'gcloud.cmd') : name
      const result = await dialog.showOpenDialog(win, {
        title: translate(language(), infrastructureMessages, 'Choose the installed {tool} file', { tool: executable }),
        properties: ['openFile', 'showHiddenFiles']
      })
      if (!result.canceled && win === desktop.window && !win.isDestroyed()) return result.filePaths[0]
    },
    root, runtime, service, git: gitWithEnv(runtime.env), node: process.execPath,
    fetch: systemFetch((input, init) => net.fetch(input as string, init)),
    accounts: desktop.accounts, resources: () => desktop.resources!,
    busy: () => working() || !!desktop.accounts?.loginActive || !!desktop.publish?.busy,
    serviceAccount: () => { const { agent, ops } = desktop.release?.organization ?? {}; return ops && agent },
    hosted: product => desktop.publish?.home({ product: product.id, addedAt: product.addedAt, cwd: product.repoPath })?.account,
    approve: (title, detail) => approve(title, detail, t('Continue')),
    open: (url, purpose, code) => purpose === 'login' || purpose === 'signup' ? providerBrowser(url) : openInApp(desktop, url, purpose, code),
    authorize: providerBrowser,
    linked: () => !!desktop.profile?.directory,
    inline: true,
    text: (key, params) => translate(language(), infrastructureMessages, key, params),
    changed: () => send('infrastructure:changed')
  })
  desktop.enrollment = new Enrollment({
    center: desktop.infrastructure, plan: enrollmentAgent(runtime.env, root),
    approve: plan => {
      const say = (key: string, params?: Record<string, string>) => translate(language(), enrollmentMessages, key, params)
      const practice = plan.mode === 'practice'
      const detail = [
        profile.name + ' · ' + plan.services.map(id => services[id].name).join(' · '),
        plan.agent === 'ollama' ? say('Run {model} on this computer. The model receives service names and setup steps only.', { model: plan.model! }) :
          say('Use {agent} once. Your AI plan may be charged. It receives service names and setup steps only.',
            { agent: plan.agent === 'local' ? '' : AGENT_LABELS[plan.agent] }),
        ...(practice ? [say('Temporary accounts stay in memory. This does not use your service logins or create online accounts.')] : [
          say('Check and link existing profile logins, then list resources. This uses API quota. No default, project or paid service will be added.'),
          ...plan.services.map(id => services[id].name + ' · ' + say(plan.register.includes(id) ? 'Register if needed' : 'Sign in only') +
            '\n' + translate(language(), infrastructureMessages, services[id].asks)),
          ...(plan.services.includes('cloudflare') ? [say('Planaria will install Wrangler in this profile if needed.')] : [])
        ])
      ]
      return approve(say(practice ? 'Run an isolated rehearsal?' : 'Start this account plan?'), detail.join('\n\n'), say('Start once'))
    },
    linked: () => !!profile.directory,
    signup: id => providerBrowser(pages[registrationPage(id)!]),
    mail: {
      available: id => !!verificationMail(id) && !!profile.directory && !!profile.email,
      open: id => openProfileLink(profile, verificationMail(id)!)
    },
    changed: view => {
      send('enrollment:changed', view)
      const win = desktop.window
      if (!win || win.isDestroyed() || !win.isVisible() && !win.isMinimized()) return
      if ((view.phase === 'owner' || view.phase === 'failed') && !win.isFocused()) {
        if (win.isMinimized()) win.restore()
        win.flashFrame(true)
      } else if (view.phase !== 'owner') win.flashFrame(false)
    }
  })
  desktop.cli = new CliIdentity({ root, env: runtime.env,
    others: () => registry.list().filter(other => other.id !== profile.id)
      .map(other => ({ name: other.name, home: join(app.getPath('userData'), 'profiles', other.id, 'home') })) })
  desktop.preparation = new Preparation(root, {
    chrome: () => ({ directory: profile.directory, email: profile.email }),
    services: () => desktop.infrastructure!.serviceViews(),
    connections: () => desktop.accounts!.view().connections,
    open: providerBrowser,
    verify: () => desktop.infrastructure!.verifySaved()
  })
  desktop.openings = new AccountOpenings(root, {
    profile: () => ({ linked: !!profile.directory, ...(profile.directory && profile.email ? { email: profile.email } : {}) }),
    connections: () => desktop.accounts!.view().connections,
    save: connection => { desktop.accounts!.save(connection) },
    open: providerBrowser
  })
  desktop.workbench = new Workbench({
    language, terminals, directory: runtime.directory,
    view: (includeInventory = false) => {
      const { connections, servers } = desktop.accounts!.view()
      return {
        connections: includeInventory ? connections : connections.map(({ inventory: _, ...row }) => row), servers,
        ...(includeInventory ? { resume: desktop.infrastructure!.pausedPlan() } : {}),
        services: desktop.infrastructure!.serviceViews().map(({ id, state, account, target, checkedAt, seen, signing, checking }) =>
          ({ id, state, account, target, checkedAt, seen, pending: !!(signing || checking) })),
        keys: { posthog: !!desktop.secrets?.has(posthogKeyName), play: !!desktop.secrets?.has(playKeyName), cloudflare: !!desktop.secrets?.has(domainKeyName) }
      }
    },
    discover: (id, revision, signal) => desktop.accounts!.discover(id, revision, signal),
    onboard: (id, action) => desktop.enrollment?.live ? Promise.resolve('manual') : desktop.infrastructure!.onboard(id, action),
    binding: () => ({
      profile, bind: installation => registry.bind(profile.id, installation),
      openCheck: profile.directory && !registry.paired(profile.id) ? (port, marker) => openProfileCheck(profile, port, marker) : undefined
    }),
    send: request => send('workbench:panel', request)
  })
  desktop.resources = new ResourceCenter(runtime, {
    language,
    product: id => service.listProducts().find(p => p.id === id),
    approve, changed,
    busy: () => !!desktop.cloud?.busy || !!desktop.release?.running,
    open: url => openPage(desktop, url),
    review: (target, agent, prompt, server) => terminals.start(target.workspace ?? 'profile',
      target.cwd, agent, prompt, 100, 30, { resourceServer: server }).id
  })
  // The launch already recorded which property counts this product, so it need not be chosen a second time.
  const ga4Of = (id: string) => {
    const chosen = desktop.resources!.reportView(id).binding
    if (chosen) return chosen
    const p = service.listProducts().find(row => row.id === id), propertyId = p && desktop.publish?.counts({ product: p.id, addedAt: p.addedAt }), reader = desktop.infrastructure?.binding('ga4')
    return propertyId && reader ? { propertyId, account: reader.account, ...(reader.serviceAccount ? { serviceAccount: reader.serviceAccount } : {}), ...(reader.quotaProject ? { quotaProject: reader.quotaProject } : {}) } : undefined
  }
  desktop.dashboard = new DashboardCenter(runtime, {
    language,
    product: id => service.listProducts().find(p => p.id === id),
    binding: ga4Of,
    suggested: product => { const project = desktop.resources!.targets(product).posthog; return project ? { project } : undefined },
    key: () => desktop.secrets?.get(posthogKeyName),
    fetch: systemFetch((input, init) => net.fetch(input as string, init)),
    google: product => {
      const { gcp } = desktop.resources!.identities(product), binding = desktop.resources!.reportView(product).binding
      const identity = gcp ?? (binding && { account: binding.account, serviceAccount: binding.serviceAccount, quotaProject: binding.quotaProject })
      return identity && { identity, project: desktop.resources!.targets(product).gcp }
    },
    // A failure leaves the task on the list without its issue, where the owner sees it and can create it by hand.
    found: (product, found) => { void desktop.tracker?.found(product, found).catch(() => {}) },
    approve, changed,
    allowChanges: () => {
      if (!profile.directory) throw new Error(linkChromeFirst)
      return allowAnalyticsChanges({ env: runtime.env }, url => openAccountPage(profile, url, openProfileLink))
    },
    open: url => openAccountPage(profile, url, openProfileLink)
  })
  // Only this window reaches it: coding agents and other tools cannot make, post or spend anything.
  desktop.growth = new GrowthCenter(runtime.root, {
    language, approve, changed: () => send('growth:changed'),
    product: id => service.listProducts().find(p => p.id === id),
    products: () => service.listProducts().map(p => p.id),
    signIns: desktop.signIns!,
    vault: { get: k => tokens.get(k), set: (k, v) => tokens.set(k, v), remove: k => tokens.remove(k) },
    open: url => openAccountPage(profile, url, openProfileLink),
    picture: fitPicture,
    address: id => { const p = service.listProducts().find(row => row.id === id); return p && desktop.publish?.live({ product: p.id, addedAt: p.addedAt }) },
    write: assistant(runtime.env, join(root, 'growth', 'writing')),
    signInReady: () => { if (!profile.directory) throw new Error(linkChromeFirst) },
    fetch: systemFetch((input, init) => net.fetch(input as string, init))
  })
  // Only this window reaches it too: a session cannot give itself another skill, plugin or server through Planaria.
  desktop.extensions = new ExtensionCenter(runtime, desktop.skills!, agentCommand(() => runtime.env, runtime.env.HOME!), {
    language, approve, changed: () => send('extensions:changed'),
    save: prefs => { saveSetup(runtime, prefs); desktop.workbench?.accountsChanged() },
    trash: path => shell.trashItem(path),
    fetch: systemFetch((input, init) => net.fetch(input as string, init))
  })
  desktop.loop = new LoopCenter(runtime.root, {
    language, changed,
    product: id => service.listProducts().find(p => p.id === id),
    published: ({ id, addedAt }) => desktop.publish!.versions({ product: id, addedAt }),
    read: (product, source, reader, also) => desktop.dashboard!.read(product, source, reader, also),
    compare: (...asked) => desktop.dashboard!.compare(...asked),
    start: (product, name, agent, prompt) => service.startTask(product, name, agent, prompt)
  })
  desktop.tracker = new TrackerCenter(runtime.root, {
    language, approve, changed,
    product: id => service.listProducts().find(p => p.id === id),
    workspaces: id => service.listWorkspaces(id), sessions: () => terminals.list(),
    versions: product => desktop.loop!.view(product).markers,
    repo: product => desktop.resources!.targets(product).github,
    start: (product, options) => service.startHandedTask(product, { ...options, env: {} }),
    open: url => openAccountPage(profile, url, openProfileLink),
    git: gitWithEnv(runtime.env), github: githubCall(runtime.env)
  })
  desktop.release = new ReleaseCenter(runtime, {
    language,
    targets: product => desktop.resources!.targets(product),
    identities: product => desktop.resources!.identities(product),
    selectEvidence: async () => {
      const win = desktop.window
      if (!win || win.isDestroyed()) return
      const result = await dialog.showOpenDialog(win, {
        properties: ['openFile'], filters: [{ name: t('Readiness evidence'), extensions: ['json'] }]
      })
      if (!result.canceled && win === desktop.window) return result.filePaths[0]
    },
    approve, changed,
    open: url => openPage(desktop, url),
    agent: async (target, agent, prompt) => target.workspace
      ? service.startSession(target.workspace, agent, prompt).id
      : (await service.startTask(target.product, 'launch', agent, prompt)).session.id,
    terminal: (target, program, env) => terminals.start(target.workspace ?? 'profile', target.cwd,
      'shell', undefined, 100, 30, { program, env }).id,
    launchkit: ownLaunchkit(app.isPackaged ? join(process.resourcesPath, 'launchkit') : join(app.getAppPath(), 'out', 'launchkit')),
    tools: terraformTool({ root: join(app.getPath('userData'), 'tools'), fetch: systemFetch((input, init) => net.fetch(input as string, init)) })
  })
  desktop.cloud = new CloudSetup({
    language,
    root, profile, release: desktop.release, approve, changed,
    verify: () => verifyChromeProfile(profile.directory ?? '', undefined, profile.email ?? ''),
    pair: async (target, account, url) => {
      const share = await createTabShare(target.product, account, url, true, {
        profile, bind: id => registry.bind(profile.id, id),
        openCheck: registry.paired(profile.id) ? undefined : (port, marker) => openProfileCheck(profile, port, marker)
      })
      try {
        await openProfileLink(profile, url)
        return share
      } catch (error) {
        share.close()
        throw error
      }
    },
    start: (target, agent, prompt, options) =>
      terminals.start(target.workspace ?? 'profile', target.cwd, agent, prompt, 100, 30, options).id,
    session: id => terminals.list().find(s => s.id === id),
    stop: id => terminals.kill(id)
  })
  // Leads a newcomer through the Google Cloud and GitHub setup that the release pages need.
  const guideFolder = join(root, 'guided')
  mkdirSync(guideFolder, { recursive: true, mode: 0o700 })
  const setupGit = gitWithEnv(runtime.env)
  desktop.guided = new GuideCenter(root, {
    language, infrastructure: desktop.infrastructure, changed: () => send('guided:changed'), wrote: changed,
    google: new GoogleSetup({ env: runtime.env }), github: new GitHubSetup({ env: runtime.env }, setupGit),
    chrome: new ChromeWindow(setupLane(root)),
    organization: () => desktop.release!.organization, configure: value => desktop.release!.configure(value),
    products: () => service.listProducts().map(product => guideProduct(product, service.listWorkspaces(product.id).filter(w => w.starter).map(w => w.path))),
    busy: () => working() || !!desktop.accounts?.loginActive || !!desktop.publish?.busy,
    start: (agent, prompt, options) => terminals.start('profile', guideFolder, agent, prompt, 100, 30, options).id,
    session: id => terminals.list().find(s => s.id === id), stop: id => terminals.kill(id)
  })
  // Other coding tools on this computer reach this profile here, once the owner has switched it on in Profile setup.
  const launcher = bridgeLauncher(runtime)
  if (launcher) {
    const bridge = desktop.bridge = new AgentBridge(socketPath(join(app.getPath('userData'), 'run'), root), {
      profile: profile.name, products: () => service.listProducts(), workspaces: id => service.listWorkspaces(id),
      sessions: () => terminals.list(), agents: () => service.detectAgents(),
      services: () => desktop.accounts!.view().connections, start: (product, options) => service.startHandedTask(product, options),
      read: async (product, source, from) => {
        if (desktop.accounts?.loginActive || desktop.infrastructure?.busy || desktop.guided?.busy) throw new Error('Wait for the current sign-in, verification or release operation.')
        attention()
        return desktop.dashboard!.read(product, source, from)
      },
      versions: product => desktop.loop!.view(product).markers,
      tasks: product => desktop.tracker!.list(product),
      addTask: (product, { follows, ...task }) => desktop.tracker!.add(product, task, follows, 'assistant'),
      ready: () => !!desktop.contents && !desktop.contents.isDestroyed(),
      approve: (title, detail) => { attention(); return approve(title, detail) },
      text: (key, params) => translate(language(), toolsMessages, key, params)
    })
    const attention = () => { if (!desktop.window?.isFocused()) app.dock?.bounce('informational') }
    writeBridgeLauncher(launcher, join(__dirname, 'planaria-mcp.js'), bridge.path)
    if (runtime.prefs.bridge) void bridge.start().catch(() => { /* a caller is told that Planaria does not answer */ })
  }
  return desktop
}

let leaving = false
function unfinishedWork() {
  return unfinished([...desktops.values()].map(d => ({ sessions: d.terminals.list(),
    busy: { panelCommands: d.terminals.panelCommands(), launching: d.publish?.busy, settingUp: d.cloud?.busy || d.claudeBrowser?.busy, signingIn: d.infrastructure?.busy || d.guided?.busy || d.enrollment?.busy } })))
}

let asking = false
/** Ask once before running work is cut off. A visible window shows the question itself and calls `go` after a yes. */
function mayLeave(window: BrowserWindow | undefined, go: () => void): boolean {
  const work = unfinishedWork()
  if (work.length) {
    const say = nativeText(language())
    if (asking) return false
    if (window?.isVisible()) {
      asking = true
      void ask(window, { title: say('Close Planaria now?'), detail: work.map(row => say(row.text, row.params)).join('\n'), cancel: say('Keep Planaria open'), accept: say('Stop them and close') },
        { ...appearance, language: language() }, true).then(yes => { asking = false; if (yes) { leaving = true; go() } }, () => { asking = false })
      return false
    }
    const question = { type: 'question' as const, buttons: [say('Keep Planaria open'), say('Stop them and close')], defaultId: 0, cancelId: 0,
      message: say('Close Planaria now?'), detail: work.map(row => say(row.text, row.params)).join('\n') }
    if ((window ? dialog.showMessageBoxSync(window, question) : dialog.showMessageBoxSync(question)) !== 1) return false
  }
  leaving = true
  return true
}

function bindPage(desktop: Desktop, win: BrowserWindow, contents: WebContents) {
  desktop.window = win
  desktop.contents = contents
  owners.set(contents, desktop)
  menu?.sync()
  desktop.browser = new EmbeddedBrowser(win, contents, 'account-web-' + (desktop.profile?.id ?? 'local'))
  desktop.previews = new PreviewViews(win, contents, 'preview-' + (desktop.profile?.id ?? 'local'),
    id => desktop.terminals.list().find(s => s.id === id && !s.endedAt)?.preview)
  const reset = () => {
    if (desktop.contents !== contents) return
    menu?.detach(contents)
    desktop.claudeBrowser?.detach()
    desktop.browser?.close()
    desktop.previews?.close()
    desktop.enrollment?.close()
    desktop.workbench?.close()
    desktop.infrastructure?.close()
  }
  contents.on('did-start-loading', reset)
  contents.on('render-process-gone', reset)
  contents.on('will-navigate', (e) => e.preventDefault())
  contents.on('context-menu', (_event, params) => menu?.editPopup(contents, params))
  contents.setWindowOpenHandler(({ url }) => {
    void openPage(desktop, url).catch(() => {
      if (!contents.isDestroyed()) contents.send('profiles:linkError')
    })
    return { action: 'deny' }
  })
}

function releasePage(desktop: Desktop) {
  desktop.claudeBrowser?.detach()
  desktop.browser?.close()
  desktop.browser = undefined
  desktop.previews?.close()
  desktop.previews = undefined
  desktop.infrastructure?.close()
  if (desktop.contents) { owners.delete(desktop.contents); menu?.detach(desktop.contents) }
  desktop.contents = undefined
  desktop.window = undefined
  desktop.enrollment?.close()
  desktop.workbench?.close()
  desktop.service.cancelTab()
}

function loadPage(target: BrowserWindow | WebContents) {
  if (process.env.ELECTRON_RENDERER_URL) return target.loadURL(process.env.ELECTRON_RENDERER_URL)
  return target.loadFile(join(__dirname, '../renderer/index.html'))
}

// A minimized sign-in or an approval still belongs to the current profile.
// Ordinary terminals can stay alive without their renderer.
function canLeaveProfile(source: Desktop) {
  return !(source.claudeBrowser?.busy || source.enrollment?.busy || source.infrastructure?.busy || source.accounts?.loginActive ||
    source.guided?.busy || source.browser?.state() || source.cloud?.busy || source.publish?.busy)
}

function showDesktop(profile?: SessionProfile, host?: BrowserWindow, collapsed = false, browserSetup = false, session?: string): void {
  const id = profile?.id ?? 'local'
  const desktop = desktops.get(id) ?? createDesktop(profile)
  desktops.set(id, desktop)
  if (desktop.window && !desktop.window.isDestroyed()) {
    if (desktop.window.isMinimized()) desktop.window.restore()
    if (!hiddenCheck) desktop.window.focus()
    return
  }
  const title = profile ? 'Planaria · ' + profile.name : 'Planaria'
  const webPreferences = {
    preload: join(__dirname, '../preload/index.js'), sandbox: false, contextIsolation: true,
    partition: profile ? 'profile-' + profile.id : undefined,
    additionalArguments: [...(collapsed ? ['--planaria-sidebar-collapsed'] : []),
      ...(browserSetup ? ['--planaria-browser-setup'] : []), ...(session ? ['--planaria-session=' + session] : [])]
  }
  if (profile) {
    if (!host || inline || host.isDestroyed()) throw new Error('Choose profiles in the main window')
    const page = mountProfile(host, webPreferences, title, () => {
      inline = undefined
      releasePage(desktop)
    })
    inline = page
    bindPage(desktop, host, page.contents)
    void loadPage(page.contents).catch(() => page.close())
    return
  }
  const win = new BrowserWindow({
    show: !hiddenCheck,
    icon: iconFile(),
    width: 1280,
    height: 820,
    title,
    minWidth: 840, minHeight: 580,
    ...(mac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 13 } } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#171717' : '#ffffff',
    webPreferences
  })
  if (!mac) win.setMenuBarVisibility(true)
  bindPage(desktop, win, win.webContents)
  // On Windows and Linux the last window ends the app, and everything it runs with it. Closing another window ends nothing.
  win.on('close', event => {
    if (!leaving && process.platform !== 'darwin' && BrowserWindow.getAllWindows().length === 1 && !mayLeave(win, () => { if (!win.isDestroyed()) win.close() })) event.preventDefault()
  })
  win.on('closed', () => releasePage(desktop))
  win.on('page-title-updated', (e) => e.preventDefault())
  void loadPage(win)
}

app.whenReady().then(() => {
  if (second) return
  if (accountTest && !mac) Menu.setApplicationMenu(keysOnlyMenu())
  // Only while developing, where the Dock would show Electron's icon. A packed app keeps the one macOS draws, with its own corners.
  if (!hiddenCheck && !app.isPackaged) app.dock?.setIcon(iconFile())
  const root = app.getPath('userData')
  const setting = readLanguage(root)
  languageState = { setting, language: resolveLanguage(setting, systemLocales()) }
  if (accountTest) {
    try { startAccountTrial(root, languageState, iconFile(), hiddenCheck) }
    catch { app.exit(2) }
    return
  }
  const activePage = () => {
    const page = inline?.contents ?? desktops.get('local')?.contents
    if (page && owners.has(page) && !owners.get(page)?.browser?.visible()) return page
  }
  menu = applicationMenu(language, activePage, page => owners.has(page), () => {
    const desk = inline ? owners.get(inline.contents) : desktops.get('local')
    if (desk?.browser?.visible()) desk.browser.close()
    else if (desk?.window && !desk.window.isDestroyed()) desk.window.close()
  })
  registry = new ProfileRegistry(root)
  chromeFollow = new ChromeFollow(root, language)
  desktopUpdates(root, () => owners.keys(), () => unfinishedWork().length > 0, e => {
    const desktop = owner(e)
    return { terminals: desktop.terminals, product: id => desktop.service.listProducts().some(p => p.id === id),
      open: url => openInApp(desktop, url) }
  })
  app.on('browser-window-focus', () => refreshLanguage())
  ipcMain.handle('language:get', e => { owner(e); refreshLanguage(); return languageState })
  ipcMain.handle('language:set', (e, value) => {
    owner(e)
    refreshLanguage(saveLanguage(root, value))
  })
  appearance = readAppearance(root)
  nativeTheme.themeSource = nativeSource(appearance.theme)
  const updateAppearance = () => {
    for (const contents of owners.keys()) {
      if (!contents.isDestroyed()) contents.send('theme:changed', appearance)
    }
  }
  const voice = new LocalVoice(root)
  const recordings = new WeakMap<WebContents, AbortController>()
  const voiceOwner = (e: Electron.IpcMainInvokeEvent) => {
    const desktop = owner(e)
    if (e.senderFrame !== e.sender.mainFrame || e.sender !== activePage()) throw new Error('Inactive window.')
    return desktop
  }
  ipcMain.handle('voice:system', e => {
    voiceOwner(e)
    if (mac && e.sender.isFocused()) Menu.sendActionToFirstResponder('startDictation:')
  })
  ipcMain.handle('voice:status', e => { owner(e); return voice.status() })
  ipcMain.handle('voice:choose', async e => {
    const desktop = voiceOwner(e)
    if (!desktop.window || !voice.status().available) return voice.status()
    const result = await dialog.showOpenDialog(desktop.window, {
      properties: ['openFile'], filters: [{ name: 'Whisper GGML', extensions: ['bin'] }]
    })
    voiceOwner(e)
    return result.canceled || !result.filePaths.length ? voice.status() : voice.select(result.filePaths[0])
  })
  ipcMain.handle('voice:reset', e => { voiceOwner(e); return voice.select() })
  ipcMain.handle('voice:cancel', e => { owner(e); recordings.get(e.sender)?.abort() })
  ipcMain.handle('voice:transcribe', async (e, samples) => {
    voiceOwner(e)
    const page = e.sender
    if (recordings.has(page)) throw new Error('Transcription in progress.')
    const controller = new AbortController()
    const cancel = () => controller.abort()
    recordings.set(page, controller)
    page.once('destroyed', cancel)
    page.once('did-start-navigation', cancel)
    try {
      const result = await voice.transcribe(samples, controller.signal)
      voiceOwner(e)
      return result
    } finally {
      recordings.delete(page)
      page.off('destroyed', cancel)
      page.off('did-start-navigation', cancel)
    }
  })
  const backgrounds = new BackgroundStore(root)
  ipcMain.handle('theme:media', (e, id) => {
    owner(e)
    return backgrounds.bytes(id)
  })
  ipcMain.handle('theme:replace', async (e, data) => {
    owner(e)
    appearance.background = await backgrounds.replace(data)
    updateAppearance()
  })
  ipcMain.handle('theme:adjust', (e, id, amount, paused) => {
    owner(e)
    appearance.background = backgrounds.adjust(id, amount, paused)
    updateAppearance()
  })
  ipcMain.handle('theme:get', e => { owner(e); return appearance })
  ipcMain.handle('theme:set', (e, value) => {
    owner(e)
    appearance.theme = saveTheme(root, value)
    nativeTheme.themeSource = nativeSource(appearance.theme)
    updateAppearance()
  })
  ipcMain.handle('theme:transparency', (e, value) => {
    owner(e)
    appearance.transparency = saveTransparency(root, value)
    updateAppearance()
  })
  function scoped(e: Electron.IpcMainInvokeEvent) {
    const desktop = owner(e)
    const runtime = desktop.terminals.runtime
    if (!runtime || !desktop.skills) throw new Error('Open a session profile to configure tools')
    return { runtime, catalog: desktop.skills, service: desktop.service }
  }
  function releaseTarget(e: Electron.IpcMainInvokeEvent, scope: ReleaseScope) {
    const { release, service } = owner(e)
    if (!release) throw new Error('Open a named profile to use Release')
    const product = service.listProducts().find(p => p.id === scope.product)
    if (!product) throw new Error('Unknown product in this profile')
    const workspace = service.listWorkspaces(product.id).find(w => w.id === scope.workspace)
    if (scope.workspace !== undefined && !workspace) throw new Error('Unknown worktree for this product')
    return { release, target: { product: product.id, cwd: workspace?.path ?? product.repoPath, workspace: workspace?.id } }
  }
  // The renderer names a product and a worktree of its own window. Paths are always looked up here.
  function publishing(e: Electron.IpcMainInvokeEvent, scope: ReleaseScope): { guide: PublishGuide; target: PublishTarget; desktop: Desktop } {
    const desktop = owner(e)
    const product = desktop.service.listProducts().find(p => p.id === scope?.product)
    if (!desktop.publish || !product) throw new Error('Unknown product in this profile')
    const workspace = desktop.service.listWorkspaces(product.id).find(w => w.id === scope.workspace)
    if (scope.workspace !== undefined && !workspace) throw new Error('Unknown worktree for this product')
    return { desktop, guide: desktop.publish, target: { product: product.id, name: product.name, addedAt: product.addedAt,
      cwd: workspace?.path ?? product.repoPath, workspace: workspace?.id, starter: !!workspace } }
  }
  function resources(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).resources
    if (!center) throw new Error('Open a named profile to bind resources.')
    return center
  }
  function dashboard(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).dashboard
    if (!center) throw new Error('Open a named profile to bind resources.')
    return center
  }
  function extensions(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).extensions
    if (!center) throw new Error('Open a session profile to configure tools')
    return center
  }
  function growth(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).growth
    if (!center) throw new Error('Open a named profile to promote a product.')
    return center
  }
  const growthService = (value: unknown): GrowthService => { if (value !== 'floniks' && value !== 'meta' && value !== 'tiktok') throw new Error('Choose one of the listed options.'); return value }
  function loop(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).loop
    if (!center) throw new Error('Open a named profile to bind resources.')
    return center
  }
  function tracker(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).tracker
    if (!center) throw new Error('Open a named profile to bind resources.')
    return center
  }
  function directions(e: Electron.IpcMainInvokeEvent) {
    const book = owner(e).directions
    if (!book) throw new Error('Open Planaria again to use directions.')
    return book
  }
  function journey(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).journey
    if (!center) throw new Error('Open Planaria again to use the product journey.')
    return center
  }
  function accounts(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).accounts
    if (!center) throw new Error('Open a session profile')
    return center
  }
  function workbench(e: Electron.IpcMainInvokeEvent) {
    const desk = owner(e).workbench
    if (!desk) throw new Error('Open a session profile')
    return desk
  }
  ipcMain.handle('workbench:view', e => workbench(e).view())
  ipcMain.handle('workbench:start', (e, scope, agent, action) => workbench(e).start(scope, agent, action))
  ipcMain.handle('workbench:focus', (e, session) => workbench(e).focus(session))
  ipcMain.handle('workbench:ack', (e, request, shown) => workbench(e).acknowledge(request, shown))
  ipcMain.handle('workbench:request', (e, id, revision) => workbench(e).request(id, revision))
  ipcMain.handle('workbench:ready', (e, code) => workbench(e).ready(code))
  ipcMain.handle('workbench:cancel', (e, code) => workbench(e).cancel(code))
  ipcMain.handle('workbench:tab', (e, id, code, agent) => workbench(e).startTab(id, code, agent))
  const accountOpenings = (e: Electron.IpcMainInvokeEvent) => {
    const { openings } = owner(e)
    if (!openings) throw new Error('Open a session profile')
    return openings
  }
  const preparation = (e: Electron.IpcMainInvokeEvent) => {
    const { preparation } = owner(e)
    if (!preparation) throw new Error('Open a session profile')
    return preparation
  }
  const cli = (e: Electron.IpcMainInvokeEvent) => {
    const { cli } = owner(e)
    if (!cli) throw new Error('Open a session profile')
    return cli
  }
  ipcMain.handle('cli:view', e => cli(e).view())
  ipcMain.handle('cli:git', (e, identity) => cli(e).save(identity))
  ipcMain.handle('cli:suggest', e => cli(e).suggest())
  ipcMain.handle('prepare:view', e => preparation(e).view())
  ipcMain.handle('prepare:open', (e, id) => preparation(e).open(id))
  ipcMain.handle('prepare:rest', e => preparation(e).openRest())
  ipcMain.handle('prepare:confirm', (e, id, signedIn) => preparation(e).confirm(id, signedIn))
  ipcMain.handle('prepare:need', (e, id, needed) => preparation(e).need(id, needed))
  ipcMain.handle('prepare:check', e => preparation(e).check())
  ipcMain.handle('openings:view', e => accountOpenings(e).view())
  ipcMain.handle('openings:open', (e, id, choice) => accountOpenings(e).open(id, choice))
  ipcMain.handle('openings:mail', (e, id) => accountOpenings(e).mail(id))
  ipcMain.handle('openings:review', (e, id) => accountOpenings(e).review(id))
  ipcMain.handle('openings:reset', (e, id) => accountOpenings(e).reset(id))
  ipcMain.handle('openings:finish', (e, id, account) => accountOpenings(e).finish(id, account))
  ipcMain.handle('enrollment:models', event => owner(event).enrollment ? localModels() : [])
  ipcMain.handle('enrollment:start', (event, input) => {
    const desk = owner(event)
    if (!desk.enrollment || !desk.profile || desk.browser?.state() || desk.guided?.busy)
      throw new Error('Cannot start account setup.')
    return desk.enrollment.start(input)
  })
  ipcMain.handle('enrollment:act', (event, key, turn, command) => owner(event).enrollment?.act(key, turn, command) ?? false)
  function infrastructure(e: Electron.IpcMainInvokeEvent, local = false) {
    const desk = owner(e)
    if (!local && desk.enrollment?.live) throw new Error('Wait for the current sign-in or check to end.')
    const center = desk.infrastructure
    if (!center) throw new Error('Open a session profile')
    return center
  }
  ipcMain.handle('infrastructure:view', e => infrastructure(e, true).view(true))
  ipcMain.handle('desktop:localSetup', e => localSetup(owner(e).terminals.runtime))
  ipcMain.handle('desktop:localIdentity', (e, id) => owner(e).showIdentity?.(id))
  ipcMain.handle('infrastructure:inspectLocal', (e, ids) => infrastructure(e).inspectLocal(ids))
  ipcMain.handle('infrastructure:plan', e => infrastructure(e, true).connectionPlan())
  ipcMain.handle('infrastructure:savePlan', (e, input) => infrastructure(e).savePlan(input))
  ipcMain.handle('infrastructure:verifyService', (e, id) => infrastructure(e).verifyService(id))
  ipcMain.handle('infrastructure:verifySaved', e => infrastructure(e).verifySaved())
  ipcMain.handle('infrastructure:locate', (e, id) => infrastructure(e).locate(id))
  ipcMain.handle('infrastructure:signIn', (e, id, options) =>
    infrastructure(e).connect(id, {
      elsewhere: options?.elsewhere === true, replace: options?.replace === true, workflows: options?.workflows === true,
      quotaProject: typeof options?.quotaProject === 'string' ? options.quotaProject : undefined
    }))
  ipcMain.handle('infrastructure:cancel', (e, id) => infrastructure(e).cancel(id))
  ipcMain.handle('infrastructure:bring', (e, id, code) => infrastructure(e).bring(id, code))
  ipcMain.handle('infrastructure:useAccount', (e, id, account) => infrastructure(e).useAccount(id, account))
  ipcMain.handle('infrastructure:choose', (e, id, target) => infrastructure(e).choose(id, target))
  ipcMain.handle('infrastructure:readThrough', (e, account, quota) => infrastructure(e).readThrough(account, typeof quota === 'string' ? quota : undefined))
  ipcMain.handle('infrastructure:setUpReader', (e, quota) => infrastructure(e).setUpReader(typeof quota === 'string' ? quota : undefined))
  ipcMain.handle('infrastructure:fix', (e, id) => infrastructure(e).fix(id))
  ipcMain.handle('infrastructure:page', (e, id) => infrastructure(e).openPage(id))
  ipcMain.handle('infrastructure:offer', (e, slug) => owner(e).infrastructure?.offer(typeof slug === 'string' ? slug : '') ?? [])
  ipcMain.handle('infrastructure:adopt', (e, product) => infrastructure(e).adopt(product))
  ipcMain.handle('infrastructure:assign', (e, product, id, target) => infrastructure(e).assign(product, id, target))
  function guided(e: Electron.IpcMainInvokeEvent) {
    const center = owner(e).guided
    if (!center) throw new Error('Open a session profile')
    return center
  }
  ipcMain.handle('guided:view', (e, id) => guided(e).view(id))
  ipcMain.handle('guided:start', (e, id, product) => guided(e).start(id, product))
  ipcMain.handle('guided:confirm', (e, id, step, key) => guided(e).confirm(id, step, key))
  ipcMain.handle('guided:choose', (e, id, step, field, value) => guided(e).choose(id, step, field, value))
  ipcMain.handle('guided:signIn', (e, id, step) => guided(e).signIn(id, step))
  ipcMain.handle('guided:reopen', (e, id) => guided(e).reopen(id))
  ipcMain.handle('guided:open', (e, id, step, agent) => guided(e).open(id, step, agent))
  ipcMain.handle('guided:answer', (e, id, question, yes) => guided(e).answer(id, question, yes))
  ipcMain.handle('guided:done', (e, id, step) => guided(e).done(id, step))
  ipcMain.handle('guided:refresh', (e, id) => guided(e).refresh(id))
  ipcMain.handle('guided:leaveOut', (e, id, step) => guided(e).leaveOut(id, step))
  ipcMain.handle('guided:resume', (e, id, step) => guided(e).resume(id, step))
  ipcMain.handle('guided:cancel', (e, id) => guided(e).cancel(id))
  ipcMain.handle('accounts:view', e => accounts(e).view())
  ipcMain.handle('accounts:save', (e, input, revision) => accounts(e).save(input, revision))
  ipcMain.handle('accounts:forget', (e, id, revision) => accounts(e).forget(id, revision))
  ipcMain.handle('accounts:login', (e, id) => accounts(e).login(id))
  ipcMain.handle('accounts:discover', (e, id, revision) => accounts(e).discover(id, revision))
  ipcMain.handle('accounts:bind', (e, product, id, revision, target) => {
    const selected = accounts(e).selection(id, revision, target)
    return resources(e).bind(product, selected, target)
  })
  function requireStableLogin(e: Electron.IpcMainInvokeEvent) {
    if (owner(e).accounts?.loginActive || owner(e).infrastructure?.busy || owner(e).guided?.busy) throw new Error('Wait for the current sign-in, verification or release operation.')
  }
  ipcMain.handle('resources:view', (e, product) => resources(e).view(product))
  ipcMain.handle('resources:save', (e, product, binding) => resources(e).save(product, binding))
  ipcMain.handle('resources:unlink', (e, product, id) => resources(e).unlink(product, id))
  ipcMain.handle('resources:open', (e, product, id) => resources(e).open(product, id))
  ipcMain.handle('resources:review', (e, scope: ReleaseScope, id, agent) =>
    resources(e).review(releaseTarget(e, scope).target, id, agent))
  ipcMain.handle('ga4:view', (e, product) => resources(e).reportView(product))
  ipcMain.handle('ga4:save', (e, product, config) => resources(e).saveReport(product, config))
  ipcMain.handle('ga4:run', (e, product, config, expected) => {
    requireStableLogin(e)
    return resources(e).runReport(product, config, expected)
  })
  ipcMain.handle('dashboard:view', (e, product) => dashboard(e).view(product))
  ipcMain.handle('dashboard:save', (e, product, settings) => dashboard(e).save(product, settings))
  ipcMain.handle('dashboard:read', (e, product, source) => { requireStableLogin(e); return dashboard(e).read(product, source) })
  ipcMain.handle('dashboard:report', (e, product, source) => dashboard(e).report(product, source))
  ipcMain.handle('dashboard:watch', (e, product, source) => { requireStableLogin(e); return dashboard(e).watch(product, source) })
  ipcMain.handle('dashboard:refresh', (e, product, source) => { requireStableLogin(e); return dashboard(e).refresh(product, source) })
  ipcMain.handle('dashboard:unwatch', (e, product, source) => dashboard(e).unwatch(product, source))
  ipcMain.handle('dashboard:question', (e, product, question) => dashboard(e).question(product, question))
  ipcMain.handle('dashboard:unquestion', (e, product, id) => dashboard(e).unquestion(product, id))
  ipcMain.handle('dashboard:ask', (e, product, id) => { requireStableLogin(e); return dashboard(e).ask(product, id) })
  ipcMain.handle('dashboard:reports', (e, product, reports) => dashboard(e).reports(product, reports))
  ipcMain.handle('dashboard:fields', (e, product) => { requireStableLogin(e); return dashboard(e).fields(product) })
  ipcMain.handle('dashboard:runReport', (e, product, id) => { requireStableLogin(e); return dashboard(e).runReport(product, id) })
  ipcMain.handle('dashboard:saveReport', async (e, product, source) => {
    const { text } = dashboard(e).report(product, source), win = owner(e).window
    if (!win || win.isDestroyed()) return false
    const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: 'report-' + new Date().toISOString().slice(0, 10) + '.md', filters: [{ name: 'Markdown', extensions: ['md'] }] })
    if (canceled || !filePath) return false
    writeFileSync(filePath, text, { mode: 0o600 })
    return true
  })
  ipcMain.handle('extensions:view', e => extensions(e).view())
  ipcMain.handle('extensions:repo', (e, address) => extensions(e).inspect(address))
  ipcMain.handle('extensions:keep', (e, repo, keep) => extensions(e).keepRepo(repo, keep))
  ipcMain.handle('extensions:read', (e, id) => extensions(e).readSkill(id))
  ipcMain.handle('extensions:install', (e, id) => extensions(e).installSkill(id))
  ipcMain.handle('extensions:removeSkill', (e, name) => extensions(e).removeSkill(name))
  ipcMain.handle('extensions:plugins', e => extensions(e).plugins())
  ipcMain.handle('extensions:plugin', (e, id, action) => extensions(e).changePlugin(id, action))
  ipcMain.handle('extensions:market', (e, name, action) => action === 'add' ? extensions(e).addMarket(name) : action === 'remove' ? extensions(e).removeMarket(name) : extensions(e).updateMarket(name))
  ipcMain.handle('extensions:registry', (e, query, cursor) => extensions(e).registry(query, cursor))
  ipcMain.handle('extensions:addServer', (e, server) => extensions(e).addServer(server))
  ipcMain.handle('extensions:removeServer', (e, name) => extensions(e).removeServer(name))
  ipcMain.handle('growth:view', (e, product) => growth(e).view(product))
  ipcMain.handle('growth:models', (e, product, kind, reference) => growth(e).models(product, kind, reference))
  ipcMain.handle('growth:options', (e, product, model) => growth(e).options(product, model))
  ipcMain.handle('growth:make', (e, product, request) => growth(e).make(product, request))
  ipcMain.handle('growth:collect', (e, product, task) => growth(e).collect(product, task))
  // The owner picks the file in the system's own dialog; the window never names a path.
  ipcMain.handle('growth:add', async (e, product) => {
    const center = growth(e), win = owner(e).window
    if (!win || win.isDestroyed()) return null
    const { canceled, filePaths: [file] } = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'PNG, JPEG, WebP, MP4, MOV', extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'mov'] }] })
    return canceled || !file ? null : center.add(product, file)
  })
  ipcMain.handle('growth:remove', (e, product, creative) => growth(e).remove(product, creative))
  ipcMain.handle('growth:media', (e, product, creative) => readFileSync(growth(e).mediaPath(product, creative).path))
  ipcMain.handle('growth:reveal', (e, product, creative) => shell.showItemInFolder(growth(e).mediaPath(product, creative).path))
  ipcMain.handle('growth:signIn', (e, service) => { requireStableLogin(e); return growth(e).signIn(growthService(service)) })
  ipcMain.handle('growth:reopen', (e, service) => growth(e).reopen(growthService(service)))
  ipcMain.handle('growth:cancel', (e, service) => growth(e).cancel(growthService(service)))
  ipcMain.handle('growth:signOut', (e, service) => growth(e).signOut(growthService(service)))
  ipcMain.handle('growth:connect', (e, product, network) => { requireStableLogin(e); return growth(e).connect(product, network) })
  ipcMain.handle('growth:networks', e => growth(e).networks())
  ipcMain.handle('growth:connecting', e => growth(e).connecting())
  ipcMain.handle('growth:reopenConnect', e => growth(e).reopenConnect())
  ipcMain.handle('growth:cancelConnect', e => growth(e).cancelConnect())
  ipcMain.handle('growth:disconnect', (e, product, account) => growth(e).disconnect(product, account))
  ipcMain.handle('growth:link', (e, product, accounts) => growth(e).link(product, accounts))
  ipcMain.handle('growth:suggest', (e, product, note) => growth(e).suggest(product, note))
  ipcMain.handle('growth:post', (e, product, request) => growth(e).post(product, request))
  ipcMain.handle('growth:saveDraft', (e, product, draft, id) => growth(e).saveDraft(product, draft, id))
  ipcMain.handle('growth:removeDraft', (e, product, id) => growth(e).removeDraft(product, id))
  ipcMain.handle('growth:resend', (e, product, post) => growth(e).resend(product, post))
  ipcMain.handle('growth:unschedule', (e, product, post) => growth(e).unschedule(product, post))
  ipcMain.handle('growth:adPlaces', (e, product, platform) => growth(e).adPlaces(product, platform))
  ipcMain.handle('growth:linkAds', (e, product, platform, account, page) => growth(e).linkAds(product, platform, account, page))
  ipcMain.handle('growth:createTest', (e, product, request) => growth(e).createTest(product, request))
  ipcMain.handle('growth:finishTest', (e, product, test) => growth(e).finishTest(product, test))
  ipcMain.handle('growth:startTest', (e, product, test) => growth(e).startTest(product, test))
  ipcMain.handle('growth:pauseTest', (e, product, test) => growth(e).pauseTest(product, test))
  ipcMain.handle('growth:readTest', (e, product, test) => growth(e).readTest(product, test))
  // Only pages from this list, or the public address of a post that was sent from here.
  ipcMain.handle('growth:open', (e, product, page) => {
    const view = growth(e).view(product), sent = view.posts.find(p => p.id === page)?.url, network = networks.find(n => n === page)
    const url = sent ?? (network ? networkPages[network] : page === 'meta' ? 'https://adsmanager.facebook.com/adsmanager/manage/campaigns' + (view.ads?.meta ? '?act=' + view.ads.meta.account.id : '')
      : page === 'tiktok' ? 'https://ads.tiktok.com/i18n/manage/campaign' + (view.ads?.tiktok ? '?aadvid=' + view.ads.tiktok.account.id : '') : page === 'floniks' ? 'https://floniks.com/' : undefined)
    if (!url) throw new Error('Choose one of the listed options.')
    return openAccountPage(owner(e).profile, url, openProfileLink)
  })
  ipcMain.handle('tracker:view', (e, product) => tracker(e).view(product))
  ipcMain.handle('tracker:refine', (e, product, draft) => { requireStableLogin(e); return owner(e).refine(product, draft) })
  ipcMain.handle('tracker:edit', (e, product, task, draft) => tracker(e).edit(product, task, draft))
  ipcMain.handle('tracker:add', (e, product, draft, parent) => tracker(e).add(product, draft, parent))
  ipcMain.handle('tracker:adopt', (e, product, worktree) => tracker(e).adopt(product, worktree))
  ipcMain.handle('tracker:take', (e, product, source, key) => {
    const finding = dashboard(e).report(product, source).findings.find(row => row.key === key)
    if (!finding) throw new Error('Read the numbers first.')
    return tracker(e).take(product, finding)
  })
  ipcMain.handle('tracker:settings', (e, product, repo, auto) => { requireStableLogin(e); return tracker(e).settings(product, repo, auto) })
  ipcMain.handle('tracker:issue', (e, product, task) => { requireStableLogin(e); return tracker(e).issue(product, task) })
  ipcMain.handle('tracker:sync', (e, product) => { requireStableLogin(e); return tracker(e).sync(product) })
  ipcMain.handle('tracker:start', (e, product, task, agent) => tracker(e).start(product, task, agent))
  ipcMain.handle('tracker:update', (e, product, task, input) => tracker(e).update(product, task, input))
  ipcMain.handle('tracker:open', (e, product, task, what) => tracker(e).open(product, task, what))
  ipcMain.handle('loop:view', (e, product) => loop(e).view(product))
  ipcMain.handle('loop:mark', (e, product, marker) => loop(e).mark(product, marker))
  ipcMain.handle('loop:unmark', (e, product, marker) => loop(e).unmark(product, marker))
  ipcMain.handle('loop:compare', (e, product, source, goal, marker) => { requireStableLogin(e); return loop(e).compare(product, source, goal, marker) })
  ipcMain.handle('loop:propose', (e, product, source, goal, agent, idea) => { requireStableLogin(e); return loop(e).propose(product, source, goal, agent, idea) })
  ipcMain.handle('loop:update', (e, product, change, input) => loop(e).update(product, change, input))
  ipcMain.handle('dashboard:setup', (e, product) => { requireStableLogin(e); return dashboard(e).setup(product) })
  ipcMain.handle('dashboard:apply', (e, product, changes) => { requireStableLogin(e); return dashboard(e).apply(product, changes) })
  ipcMain.handle('dashboard:allowChanges', (e, product) => { requireStableLogin(e); return dashboard(e).allowChanges(product) })
  ipcMain.handle('dashboard:build', (e, product) => dashboard(e).build(product))
  ipcMain.handle('dashboard:open', (e, product, page, region) => dashboard(e).open(product, page, region))
  ipcMain.handle('release:view', (e, scope: ReleaseScope) => {
    const { release, target } = releaseTarget(e, scope)
    return release.view(target)
  })
  ipcMain.handle('cloud:view', (e, scope: ReleaseScope) => {
    const { target } = releaseTarget(e, scope)
    return owner(e).cloud!.view(target)
  })
  ipcMain.handle('cloud:command', (e, request: CloudRequest) => {
    const { target } = releaseTarget(e, request)
    if (request.op !== 'stop') requireStableLogin(e)
    return owner(e).cloud!.command(target, request)
  })
  function checkCloud(e: Electron.IpcMainInvokeEvent) {
    if (owner(e).cloud?.busy) throw new Error('Finish the current cloud setup step before changing release settings or running a separate action.')
  }
  ipcMain.handle('release:perform', (e, request: ReleaseRequest) => {
    checkCloud(e)
    requireStableLogin(e)
    const { release, target } = releaseTarget(e, request)
    return release.perform(target, request)
  })
  ipcMain.handle('release:configure', (e, value) => {
    checkCloud(e)
    const { release } = owner(e)
    if (!release) throw new Error('Open a session profile')
    release.configure(value)
  })
  ipcMain.handle('release:choose', async (e) => {
    checkCloud(e)
    const desktop = owner(e)
    if (!desktop.release) throw new Error('Open a session profile')
    const result = await dialog.showOpenDialog(desktop.window!, {
      properties: ['openFile', 'showHiddenFiles'], title: t('Choose a trusted Launchkit executable named launch')
    })
    checkCloud(e)
    if (!result.canceled) desktop.release.choose(result.filePaths[0])
  })
  ipcMain.handle('setup:get', e => toolInfo(scoped(e).runtime))
  ipcMain.handle('setup:agent', (e, agent, text) => scoped(e).service.startSession('profile', agent, text))
  ipcMain.handle('setup:save', async (e, value) => {
    const { bridge, workbench } = owner(e), { runtime } = scoped(e)
    // Saved only once the connection stands, so the switch never shows something that does not work.
    if (value?.bridge === true) await bridge?.start()
    const result = saveSetup(runtime, value)
    if (!result.prefs.bridge) bridge?.stop()
    workbench?.accountsChanged()
    return result
  })
  ipcMain.handle('setup:external', async (e, id: string) => {
    const { runtime, service } = scoped(e)
    const desktop = owner(e)
    const binding = runtime.env.PLANARIA_BROWSER_BINDING
    const pid = await openExternalTerminal(runtime, service.sessionDirectory(id))
    desktop.external = [...desktop.external ?? [], { pid, binding }]
    linksChanged()
  })
  ipcMain.handle('setup:skills', (e, source) => {
    const { catalog } = scoped(e)
    if (source === 'local') return catalog.local()
    return catalog.industry()
  })
  ipcMain.handle('setup:install', (e, id) => scoped(e).catalog.install(id))
  ipcMain.handle('desktop:current', (e) => owner(e).profile ?? null)
  ipcMain.handle('desktop:list', (e) => owner(e).profile ? [] : registry.list())
  ipcMain.handle('desktop:markers', e => profileMarkers(registry.list(), owner(e).profile?.id))
  ipcMain.handle('desktop:links', async e => {
    const current = owner(e).profile?.id
    const sources = await Promise.all([...desktops.values()].map(async d => {
      const products = d.service.listProducts()
      const lanes = await Promise.all(products.map(p => probeLane(d.service.browserLane(p.id))))
      d.external = d.external?.filter(row => alive(row.pid))
      return { lanes: products.filter((_, i) => lanes[i].state === 'ours').map(p => p.name), profileId: d.profile?.id, sessions: d.terminals.list(), page: d.browser?.state()?.origin,
        external: (d.external ?? []).map(({ pid, binding }) =>
          ({ pid, stale: binding !== d.terminals.runtime?.env.PLANARIA_BROWSER_BINDING })) }
    }))
    const profiles = registry.list()
    return profileLinks(profileMarkers(profiles, current), profiles, sources)
  })
  ipcMain.handle('desktop:follow', (e, enabled?: unknown) => {
    owner(e)
    return enabled === undefined ? chromeFollow.enabled : chromeFollow.set(enabled)
  })
  ipcMain.handle('desktop:chrome', e => {
    const { profile } = owner(e)
    if (!profile?.directory) throw new Error('Choose a Chrome profile first')
    return showChrome(profile)
  })
  ipcMain.handle('desktop:switch', (e, slot: number, collapsed?: boolean, session?: unknown) => {
    const source = owner(e)
    const host = source.window
    if (!host || host.isDestroyed() || (inline?.contents ?? host.webContents) !== e.sender ||
        !Number.isSafeInteger(slot) || slot < 0) throw new Error('Unknown profile')
    const next = registry.list()[slot]
    if (!next) throw new Error('Unknown profile')
    if (source.profile?.id === next.id) return true
    if (!canLeaveProfile(source)) return false
    // Detach the caller before binding the next isolated renderer. Keep its terminals running.
    inline?.close()
    // Only a running session of the chosen profile can be shown first.
    const wanted = desktops.get(next.id)?.terminals.list().find(s => s.id === session && !s.endedAt)
    showDesktop(next, host, collapsed === true, false, wanted?.id)
    followChrome(next, host)
    return true
  })
  ipcMain.handle('desktop:show', (e, id?: string, browserSetup?: boolean) => {
    const source = owner(e)
    if (!source.window || source.window.isDestroyed() || (inline?.contents ?? source.window.webContents) !== e.sender)
      throw new Error('Choose profiles in the main window')
    if (!canLeaveProfile(source)) return false
    if (!id) {
      if (inline) inline.close()
      else showDesktop()
      return true
    }
    if (source.profile) throw new Error('Choose profiles in the main window')
    const profile = registry.list().find((p) => p.id === id)
    if (!profile) throw new Error('Unknown profile')
    showDesktop(profile, source.window, false, browserSetup === true)
    followChrome(profile, source.window)
    return true
  })
  // Only the profile selector can enumerate Chrome accounts. A scoped renderer
  // can return to that selector to edit its own link, never somebody else's.
  function ensureIdle(desk?: Desktop) {
    if (desk && (!canLeaveProfile(desk) || desk.release?.running || desk.terminals.list().some(s => !s.endedAt)))
      throw new Error('Finish this profile’s tasks and close its terminals before changing Chrome.')
  }
  ipcMain.handle('profiles:manage', e => {
    const desk = owner(e)
    const host = desk.window
    if (!desk.profile || !host || host.isDestroyed() || !inline || inline.contents !== e.sender ||
        e.senderFrame !== e.sender.mainFrame) throw new Error('Open a session profile')
    ensureIdle(desk)
    inline.close()
    host.webContents.send('profiles:edit', desk.profile)
  })
  ipcMain.handle('profiles:link', async (e, id: string, directory: string, email: string) => {
    const source = owner(e)
    const main = () => {
      if (owner(e) !== source || e.senderFrame !== e.sender.mainFrame || source.profile || inline ||
          !source.window || source.window.isDestroyed() || !canLeaveProfile(source)) throw new Error('Choose profiles in the main window')
    }
    main()
    const before = registry.list().find(p => p.id === id)
    if (!before || typeof email !== 'string' || typeof directory !== 'string') throw new Error('Unknown profile')
    ensureIdle(desktops.get(id))
    const chosen = (await listChromeProfiles()).find(c => c.directory === directory)
    if (!chosen || (chosen.email ?? '').toLowerCase() !== email.toLowerCase())
      throw new Error('Chrome profile unavailable or changed. Refresh the list.')
    await verifyChromeProfile(directory, undefined, email)
    main()
    const cached = desktops.get(id)
    ensureIdle(cached)
    const latest = registry.list().find(p => p.id === id)
    if (latest?.directory !== before.directory || latest?.email !== before.email)
      throw new Error('Chrome profile unavailable or changed. Refresh the list.')
    const next = registry.linkChrome(id, chosen)
    if (cached?.terminals.runtime) {
      try { updateBrowserRouting(cached.terminals.runtime, next) }
      catch {
        // Never leave a cached launcher pointing to a previous account.
        desktops.delete(id)
        throw new Error('Could not refresh the profile terminal. Reopen the profile.')
      }
    }
    return registry.list()
  })
  function claudeBrowser(e: Electron.IpcMainInvokeEvent) {
    const desk = owner(e)
    if (e.senderFrame !== e.sender.mainFrame || !desk.claudeBrowser || inline?.contents !== e.sender)
      throw new Error('Open a session profile')
    return desk.claudeBrowser
  }
  ipcMain.handle('claudeBrowser:inspect', e => claudeBrowser(e).inspect())
  ipcMain.handle('claudeBrowser:launch', async (e, review, replace, session) => {
    const browser = claudeBrowser(e)
    if (!canLeaveProfile(owner(e))) throw new Error('Finish the current sign-in or setup first.')
    return browser.launch(review, replace, typeof session === 'string' ? { id: session, recorded: await owner(e).conversations.recorded(session) } : undefined)
  })
  ipcMain.handle('desktop:create', async (e, name: string, directory?: string, expectedEmail?: string) => {
    const source = owner(e)
    if (source.profile) throw new Error('Create profiles in the main window')
    const chrome = directory ? (await listChromeProfiles()).find((c) => c.directory === directory) : undefined
    if (directory && (!chrome || (expectedEmail !== undefined &&
      expectedEmail.toLowerCase() !== (chrome.email ?? '').toLowerCase()))) {
      throw new Error('Chrome profile unavailable or changed. Refresh the list.')
    }
    if (owner(e) !== source || inline || !source.window || source.window.isDestroyed()) throw new Error('Choose profiles in the main window')
    showDesktop(registry.create(chrome?.name ?? name, chrome), source.window)
    return registry.list()
  })
  ipcMain.handle('directions:list', e => directions(e).list())
  ipcMain.handle('directions:save', (e, draft, ref) => directions(e).save(draft, ref))
  ipcMain.handle('directions:candidate', (e, ref, input) => directions(e).addCandidate(ref, input))
  ipcMain.handle('directions:removeCandidate', (e, ref, id) => directions(e).removeCandidate(ref, id))
  ipcMain.handle('directions:sample', (e, ref, candidate) => directions(e).addSample(ref, candidate))
  ipcMain.handle('directions:removeDataset', (e, ref, id) => directions(e).removeDataset(ref, id))
  ipcMain.handle('directions:report', (e, ref) => directions(e).report(ref))
  ipcMain.handle('directions:choose', (e, ref, candidate) => directions(e).choose(ref, candidate))
  ipcMain.handle('directions:servers', e => directions(e).servers())
  ipcMain.handle('directions:research', (e, ref, candidate, server, agent, cap, options) => directions(e).research(ref, candidate, server, agent, cap, options))
  ipcMain.handle('directions:spend', (e, ref, candidate) => directions(e).spend(ref, candidate))
  // Add a known server to this profile's MCP servers (the same list Profile setup edits).
  ipcMain.handle('directions:addPreset', (e, id: unknown) => {
    const runtime = scoped(e).runtime
    const preset = typeof id === 'string' && Object.hasOwn(serverPresets, id) ? serverPresets[id as keyof typeof serverPresets] : undefined
    if (!preset) throw new Error('Choose an MCP server set up in this profile.')
    const prefs = runtime.prefs
    if (!prefs.servers.some(s => s.name === preset.name)) saveSetup(runtime, { ...prefs, servers: [...prefs.servers, { ...preset }] })
    return directions(e).servers()
  })
  // Sign-in to a research server: status, sign in (in the browser) and sign out. Tokens never come back to the window.
  function researchServer(e: Electron.IpcMainInvokeEvent, name: unknown) {
    const server = scoped(e).runtime.prefs.servers.find(s => s.name === name)
    if (!server || !directions(e).servers().some(s => s.name === name)) throw new Error('Choose an MCP server set up in this profile.')
    const signIns = owner(e).signIns
    if (!signIns) throw new Error('Open Planaria again to use directions.')
    return { server, signIns }
  }
  ipcMain.handle('directions:signInStatus', (e, name) => { const { server, signIns } = researchServer(e, name); return signIns.status(server) })
  ipcMain.handle('directions:signIn', (e, name) => { const { server, signIns } = researchServer(e, name); return signIns.signIn(server) })
  ipcMain.handle('directions:reopenSignIn', (e, name) => { const { server, signIns } = researchServer(e, name); return signIns.reopen(server) })
  ipcMain.handle('directions:cancelSignIn', (e, name) => { const { server, signIns } = researchServer(e, name); return signIns.cancel(server) })
  ipcMain.handle('directions:signOut', async (e, name) => { const { server, signIns } = researchServer(e, name); await signIns.signOut(server); return signIns.status(server) })
  ipcMain.handle('directions:hasKey', (e, server: unknown) => {
    const store = owner(e).secrets
    return typeof server === 'string' && !!store && directions(e).servers().some(s => s.name === server) && store.has(server)
  })
  ipcMain.handle('directions:setKey', (e, server: unknown, key: unknown) => {
    const store = owner(e).secrets
    if (typeof server !== 'string' || !store || !directions(e).servers().some(s => s.name === server)) throw new Error('Choose an MCP server set up in this profile.')
    if (key === null) store.remove(server)
    else store.set(server, key)
    return store.has(server)
  })
  ipcMain.handle('directions:loadResearch', (e, ref, candidate) => directions(e).loadResearch(ref, candidate))
  // The file path comes only from the native dialog, never from the renderer.
  ipcMain.handle('directions:import', async (e, ref, candidate) => {
    const desktop = owner(e)
    const book = directions(e)
    if (!desktop.window || desktop.window.isDestroyed()) return
    const result = await dialog.showOpenDialog(desktop.window, {
      properties: ['openFile'], title: translate(language(), directionsMessages, 'Choose an AppMagic export (CSV or TSV)'),
      filters: [{ name: 'CSV / TSV', extensions: ['csv', 'tsv', 'txt'] }]
    })
    if (result.canceled || !result.filePaths[0]) return
    return book.importFile(ref, candidate, result.filePaths[0])
  })
  ipcMain.handle('publish:view', (e, scope, channel) => { const { guide, target } = publishing(e, scope); return guide.view(target, channel) })
  ipcMain.handle('publish:online', async e => {
    const { publish, service } = owner(e)
    if (!publish) return []
    return (await Promise.all(service.listProducts().map(p => publish.online({ product: p.id, name: p.name, addedAt: p.addedAt, cwd: p.repoPath, starter: false }).catch(() => undefined)))).filter(row => !!row)
  })
  ipcMain.handle('publish:choose', (e, scope, channel, value) => { const { guide, target } = publishing(e, scope); return guide.choose(target, channel, value) })
  ipcMain.handle('publish:start', (e, scope, channel, done) => { const { guide, target } = publishing(e, scope); return guide.start(target, channel, done) })
  ipcMain.handle('publish:count', (e, scope, channel, site) => { requireStableLogin(e); const { guide, target } = publishing(e, scope); return guide.count(target, channel, site) })
  ipcMain.handle('publish:merge', (e, scope) => {
    const { guide, target, desktop } = publishing(e, scope)
    const product = desktop.service.listProducts().find(p => p.id === target.product), workspace = desktop.service.listWorkspaces(target.product).find(w => w.id === target.workspace)
    if (!product || !workspace) throw new Error('Unknown worktree for this product')
    return guide.merge(target, { repo: product.repoPath, branch: workspace.branch, baseRef: workspace.baseRef })
  })
  ipcMain.handle('publish:stop', (e, scope) => { const { guide, target } = publishing(e, scope); guide.stop(target) })
  ipcMain.handle('publish:signIn', (e, scope, elsewhere) => { const { guide, target } = publishing(e, scope); return guide.signIn(target, elsewhere === true) })
  ipcMain.handle('publish:rollback', (e, scope, channel, id) => { const { guide, target } = publishing(e, scope); return guide.rollback(target, channel, id) })
  // The PostHog personal key goes into the keychain and never comes back to the window.
  ipcMain.handle('publish:posthogKey', (e, value) => {
    const store = owner(e).secrets
    if (!store) throw new Error('Open Planaria again to save the key.')
    if (value === null) store.remove(posthogKeyName)
    else if (typeof value === 'string' && /^ph[xc]_[A-Za-z0-9]{20,80}$/.test(value.trim())) store.set(posthogKeyName, value.trim())
    else throw new Error('Paste a PostHog personal API key. It starts with phx_.')
    return store.has(posthogKeyName)
  })
  // The owner picks the key file in the system's own dialog, so its contents never pass through the window.
  ipcMain.handle('publish:playKey', async (e, remove) => {
    const store = owner(e).secrets
    if (!store) throw new Error('Open Planaria again to save the key.')
    if (remove === true) { store.remove(playKeyName); return false }
    const options: Electron.OpenDialogOptions = { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] }
    const window = owner(e).window
    const { canceled, filePaths: [file] } = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options))
    if (canceled || !file) return false
    const stat = statSync(file)
    store.set(playKeyName, packKey(serviceKey(stat.isFile() && stat.size < 65_536 ? readFileSync(file, 'utf8') : '')))
    return true
  })
  ipcMain.handle('publish:link', (e, scope, id) => publishing(e, scope).guide.openLink(id))
  ipcMain.handle('publish:open', async (e, scope, channel) => {
    const { guide, target, desktop } = publishing(e, scope)
    const url = await guide.address(target, channel)
    await openInApp(desktop, url)
  })
  ipcMain.handle('publish:reveal', (e, scope, what) => {
    const { guide, target } = publishing(e, scope)
    shell.showItemInFolder(what === 'log' ? guide.logFile(target) : guide.storeFolder(target))
  })
  ipcMain.handle('publish:repair', (e, scope, channel, agent) => {
    const { guide, target, desktop } = publishing(e, scope)
    if (!isBrowserAgent(agent)) throw new Error('Choose an available agent.')
    const prompt = guide.repair(target, channel)
    return target.workspace ? desktop.service.startSession(target.workspace, agent, prompt).id
      : desktop.service.startTask(target.product, 'release-fix', agent, prompt).then(result => result.session.id)
  })
  // A purchase starts here and nowhere else: from the main frame of a Planaria window, naming a quote the owner saw.
  function domains(e: Electron.IpcMainInvokeEvent, scope: ReleaseScope): { desk: DomainDesk; target: PublishTarget } {
    const { desktop, target } = publishing(e, scope)
    if (!desktop.domains || !e.senderFrame || e.senderFrame.parent) throw new Error('Open Planaria again to use your own domain.')
    return { desk: desktop.domains, target }
  }
  ipcMain.handle('domains:view', (e, scope) => { const { desk, target } = domains(e, scope); return desk.view(target) })
  ipcMain.handle('domains:plan', (e, scope, value) => { const { desk, target } = domains(e, scope); return desk.plan(target, value) })
  ipcMain.handle('domains:key', (e, scope, value) => { const { desk, target } = domains(e, scope); return desk.saveKey(target, value) })
  ipcMain.handle('domains:search', (e, scope, text) => { const { desk, target } = domains(e, scope); return desk.search(target, text) })
  ipcMain.handle('domains:choose', (e, scope, domain) => { const { desk, target } = domains(e, scope); return desk.choose(target, domain) })
  ipcMain.handle('domains:buy', (e, scope, order) => { const { desk, target } = domains(e, scope); return desk.buy(target, order) })
  ipcMain.handle('domains:check', (e, scope) => { const { desk, target } = domains(e, scope); return desk.check(target) })
  ipcMain.handle('domains:use', (e, scope, domain) => { const { desk, target } = domains(e, scope); return desk.use(target, domain) })
  ipcMain.handle('domains:stop', (e, scope) => { const { desk, target } = domains(e, scope); desk.stop(target) })
  ipcMain.handle('domains:link', (e, scope, id) => { const { desk, target } = domains(e, scope); return desk.openLink(target, id) })
  ipcMain.handle('journey:list', e => journey(e).list())
  ipcMain.handle('journey:view', (e, key) => journey(e).view(key))
  ipcMain.handle('journey:choose', (e, key, plan) => journey(e).choose(key, plan))
  ipcMain.handle('journey:confirm', (e, key, step, done) => journey(e).confirm(key, step, done))
  ipcMain.handle('ideas:list', e => owner(e).ideas.list())
  ipcMain.handle('ideas:save', (e, draft, ref) => owner(e).ideas.save(draft, ref))
  ipcMain.handle('ideas:search', (e, source, query) => {
    owner(e)
    return searchSignals(source, query)
  })
  ipcMain.handle('ideas:research', (e, ref, agent, evidence) => owner(e).ideas.research(ref, agent, evidence))
  ipcMain.handle('ideas:read', (e, ref) => owner(e).ideas.readStudy(ref))
  ipcMain.handle('ideas:create', (e, ref, input) => owner(e).ideas.create(ref, input))
  ipcMain.handle('ideas:export', async (e, ref, include) => {
    const { window, ideas } = owner(e)
    if (!window || window.isDestroyed()) return false
    const report = ideas.report(ref, include)
    const result = await dialog.showSaveDialog(window, {
      title: t('Export research report'), defaultPath: 'product-research.md', filters: [{ name: 'Markdown', extensions: ['md'] }]
    })
    if (result.canceled || !result.filePath || window.isDestroyed()) return false
    if (ideas.report(ref, include) !== report) throw new Error('Report changed. Review it before exporting.')
    if (!result.filePath.toLowerCase().endsWith('.md')) throw new Error('Choose a Markdown file ending in .md.')
    try { writeFileSync(result.filePath, report, { flag: 'wx', mode: 0o600 }) }
    catch { throw new Error('Choose a new file in a writable folder. Existing files are preserved.') }
    return true
  })
  ipcMain.handle('products:root', e => owner(e).service.productRoot())
  ipcMain.handle('products:bootstrap', (e, input: BootstrapInput) => bootstrap(owner(e), input))
  ipcMain.handle('products:build', (e, id, agent) => owner(e).service.startBuild(id, agent))
  ipcMain.handle('products:run', (e, id, action) => owner(e).service.runStarter(id, action))
  ipcMain.handle('products:reveal', (e, id) => {
    const workspace = owner(e).service.starterWorkspace(id)
    shell.showItemInFolder(join(workspace.path, 'launch.yaml'))
  })
  ipcMain.handle('products:list', (e) => owner(e).service.listProducts())
  ipcMain.handle('products:look', (e, id, look) => owner(e).service.setLook(id, look))
  ipcMain.handle('products:fold', (e, id, open) => owner(e).service.foldProduct(id, open))
  // Each part is read by itself. What cannot be read is left out, and the list says so.
  ipcMain.handle('products:status', async (e, id: string): Promise<ProductStatus> => {
    const desktop = owner(e), { service, terminals, publish, resources, tracker } = desktop
    const product = service.listProducts().find(p => p.id === id)
    if (!product) throw new Error('Unknown product in this profile')
    const read = async <T>(work: () => T | Promise<T>) => { try { return await work() } catch { return undefined } }
    const copies = service.listWorkspaces(id), own = new Set(copies.map(w => w.id))
    const target = { product: id, name: product.name, addedAt: product.addedAt, cwd: product.repoPath, starter: false }
    const [direction, tasks, version, bound, growing, numbers] = await Promise.all([
      read(() => {
        const steps = desktop.journey!.view('product:' + id).stages.filter(s => s.id === 'direction' || s.id === 'report').flatMap(s => s.steps).filter(s => !s.optional && s.state !== 'skipped')
        return { done: steps.filter(s => s.state === 'done').length, total: steps.length }
      }),
      read(async () => { const rows = (await tracker!.view(id)).tasks.filter(task => !task.outcome && task.stage !== 'online'); return { open: rows.length, waiting: rows.filter(task => task.stage === 'waiting' || task.stage === 'review').length } }),
      read(async () => { const live = await publish!.online(target); return { live: !!live, ...(live?.ahead === undefined ? {} : { ahead: live.ahead }) } }),
      read(() => { const view = resources!.view(id); return { bound: view.bindings.length, stale: view.stale.length } }),
      read(() => desktop.growth!.status(id)),
      read(() => { const seenVisit = publish!.measured(target), state = seenVisit?.state
        // Counting visits and reading them here are two connections: green needs both.
        const board = desktop.profile ? dashboard(e).view(id) : undefined, seen = !!board?.binding && (!!board.proven || !!resources!.reportView(id).binding || !!desktop.infrastructure?.sees('ga4', board.binding.propertyId)), readable = !!board && (seen || board.key && !!board.settings.place)
        // A property that is linked can be read. Only without one is there something left to connect.
        return state === 'arrived' || state === 'confirmed' ? readable || state === 'arrived' && seenVisit?.provider !== 'posthog' && board?.binding ? 'on' as const : board?.binding ? 'ready' as const : 'counting' as const : state === 'sent' ? 'waiting' as const : 'off' as const })
    ])
    return { product: id, work: { copies: copies.length, running: terminals.list().filter(s => own.has(s.workspaceId) && !s.endedAt && s.agent !== 'shell' && !s.program).length },
      ...(direction ? { direction } : {}), ...(tasks ? { tasks } : {}), ...(version ? { version } : {}), ...(bound ? { resources: bound } : {}), ...(growing ? { growth: growing } : {}), ...(numbers ? { numbers } : {}) }
  })
  ipcMain.handle('products:add', async (e) => {
    const desktop = owner(e)
    const pick = await dialog.showOpenDialog(desktop.window!, { properties: ['openDirectory'], title: t('Choose a product repository') })
    if (pick.canceled || !pick.filePaths[0]) return null
    const product = await desktop.service.addProduct(pick.filePaths[0])
    // Only what its own launch.yaml and its GitHub address do not contradict. The page shows and changes the rest.
    await desktop.infrastructure?.adopt(product.id).catch(() => {})
    return product
  })
  ipcMain.handle('products:remove', async (e, id: string) => {
    const { service, window } = owner(e)
    const product = service.listProducts().find(p => p.id === id)
    if (!product) throw new Error('Unknown product in this profile')
    service.checkIdle(id)
    if (!await ask(window!, { cancel: t('Keep it'), accept: t('Remove from the list'), title: nativeText(language())('Remove {product} from Planaria?', { product: product.name }),
      detail: t('Its folder, code and versions stay on this computer, and a website that is online stays online. You can add the folder again later.') + '\n\n' + product.repoPath
    }, { ...appearance, language: language() })) return false
    // The question can stay open for a while. Work may have started since.
    service.checkIdle(id)
    service.removeProduct(id)
    return true
  })
  const flowProduct = (desktop: Desktop, id: unknown) => {
    const product = desktop.service.listProducts().find(row => row.id === id)
    if (!product) throw new Error('Unknown product.')
    return product
  }
  ipcMain.handle('workflow:read', (e, id) => readWorkflow(flowProduct(owner(e), id).repoPath))
  ipcMain.handle('workflow:duet', (e, id) => {
    const desktop = owner(e)
    flowProduct(desktop, id)
    return openInApp(desktop, duetPage, 'duet')
  })
  ipcMain.handle('workflow:review', (e, id, work) => owner(e).service.reviewWorkspace(id, work))
  ipcMain.handle('workflow:start', async (e, id, work, tool, input, task) => {
    requireStableLogin(e)
    const desktop = owner(e), product = flowProduct(desktop, id)
    if (tool !== 'claude' && tool !== 'shell') throw new Error('Choose an available agent.')
    const existing = desktop.service.listWorkspaces(id).find(row => row.id === work)
    if (work !== null && !existing) throw new Error('Workspace is not available in this profile')
    const prompt = tool === 'claude' ? implementationPrompt(input, languageNames[language()]) : undefined
    if (prompt && !await desktop.confirmWork(product.name, existing?.branch ?? t('New worktree'), prompt)) return
    if (owner(e) !== desktop || flowProduct(desktop, id).repoPath !== product.repoPath) throw new Error('Unknown product.')
    const board = task === undefined ? undefined : tracker(e)
    board?.workflowTarget(id, task, work)
    const workspace = existing ?? await desktop.service.createWorkspace(id, 'iteration', 'checkout')
    if (owner(e) !== desktop) throw new Error('Unknown product.')
    if (!existing) board?.bindWorkflow(id, task, workspace)
    if (tool === 'claude' && desktop.terminals.list().some(s => s.workspaceId === workspace.id && !s.endedAt && s.agent !== 'shell'))
      throw new Error('An assistant already works on this task.')
    return { workspace, session: desktop.service.startSession(workspace.id, tool, prompt) }
  })
  ipcMain.handle('workspaces:list', (e, productId: string) => owner(e).service.listWorkspaces(productId))
  ipcMain.handle('agents:detect', (e) => owner(e).service.detectAgents())
  ipcMain.handle('agents:signIn', (e, agent) => {
    const desktop = owner(e)
    if (e.senderFrame !== e.sender.mainFrame || !desktop.profile) throw new Error('Open a session profile to configure tools')
    if (agent === 'claude' && (desktop.claudeBrowser?.busy || desktop.terminals.list().some(s => s.chromeCheck && !s.endedAt)))
      throw new Error('Close the running Claude in Chrome session before changing accounts.')
    const { runtime } = desktop.terminals
    if (runtime && desktop.secrets && !hiddenCheck && !accountTest && !openProfileKeychain(runtime, desktop.secrets))
      throw new Error('This profile’s keychain could not be opened, so a sign-in could not be saved. Create a new profile. Do not reset your Mac keychain.')
    // The owner is still in Chrome when the sign-in completes. Come back, or it looks as if nothing happened.
    return signInAssistant(desktop.terminals, agent, () => {
      const win = desktop.window
      if (hiddenCheck || !win || win.isDestroyed()) return
      if (win.isMinimized()) win.restore()
      win.show()
      app.focus({ steal: true })
    })
  })
  ipcMain.handle('agents:page', (e, agent) => openInApp(owner(e), agentPage(agent)))
  ipcMain.handle('tasks:start', (e, productId: string, name: string, agent, prompt: string) =>
    owner(e).service.startTask(productId, name, agent, prompt))
  ipcMain.handle('profiles:list', async (e, choose?: boolean) => {
    if (owner(e).profile) throw new Error('Choose Chrome profiles in the main window')
    if (choose) {
      const root = defaultChromeDataDirs()[0]
      const pick = await dialog.showOpenDialog({ properties: ['openDirectory'], defaultPath: root, title: t('Choose the Google Chrome data folder') })
      if (pick.canceled) return null
      if (pick.filePaths[0] !== root) throw new Error('Choose the default Chrome data folder shown in the picker.')
    }
    return listChromeProfiles()
  })
  ipcMain.handle('preview:get', (e, id) => owner(e).previews?.state(id) ?? null)
  ipcMain.handle('preview:place', (e, id, place) => owner(e).previews?.place(id, place))
  ipcMain.handle('preview:action', (e, id, action) => owner(e).previews?.action(id, action))
  ipcMain.handle('embedded:get', e => owner(e).browser?.state() ?? null)
  ipcMain.handle('embedded:action', (e, key, action) => owner(e).browser?.action(key, action))
  ipcMain.handle('profiles:openLink', (e, url: string) => openPage(owner(e), url))
  ipcMain.handle('profiles:open', async (e, directory?: string, email?: string) => {
    const { profile } = owner(e)
    if (profile) {
      if (!profile.directory || (directory !== undefined && profile.directory !== directory)) {
        throw new Error('Choose this window’s Chrome profile')
      }
      return openChromeProfile(profile.directory, undefined, undefined, profile.email ?? '')
    }
    if (!directory) throw new Error('Choose a Chrome profile first')
    await openChromeProfile(directory, undefined, undefined, email ?? '')
  })
  ipcMain.handle('profiles:store', (e, provider) => openExtensionPage(owner(e).profile, provider))
  ipcMain.handle('profiles:extension', async () => {
    const path = app.isPackaged ? join(process.resourcesPath, 'extension') : join(app.getAppPath(), 'out', 'extension')
    const error = await shell.openPath(path)
    if (error) throw new Error('Could not open the extension folder. Rebuild Planaria and try again.')
  })
  ipcMain.handle('tab:request', (e, product: string, url: string, live: boolean) => owner(e).service.requestTab(product, url, live))
  ipcMain.handle('tab:ready', (e, code: string) => owner(e).service.tabReady(code))
  ipcMain.handle('tab:cancel', (e, code: string) => owner(e).service.cancelTab(code))
  ipcMain.handle('tab:start', (e, product: string, code: string, name: string, agent, task: string) =>
    owner(e).service.startTabTask(product, code, name, agent, task))
  ipcMain.handle('lanes:get', (e, productId: string) => owner(e).service.browserLane(productId))
  ipcMain.handle('lanes:setAccount', (e, productId: string, account: string) => owner(e).service.setExpectedAccount(productId, account))
  ipcMain.handle('lanes:open', (e, productId: string) => owner(e).service.openBrowserLane(productId))
  ipcMain.handle('tasks:startBrowser', (e, productId: string, name: string, agent, url: string, task: string) =>
    owner(e).service.startBrowserTask(productId, name, agent, url, task))
  ipcMain.handle('sessions:start', (e, workspaceId: string, agent, cols?: number, rows?: number) =>
    owner(e).service.startSession(workspaceId, agent, undefined, cols, rows))
  ipcMain.handle('terminal:open', (e, request) => owner(e).service.openTerminal(request))
  // One-way events can already be queued when a profile is detached. Never
  // forward those events to the new renderer's desktop or raise a modal error.
  ipcMain.on('terminal:write', (e, id: string, data: string) => owners.get(e.sender)?.terminals.write(id, data))
  ipcMain.on('terminal:resize', (e, id: string, cols: number, rows: number) => owners.get(e.sender)?.terminals.resize(id, cols, rows))
  ipcMain.handle('sessions:list', (e) => owner(e).terminals.list())
  ipcMain.handle('sessions:stop', (e, id: string) => owner(e).terminals.kill(id))
  ipcMain.handle('sessions:resume', async (e, id: string) => { const { service, conversations } = owner(e); return service.resumeSession(id, await conversations.recorded(id)) })
  ipcMain.handle('chat:read', (e, id, version) => owner(e).conversations.read(id, version))
  ipcMain.handle('chat:send', (e, id, text) => owner(e).conversations.send(id, text))
  ipcMain.handle('chat:stop', (e, id) => owner(e).conversations.stop(id))
  ipcMain.handle('chat:handOver', async (e, id, agent) => {
    const { conversations, service, terminals, tracker } = owner(e)
    const session = terminals.list().find(row => row.id === id)
    if (!session || !isBrowserAgent(session.agent) || !isBrowserAgent(agent) || session.workspaceId === 'profile') throw new Error('This session has no conversation view.')
    const view = await conversations.read(id)
    if (view?.found !== 'yes') throw new Error('Send the first message in the terminal. The conversation then appears here.')
    // Two assistants that change the same files at once undo each other's work.
    if (view.turn !== 'idle') throw new Error('Wait until the assistant has finished its turn. Two at once would change the same files.')
    const product = service.listProducts().find(row => service.listWorkspaces(row.id).some(w => w.id === session.workspaceId))
    const task = product && (await tracker?.view(product.id))?.tasks.find(row => row.worktree?.id === session.workspaceId)
    return service.startSession(session.workspaceId, agent, handOverPrompt({ from: session.agent, items: view.items, language: languageNames[language()],
      ...(task ? { task: { title: task.title, detail: task.detail, ...(task.issue ? { issue: task.issue.repo + '#' + task.issue.number } : {}) } } : {}) }))
  })
  ipcMain.handle('sessions:dismiss', (e, id: string) => owner(e).terminals.dismiss(id))
  ipcMain.handle('terminal:snapshot', (e, id: string) => owner(e).terminals.snapshot(id))
  // Approved posts go out at their time while their profile is open.
  setInterval(() => { for (const desktop of desktops.values()) void desktop.growth?.tick().catch(() => {}) }, 20_000)
  // The computer is shutting down: do not hold it up with a question.
  powerMonitor.on('shutdown', () => { leaving = true })
  showDesktop()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) showDesktop() })
})

app.on('before-quit', event => {
  if (!leaving && process.platform === 'darwin' && !mayLeave(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find(w => w.isVisible()), () => app.quit())) { event.preventDefault(); return }
  leaving = true
  for (const desktop of desktops.values()) {
    // A sign-in that waits for the owner is a program of its own. Without this it would outlive Planaria.
    desktop.claudeBrowser?.detach()
    desktop.publish?.close()
    desktop.cloud?.close()
    desktop.infrastructure?.close()
    desktop.enrollment?.close()
    desktop.workbench?.close()
    desktop.guided?.close()
    desktop.bridge?.stop()
    desktop.terminals.killAll()
    void desktop.guards?.stopAll()
  }
})
app.on('window-all-closed', () => {
  if (!mac || accountTest) app.quit()
})

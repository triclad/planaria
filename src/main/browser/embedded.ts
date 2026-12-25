import { WebContentsView, session, type BrowserWindow, type WebContents } from 'electron'
import { pageRules, type EmbeddedAction, type EmbeddedState, type PagePurpose } from '../domain/embedded-page'

/** An unprivileged child of this profile's own window. The remote page has no Planaria preload or IPC. */
export class EmbeddedBrowser {
  private generation = 0
  private current?: { view: WebContentsView; state: EmbeddedState; visible(): boolean; reveal(): void; hide(): void; resize(compact: boolean): void; dispose(): void }
  constructor(private win: BrowserWindow, private owner: WebContents, private partition: string) {}
  state() { return this.current?.state ?? null }
  visible() { return !!this.current?.visible() }
  private notify() {
    if (!this.owner.isDestroyed()) this.owner.send('embedded:changed', this.state())
  }
  close() {
    const current = this.current
    if (!current) return
    this.current = undefined
    current.dispose()
    this.notify()
    if (!this.owner.isDestroyed()) this.owner.focus()
  }
  endLogin() {
    if (this.current?.state.purpose === 'login') this.close()
  }
  action(key: unknown, action: EmbeddedAction) {
    const current = this.current
    if (!current || key !== current.state.key) return
    const page = current.view.webContents
    if (action === 'close') this.close()
    else if (action === 'show') current.reveal()
    else if (action === 'hide') current.hide()
    else if (action === 'compact' || action === 'maximize') current.resize(action === 'compact')
    else if (action === 'reload') page.reload()
    else if (action === 'back' && page.navigationHistory.canGoBack()) page.navigationHistory.goBack()
    else if (action === 'forward' && page.navigationHistory.canGoForward()) page.navigationHistory.goForward()
  }
  async open(site: string, purpose: PagePurpose = 'site', deviceCode?: string) {
    if (this.win.isDestroyed() || this.owner.isDestroyed()) throw new Error('Window is not attached to a profile')
    const rules = pageRules(site, purpose)
    this.close()
    // In-memory partition, private to this profile and independent of its privileged renderer.
    const group = purpose === 'site' ? 'sites' : 'provider-' + new URL(rules.origin).hostname
    const ses = session.fromPartition(this.partition + '-' + group, { cache: false })
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setDevicePermissionHandler(() => false)
    const view = new WebContentsView({ webPreferences: {
      session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
      nodeIntegrationInSubFrames: false, devTools: false, disableDialogs: true, webSecurity: true,
      allowRunningInsecureContent: false, safeDialogs: true, navigateOnDragDrop: false
    } })
    const page = view.webContents
    const state: EmbeddedState = { key: ++this.generation, origin: rules.origin, purpose, back: false,
      forward: false, loading: true, ...(deviceCode && /^[A-Z0-9-]{4,20}$/.test(deviceCode) ? { code: deviceCode } : {}) }
    const active = () => this.current?.view === view && !page.isDestroyed() && !this.win.isDestroyed()
    let shown = false
    let compact = false
    const fit = () => {
      if (!active() || this.owner.isDestroyed()) return
      const [width, height] = this.win.getContentSize()
      // Keep the trusted address and return controls above the web page even at non-default zoom.
      const x = compact ? Math.ceil(width * .06) : 0
      const y = compact ? Math.ceil(height * .06) : 0
      const top = y + Math.ceil(78 * this.owner.getZoomFactor())
      view.setBounds({ x, y: top, width: Math.max(0, width - 2 * x), height: Math.max(0, height - top - y) })
    }
    const reveal = () => {
      if (!active()) return
      fit()
      if (!shown) { this.win.contentView.addChildView(view); shown = true }
      page.focus()
    }
    const update = () => {
      if (!active()) return
      state.loading = page.isLoadingMainFrame()
      const url = URL.parse(page.getURL())
      if (url && !rules.check(url.href)) state.origin = url.origin
      state.back = page.navigationHistory.canGoBack()
      state.forward = page.navigationHistory.canGoForward()
      this.notify()
    }
    const problem = (trouble: EmbeddedState['trouble']) => {
      if (active()) { state.trouble = trouble; this.notify() }
    }
    const download = (event: Electron.Event, item: Electron.DownloadItem) => {
      if (purpose !== 'help' || item.getURLChain().some(url => rules.check(url))) { event.preventDefault(); problem('download') }
    }
    const dispose = () => {
      this.win.removeListener('resize', fit)
      this.owner.removeListener('zoom-changed', fit)
      ses.removeListener('will-download', download)
      ses.webRequest.onBeforeRequest(null)
      if (shown && !this.win.isDestroyed()) this.win.contentView.removeChildView(view)
      if (!page.isDestroyed()) page.close({ waitForBeforeUnload: false })
    }
    const hide = () => {
      if (active() && shown) { this.win.contentView.removeChildView(view); shown = false }
    }
    this.current = { view, state, visible: () => shown, reveal, hide, resize: value => { compact = value; fit() }, dispose }
    this.win.on('resize', fit)
    this.owner.on('zoom-changed', fit)
    ses.on('will-download', download)
    // Block disallowed redirects before a network request is sent, including sub-frame Google OAuth.
    ses.webRequest.onBeforeRequest((details, respond) => {
      const main = details.resourceType === 'mainFrame'
      const failure = !main && /^(?:data:|blob:)/.test(details.url) ? undefined : rules.check(details.url, main)
      if (failure && main) problem(failure)
      respond({ cancel: !!failure })
    })
    const navigate = (url: string) => {
      if (!active()) return
      const failure = rules.check(url)
      if (failure) return problem(failure)
      state.trouble = undefined
      void page.loadURL(url).catch(() => { if (!state.trouble) problem('offline') })
    }
    page.setWindowOpenHandler(({ url }) => {
      // An approved target opens in place. No remote document can create a new top-level window.
      setImmediate(() => navigate(url))
      return { action: 'deny' }
    })
    const navigation = (event: Electron.Event, url: string) => {
      const failure = rules.check(url)
      if (failure) { event.preventDefault(); problem(failure) }
      else state.trouble = undefined
    }
    page.on('will-navigate', navigation)
    page.on('will-redirect', (event, url, _inPlace, main) => { if (main) navigation(event, url) })
    page.on('will-attach-webview', event => event.preventDefault())
    page.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && (input.key === 'Escape' || (input.meta || input.control) && input.key === 'w')) {
        event.preventDefault()
        if (active()) this.close()
      }
    })
    page.on('did-start-loading', update)
    page.on('did-navigate', update)
    page.on('did-stop-loading', update)
    page.on('did-fail-load', (_event, code, _msg, _url, main) => {
      if (main && code !== -3 && !state.trouble) problem('offline')
    })
    page.once('render-process-gone', () => problem('offline'))
    page.once('destroyed', () => { if (this.current?.view === view) this.close() })
    this.notify()
    navigate(rules.initial)
  }
}

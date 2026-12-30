import { WebContentsView, session, type BrowserWindow, type WebContents } from 'electron'
import { previewBounds, previewRules, type PreviewAction, type PreviewState } from '../domain/preview'

interface Shown { view: WebContentsView; state: PreviewState; address: string; shown: boolean; dispose(): void }

/** The owner's own local preview, inside the window. The page gets no Planaria preload, IPC or permission.
 * The window names a session; the address always comes from that session's own output. */
export class PreviewViews {
  private readonly views = new Map<string, Shown>()
  constructor(private win: BrowserWindow, private owner: WebContents, private partition: string, private address: (id: string) => string | undefined) {}
  close() { for (const id of [...this.views.keys()]) this.drop(id) }
  state(id: unknown) { return this.views.get(id as string)?.state ?? null }
  private drop(id: string) {
    const row = this.views.get(id)
    this.views.delete(id)
    row?.dispose()
  }
  action(id: unknown, action: PreviewAction) {
    const row = this.views.get(id as string)
    if (!row) return
    const page = row.view.webContents
    if (action === 'reload') { if (row.state.trouble) this.load(row, row.address); else page.reload() }
    else if (action === 'back' && page.navigationHistory.canGoBack()) page.navigationHistory.goBack()
    else if (action === 'home') this.load(row, row.address)
  }
  /** Show the page at this place, or hide it when there is none, such as behind a dialog. */
  place(id: unknown, input: unknown) {
    if (this.win.isDestroyed() || this.owner.isDestroyed()) return
    for (const [key, row] of this.views) if (this.address(key) !== row.address) this.drop(key)
    const address = typeof id === 'string' ? this.address(id) : undefined
    if (!address) return
    const bounds = previewBounds(input, this.owner.getZoomFactor(), this.win.getContentSize())
    const row = this.views.get(id as string) ?? (bounds ? this.make(id as string, address) : undefined)
    if (!row) return
    if (bounds) row.view.setBounds(bounds)
    if (!!bounds === row.shown) return
    if (bounds) this.win.contentView.addChildView(row.view)
    else this.win.contentView.removeChildView(row.view)
    row.shown = !!bounds
  }
  private notify(state: PreviewState) { if (!this.owner.isDestroyed()) this.owner.send('preview:changed', state) }
  private load(row: Shown, url: string) {
    row.state.trouble = undefined
    void row.view.webContents.loadURL(url).catch(() => {}) // did-fail-load tells the owner.
  }
  private make(id: string, address: string): Shown {
    const rules = previewRules(address)
    // In memory and per session, so a preview never shares cookies with another one.
    const ses = session.fromPartition(this.partition + '-' + id, { cache: false })
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setDevicePermissionHandler(() => false)
    ses.on('will-download', event => event.preventDefault())
    ses.webRequest.onBeforeRequest((details, respond) => respond({ cancel: !rules.allows(details.url, details.resourceType === 'mainFrame') }))
    const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
      nodeIntegrationInSubFrames: false, devTools: false, disableDialogs: true, webSecurity: true, safeDialogs: true, navigateOnDragDrop: false } })
    view.setBackgroundColor('#ffffff')
    const page = view.webContents
    const state: PreviewState = { id, loading: true, back: false, path: '/' }
    const row: Shown = { view, state, address, shown: false, dispose: () => {
      ses.webRequest.onBeforeRequest(null)
      if (row.shown && !this.win.isDestroyed()) this.win.contentView.removeChildView(view)
      if (!page.isDestroyed()) page.close({ waitForBeforeUnload: false })
    } }
    this.views.set(id, row)
    const update = () => {
      if (page.isDestroyed()) return
      const url = URL.parse(page.getURL())
      Object.assign(state, { loading: page.isLoadingMainFrame(), back: page.navigationHistory.canGoBack(), ...(url && rules.allows(url.href) ? { path: url.pathname + url.search } : {}) })
      this.notify(state)
    }
    const outside = (url: string) => {
      if (rules.allows(url)) return false
      state.trouble = 'outside'
      this.notify(state)
      return true
    }
    page.setWindowOpenHandler(({ url }) => {
      if (!outside(url)) setImmediate(() => { if (!page.isDestroyed()) this.load(row, url) })
      return { action: 'deny' }
    })
    page.on('will-navigate', (event, url) => { if (outside(url)) event.preventDefault(); else state.trouble = undefined })
    page.on('will-redirect', (event, url, _inPlace, main) => { if (main && outside(url)) event.preventDefault() })
    page.on('will-attach-webview', event => event.preventDefault())
    for (const event of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page'] as const) page.on(event as 'did-stop-loading', update)
    page.on('did-fail-load', (_event, code, _text, _url, main) => { if (main && code !== -3 && !state.trouble) { state.trouble = 'offline'; update() } })
    page.once('render-process-gone', () => { state.trouble = 'offline'; this.notify(state) })
    this.load(row, rules.href)
    return row
  }
}

// An opt-in, isolated desktop for release verification. No terminal, deployment, product or agent IPC is installed.
import { app, BrowserWindow, dialog, ipcMain, net, shell, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
// Electron's patched fs treats an asar file as a directory. Verify the original bytes on disk.
import { readFileSync, lstatSync } from 'original-fs'
import { url as debuggerUrl } from 'node:inspector'
import { EmbeddedBrowser } from './browser/embedded'
import type { EmbeddedAction } from './domain/embedded-page'
import { pages, registrationPage, services, type ConnectOptions, type PageId } from './domain/infrastructure'
import { translate, type LanguageState, type Parameters } from './domain/language'
import { infrastructureMessages } from './domain/locales/infrastructure'
import { AccountTrial, readTrial } from './integrations/account-trial'
import { AccountCenter } from './integrations/accounts'
import { createInfrastructure } from './integrations/infrastructure-host'
import { systemFetch } from './publish/desktop'
import { ProfileRegistry } from './settings/profiles'
import { profileRuntime } from './terminals/profile-env'
import { ask } from './question'

export function startAccountTrial(root: string, language: LanguageState, icon: string, hiddenCheck: boolean) {
  const instrumented = !app.isPackaged || !!debuggerUrl() || !!process.env.ELECTRON_RENDERER_URL ||
    ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk', 'no-sandbox'].some(key => app.commandLine.hasSwitch(key))
  const request = readTrial(root, app.commandLine.getSwitchValue('user-data-dir'), app.commandLine.getSwitchValue('planaria-trial'),
    app.getVersion(), app.getAppPath(), instrumented, { lstatSync, readFileSync })
  const sandbox = request.kind === 'sandbox'
  const startup = !sandbox && app.commandLine.hasSwitch('planaria-trial-startup')
  const t = (key: string, params?: Parameters) => translate(language.language, infrastructureMessages, key, params)
  const profile = new ProfileRegistry(root).create('Planaria QA')
  const profileRoot = join(root, 'profiles', profile.id)
  const runtime = profileRuntime(profileRoot, profile)
  // CLI browser commands must not fall back to the system's default browser.
  if (process.platform !== 'win32') runtime.env.BROWSER = runtime.env.GH_BROWSER = '/usr/bin/true'
  const title = t(sandbox ? 'Local registration test' : 'Test accounts only')
  const win = new BrowserWindow({
    show: !(hiddenCheck && (sandbox || startup)),
    title: 'Planaria · ' + title, icon, width: 1120, height: 790, minWidth: 840, minHeight: 580,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: false,
      devTools: sandbox, additionalArguments: ['--planaria-trial-window', ...(startup ? ['--planaria-trial-startup'] : [])], partition: 'trial-' + request.nonce }
  })
  win.setMenuBarVisibility(false)
  const browser = new EmbeddedBrowser(win, win.webContents, 'trial-web-' + request.nonce)
  win.webContents.on('did-start-loading', () => browser.close())
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const changed = () => { if (!win.isDestroyed()) win.webContents.send('infrastructure:changed') }
  const approve = async (message: string, detail: string) => {
    if (win.isDestroyed()) return false
    return await ask(win, { title: message, detail: title + '\n' + detail, cancel: t('Cancel'), accept: t('Continue'), place: title }, { theme: 'midnight', language: language.language }) && !win.isDestroyed()
  }
  const unavailable = (): never => { throw new Error('Unavailable in account verification.') }
  const accounts = new AccountCenter(runtime, { language: () => language.language, busy: () => false,
    changed, approve, verifyBrowser: unavailable, login: unavailable })
  const center = createInfrastructure({
    root: profileRoot, runtime, accounts, node: process.execPath, text: t, approve, changed,
    service: { listProducts: () => [] }, resources: unavailable, git: unavailable, hosted: () => undefined,
    busy: () => false, fetch: systemFetch((input, init) => net.fetch(input as string, init)),
    pickTool: async name => {
      const result = await dialog.showOpenDialog(win, { title: t('Choose the installed {tool} file', { tool: name }),
        properties: ['openFile', 'showHiddenFiles'] })
      return result.canceled || win.isDestroyed() ? undefined : result.filePaths[0]
    },
    inline: true, dismissLogin: () => browser.endLogin(),
    authorize: async site => {
      if (win.isDestroyed()) unavailable()
      const url = new URL(site)
      if (sandbox) win.webContents.send('trial:destination', url.origin + url.pathname)
      else await shell.openExternal(site)
    },
    open: async (site, purpose, code) => {
      const url = new URL(site)
      if (!(Object.values(pages) as string[]).includes(site) &&
        !['https://accounts.google.com', 'https://github.com', 'https://dash.cloudflare.com'].includes(url.origin)) unavailable()
      if (sandbox) {
        // The local driver can observe a destination, never an OAuth query or a device code.
        win.webContents.send('trial:destination', url.origin + url.pathname)
        return
      }
      await browser.open(site, purpose, code)
    }
  })
  const trial = new AccountTrial(request, root, center, summary => approve(t('Confirm these test identities?'),
    summary + '\n\n' + t('Use dedicated test accounts only. The report contains the build, service names and results. Account names, codes and resource IDs are excluded.')))
  const allowedPages = new Set<PageId>()
  for (const id of request.services) {
    const tool = services[id].tool
    for (const page of [registrationPage(id), tool.page, tool.mac?.page, tool.linux?.page]) if (page) allowedPages.add(page)
  }
  function handle<Args extends unknown[]>(key: string, action: (...args: Args) => unknown) {
    ipcMain.handle(key, (event: IpcMainInvokeEvent, ...args) => {
      if (win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) unavailable()
      return action(...args as Args)
    })
  }
  handle('language:get', () => language)
  handle('embedded:get', () => browser.state())
  handle('embedded:action', (key: number, action: EmbeddedAction) => browser.action(key, action))
  handle('trial:view', () => trial.view())
  handle('infrastructure:plan', () => trial.rows())
  win.on('closed', () => { browser.close(); center.close() })
  const show = () => { void win.loadFile(join(__dirname, '../renderer/index.html')).catch(() => app.exit(2)) }
  if (startup) {
    // The non-instrumented startup check can only render the overview of an empty test profile.
    // No write, sign-in or receipt handler is registered for this run.
    ipcMain.once('trial:ready', event => {
      if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
          trial.rows().some(row => row.account) || win.isVisible()) return app.exit(2)
      writeFileSync(join(root, 'trial-ready'), request.nonce, { flag: 'wx', mode: 0o600 })
      win.close()
    })
    return show()
  }
  handle('trial:submit', () => trial.submit())
  handle('trial:exit', () => { if (!center.busy) win.close() })
  handle('infrastructure:savePlan', input => trial.savePlan(input))
  handle('infrastructure:verifyService', id => center.verifyService(trial.service(id)))
  handle('infrastructure:verifySaved', () => center.verifySaved(request.services))
  handle('infrastructure:locate', async id => { await center.locate(trial.service(id)) })
  handle('infrastructure:signIn', async (id, options?: ConnectOptions) => {
    await center.connect(trial.service(id), { elsewhere: options?.elsewhere === true, replace: options?.replace === true,
      quotaProject: typeof options?.quotaProject === 'string' ? options.quotaProject : undefined })
  })
  handle('infrastructure:cancel', id => { center.cancel(trial.service(id)) })
  handle('infrastructure:bring', (id, code) => { center.bring(trial.service(id), code) })
  handle('infrastructure:useAccount', async (id, account) => { await center.useAccount(trial.service(id), account) })
  handle('infrastructure:readThrough', async (account, quota) => {
    trial.service('ga4')
    await center.readThrough(account, typeof quota === 'string' ? quota : undefined)
  })
  handle('infrastructure:page', (id: PageId) => allowedPages.has(id) ? center.openPage(id) : unavailable())
  show()
}

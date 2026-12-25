import { Menu, ipcMain, type MenuItemConstructorOptions as Item, type WebContents } from 'electron'
import { accelerator, commandIds, commands, commandsIn, isCommand, quickChecks, type CommandId } from './domain/app-menu'
import { translate, type Language } from './domain/language'
import { menuMessages } from './domain/locales/menu'

/** The Local renderer remains alive behind a named profile. Keep availability per page,
 * and always resolve the front page again when a native item is chosen. */
export function applicationMenu(language: () => Language, current: () => WebContents | undefined,
  attached: (page: WebContents) => boolean, closeHost: () => void) {
  const mac = process.platform === 'darwin'
  const available = new WeakMap<WebContents, Set<CommandId>>()
  const closable = new WeakSet<WebContents>()
  let menu: Menu
  const run = (id: CommandId) => {
    const page = current()
    if (page && !page.isDestroyed() && available.get(page)?.has(id)) page.send('app-menu:run', id)
  }
  function sync() {
    const page = current()
    const enabled = page && available.get(page)
    for (const id of commandIds) {
      const item = menu.getMenuItemById('planaria-' + id)
      if (item) item.enabled = !!enabled?.has(id)
    }
  }
  ipcMain.on('app-menu:available', (event, ids: unknown, surface: unknown) => {
    const { sender } = event
    if (sender.isDestroyed() || !attached(sender) || event.senderFrame !== sender.mainFrame ||
        !Array.isArray(ids) || ids.length > commandIds.length || !ids.every(isCommand)) return
    if (typeof surface !== 'boolean') return
    if (surface) closable.add(sender)
    else closable.delete(sender)
    available.set(sender, new Set(ids))
    sync()
  })
  function install() {
    const t = (key: string) => translate(language(), menuMessages, key)
    const sep: Item = { type: 'separator' }
    const role = (role: Item['role'], label: string): Item => ({ role, label: t(label) })
    const section = (label: string, submenu: Item[]): Item => ({ label: t(label), submenu })
    // On Windows and Linux the renderer handles application keys after checking the
    // focused control. Native Edit shortcuts must not swallow shell editing keys.
    const action = (id: CommandId): Item => ({
      id: 'planaria-' + id, label: t(commands[id].label), accelerator: accelerator(id, mac),
      registerAccelerator: mac, enabled: false, click: () => run(id)
    })
    const edit = (name: Item['role'], label: string): Item => ({ ...role(name, label), registerAccelerator: mac })
    const prefs = [action('settings'), action('updates')]
    const close: Item = {
      id: 'planaria-close', label: t('Close window'), accelerator: mac ? 'Cmd+W' : 'Ctrl+W', registerAccelerator: mac,
      click: () => {
        const page = current()
        if (page && !page.isDestroyed() && closable.has(page)) page.send('app-menu:close')
        else closeHost()
      }
    }
    const file = commandsIn('File').map(action)
    const template: Item[] = [
      ...(mac ? [section('Planaria', [
        role('about', 'About Planaria'), sep, ...prefs, sep, role('services', 'Services'), sep,
        role('hide', 'Hide Planaria'), role('hideOthers', 'Hide Others'), role('unhide', 'Show All'), sep,
        role('quit', 'Quit Planaria')
      ])] : []),
      section('File', [...file, sep, close, ...(mac ? [] : [sep, ...prefs, sep, edit('quit', 'Quit Planaria')])]),
      section('Edit', [edit('undo', 'Undo'), edit('redo', 'Redo'), sep, edit('cut', 'Cut'), edit('copy', 'Copy'),
        edit('paste', 'Paste'), sep, edit('selectAll', 'Select all')]),
      section('View', [...commandsIn('View').map(action), sep, role('resetZoom', 'Actual size'),
        role('zoomIn', 'Zoom in'), role('zoomOut', 'Zoom out'), sep, role('togglefullscreen', 'Toggle full screen')]),
      section('Accounts', [action('checks'), action('aiBrowser'), action('enroll'), action('openings'), action('workspace'), action('infra'), action('connections'), sep,
        action('mcp'), action('skills')]),
      section('Product', [action('journey'), action('directions'), action('ideas'), sep,
        action('task'), action('guide'), action('resources'), action('analytics'), action('release')]),
      section('Terminal', [action('terminal'), action('newTerminal'), action('expand'), sep,
        section('Quick checks', quickChecks.map(action))]),
      ...(mac ? [{ ...section('Window', [role('minimize', 'Minimize'), role('zoom', 'Zoom'), sep,
        role('front', 'Bring All to Front')]), role: 'windowMenu' as const }] : []),
      section('Help', [action('keys'), ...(!mac ? [sep, role('about', 'About Planaria')] : [])])
    ]
    menu = Menu.buildFromTemplate(template)
    sync()
    Menu.setApplicationMenu(menu)
  }
  install()
  return { install, sync, detach(page: WebContents) { available.delete(page); closable.delete(page); sync() } }
}

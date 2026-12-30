import { Menu, ipcMain, type ContextMenuParams, type MenuItemConstructorOptions as Item, type WebContents } from 'electron'
import { accelerator, commandIds, commands, commandsIn, isCommand, quickChecks, type CommandId, type ProductMenuAction } from './domain/app-menu'
import { translate, type Language } from './domain/language'
import { menuMessages } from './domain/locales/menu'
import { productNavMessages } from './domain/locales/product-nav'

const editGroups = [
  [['undo', 'Undo', 'canUndo'], ['redo', 'Redo', 'canRedo']],
  [['cut', 'Cut', 'canCut'], ['copy', 'Copy', 'canCopy'], ['paste', 'Paste', 'canPaste']],
  [['selectAll', 'Select all', 'canSelectAll']]
] as const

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
  const t = (key: string) => translate(language(), menuMessages, key)
  const sep: Item = { type: 'separator' }
  // Only the currently attached page gets a choice back. It already owns the product
  // and uses the same actions (including the removal confirmation) as the sidebar.
  ipcMain.handle('app-menu:product', (event, expanded: unknown) => {
    const page = event.sender
    if (typeof expanded !== 'boolean' || page.isDestroyed() || event.senderFrame !== page.mainFrame ||
        !attached(page) || page !== current()) return
    return new Promise<ProductMenuAction | undefined>(resolve => {
      const entry = (id: ProductMenuAction, title: string): Item => ({
        label: translate(language(), productNavMessages, title),
        click: () => resolve(!page.isDestroyed() && page === current() ? id : undefined)
      })
      Menu.buildFromTemplate([
        entry('open', 'Open'), entry('toggle', expanded ? 'Collapse' : 'Expand'), sep,
        entry('edit', 'Name, icon and color'), entry('remove', 'Remove from the list…')
      ]).popup({ callback: () => setImmediate(() => resolve(undefined)) })
    })
  })
  function editMenu(context?: ContextMenuParams): Item[] {
    if (context && !context.isEditable) return context.editFlags.canCopy
      ? [{ role: 'copy', label: t('Copy'), registerAccelerator: false }] : []
    return editGroups.flatMap((group, i) => [
      ...(i ? [sep] : []),
      ...group.map(([role, label, flag]) => ({
        role, label: t(label), registerAccelerator: !context && mac,
        enabled: !context || (context.editFlags[flag] &&
          !(context.formControlType === 'input-password' && (role === 'copy' || role === 'cut')))
      }))
    ])
  }
  function editPopup(page: WebContents, params: ContextMenuParams) {
    if (page.isDestroyed() || page !== current() || params.frame !== page.mainFrame) return
    const items = editMenu(params)
    if (items.length) Menu.buildFromTemplate(items).popup()
  }
  function install() {
    const role = (role: Item['role'], label: string): Item => ({ role, label: t(label) })
    const section = (label: string, submenu: Item[]): Item => ({ label: t(label), submenu })
    // On Windows and Linux the renderer handles application keys after checking the
    // focused control. Native Edit shortcuts must not swallow shell editing keys.
    const action = (id: CommandId): Item => ({
      id: 'planaria-' + id, label: t(commands[id].label), accelerator: accelerator(id, mac),
      registerAccelerator: mac, enabled: false, click: () => run(id)
    })
    const edit = (name: Item['role'], label: string): Item => ({ ...role(name, label), registerAccelerator: mac })
    const prefs = [action('preferences'), action('settings'), action('updates')]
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
      section('Edit', editMenu()),
      section('View', [...commandsIn('View').map(action), sep, role('resetZoom', 'Actual size'),
        role('zoomIn', 'Zoom in'), role('zoomOut', 'Zoom out'), sep, role('togglefullscreen', 'Toggle full screen')]),
      section('Accounts', [action('checks'), action('aiBrowser'), action('enroll'), action('openings'), action('workspace'), action('infra'), action('connections'), sep,
        action('mcp'), action('skills')]),
      section('Product', [action('journey'), action('directions'), action('ideas'), sep,
        action('taskList'), action('task'), action('guide'), action('resources'), action('analytics'), action('release')]),
      section('Terminal', [action('workflow'), action('terminal'), action('newTerminal'), action('expand'), sep,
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
  return { install, sync, editPopup, detach(page: WebContents) { available.delete(page); closable.delete(page); sync() } }
}

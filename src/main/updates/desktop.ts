import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { app, ipcMain, net, type WebContents } from 'electron'
import updater from 'electron-updater'
import { isTool, toolNames } from '../domain/updates'
import type { PtyManager } from '../terminals/pty-manager'
import { systemFetch } from '../publish/desktop'
import { UpdateCenter } from './center'
import { discover, systemEnvironment } from './discover'
import { guides, installerEnvironment, operation } from './assist'
import { fetchOffer, updateTarget } from './feed'
import { nativeInstaller } from './installer'

interface Surface {
  terminals: PtyManager
  product(id: unknown): boolean
  open(url: string): Promise<unknown>
}

/** The account trial window and embedded web content have no owner and receive no update API. */
export function desktopUpdates(root: string, pages: () => Iterable<WebContents>, busy: () => boolean,
  surface: (event: Electron.IpcMainInvokeEvent) => Surface) {
  const version = app.getVersion()
  const target = updateTarget()
  const read = systemFetch((input, init) => net.fetch(input as string, init))
  const updates = new UpdateCenter({
    root, version, busy,
    offer: () => fetchOffer(read, version, target),
    scan: (signal, manual) => discover(read, signal, systemEnvironment(), manual),
    operation: row => operation(row, systemEnvironment()),
    installer: () => {
      if (!target || !app.isPackaged) return
      if (target === 'mac') {
        const bundle = resolve(process.execPath, '../../..')
        const check = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', bundle], { encoding: 'utf8', timeout: 5000 })
        if (check.status !== 0 || !/^Authority=Developer ID Application: /m.test(check.stderr) ||
            !/^Identifier=com\.ngmob\.planaria$/m.test(check.stderr)) return
      }
      const client = target === 'deb' ? new updater.DebUpdater() : updater.autoUpdater
      client.updateConfigPath = join(process.resourcesPath, 'app-update.yml')
      return nativeInstaller(client)
    },
    notify: value => {
      for (const page of pages()) if (!page.isDestroyed()) page.send('updates:changed', value)
    }
  })
  ipcMain.handle('updates:get', e => { surface(e); return updates.snapshot() })
  ipcMain.handle('updates:automatic', (e, value) => { surface(e); updates.automatic(value) })
  ipcMain.handle('updates:check', (e, manual) => { surface(e); return updates.check(manual === true) })
  ipcMain.handle('updates:download', e => { surface(e); return updates.download() })
  ipcMain.handle('updates:cancel', e => { surface(e); updates.cancel() })
  ipcMain.handle('updates:restart', e => { surface(e); return updates.restart() })
  ipcMain.handle('updates:postpone', (e, reason) => { surface(e); updates.postpone(reason) })
  ipcMain.handle('updates:guide', (e, id) => {
    const page = surface(e)
    const url = id === 'planaria' ? 'https://planaria.dev/#download' : isTool(id) ? guides[id] : undefined
    if (!url) throw new Error('Check again before installing.')
    return page.open(url)
  })
  ipcMain.handle('updates:prepare', (e, id) => { surface(e); return updates.prepare(e.sender.id, id) })
  ipcMain.handle('updates:execute', (e, token, product) => {
    const page = surface(e)
    if (product !== undefined && (typeof product !== 'string' || !page.product(product))) throw new Error('Workspace is not available in this profile')
    return updates.execute(e.sender.id, token, (id, command, onExit) =>
      page.terminals.start('tool:' + id, homedir(), 'shell', undefined, 96, 16, {
        panel: { product, install: id },
        programEnvironment: installerEnvironment(systemEnvironment()),
        program: { file: command.file, args: command.args, label: toolNames[id], onExit }
      }))
  })
  updates.schedule()
  app.once('will-quit', () => updates.close())
}

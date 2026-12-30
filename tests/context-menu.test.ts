import type { ContextMenuParams, MenuItemConstructorOptions, WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { applicationMenu } from '../src/main/application-menu'

const shell = vi.hoisted(() => ({
  handle: vi.fn(), popup: vi.fn(),
  build: vi.fn((_items: MenuItemConstructorOptions[]) => ({ getMenuItemById: vi.fn(), popup: shell.popup }))
}))
vi.mock('electron', () => ({
  ipcMain: { on: vi.fn(), handle: shell.handle },
  Menu: { buildFromTemplate: shell.build, setApplicationMenu: vi.fn() }
}))
const page = () => ({ isDestroyed: () => false, mainFrame: {} } as WebContents)
const latest = () => shell.build.mock.calls.at(-1)![0]

it('shows editing commands for the active app frame and respects password fields and native edit flags', () => {
  const active = page(), other = page()
  const menu = applicationMenu(() => 'zh-CN', () => active, () => true, vi.fn())
  const context = { frame: active.mainFrame, isEditable: true, formControlType: 'input-password',
    editFlags: { canCopy: true, canCut: true, canPaste: true, canUndo: false } } as ContextMenuParams
  menu.editPopup(other, context)
  menu.editPopup(active, { ...context, frame: other.mainFrame })
  expect(shell.popup).not.toHaveBeenCalled()
  menu.editPopup(active, context)
  for (const role of ['copy', 'cut', 'undo']) expect(latest().find(i => i.role === role)?.enabled).toBe(false)
  expect(latest().find(i => i.role === 'paste')).toMatchObject({ label: '粘贴', enabled: true })
  menu.editPopup(active, { ...context, formControlType: 'input-text' })
  expect(latest().find(i => i.role === 'copy')?.enabled).toBe(true)
  menu.editPopup(active, { ...context, isEditable: false, formControlType: 'none' })
  expect(latest().map(i => i.role)).toEqual(['copy'])
})

it('limits the product popup to fixed choices and discards a choice when its page loses ownership', async () => {
  const source = page()
  let active = source
  applicationMenu(() => 'zh-TW', () => active, () => true, vi.fn())
  const [channel, show] = shell.handle.mock.calls.at(-1)!
  expect(channel).toBe('app-menu:product')
  const event = { sender: source, senderFrame: source.mainFrame }
  expect(show(event, 'custom-command')).toBeUndefined()
  expect(show({ ...event, senderFrame: {} }, true)).toBeUndefined()
  const choice = show(event, false)
  expect(latest().map(i => i.label)).toEqual(['開啟', '展開', undefined, '名稱、圖示和顏色', '從列表移除…'])
  const pick = (index: number) => (latest()[index].click as () => void)()
  pick(3)
  await expect(choice).resolves.toBe('edit')
  const dismissed = show(event, true)
  shell.popup.mock.calls.at(-1)![0].callback()
  await expect(dismissed).resolves.toBeUndefined()
  const stale = show(event, true)
  active = page()
  pick(4)
  await expect(stale).resolves.toBeUndefined()
})

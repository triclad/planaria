import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, it, vi } from 'vitest'
import { mountProfile } from '../src/main/profile-view'

vi.mock('electron', () => ({
  WebContentsView: class {
    webContents = Object.assign(new EventEmitter(), {
      isDestroyed: () => false, focus: vi.fn(), close: vi.fn()
    })
    setBounds = vi.fn()
    constructor(public options: object) {}
  }
}))

function mount() {
  const host = Object.assign(new EventEmitter(), {
    getTitle: () => 'Planaria', setTitle: vi.fn(),
    getContentSize: vi.fn(() => [1280, 820]),
    contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    webContents: { isDestroyed: () => false, focus: vi.fn() },
    isDestroyed: vi.fn(() => false)
  })
  const dispose = vi.fn()
  const prefs = { partition: 'profile-local-fixture', contextIsolation: true }
  const page = mountProfile(host as unknown as BrowserWindow, prefs, 'Studio', dispose)
  const view = host.contentView.addChildView.mock.calls[0][0]
  return { host, view, prefs, page, dispose }
}

it('keeps a separate profile renderer in the same window and restores Local on return', () => {
  const { host, view, prefs, page, dispose } = mount()
  expect(view.options.webPreferences).toEqual(prefs)
  expect(host.setTitle).toHaveBeenCalledWith('Studio')
  expect(view.setBounds).toHaveBeenCalledWith({ x: 0, y: 0, width: 1280, height: 820 })
  host.getContentSize.mockReturnValue([840, 580])
  host.emit('resize')
  expect(view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 840, height: 580 })
  page.contents.emit('did-finish-load')
  expect(page.contents.focus).toHaveBeenCalledOnce()
  page.close()
  page.close()
  expect(host.contentView.removeChildView).toHaveBeenCalledWith(view)
  expect(host.setTitle).toHaveBeenLastCalledWith('Planaria')
  expect(host.webContents.focus).toHaveBeenCalledOnce()
  expect(host.listenerCount('resize')).toBe(0)
  expect(host.listenerCount('closed')).toBe(0)
  expect(page.contents.close).toHaveBeenCalledOnce()
  expect(dispose).toHaveBeenCalledOnce()
})

it('releases profile ownership and closes the child when the host or renderer exits', () => {
  const first = mount()
  first.host.isDestroyed.mockReturnValue(true)
  first.host.emit('closed')
  expect(first.host.contentView.removeChildView).not.toHaveBeenCalled()
  expect(first.page.contents.close).toHaveBeenCalledOnce()
  expect(first.dispose).toHaveBeenCalledOnce()
  const second = mount()
  second.view.webContents.emit('render-process-gone')
  second.view.webContents.emit('destroyed')
  expect(second.dispose).toHaveBeenCalledOnce()
  expect(second.host.webContents.focus).toHaveBeenCalledOnce()
})

import { WebContentsView, type BrowserWindow, type WebPreferences } from 'electron'

/** A profile gets a fresh renderer and its own partition, even when it occupies the Local window. */
export function mountProfile(window: BrowserWindow, preferences: WebPreferences, title: string, dispose: () => void) {
  const view = new WebContentsView({ webPreferences: preferences })
  const contents = view.webContents
  const previousTitle = window.getTitle()
  let closed = false
  function fit() {
    if (closed || window.isDestroyed()) return
    const [width, height] = window.getContentSize()
    view.setBounds({ x: 0, y: 0, width, height })
  }
  function close() {
    if (closed) return
    closed = true
    window.removeListener('resize', fit)
    window.removeListener('closed', close)
    dispose()
    if (!window.isDestroyed()) {
      window.contentView.removeChildView(view)
      window.setTitle(previousTitle)
      if (!window.webContents.isDestroyed()) window.webContents.focus()
    }
    // Electron does not automatically close a child view's WebContents when its host closes.
    if (!contents.isDestroyed()) contents.close()
  }
  window.contentView.addChildView(view)
  window.setTitle(title)
  fit()
  window.on('resize', fit)
  window.once('closed', close)
  contents.once('destroyed', close)
  contents.once('render-process-gone', close)
  contents.once('did-finish-load', () => { if (!closed && !contents.isDestroyed()) contents.focus() })
  return { contents, close }
}

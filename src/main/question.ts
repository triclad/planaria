import { WebContentsView, dialog, webContents, type BrowserWindow } from 'electron'
import type { Question } from './domain/question'
import type { Theme, Transparency } from './domain/theme'
import { answers, questionPage } from './question-page'

interface Look { theme: Theme; language: string; transparency?: Transparency }
/** A second click of the one that led here must not answer the question. */
const settle = 400

/**
 * Asks on top of the whole window. The panel belongs to the main process and holds no script, so neither the app's own
 * page nor a website shown in it can read or press it. Closing the window, Escape and a failure all mean no.
 */
export function questionPanel(win: BrowserWindow, question: Question, { theme, language, transparency }: Look): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const before = webContents.getFocusedWebContents()
    const view = new WebContentsView({ webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false, partition: 'question' } })
    const page = view.webContents
    let shown = Infinity, over = false
    const fit = () => { const { width, height } = win.getContentBounds(); view.setBounds({ x: 0, y: 0, width, height }) }
    const end = (yes: boolean, failure?: Error) => {
      if (over) return
      over = true
      win.off('resize', fit); win.off('closed', gone)
      if (!win.isDestroyed()) win.contentView.removeChildView(view)
      if (!page.isDestroyed()) page.close()
      if (before && !before.isDestroyed() && !win.isDestroyed()) before.focus()
      if (failure) reject(failure); else resolve(yes)
    }
    const gone = () => end(false)
    page.on('will-navigate', event => {
      event.preventDefault()
      const address = event.url.replace(/\?$/, '')
      if (address === answers.cancel) end(false)
      else if (address === answers.accept && Date.now() - shown >= settle) end(true)
    })
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('before-input-event', (event, input) => { if (input.type === 'keyDown' && input.key === 'Escape') { event.preventDefault(); end(false) } })
    page.on('render-process-gone', () => end(false, new Error('The question could not be shown.')))
    win.on('resize', fit); win.on('closed', gone)
    view.setBackgroundColor('#00000000')
    page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(questionPage(question, theme, language, transparency))).then(() => {
      if (over) return
      fit()
      win.contentView.addChildView(view)
      page.focus()
      shown = Date.now()
    }, () => end(false, new Error('The question could not be shown.')))
  })
}

const waiting = new WeakMap<BrowserWindow, Promise<unknown>>()
/** One question at a time in a window. A window that nobody can see, or a panel that fails, falls back to the system's own dialog. */
export function ask(win: BrowserWindow, question: Question, look: Look, first = false): Promise<boolean> {
  const show = async () => {
    if (win.isDestroyed()) return false
    if (win.isVisible()) {
      if (win.isMinimized()) win.restore()
      try { return await questionPanel(win, question, look) } catch { if (win.isDestroyed()) return false }
    }
    const { response } = await dialog.showMessageBox(win, { type: 'question', message: question.title, detail: question.detail, buttons: [question.cancel, question.accept], defaultId: 0, cancelId: 0 })
    return response === 1 && !win.isDestroyed()
  }
  // Leaving the app must not wait behind another question.
  if (first) return show()
  const next = (waiting.get(win) ?? Promise.resolve()).then(show, show)
  waiting.set(win, next.catch(() => {}))
  return next
}

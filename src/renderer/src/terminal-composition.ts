import type { IBufferLine, Terminal } from '@xterm/xterm'

/** What stands behind the cursor and stays readable while an input method is at work. A dimmed tail is a suggestion that
 * the program takes away with the first letter, so it goes at once. */
export function restOfLine(line: Pick<IBufferLine, 'getCell' | 'length'> | undefined, from: number): string {
  let text = '', dim = 0, plain = 0
  for (let x = from; line && x < line.length; x++) {
    const cell = line.getCell(x)
    if (!cell || !cell.getWidth()) continue
    const chars = cell.getChars() || ' '
    text += chars
    // The cell under the cursor is often drawn in reverse, also in front of a suggestion.
    if (x > from && chars.trim()) { if (cell.isDim()) dim++; else plain++ }
  }
  return dim && !plain ? '' : text.trimEnd()
}

/** xterm draws the letters of an input method over the line, so they lie across the text behind the cursor. Here that
 * text moves aside instead, as in any other field. */
export function composeInLine(term: Terminal, element: HTMLElement): () => void {
  const view = element.querySelector<HTMLElement>('.composition-view'), screen = element.querySelector<HTMLElement>('.xterm-screen'), input = term.textarea
  if (!view || !screen || !input) return () => {}
  let composing = false
  const place = () => {
    if (!composing) return
    const { cursorX, cursorY, baseY } = term.buffer.active
    view.dataset.rest = restOfLine(term.buffer.active.getLine(baseY + cursorY), cursorX)
    view.style.setProperty('--rest', Math.max(0, screen.clientWidth - view.offsetLeft - view.offsetWidth) + 'px')
  }
  // xterm places its own view first, then a moment later once more.
  const soon = () => { place(); setTimeout(place) }
  const start = () => { composing = true; soon() }, end = () => { composing = false; delete view.dataset.rest }
  input.addEventListener('compositionstart', start)
  input.addEventListener('compositionupdate', soon)
  input.addEventListener('compositionend', end)
  const render = term.onRender(place)
  return () => {
    input.removeEventListener('compositionstart', start)
    input.removeEventListener('compositionupdate', soon)
    input.removeEventListener('compositionend', end)
    render.dispose()
  }
}

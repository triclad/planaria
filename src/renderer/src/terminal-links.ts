import type { IBufferCellPosition, ILink, ILinkProvider, Terminal } from '@xterm/xterm'

/** Stated URLs and OSC 8 links both require a deliberate click. OSC 8 labels can hide the true site. */
export function linkActivation(open: (url: string) => void, confirmOrigin?: (origin: string) => boolean): ILink['activate'] {
  return (event, url) => {
    if (event.button !== 0 || !(event.metaKey || event.ctrlKey)) return
    const target = URL.parse(url)
    if (!target || !['https:', 'http:'].includes(target.protocol)) return
    if (!confirmOrigin || confirmOrigin(target.origin)) open(url)
  }
}

/** Map characters back to 1-based terminal cells, including wide glyphs and wrapped sign-in links. */
export function terminalLinks(term: Terminal, activate: ILink['activate']): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const buffer = term.buffer.active
      let row = y - 1
      while (row > 0 && buffer.getLine(row)?.isWrapped) row--
      const cell = buffer.getNullCell()
      const positions: IBufferCellPosition[] = []
      let text = ''
      do {
        const line = buffer.getLine(row)
        if (!line || text.length + term.cols > 16384) return callback(undefined)
        for (let col = 0; col < term.cols; col++) {
          if (!line.getCell(col, cell) || !cell.getWidth()) continue
          const value = cell.getChars() || ' '
          for (let i = 0; i < value.length; i++) positions.push({ x: col + 1, y: row + 1 })
          text += value
        }
        row++
      } while (buffer.getLine(row)?.isWrapped)

      const links: ILink[] = []
      for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"'\x60]+/gi)) {
        const url = match[0].replace(/[),.;，。；）]+$/, '')
        const start = positions[match.index]
        const end = positions[match.index + url.length - 1]
        if (start.y <= y && end.y >= y && URL.canParse(url)) {
          links.push({ text: url, range: { start, end }, activate })
        }
      }
      callback(links)
    }
  }
}

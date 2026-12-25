import type { TerminalSnapshot } from '../domain/model'

const MAX_CHARS = 512 * 1024

/** A bounded, in-memory tail. Batch small writes so a busy PTY need not copy the whole buffer per write. */
export class TerminalOutput {
  private blocks: string[] = []
  private size = 0
  private sequence = 0
  private truncated = false
  private partial = ''

  append(chunk: string): number {
    const last = this.blocks.length - 1
    if (last >= 0 && this.blocks[last].length + chunk.length <= 8192) this.blocks[last] += chunk
    else this.blocks.push(chunk)
    this.size += chunk.length
    while (this.size > MAX_CHARS) {
      this.truncated = true
      if (this.blocks.length === 1) {
        this.blocks[0] = this.blocks[0].slice(-MAX_CHARS)
        this.size = MAX_CHARS
      } else {
        this.size -= this.blocks.shift()!.length
      }
    }
    return ++this.sequence
  }

  snapshot(): TerminalSnapshot {
    return { text: this.blocks.join(''), sequence: this.sequence, truncated: this.truncated }
  }

  /** Shell integration markers and explicit confirmations only. A silent process may still be working. */
  inputHint(chunk: string): 'waiting' | 'running' | undefined {
    const text = this.partial + chunk
    this.partial = ''
    let hint: 'waiting' | 'running' | undefined
    for (const match of text.matchAll(/\x1b\]133;([ABC])(?:;[^\x07\x1b]*)?(?:\x07|\x1b\\)/g)) {
      hint = match[1] === 'C' ? 'running' : 'waiting'
    }
    const tail = text.slice(-256)
    if (/[[(]y\/n[\])][ :?]*$/i.test(tail.replace(/\x1b\[[0-9;?]*[a-z]/gi, ''))) return 'waiting'
    if (!hint) this.partial = tail
    return hint
  }

  clearHint(): void {
    this.partial = ''
  }
}

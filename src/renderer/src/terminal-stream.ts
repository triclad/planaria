import type { PlanariaApi } from '../../preload'

/** Subscribe before requesting history. Drop events already covered by the snapshot. */
export function attachTerminal(
  api: Pick<PlanariaApi['terminal'], 'snapshot' | 'onData'>,
  id: string,
  replay: (text: string, truncated: boolean) => void,
  write: (text: string) => void,
  unavailable: () => void
): () => void {
  let disposed = false
  let sequence: number | undefined
  const pending: [number, string][] = []
  function receive(session: string, chunk: string, seq: number): void {
    if (session !== id || disposed) return
    if (sequence === undefined) pending.push([seq, chunk])
    else if (seq > sequence) {
      sequence = seq
      write(chunk)
    }
  }
  const unsubscribe = api.onData(receive)
  void api.snapshot(id).then((snapshot) => {
    if (disposed) return
    sequence = snapshot.sequence
    replay(snapshot.text, snapshot.truncated)
    for (const [seq, chunk] of pending) receive(id, chunk, seq)
    pending.length = 0
  }, () => {
    if (!disposed) {
      unsubscribe()
      unavailable()
    }
  })
  return () => {
    disposed = true
    unsubscribe()
  }
}

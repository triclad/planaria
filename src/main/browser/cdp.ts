// A minimal Chrome DevTools Protocol client over the browser websocket (flattened sessions).
export type CdpEvent = { method: string; params: Record<string, unknown>; sessionId?: string }

export interface Cdp {
  send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<T>
  on(listener: (event: CdpEvent) => void): void
  close(): void
}

export async function connectCdp(webSocketUrl: string): Promise<Cdp> {
  const ws = new WebSocket(webSocketUrl)
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve()
    ws.onerror = () => reject(new Error(`cannot connect to ${webSocketUrl}`))
  })
  let nextId = 0
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>()
  const listeners: ((e: CdpEvent) => void)[] = []
  ws.onmessage = (message) => {
    const data = JSON.parse(String(message.data)) as { id?: number; result?: unknown; error?: { message: string } } & CdpEvent
    if (data.id !== undefined) {
      const p = pending.get(data.id)
      pending.delete(data.id)
      if (data.error) p?.reject(new Error(data.error.message))
      else p?.resolve(data.result)
    } else if (data.method) {
      for (const l of listeners) l(data)
    }
  }
  ws.onclose = () => {
    for (const p of pending.values()) p.reject(new Error('browser connection closed'))
    pending.clear()
  }
  return {
    send: <T>(method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
      new Promise<T>((resolve, reject) => {
        const id = ++nextId
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
      }),
    on: (listener) => void listeners.push(listener),
    close: () => ws.close()
  }
}

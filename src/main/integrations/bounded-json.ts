export type Fields = Record<string, unknown>
export function object(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A JSON object of at most 1 MB from an online service. Throws on anything else. */
export async function boundedJson(response: Response): Promise<Fields> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('No answer.')
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 1024 * 1024) {
      await reader.cancel()
      throw new Error('Answer too long.')
    }
    parts.push(value)
  }
  const parsed: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'))
  if (!object(parsed)) throw new Error('Unexpected answer.')
  return parsed
}

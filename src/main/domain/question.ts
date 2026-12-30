/** How a question to the owner is laid out. Every word that was passed in stays readable: only its shape changes. */
export interface Question { title: string; detail?: string; cancel: string; accept: string; place?: string }
export type Block = { kind: 'facts'; rows: [string, string][] } | { kind: 'text'; text: string } | { kind: 'code'; text: string }

const sentence = /[.!?。！？]$/
/** “Label · value” and “Label: value”, but never a sentence, a second separator or an address such as https://…. */
function fact(line: string): [string, string] | undefined {
  const [, label, value] = /^([^·:：]{1,28}?)(?: · |: |：\s?)(\S.*)$/.exec(line) ?? []
  return label?.trim() && value && !value.includes(' · ') && !sentence.test(value) && value.length <= 120 ? [label.trim(), value] : undefined
}

/**
 * Facts are looked for only before the first empty line. What follows one is a post, a query or longer paragraphs, which
 * are shown exactly as they are.
 */
export function layout({ title, detail = '', place }: Question): { title: string; blocks: Block[] } {
  const end = place ? ' · ' + place : ''
  const [head, ...rest] = detail.split(/\n[ \t]*\n/)
  const lines = head.split('\n').filter(line => line.trim())
  if (place && lines[0] === place) lines.shift()
  const blocks: Block[] = []
  for (const line of lines) {
    const row = fact(line), last = blocks.at(-1)
    if (!row) blocks.push({ kind: 'text', text: line })
    else if (last?.kind === 'facts') last.rows.push(row)
    else blocks.push({ kind: 'facts', rows: [row] })
  }
  const body = rest.join('\n\n').replace(/^\n+|\s+$/g, '')
  if (body) blocks.push(/^(?:SELECT|WITH)\s/i.test(body) ? { kind: 'code', text: body } : { kind: 'text', text: body })
  return { title: end && title.endsWith(end) && title.length > end.length ? title.slice(0, -end.length) : title, blocks }
}

// Adds one public identifier to a product's launch.yaml and leaves every other character as it is: comments, order and
// quotes belong to the owner. The result is read again, and unless it says exactly the old content plus the new value,
// nothing is written.
import { randomUUID } from 'node:crypto'
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { JSON_SCHEMA, load } from 'js-yaml'
import { boundedFile } from '../release/manifest'

type Fields = Record<string, unknown>
const isMap = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value)
const unset = (value: unknown) => value === undefined || value === null || value === '' || (typeof value === 'string' && value.startsWith('TODO('))

/** The text with `path` set to `value`, the same text when it already says so, or nothing when this file needs a person. */
export function withValue(text: string, path: string[], value: string): string | undefined {
  const before = load(text, { schema: JSON_SCHEMA })
  if (!isMap(before)) return
  let at: unknown = before
  for (const key of path) at = isMap(at) ? at[key] : undefined
  if (at === value) return text
  if (!unset(at)) return
  const end = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/)
  let start = 0, stop = lines.length, indent = ''
  const depthOf = (line: string) => /^ */.exec(line)![0].length
  const filled = (line: string) => /^\s*[^\s#]/.test(line)
  const quoted = JSON.stringify(value)
  let done = false
  for (let i = 0; i < path.length && !done; i++) {
    const last = i === path.length - 1
    const row = lines.findIndex((line, n) => n >= start && n < stop && new RegExp('^' + indent + path[i] + ':(?:\\s|$)').test(line))
    if (row < 0) {
      // The rest of the path is new. It goes to the end of the block it belongs to.
      let to = stop
      while (to > start && !filled(lines[to - 1])) to--
      lines.splice(to, 0, ...path.slice(i).map((key, n) => indent + '  '.repeat(n) + key + ':' + (i + n === path.length - 1 ? ' ' + quoted : '')))
      done = true
    } else if (last) {
      lines[row] = indent + path[i] + ': ' + quoted
      done = true
    } else {
      if (/:\s*(?:\{\s*\}|null|~)?\s*$/.test(lines[row])) lines[row] = indent + path[i] + ':'
      else if (!/:\s*#/.test(lines[row])) return
      start = row + 1
      let next = start
      while (next < stop && (!filled(lines[next]) || depthOf(lines[next]) > indent.length)) next++
      stop = next
      const child = lines.slice(start, stop).find(filled)
      indent = child ? ' '.repeat(depthOf(child)) : indent + '  '
    }
  }
  const result = lines.join(end) + end
  const wanted = structuredClone(before)
  let place: Fields = wanted
  for (const key of path.slice(0, -1)) place = (isMap(place[key]) ? place[key] : place[key] = {}) as Fields
  place[path.at(-1)!] = value
  try { return isDeepStrictEqual(load(result, { schema: JSON_SCHEMA }), wanted) ? result : undefined } catch { return }
}

export function addToLaunch(file: string, path: string[], value: string): void {
  const text = boundedFile(file)
  const next = withValue(text, path, value)
  if (next === undefined) throw new Error('Planaria could not change launch.yaml safely. Add the line yourself, then check again.')
  if (next === text) return
  const temp = file + '.' + randomUUID()
  try { writeFileSync(temp, next, { flag: 'wx' }); renameSync(temp, file) } finally { rmSync(temp, { force: true }) }
}

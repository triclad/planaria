// Reads a finished Android App Bundle the way Google does: from the file itself. A bundle is a zip whose manifest is
// a protocol buffer (aapt.pb.XmlNode), so a small reader for each is enough and no extra tool has to be downloaded.
import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { pageSize, type BundleFacts } from '../domain/play'

const bad = () => new Error('Not a readable Android App Bundle')

/** Names in the zip's directory, each with a way to read its contents. */
export function zipEntries(zip: Buffer): Map<string, () => Buffer> {
  // The directory's address stands at the end of the file, before a comment of up to 64 KB.
  let end = zip.length - 22
  while (end >= 0 && end > zip.length - 65_558 && zip.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) throw bad()
  const entries = new Map<string, () => Buffer>()
  let at = zip.readUInt32LE(end + 16)
  for (let left = zip.readUInt16LE(end + 10); left; left--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw bad()
    const method = zip.readUInt16LE(at + 10), packed = zip.readUInt32LE(at + 20), size = zip.readUInt32LE(at + 24)
    const names = zip.readUInt16LE(at + 28), start = zip.readUInt32LE(at + 42)
    entries.set(zip.toString('utf8', at + 46, at + 46 + names), () => {
      const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28)
      const body = zip.subarray(from, from + packed)
      if (method === 0) return body
      if (method !== 8) throw bad()
      return inflateRawSync(body, { maxOutputLength: Math.max(size, 1) })
    })
    at += 46 + names + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return entries
}

type Field = { id: number; bytes?: Buffer; value?: number }
function fields(data: Buffer): Field[] {
  const out: Field[] = []
  let at = 0
  const varint = () => {
    let value = 0, scale = 1
    for (;;) {
      if (at >= data.length) throw bad()
      const byte = data[at++]
      value += (byte & 127) * scale
      if (byte < 128) return value
      scale *= 128
    }
  }
  while (at < data.length) {
    const tag = varint(), id = Math.floor(tag / 8), kind = tag % 8
    if (kind === 0) out.push({ id, value: varint() })
    else {
      const size = kind === 2 ? varint() : kind === 5 ? 4 : kind === 1 ? 8 : NaN
      if (!(at + size <= data.length)) throw bad()
      out.push({ id, bytes: data.subarray(at, at + size) })
      at += size
    }
  }
  return out
}
interface Element { name: string; attributes: Record<string, string>; children: Element[] }
// XmlNode { element = 1 } · XmlElement { name = 3, attribute = 4, child = 5 } · XmlAttribute { name = 2, value = 3 }
function element(node: Buffer): Element | undefined {
  const body = fields(node).find(f => f.id === 1)?.bytes
  if (!body) return
  const parts = fields(body)
  const text = (of: Field[], id: number) => of.find(f => f.id === id)?.bytes?.toString('utf8') ?? ''
  return {
    name: text(parts, 3),
    attributes: Object.fromEntries(parts.filter(f => f.id === 4 && f.bytes).map(f => { const a = fields(f.bytes!); return [text(a, 2), text(a, 3)] })),
    children: parts.filter(f => f.id === 5 && f.bytes).map(f => element(f.bytes!)).filter(e => e !== undefined)
  }
}

/** Whether every loadable part of a 64-bit library is laid out for 16 KB pages. */
function widePages(library: Buffer): boolean {
  if (library.length < 64 || library.readUInt32BE(0) !== 0x7f454c46 || library[4] !== 2) return true
  const table = Number(library.readBigUInt64LE(32)), size = library.readUInt16LE(54), count = library.readUInt16LE(56)
  for (let n = 0; n < count; n++) {
    const row = table + n * size
    if (row + 56 > library.length) return true
    if (library.readUInt32LE(row) === 1 && library.readBigUInt64LE(row + 48) < BigInt(pageSize)) return false
  }
  return true
}

export function readBundle(file: string): BundleFacts {
  const entries = zipEntries(readFileSync(file))
  const source = entries.get('base/manifest/AndroidManifest.xml')
  const root = source && element(source())
  if (root?.name !== 'manifest') throw bad()
  const inside = (name: string) => root.children.filter(e => e.name === name)
  const app = inside('application')[0]?.attributes ?? {}
  const appId = root.attributes.package ?? ''
  const minimum = Number(inside('uses-sdk')[0]?.attributes.minSdkVersion) || 1
  return {
    appId, version: Number(root.attributes.versionCode) || 0,
    targetApi: Number(inside('uses-sdk')[0]?.attributes.targetSdkVersion) || minimum,
    debuggable: app.debuggable === 'true' || app.testOnly === 'true',
    // A permission in the app's own name is a private detail of Android's libraries, not something a person is asked.
    permissions: [...new Set(inside('uses-permission').map(e => e.attributes.name).filter(name => name && !name.startsWith(appId + '.')))].sort(),
    smallPages: [...entries].filter(([name, read]) => /\/lib\/(?:arm64-v8a|x86_64)\/[^/]+\.so$/.test(name) && !widePages(read())).map(([name]) => name.split('/').at(-1)!)
  }
}

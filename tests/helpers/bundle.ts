// Builds a small Android App Bundle by hand: a zip with a protocol-buffer manifest, as Android's own tools write it.
import { crc32, deflateRawSync } from 'node:zlib'

const varint = (value: number): number[] => value < 128 ? [value] : [(value % 128) | 128, ...varint(Math.floor(value / 128))]
const field = (id: number, data: Buffer | string) => { const bytes = Buffer.from(data); return Buffer.concat([Buffer.from([...varint(id * 8 + 2), ...varint(bytes.length)]), bytes]) }
const element = (name: string, attributes: Record<string, string>, children: Buffer[] = []): Buffer => field(1, Buffer.concat([field(3, name),
  // Resource number 0x0101021b as a varint, a source line and a compiled item, which a reader has to step over.
  ...Object.entries(attributes).map(([key, value]) => field(4, Buffer.concat([field(1, 'http://schemas.android.com/apk/res/android'), field(2, key), field(3, value), Buffer.from([5 * 8, ...varint(0x0101021b)]), field(6, 'x')]))),
  ...children.map(child => field(5, child))]))

export function zip(files: Record<string, Buffer>): Buffer {
  const bodies: Buffer[] = [], rows: Buffer[] = []
  let at = 0
  for (const [name, data] of Object.entries(files)) {
    const stored = name.endsWith('.so'), packed = stored ? data : deflateRawSync(data)
    const shared = Buffer.alloc(26)
    shared.writeUInt16LE(20, 0); shared.writeUInt16LE(stored ? 0 : 8, 4); shared.writeUInt32LE(crc32(data), 10); shared.writeUInt32LE(packed.length, 14)
    shared.writeUInt32LE(data.length, 18); shared.writeUInt16LE(Buffer.byteLength(name), 22)
    const row = Buffer.alloc(46)
    row.writeUInt32LE(0x02014b50, 0); shared.copy(row, 6); row.writeUInt32LE(at, 42)
    const body = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), shared, Buffer.from(name), packed])
    rows.push(row, Buffer.from(name)); bodies.push(body); at += body.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(Buffer.concat(rows).length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...bodies, ...rows, end])
}
export function library(align: number): Buffer {
  const file = Buffer.alloc(64 + 56)
  file.writeUInt32BE(0x7f454c46, 0); file[4] = 2; file.writeBigUInt64LE(64n, 32); file.writeUInt16LE(56, 54); file.writeUInt16LE(1, 56)
  file.writeUInt32LE(1, 64); file.writeBigUInt64LE(BigInt(align), 64 + 48)
  return file
}
export interface Made { appId?: string; version?: number; target?: number; app?: Record<string, string>; permissions?: string[]; files?: Record<string, Buffer> }
export function bundle({ appId = 'app.paperkite.mobile', version = 1, target = 36, app = {}, permissions = [], files = {} }: Made = {}): Buffer {
  return zip({
    'BundleConfig.pb': Buffer.from('config'),
    'base/manifest/AndroidManifest.xml': element('manifest', { package: appId, versionCode: String(version), versionName: '1.0' }, [
      element('uses-sdk', { minSdkVersion: '26', targetSdkVersion: String(target) }), ...permissions.map(name => element('uses-permission', { name })), element('application', app)
    ]),
    // The stand-in for Google Play reads the number from this text, which is stored as it is.
    'base/lib/arm64-v8a/version.so': Buffer.from('version=' + version + ' '), ...files
  })
}

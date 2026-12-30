import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { expect, test } from 'vitest'

test('the Mac icon brings its own shape, and both the Dock and the package use it', () => {
  const png = readFileSync('resources/icon-mac.png'), data: Buffer[] = []
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 1024])
  // Eight bits for each of red, green, blue and transparency.
  expect([png[24], png[25]]).toEqual([8, 6])
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at))
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))
  const raw = inflateSync(Buffer.concat(data)), width = 1024 * 4
  // Undo the row filters of the PNG format, then look at the transparency of single points.
  const rows: Buffer[] = []
  for (let y = 0; y < 1024; y++) {
    const kind = raw[y * (width + 1)], row = Buffer.from(raw.subarray(y * (width + 1) + 1, (y + 1) * (width + 1))), above = rows[y - 1]
    for (let x = 0; x < width; x++) {
      const a = x < 4 ? 0 : row[x - 4], b = above?.[x] ?? 0, c = x < 4 ? 0 : above?.[x - 4] ?? 0, p = a + b - c
      const near = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c
      row[x] += [0, a, b, (a + b) >> 1, near][kind]
    }
    rows.push(row)
  }
  const solid = (x: number, y: number) => rows[y][x * 4 + 3]
  expect([solid(0, 0), solid(512, 90), solid(90, 512), solid(110, 110), solid(913, 913)]).toEqual([0, 0, 0, 0, 0])
  expect([solid(512, 104), solid(104, 512), solid(919, 512), solid(512, 919)]).toEqual([255, 255, 255, 255])
  const main = readFileSync('src/main/index.ts', 'utf8')
  expect(main).toContain("process.platform === 'darwin' ? 'icon-mac.png'")
  // Setting it in a packed app would replace the icon that macOS draws.
  expect(main.match(/setIcon\(/g)).toHaveLength(1)
  expect(main).toContain('!app.isPackaged) app.dock?.setIcon(')
  expect(readFileSync('electron-builder.yml', 'utf8')).toMatch(/^mac:\n {2}files: \[package\.json, resources\/icon-mac\.png,[\s\S]*?icon: resources\/icon-mac\.png/m)
})

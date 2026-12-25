// Produce release.json fragments locally. No upload, credential lookup or changes to the website.
import { createHash } from 'node:crypto'
import { createReadStream, lstatSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { updateName, validAsset } from '../src/main/domain/update-asset.ts'
import { isReleaseVersion } from '../src/main/domain/updates.ts'

export function validateDesktopUpdates(release) {
  for (const [target, row, version] of [['windows', release.windows, release.windows?.version],
    ['deb', release.linux, release.linux?.version], ['appimage', release.linux?.also, release.linux?.version]]) {
    if (row?.update === undefined) continue
    if (!isReleaseVersion(version) || !validAsset(row.update, target, version) ||
        row.url !== row.update.url || !/^[a-f0-9]{64}$/.test(row.sha256) ||
        row.size !== displaySize(row.update.size)) throw new Error('Mismatched desktop update for ' + target + '.')
  }
}

const displaySize = size => (size / 1048576).toFixed(1) + ' MB'

export async function desktopRelease(system, folder, version, base) {
  if (!['windows', 'linux'].includes(system) || !isReleaseVersion(version) ||
      typeof base !== 'string' || !base.endsWith('/') || new URL(base).href !== base || /[?#]/.test(base))
    throw new Error('Use windows or linux, a package folder and the direct HTTPS folder ending in /.')
  const entry = async target => {
    const name = updateName(target, version)
    const path = join(folder, name)
    const stat = lstatSync(path)
    if (!stat.isFile() || !stat.size || stat.size > 2_000_000_000) throw new Error('Invalid package file.')
    const checksum = createHash('sha256'), digest = createHash('sha512')
    let size = 0
    for await (const block of createReadStream(path)) {
      size += block.length
      checksum.update(block)
      digest.update(block)
    }
    if (size !== stat.size) throw new Error('Package changed during verification.')
    const url = base + name
    return { url, size: displaySize(size), sha256: checksum.digest('hex'),
      update: { version, url, size, sha512: digest.digest('base64') } }
  }
  const release = system === 'windows'
    ? { windows: { version, ...await entry('windows') } }
    : { linux: { version, updating: false, ...await entry('deb'), also: await entry('appimage') } }
  validateDesktopUpdates(release)
  return release
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , system, folder, base] = process.argv
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  console.log(JSON.stringify(await desktopRelease(system, folder, version, base), null, 2))
}

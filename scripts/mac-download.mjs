// Keep the public link and the exact tested DMG together. The acceptance record stays outside site/.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { privateFolder, readJson, saveFile } from './assisted-trial.mjs'
import { updateName, validAsset } from '../src/main/domain/update-asset.ts'
import { validateDesktopUpdates } from './desktop-updates.mjs'
import { releaseBlockers } from './release-policy.mjs'

const evidence = 'releases/mac.json'
export function downloadAddress(input) {
  const address = new URL(input)
  if (address.protocol !== 'https:' || address.username || address.password || address.port ||
      address.search || address.hash || !address.pathname.endsWith('.dmg') || address.href !== input)
    throw new Error('Use a direct public HTTPS DMG URL without credentials, query parameters or redirects.')
  return address.href
}

export function validateDownload(release, proof) {
  validateDesktopUpdates(release)
  if (release.url === '') {
    if (release.update !== undefined) throw new Error('Remove the update when withdrawing the Mac download.')
    return
  }
  const report = proof?.report
  const candidate = report?.candidate
  if (candidate?.update || release.update !== undefined) {
    const asset = release.update
    if (!candidate?.update || !validAsset(asset, 'mac', candidate.version) || asset.url !== proof?.updateUrl ||
        asset.size !== candidate.update.size || asset.sha512 !== candidate.update.sha512)
      throw new Error('In-app update does not match the approved build.')
  }
  if (downloadAddress(release.url) !== proof?.url || !candidate || Object.keys(proof).length !== (candidate.update ? 4 : 3) ||
      release.version !== candidate.version || release.sha256 !== candidate.packageSha256 ||
      !Number.isSafeInteger(proof.bytes) || proof.bytes < 1 || release.size !== displaySize(proof.bytes) ||
      releaseBlockers(report, candidate).length) throw new Error('Mac download is missing matching acceptance evidence.')
}

const displaySize = bytes => (bytes / 1048576).toFixed(1) + ' MB'

// A release owner supplies the public URL explicitly. Never fetch a URL from a pull request in CI.
export async function verifyDownload(url, bytes, sha256, get = fetch) {
  return verifyBytes(downloadAddress(url), bytes, 'sha256', sha256, get)
}

async function verifyBytes(url, bytes, algorithm, digest, get) {
  const response = await get(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(180000) })
  if (response.status !== 200 || !response.body) throw new Error('The release file is not available to visitors.')
  const hash = createHash(algorithm)
  let read = 0
  for await (const chunk of response.body) {
    read += chunk.length
    if (read > bytes) throw new Error('The download exceeds the tested file size.')
    hash.update(chunk)
  }
  if (read !== bytes || hash.digest(algorithm === 'sha256' ? 'hex' : 'base64') !== digest) throw new Error('The public file differs from the tested build.')
}

export function stagedDownload(current, url, bytes, report, updateUrl) {
  const { version, packageSha256: sha256 } = report.candidate
  const release = { ...current, updating: false, url, version, size: displaySize(bytes), sha256 }
  const proof = { url, bytes, report }
  delete release.update
  if (report.candidate.update) {
    proof.updateUrl = updateUrl ?? new URL(updateName('mac', version), url).href
    release.update = { version, url: proof.updateUrl, ...report.candidate.update }
  }
  validateDownload(release, proof)
  return { release, proof }
}

export async function stageDownload(url, dmg, report, save, updateUrl) {
  const bytes = lstatSync(dmg).size
  const { release: pending } = stagedDownload({}, url, bytes, report, updateUrl)
  await verifyDownload(url, bytes, report.candidate.packageSha256)
  if (pending.update) await verifyBytes(pending.update.url, pending.update.size, 'sha512', pending.update.sha512, fetch)
  // Write only after re-checking the candidate and the owner record under the local release lock.
  save(() => {
    const path = 'site/release.json'
    const { release, proof } = stagedDownload(readJson(path), url, bytes, report, updateUrl)
    privateFolder('releases')
    saveFile(evidence, JSON.stringify(proof, null, 2) + '\n')
    saveFile(path, JSON.stringify(release, null, 2) + '\n')
    console.log('Review site/release.json and releases/mac.json locally. Nothing was deployed.')
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const release = readJson(process.argv[2] ?? 'site/release.json')
  validateDownload(release, release.url && existsSync(evidence) ? readJson(evidence, 32768) : undefined)
  console.log(release.url ? 'PASS · Mac link matches acceptance' : 'PASS · No public Mac link')
}

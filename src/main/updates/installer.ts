import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { Provider, type AppUpdater, type UpdateCheckResult } from 'electron-updater'
import type { ProviderRuntimeOptions } from 'electron-updater/out/providers/Provider'
import type { Asset } from './feed'

export interface Installer {
  download(asset: Asset, progress: (percent: number) => void, signal: AbortSignal): Promise<void>
  verify(asset: Asset): Promise<void>
  install(onError: () => void): void
}

/** Only a response from the fixed site feed can construct this provider. No second, mutable latest.yml. */
export function approvedProvider(asset: Asset) {
  const file = { url: asset.url, size: asset.size, sha512: asset.sha512 }
  return class ApprovedRelease extends Provider<UpdateCheckResult['updateInfo']> {
    constructor(_config: unknown, _updater: unknown, runtime: ProviderRuntimeOptions) { super(runtime) }
    async getLatestVersion() {
      return { version: asset.version, files: [file], path: file.url, sha512: file.sha512, releaseDate: '' }
    }
    resolveFiles() { return [{ url: new URL(file.url), info: file }] }
  }
}

/** Check the cached file again immediately before restart, after any time spent working. */
export async function verifyArtifact(file: string, asset: Asset) {
  const info = await lstat(file)
  if (!info.isFile() || info.size !== asset.size) throw new Error('Update package changed.')
  const hash = createHash('sha512')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  if (hash.digest('base64') !== asset.sha512) throw new Error('Update package changed.')
}

/** Electron's platform installers own the replacement, signature checks and relaunch. */
export function nativeInstaller(updater: AppUpdater): Installer {
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.autoRunAppAfterInstall = true
  updater.allowDowngrade = false
  updater.disableWebInstaller = true
  updater.disableDifferentialDownload = true
  updater.logger = null
  let file: string | undefined
  let failed: (() => void) | undefined
  updater.on('error', () => { failed?.(); failed = undefined })
  return {
    async download(asset, report, signal) {
      file = undefined
      failed = undefined
      // Do not follow redirects, send browser cookies or accept differential metadata.
      updater.netSession.webRequest.onBeforeRequest((details, done) => done({ cancel: details.url !== asset.url }))
      updater.setFeedURL({ provider: 'custom', updateProvider: approvedProvider(asset) })
      const result = await updater.checkForUpdates()
      signal.throwIfAborted()
      if (!result?.isUpdateAvailable || result.updateInfo.version !== asset.version) throw new Error('No approved update.')
      const progress = ({ transferred }: { transferred: number }) => {
        if (transferred > asset.size) result.cancellationToken?.cancel()
        report(Math.min(99, Math.floor(100 * transferred / asset.size)))
      }
      const cancel = () => result.cancellationToken?.cancel()
      signal.addEventListener('abort', cancel, { once: true })
      updater.on('download-progress', progress)
      try {
        const [path] = await updater.downloadUpdate(result.cancellationToken)
        signal.throwIfAborted()
        await verifyArtifact(path, asset)
        file = path
      } finally {
        signal.removeEventListener('abort', cancel)
        updater.removeListener('download-progress', progress)
      }
    },
    async verify(asset) {
      if (!file) throw new Error('Download the update first.')
      try { await verifyArtifact(file, asset) }
      catch (error) { file = undefined; throw error }
    },
    install(onError) {
      if (!file) throw new Error('Download the update first.')
      file = undefined
      failed = onError
      updater.quitAndInstall(false, true)
    }
  }
}

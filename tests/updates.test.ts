import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DebUpdater, type AppUpdater } from 'electron-updater'
import type { SessionInfo } from '../src/main/domain/model'
import { updateName, type Target } from '../src/main/domain/update-asset'
import { isReleaseVersion, newer, type ToolVersion } from '../src/main/domain/updates'
import { fetchOffer, offer, publicText, releaseUrl, updateTarget, type Asset } from '../src/main/updates/feed'
import { approvedProvider, nativeInstaller, verifyArtifact } from '../src/main/updates/installer'
import { restartNotice, UpdateCenter, type UpdateHost } from '../src/main/updates/center'

const version = '1.4.9', latest = '1.4.10'
const asset = (target: Target = 'mac', build = latest): Asset => ({ version: build, size: 3,
  url: 'https://downloads.planaria.dev/' + updateName(target, build),
  sha512: createHash('sha512').update('zip').digest('base64') })
const mac = { version: latest, url: 'https://downloads.planaria.dev/app.dmg', update: asset() }
const available = () => offer(mac, version, 'mac')
const roots: string[] = []
function directory() {
  const root = mkdtempSync(join(tmpdir(), 'planaria-update-'))
  roots.push(root)
  return root
}
afterEach(() => {
  vi.useRealTimers()
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('approved update channel', () => {
  it('orders stable and numeric previews and never offers a downgrade to the current app', () => {
    for (const invalid of ['1.0', '1.2.3\n', '01.4.9', '1.4.2-preview', '2.0.0+x', 3]) expect(isReleaseVersion(invalid)).toBe(false)
    expect(newer('1.4.10', version)).toBe(true)
    expect(newer('1.0.0-preview.10', '1.0.0-preview.9')).toBe(true)
    expect(newer('1.0.0', '1.0.0-preview.10')).toBe(true)
    expect(newer('1.0.0-preview.10', '1.0.0')).toBe(false)
    expect(offer(mac, latest, 'mac').state.stage).toBe('current')
    expect(offer(mac, '2.0.0', 'mac').asset).toBeUndefined()
    expect(offer({ ...mac, version: '2.0.0-preview.1' }, version, 'mac').asset).toBeUndefined()
    expect(offer(mac, version, 'mac').asset).toEqual(asset())
    expect(offer({ ...mac, updating: true }, version, 'mac').state.stage).toBe('paused')
    expect(offer({ ...mac, url: '' }, version, 'mac').asset).toBeUndefined()
    expect(offer({ version: latest, url: mac.url }, version, 'mac').state.stage).toBe('manual')
    expect(offer({}, version).state.stage).toBe('unsupported')
  })

  it('selects only matching platform artifacts, and keeps unsupported package types out', () => {
    const entry = (platform: Target) => ({ version: latest, url: asset(platform).url, update: asset(platform) })
    const releases = { ...mac, windows: entry('windows'), linux: { ...entry('deb'), also: entry('appimage') } }
    for (const target of ['mac', 'windows', 'deb', 'appimage'] as const)
      expect(offer(releases, version, target).asset).toEqual(asset(target))
    expect(updateTarget('darwin', 'arm64')).toBe('mac')
    expect(updateTarget('darwin', 'x64')).toBeUndefined()
    expect(updateTarget('linux', 'x64', { SNAP: '1' })).toBeUndefined()
    expect(updateTarget('linux', 'x64', { APPIMAGE: 'test' })).toBe('appimage')
    expect(updateTarget('linux', 'x64', {})).toBe('deb')
    expect(updateTarget('win32', 'x64')).toBe('windows')
    expect(() => offer({ windows: { ...entry('windows'), url: 'https://other.invalid/setup.exe' } }, version, 'windows')).toThrow()
  })

  it('rejects unexpected hosts, redirects in the URL, malformed digests, oversized files and version substitution', () => {
    const { url } = asset()
    for (const change of [
      { url: url.replace('https:', 'http:') }, { url: url.replace('downloads.', 'other.') },
      { url: url.replace('downloads.', 'user:password@downloads.') }, { url: url + '?private' }, { url: url + '#' },
      { url: url.replace('/Planaria-', '/abc/../Planaria-') }, { url: url.replace('arm64', 'x64') },
      { url: url.replace(latest, version) }, { sha512: 'incorrect' }, { size: -1 }, { size: 3e9 }, { size: '1' },
      { version }, { installer: 'unapproved' }
    ]) expect(() => offer({ ...mac, update: { ...asset(), ...change } }, version, 'mac')).toThrow()
    for (const wrong of [null, {}, [], { version: 8, url }, { ...mac, updating: 'yes' }])
      expect(() => offer(wrong, version, 'mac')).toThrow()
  })

  it('checks only the fixed HTTPS feed, limits the stream and sends no account metadata', async () => {
    const get = vi.fn(async () => new Response(JSON.stringify(mac)))
    expect(await fetchOffer(get, version, 'mac')).toEqual(available())
    expect(get).toHaveBeenCalledWith(releaseUrl, expect.objectContaining({ credentials: 'omit', redirect: 'error', cache: 'no-store' }))
    await expect(publicText(get, releaseUrl, new AbortController().signal, 6)).rejects.toThrow()
    await expect(fetchOffer(async () => new Response('denied', { status: 403 }), version, 'mac')).rejects.toThrow()
    await expect(fetchOffer(async () => new Response('<html>'), version, 'mac')).rejects.toThrow()
  })

  it('runs the actual Electron updater provider and cache, leaving replacement behind explicit confirmation', async () => {
    const root = directory()
    const data = asset('deb')
    const adapter = { version, name: 'planaria-test', isPackaged: true, appUpdateConfigPath: join(process.cwd(), 'resources/app-update.yml'),
      userDataPath: root, baseCachePath: root, whenReady: async () => {}, relaunch: vi.fn(), quit: vi.fn(), onQuit: vi.fn() }
    const client = new DebUpdater(null, adapter)
    const replace = vi.spyOn(client, 'quitAndInstall').mockImplementation(() => {})
    const fetch = vi.fn(async (url: URL, path: string, options: { sha512: string; onProgress(value: { transferred: number }): void }) => {
      expect(path.startsWith(join(root, 'planaria-updater', 'pending'))).toBe(true)
      expect(url.href).toBe(data.url)
      expect(options.sha512).toBe(data.sha512)
      options.onProgress({ transferred: 2 })
      writeFileSync(path, 'zip')
    })
    Object.defineProperties(client, {
      netSession: { value: { webRequest: { onBeforeRequest: vi.fn() } } },
      httpExecutor: { value: { download: fetch } }
    })
    const install = nativeInstaller(client)
    const progress = vi.fn()
    await install.download(data, progress, new AbortController().signal)
    expect(fetch).toHaveBeenCalledOnce()
    expect(progress).toHaveBeenCalledWith(66)
    expect(adapter.quit).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    await install.verify(data)
    const error = vi.fn()
    install.install(error)
    expect(replace).toHaveBeenCalledWith(false, true)
    expect(() => install.install(vi.fn())).toThrow()
    expect(replace).toHaveBeenCalledOnce()
    client.emit('error', new Error('fixture failure'))
    expect(error).toHaveBeenCalledOnce()
  })

  it('restricts the Electron provider to the approved ZIP, which must match before download completion and restart', async () => {
    const file = join(directory(), 'test.zip')
    writeFileSync(file, 'zip')
    await verifyArtifact(file, asset())
    const provider = new (approvedProvider(asset()))({}, {}, { platform: 'darwin', isUseMultipleRangeRequest: false, executor: {} as never })
    expect((await provider.getLatestVersion()).version).toBe(latest)
    expect(provider.resolveFiles()[0].url.href).toBe(asset().url)
    const client = Object.assign(new EventEmitter(), {
      netSession: { webRequest: { onBeforeRequest: vi.fn() } }, setFeedURL: vi.fn(),
      checkForUpdates: vi.fn(async () => ({ isUpdateAvailable: true, updateInfo: mac, cancellationToken: { cancel: vi.fn() } })),
      downloadUpdate: vi.fn(async () => [file]), quitAndInstall: vi.fn()
    })
    const install = nativeInstaller(client as unknown as AppUpdater)
    expect(client).toMatchObject({ autoInstallOnAppQuit: false, autoDownload: false, allowDowngrade: false, disableWebInstaller: true })
    await install.download(asset(), vi.fn(), new AbortController().signal)
    expect(client.quitAndInstall).not.toHaveBeenCalled()
    const listener = client.netSession.webRequest.onBeforeRequest.mock.calls[0][0]
    for (const url of [asset().url, 'https://different.invalid/file.zip']) {
      const done = vi.fn()
      listener({ url }, done)
      expect(done).toHaveBeenCalledWith({ cancel: url !== asset().url })
    }
    await install.verify(asset())
    writeFileSync(file, 'bad')
    await expect(install.verify(asset())).rejects.toThrow()
    expect(() => install.install(vi.fn())).toThrow()
    await expect(install.download(asset(), vi.fn(), new AbortController().signal)).rejects.toThrow()
    writeFileSync(file, 'bad-length')
    await expect(verifyArtifact(file, asset())).rejects.toThrow()
    expect(() => install.install(vi.fn())).toThrow()
    expect(client.quitAndInstall).not.toHaveBeenCalled()
  })
})

function fixture(change: Partial<UpdateHost> = {}, automatic = false) {
  const verify = vi.fn(async () => {}), install = vi.fn(), download = vi.fn(async () => {})
  const offer = vi.fn(async () => available())
  const item: ToolVersion = { id: 'codex', state: 'available', source: 'npm', installed: '1.0.0', latest: '1.1.0' }
  const operation = { file: '/bin/npm', command: 'npm install --global @openai/codex@1.1.0', fingerprint: 'one', args: [], scope: 'system' as const }
  const host: UpdateHost = { version, root: directory(), offer, busy: () => false, installer: () => ({ verify, install, download }),
    scan: vi.fn(async () => [item]), operation: () => operation, notify: vi.fn(), ...change }
  if (!automatic) writeFileSync(join(host.root, 'updates.json'), '{"automatic":false}')
  return { center: new UpdateCenter(host), offer, host, install, download, verify, operation }
}

describe('the update lifecycle', () => {
  it('honors automatic checks at startup and once a day, and persists opt-out', async () => {
    vi.useFakeTimers()
    const { center, host, offer, download, install } = fixture({ offer: undefined }, true)
    host.offer = offer
    offer.mockResolvedValue({ state: { stage: 'current', version } })
    center.schedule()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(offer).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(86400000)
    expect(offer).toHaveBeenCalledTimes(2)
    expect(download).not.toHaveBeenCalled()
    expect(install).not.toHaveBeenCalled()
    center.automatic(false)
    center.close()
    const reopened = new UpdateCenter(host)
    reopened.schedule()
    await vi.advanceTimersByTimeAsync(2 * 86400000)
    expect(offer).toHaveBeenCalledTimes(2)
    expect(reopened.snapshot().automatic).toBe(false)
    await reopened.check()
    expect(offer).toHaveBeenCalledTimes(3)
    expect(() => reopened.automatic('false')).toThrow()
    reopened.close()
  })

  it('downloads, announces the restart and installs a new version without being asked', async () => {
    vi.useFakeTimers()
    const { center, download, install, offer } = fixture({}, true)
    center.schedule()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(download).toHaveBeenCalledOnce()
    expect(center.snapshot().app).toMatchObject({ stage: 'ready', restartAt: Date.now() + restartNotice })
    await vi.advanceTimersByTimeAsync(restartNotice - 1)
    expect(install).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(offer).toHaveBeenCalledTimes(2)
    expect(install).toHaveBeenCalledOnce()
    center.close()
  })

  it('never restarts over running work, unsaved text or the owner’s “later”', async () => {
    vi.useFakeTimers()
    let busy = true
    const { center, install } = fixture({ busy: () => busy }, true)
    await center.check()
    await vi.advanceTimersByTimeAsync(3 * 3600_000)
    expect(center.snapshot().app).toMatchObject({ stage: 'ready', waiting: true })
    busy = false
    await vi.advanceTimersByTimeAsync(30_000)
    expect(center.snapshot().app.restartAt).toBeDefined()
    busy = true // Work that starts during the notice counts too.
    await vi.advanceTimersByTimeAsync(restartNotice)
    expect(center.snapshot().app.waiting).toBe(true)
    busy = false
    await vi.advanceTimersByTimeAsync(30_000)
    center.postpone('typing')
    await vi.advanceTimersByTimeAsync(119_000)
    expect(center.snapshot().app.restartAt).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1_000)
    center.postpone('later')
    await vi.advanceTimersByTimeAsync(4 * 3600_000 - 1)
    expect(install).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    center.automatic(false)
    await vi.advanceTimersByTimeAsync(86400000)
    expect(install).not.toHaveBeenCalled()
    expect(() => center.postpone('never')).toThrow()
    center.close()
  })

  it('tries again in an hour after a failed download, and says when this copy cannot update itself', async () => {
    vi.useFakeTimers()
    const { center, download, install } = fixture({}, true)
    download.mockRejectedValueOnce(new Error('offline'))
    await center.check()
    await vi.advanceTimersByTimeAsync(0)
    expect(center.snapshot().app).toMatchObject({ stage: 'available', error: 'download' })
    await vi.advanceTimersByTimeAsync(3600_000)
    expect(center.snapshot().app.stage).toBe('ready')
    center.close()
    const unsigned = fixture({ installer: () => undefined }, true)
    await unsigned.center.check()
    await vi.advanceTimersByTimeAsync(0)
    expect(unsigned.center.snapshot().app).toMatchObject({ stage: 'manual', error: 'signature' })
    unsigned.center.close()
    expect(install).not.toHaveBeenCalled()
  })

  it('reports progress, handles cancellation, and never races two downloads', async () => {
    const download = vi.fn(async (_item: Asset, report: (v: number) => void, signal: AbortSignal) => {
      report(32)
      await new Promise<void>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    })
    const { center } = fixture({ installer: () => ({ verify: vi.fn(), install: vi.fn(), download }) })
    await center.check()
    const pending = center.download()
    await center.download()
    expect(center.snapshot().app).toMatchObject({ stage: 'downloading', percent: 32 })
    center.cancel()
    await pending
    expect(download).toHaveBeenCalledTimes(1)
    expect(center.snapshot().app).toMatchObject({ stage: 'available', error: undefined })
    center.close()
  })

  it('rechecks the offer and blocks restart until work is finished and the user explicitly chooses it', async () => {
    const { center, host, install, verify, offer } = fixture()
    await center.restart()
    await center.check()
    await center.download()
    expect(center.snapshot().app.stage).toBe('ready')
    expect(install).not.toHaveBeenCalled()
    host.busy = () => true
    await center.restart()
    expect(center.snapshot().app.error).toBe('busy')
    expect(install).not.toHaveBeenCalled()
    host.busy = () => false
    await center.restart()
    expect(offer).toHaveBeenCalledTimes(2)
    expect(verify).toHaveBeenCalledWith(asset())
    expect(install).toHaveBeenCalledOnce()
    await center.restart()
    expect(install).toHaveBeenCalledOnce()
    install.mock.calls[0][0]()
    expect(center.snapshot().app.stage).toBe('failed')
    center.close()
  })

  it('rejects withdrawal, integrity failures, and an unsigned development launcher', async () => {
    for (const reason of ['withdrawn', 'modified', 'unsigned', 'unreachable']) {
      const { center, host, install, verify } = fixture()
      await center.check()
      if (reason === 'unsigned') host.installer = () => undefined
      await center.download()
      if (reason === 'withdrawn') host.offer = async () => offer({ updating: true }, version, 'mac')
      if (reason === 'modified') verify.mockRejectedValue(new Error('changed'))
      if (reason === 'unreachable') host.offer = async () => { throw new Error('offline') }
      await center.restart()
      expect(install).not.toHaveBeenCalled()
      expect(center.snapshot().app.error).toBe(({ unsigned: 'signature', withdrawn: 'changed', modified: 'install', unreachable: 'check' } as Record<string, string>)[reason])
      center.close()
    }
  })

  it('keeps tool results when Planaria is offline and does not expose untrusted error text', async () => {
    const { center } = fixture({ offer: async () => { throw Error('private value') } })
    await center.check()
    expect(center.snapshot().tools[0]?.action).toBe('upgrade')
    expect(center.snapshot().app.error).toBe('check')
    expect(JSON.stringify(center.snapshot())).not.toContain('private value')
    center.close()
  })

  it('binds each reviewed action to a window, current executable and one use with a short expiry', async () => {
    vi.useFakeTimers()
    const { center, operation, host } = fixture()
    await center.check()
    const launch = vi.fn(() => ({ id: 'authorized' } as SessionInfo))
    expect(() => center.prepare(1, 'bad')).toThrow()
    expect(() => center.prepare(1, 'managedWrangler')).toThrow()
    const expired = center.prepare(1, 'codex')
    await vi.advanceTimersByTimeAsync(120001)
    expect(() => center.execute(1, expired.token, launch)).toThrow()
    const stale = center.prepare(1, 'codex')
    operation.fingerprint = 'replacement'
    expect(() => center.execute(1, stale.token, launch)).toThrow()
    const review = center.prepare(1, 'codex')
    expect(() => center.execute(2, review.token, launch)).toThrow()
    expect(launch).not.toHaveBeenCalled()
    let finish!: (code: number) => void
    const result = center.execute(1, review.token, (id, command, done) => {
      expect(id).toBe('codex')
      expect(command.command).toEqual(review.command)
      finish = done
      return launch()
    })
    expect(result.id).toBe('authorized')
    expect(() => center.prepare(1, 'codex')).toThrow()
    finish(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(host.scan).toHaveBeenCalledTimes(2)
    expect(center.snapshot().last).toEqual({ id: 'codex', ok: false })
    expect(() => center.execute(1, review.token, launch)).toThrow()
    expect(launch).toHaveBeenCalledOnce()
    center.close()
  })
})

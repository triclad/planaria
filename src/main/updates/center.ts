import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isTool, type AppUpdate, type ToolId, type ToolPlan, type ToolVersion, type UpdateSnapshot } from '../domain/updates'
import type { SessionInfo } from '../domain/model'
import type { Installer } from './installer'
import type { Asset, Offer } from './feed'
import type { Operation } from './assist'

export interface UpdateHost {
  root: string
  version: string
  offer(): Promise<Offer>
  installer(): Installer | undefined
  busy(): boolean
  scan(signal: AbortSignal, all: boolean): Promise<ToolVersion[]>
  operation(row: ToolVersion): Operation | undefined
  notify(state: UpdateSnapshot): void
}

type Execute = (id: ToolId, command: Operation, finish: (code: number | null) => void) => SessionInfo
const minute = 60_000
const hour = 60 * minute
const day = 24 * hour
/** Long enough to read the notice and say "later". */
export const restartNotice = minute

/**
 * One controller for every desktop. Downloads, installations and approvals are never restored on launch.
 * With automatic updates on, a newer Planaria is downloaded, checked and installed without being asked for. It restarts
 * only when nothing runs, after a notice. Tools of the computer are different: the owner reviews each command.
 */
export class UpdateCenter {
  private value: UpdateSnapshot
  private asset?: Asset
  private installer?: Installer
  private automaticTimer?: NodeJS.Timeout
  private restartTimer?: NodeJS.Timeout
  private downloadTask?: AbortController
  private search?: AbortController
  private disposed = false
  private plans = new Map<number, { token: string; id: ToolId; fingerprint: string; expires: number }>()

  constructor(private host: UpdateHost) {
    let automatic = true
    try { automatic = JSON.parse(readFileSync(join(host.root, 'updates.json'), 'utf8')).automatic !== false } catch { /* default on */ }
    this.value = { automatic, scanning: false, tools: [], app: { version: host.version, stage: 'idle' } }
  }

  snapshot() { return this.value }
  private change(delta: Partial<UpdateSnapshot>) {
    this.value = { ...this.value, ...delta }
    if (!this.disposed) this.host.notify(this.value)
  }

  private app(delta: Partial<AppUpdate>) { this.change({ app: { ...this.value.app, ...delta } }) }

  schedule(delay = 15_000) {
    clearTimeout(this.automaticTimer)
    if (this.disposed || !this.value.automatic) return
    this.automaticTimer = setTimeout(() => { void this.check(false) }, delay)
    this.automaticTimer.unref()
  }

  automatic(value: unknown) {
    if (typeof value !== 'boolean') throw new Error('Invalid setting.')
    const tmp = join(this.host.root, randomUUID() + '.tmp')
    writeFileSync(tmp, JSON.stringify({ automatic: value }), { mode: 0o600, flag: 'wx' })
    renameSync(tmp, join(this.host.root, 'updates.json'))
    this.change({ automatic: value })
    if (!value) this.disarm()
    this.schedule(100)
  }

  private disarm() {
    clearTimeout(this.restartTimer)
    if (this.value.app.restartAt || this.value.app.waiting) this.app({ restartAt: undefined, waiting: undefined })
  }
  private later(delay: number) {
    clearTimeout(this.restartTimer)
    this.restartTimer = setTimeout(() => this.arm(), delay)
    this.restartTimer.unref()
  }
  /** Announce the restart, or wait for the work that is still running. */
  private arm() {
    clearTimeout(this.restartTimer)
    if (this.disposed || !this.value.automatic || this.value.app.stage !== 'ready') return
    if (this.value.running || this.host.busy()) {
      if (!this.value.app.waiting) this.app({ waiting: true, restartAt: undefined })
      this.later(minute / 2)
      return
    }
    this.app({ waiting: undefined, restartAt: Date.now() + restartNotice, error: undefined })
    this.restartTimer = setTimeout(() => {
      if (this.value.running || this.host.busy()) this.arm()
      else void this.restart().then(() => { if (this.value.app.stage === 'ready' && this.value.automatic) this.later(10 * minute) })
    }, restartNotice)
    this.restartTimer.unref()
  }
  /** 'typing': something unsaved is open, ask again soon. 'later': the owner said so. */
  postpone(reason: unknown) {
    if (reason !== 'typing' && reason !== 'later') throw new Error('Invalid setting.')
    if (this.value.app.stage !== 'ready' || !this.value.app.restartAt) return
    this.disarm()
    this.later(reason === 'later' ? 4 * hour : 2 * minute)
  }
  private async upgrade() {
    await this.download()
    if (this.value.app.stage === 'ready') this.arm()
    else if (this.value.app.error === 'download') this.schedule(hour)
  }

  async check(manual = true) {
    if (this.disposed || this.search) return
    if (this.value.running || this.downloadTask || this.value.app.stage === 'installing') {
      this.schedule(60_000)
      return
    }
    this.schedule(day)
    this.plans.clear()
    const task = this.search = new AbortController()
    const keep = this.value.app.stage === 'ready'
    this.change({ scanning: true, app: keep ? this.value.app : { version: this.host.version, stage: 'checking' } })
    const app = async () => {
      if (keep) return
      try {
        const offer = await this.host.offer()
        this.asset = offer.asset
        this.change({ app: offer.state })
      } catch {
        this.asset = undefined
        this.app({ stage: 'failed', error: 'check' })
        this.schedule(hour)
      }
    }
    const tools = async () => {
      try {
        const items = await this.host.scan(task.signal, manual)
        this.change({ tools: items.map(row => {
          let action: ToolVersion['action']
          try { if (this.host.operation(row)) action = row.state === 'missing' ? 'install' : 'upgrade' } catch { /* guide only */ }
          return { ...row, action }
        }) })
      } catch { this.change({ toolError: true }) }
    }
    this.change({ toolError: false })
    await Promise.all([app(), tools()])
    this.search = undefined
    this.change({ scanning: false, checked: Date.now() })
    if (!this.value.automatic) return
    if (this.value.app.stage === 'available') void this.upgrade()
    else if (this.value.app.stage === 'ready' && !this.value.app.restartAt && !this.value.app.waiting) this.arm()
  }

  /** Download exactly the version offered in the UI. Ignore double clicks and stale tabs. */
  async download() {
    const asset = this.asset
    if (!asset || this.downloadTask || this.value.app.stage !== 'available' || this.value.running || this.disposed) return
    const task = this.downloadTask = new AbortController()
    this.app({ stage: 'downloading', percent: 0, error: undefined })
    try {
      const installer = this.installer ??= this.host.installer()
      if (!installer) { this.app({ stage: 'manual', error: 'signature' }); return }
      await installer.download(asset, percent => {
        if (task === this.downloadTask && !task.signal.aborted && percent !== this.value.app.percent) this.app({ percent })
      }, task.signal)
      task.signal.throwIfAborted()
      this.app({ stage: 'ready', percent: 100 })
    } catch {
      this.app({ stage: 'available', percent: undefined, error: task.signal.aborted ? undefined : 'download' })
    } finally { this.downloadTask = undefined }
  }
  cancel() { this.downloadTask?.abort() }

  /** A release may have been withdrawn while the user was working. Check again before closing. */
  async restart() {
    const asset = this.asset
    const installer = this.installer
    if (!asset || !installer || this.value.app.stage !== 'ready' || this.disposed) return
    if (this.value.running || this.host.busy()) { this.app({ error: 'busy' }); return }
    clearTimeout(this.restartTimer)
    this.app({ stage: 'installing', error: undefined, restartAt: undefined, waiting: undefined })
    try {
      const current = await this.host.offer().catch(() => undefined)
      if (!current) { this.app({ stage: 'ready', error: 'check' }); return }
      if (current.asset?.version !== asset.version || current.asset.url !== asset.url ||
          current.asset.sha512 !== asset.sha512 || current.asset.size !== asset.size) {
        this.asset = undefined
        this.app({ stage: 'failed', error: 'changed' })
        return
      }
      await installer.verify(asset)
      if (this.disposed) return
      if (this.host.busy()) { this.app({ stage: 'ready', error: 'busy' }); return }
      installer.install(() => this.app({ stage: 'failed', error: 'install' }))
    } catch { this.app({ stage: 'failed', error: 'install' }) }
  }

  private canAssist() {
    return !this.disposed && !this.value.running && !this.value.scanning && !this.downloadTask && this.value.app.stage !== 'installing'
  }

  prepare(owner: number, id: unknown): ToolPlan {
    if (!isTool(id) || !this.canAssist()) throw new Error('Check again before installing.')
    const row = this.value.tools.find(tool => tool.id === id)
    const command = row?.action && this.host.operation(row)
    if (!command) throw new Error('Check again before installing.')
    const token = randomUUID()
    this.plans.set(owner, { id, token, fingerprint: command.fingerprint, expires: Date.now() + 120_000 })
    return { id, token, command: command.command, scope: command.scope }
  }

  execute(owner: number, token: unknown, run: Execute) {
    const plan = this.plans.get(owner)
    this.plans.delete(owner)
    if (!plan || plan.token !== token || !this.canAssist() || Date.now() >= plan.expires) throw new Error('Check again before installing.')
    const { id } = plan
    const row = this.value.tools.find(tool => tool.id === id)
    const command = row?.action && this.host.operation(row)
    if (!command || command.fingerprint !== plan.fingerprint) throw new Error('Check again before installing.')
    this.plans.clear()
    this.change({ running: id, last: undefined })
    try {
      return run(id, command, code => {
        this.change({ running: undefined, last: { id, ok: code === 0 } })
        if (!this.disposed) void this.check(false)
      })
    } catch (e) {
      this.change({ running: undefined, last: { id, ok: false } })
      throw e
    }
  }

  close() {
    this.disposed = true
    this.plans.clear()
    clearTimeout(this.automaticTimer)
    clearTimeout(this.restartTimer)
    this.cancel()
    this.search?.abort()
  }
}

// One Chrome window of Planaria's own, with its own data folder: the setup window of a profile, or the agent Chrome of a
// product. It is open in one of two ways:
//
//   yours     started like any Chrome. Nothing can control it, so a provider's sign-in page meets a person's browser.
//   operated  started with a debugging port, for the pages where an agent works.
//
// The two never overlap: Google may refuse a sign-in in a browser "controlled through software automation"
// (https://support.google.com/accounts/answer/7675428), and a Chromium started with --remote-debugging-port=0 does tell
// every page that it is automated (navigator.webdriver, measured with Chromium 156). Planaria does not hide that. It
// closes the window and opens it the other way. Sign-ins stay in the data folder, so they survive the change.
import { execFile, spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readlinkSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { assertNotDefaultDataDir, chromeExecutable, closeLane, ensureLane, probeLane, type LaneConfig, type RunningLane } from './lanes'
import { writeDownloadPrefs } from './folders'
import { sessionUrl } from './site-url'

export interface Running { pid: number; ended: Promise<void> }
export interface ChromeDeps {
  executable(): string
  spawn(file: string, args: string[]): Promise<Running>
  quit(pid: number): void
  alive(pid: number): boolean
  ensure: typeof ensureLane
  close: typeof closeLane
  probe: typeof probeLane
  /** Windows only: Chrome keeps a file of its data folder open for itself as long as it runs. */
  locked(dir: string): boolean
  pause(ms: number): Promise<void>
}
const missing = 'Google Chrome was not found. Install it and try again.'
export const chromeDeps: ChromeDeps = {
  executable: chromeExecutable,
  spawn: (file, args) => new Promise((resolve, reject) => {
    if (isAbsolute(file) && !existsSync(file)) { reject(new Error(missing)); return }
    const child = spawn(file, args, { detached: true, stdio: 'ignore' })
    const ended = new Promise<void>(done => child.once('exit', () => done()))
    child.once('error', (error: NodeJS.ErrnoException) => reject(new Error(error.code === 'ENOENT' ? missing : 'Could not open Google Chrome.')))
    child.once('spawn', () => { child.unref(); resolve({ pid: child.pid!, ended }) })
  }),
  // Both ask Chrome to close as if its owner had, so it saves its sign-ins first. Neither forces it.
  quit: pid => { if (process.platform === 'win32') execFile('taskkill', ['/PID', String(pid)], () => {}); else process.kill(pid, 'SIGTERM') },
  alive: pid => { try { process.kill(pid, 0); return true } catch { return false } },
  ensure: ensureLane, close: closeLane, probe: probeLane,
  locked: dir => {
    if (process.platform !== 'win32') return false
    try { closeSync(openSync(join(dir, 'lockfile'), 'r+')); return false } catch (error) { return (error as NodeJS.ErrnoException).code !== 'ENOENT' }
  },
  pause: ms => new Promise(done => setTimeout(done, ms))
}

const closeYourself = 'Close this Chrome window yourself, then go on. It may be asking you something.'
/** The window in which a person sets up the accounts of one profile. */
export const setupLane = (root: string): LaneConfig => ({ productId: 'setup', userDataDir: join(root, 'setup-chrome', 'chrome-data') })

export class ChromeWindow {
  private own?: number
  private queue: Promise<unknown> = Promise.resolve()
  constructor(private readonly lane: LaneConfig, private readonly deps: ChromeDeps = chromeDeps) { assertNotDefaultDataDir(lane.userDataDir) }
  /** One change at a time: two would fight over the same data folder. */
  private next<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work, work)
    this.queue = result.catch(() => {})
    return result
  }

  /** The process that holds the folder, when it was started without a port. Chrome names itself in SingletonLock. */
  private holder(): number | undefined {
    if (this.own && this.deps.alive(this.own)) return this.own
    this.own = undefined
    if (process.platform === 'win32') return
    try {
      const [, host, pid] = /^(.*)-(\d+)$/.exec(readlinkSync(join(this.lane.userDataDir, 'SingletonLock'))) ?? []
      return host === hostname() && this.deps.alive(Number(pid)) ? Number(pid) : undefined
    } catch { return }
  }

  /** Whether the window is open in the way an agent can control. */
  async isOperated() { return (await this.deps.probe(this.lane)).state === 'ours' }

  /** Open the window in the person's own way, with a page if one is given. */
  yours(address?: string) {
    return this.next(async () => {
      const url = address === undefined ? [] : [sessionUrl(address)]
      if (await this.isOperated()) {
        await this.deps.close(this.lane)
        await this.gone()
      }
      mkdirSync(this.lane.userDataDir, { recursive: true, mode: 0o700 })
      const before = this.holder()
      if (!before && !this.deps.locked(this.lane.userDataDir)) {
        rmSync(join(this.lane.userDataDir, 'DevToolsActivePort'), { force: true })
        if (this.lane.downloadDir) writeDownloadPrefs(this.lane.userDataDir, this.lane.downloadDir)
      }
      const { pid } = await this.deps.spawn(this.deps.executable(), ['--user-data-dir=' + this.lane.userDataDir, '--no-first-run', '--no-default-browser-check', ...url])
      // A window that is already open takes the page over, and the new process ends at once.
      this.own = before ?? pid
    })
  }
  /** Open the window for an agent and say where it can be reached. */
  operated(): Promise<RunningLane> {
    return this.next(async () => {
      if (!await this.isOperated()) {
        const pid = this.holder()
        if (pid) { this.deps.quit(pid); await this.gone() }
        // After a restart of Planaria, Windows does not say which process it is.
        else if (this.deps.locked(this.lane.userDataDir)) throw new Error(closeYourself)
      }
      this.own = undefined
      return this.deps.ensure(this.lane)
    })
  }
  private async gone() {
    for (let i = 0; i < 50; i++) {
      if (!this.holder() && !this.deps.locked(this.lane.userDataDir) && !await this.isOperated()) return
      await this.deps.pause(200)
    }
    throw new Error(closeYourself)
  }
  /** Close the window that can be controlled. One that the person has open stays. */
  endOperated() { return this.next(async () => { await this.deps.close(this.lane) }) }
}

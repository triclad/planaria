// Browser lanes: one Chrome per product, started by Planaria with its own data folder and a debugging port,
// so an agent session is handed exactly one browser (and the accounts signed in there) instead of
// guessing which Chrome or which profile is "the right one".
//
// Why a separate data folder: since Chrome 136, --remote-debugging-port is ignored when it points at Chrome's
// default data folder (https://developer.chrome.com/blog/remote-debugging-port). And --profile-directory is
// not a way to pick a profile for debugging: if a Chrome for that data folder is already running, the new
// command only asks the running Chrome to open a window and exits, so no new debugging port appears.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, posix, win32 } from 'node:path'
import { writeDownloadPrefs } from './folders'
import { isInside, pathsFor } from './paths'

export { isInside }

export interface LaneConfig {
  productId: string
  /** Planaria-owned Chrome data folder for this product. Sign-ins made in this window stay here. */
  userDataDir: string
  /** The account the user expects to be signed in here, e.g. the store console's email. Checked before acting. */
  expectedAccount?: string
  /** Where downloads started by hand in this Chrome go (set in Chrome's preferences before it starts). */
  downloadDir?: string
}

/** A lane whose Chrome is running: the port is the one Chrome reported for this data folder. */
export interface BrowserLane extends LaneConfig {
  port: number
}

export function laneDir(lanesRoot: string, productId: string): string {
  return join(lanesRoot, productId, 'chrome-data')
}

/** Chrome's own default data folders. Planaria never starts Chrome on these. */
export function defaultChromeDataDirs(platform: NodeJS.Platform = process.platform, home: string = homedir(), env: NodeJS.ProcessEnv = process.env): string[] {
  const p = pathsFor(platform)
  if (platform === 'darwin') {
    const base = p.join(home, 'Library', 'Application Support', 'Google')
    return ['Chrome', 'Chrome Beta', 'Chrome Dev', 'Chrome Canary'].map((c) => p.join(base, c)).concat(p.join(home, 'Library', 'Application Support', 'Chromium'))
  }
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || p.join(home, 'AppData', 'Local')
    return ['Chrome', 'Chrome Beta', 'Chrome Dev', 'Chrome SxS']
      .map((c) => p.join(local, 'Google', c, 'User Data'))
      .concat(p.join(local, 'Chromium', 'User Data'))
  }
  const config = env.XDG_CONFIG_HOME || p.join(home, '.config')
  return ['google-chrome', 'google-chrome-beta', 'google-chrome-unstable', 'chromium'].map((c) => p.join(config, c))
}

export function assertNotDefaultDataDir(dir: string, platform: NodeJS.Platform = process.platform, home: string = homedir(), env: NodeJS.ProcessEnv = process.env): void {
  for (const d of defaultChromeDataDirs(platform, home, env)) {
    if (isInside(d, dir, platform)) {
      throw new Error(`refusing to use Chrome's own data folder (${d}); a browser lane needs a Planaria data folder`)
    }
  }
}

/** Where Chrome usually is, most likely first. */
export function chromeCandidates(platform: NodeJS.Platform = process.platform, home: string = homedir(), env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform === 'darwin') {
    const app = 'Google Chrome.app/Contents/MacOS/Google Chrome'
    return [posix.join('/Applications', app), posix.join(home, 'Applications', app)]
  }
  if (platform === 'win32') {
    // Machine-wide installs (64- and 32-bit Program Files), then a per-user install under LOCALAPPDATA.
    const roots = [env.PROGRAMFILES || 'C:\\Program Files', env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', env.LOCALAPPDATA || win32.join(home, 'AppData', 'Local')]
    return roots.map((r) => win32.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'))
  }
  return ['google-chrome', 'google-chrome-stable', 'chromium']
}

/** PLANARIA_CHROME (any Chromium build) or the first installed Chrome. */
export function chromeExecutable(platform: NodeJS.Platform = process.platform, exists: (path: string) => boolean = existsSync): string {
  if (process.env.PLANARIA_CHROME) return process.env.PLANARIA_CHROME
  const candidates = chromeCandidates(platform)
  if (platform === 'darwin' || platform === 'win32') return candidates.find((c) => exists(c)) ?? candidates[0]
  // On Linux these are names on the search path. Chromium alone is enough for the agent's own browser.
  const folders = (process.env.PATH ?? '').split(':').filter((dir) => posix.isAbsolute(dir))
  return candidates.find((c) => folders.some((dir) => exists(posix.join(dir, c)))) ?? candidates[0]
}

/**
 * Port 0 lets Chrome pick a free port and makes it write <data folder>/DevToolsActivePort (port + browser
 * websocket path). With a fixed port Chrome writes no such file (checked with Chrome 160), and then nothing
 * proves that the browser answering on the port is this lane's. So the port is not fixed: the file is the
 * lane's address, and two lanes can never collide on a port.
 */
export function chromeArgs(lane: LaneConfig, extra: string[] = []): string[] {
  assertNotDefaultDataDir(lane.userDataDir)
  return [
    `--user-data-dir=${lane.userDataDir}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    ...extra
  ]
}

export function browserUrl(lane: { port: number }): string {
  return `http://127.0.0.1:${lane.port}`
}

/** <data folder>/DevToolsActivePort: the port on line 1, the browser's websocket path on line 2. */
export function readActivePort(userDataDir: string): { port: number; wsPath: string } | null {
  try {
    const [port, wsPath] = readFileSync(join(userDataDir, 'DevToolsActivePort'), 'utf8').split('\n')
    const n = Number(port)
    return Number.isInteger(n) && n > 0 && wsPath ? { port: n, wsPath: wsPath.trim() } : null
  } catch {
    return null
  }
}

export type Fetcher = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>

export type LaneProbe =
  | { state: 'down' } // no file, or nothing (or another browser) answers where the file points
  | { state: 'ours'; port: number; webSocketDebuggerUrl: string; browser: string }

/** Is this lane's Chrome running? Only if the browser at the file's port has the file's websocket path. */
export async function probeLane(lane: LaneConfig, fetcher: Fetcher = fetch as unknown as Fetcher): Promise<LaneProbe> {
  const active = readActivePort(lane.userDataDir)
  if (!active) return { state: 'down' }
  try {
    const res = await fetcher(`${browserUrl(active)}/json/version`)
    if (!res.ok) return { state: 'down' }
    const info = (await res.json()) as { webSocketDebuggerUrl?: string; Browser?: string }
    const ws = info.webSocketDebuggerUrl ?? ''
    return ws.endsWith(active.wsPath) ? { state: 'ours', port: active.port, webSocketDebuggerUrl: ws, browser: info.Browser ?? '' } : { state: 'down' }
  } catch {
    return { state: 'down' }
  }
}

export interface LaunchDeps {
  spawn: (file: string, args: string[]) => void | Promise<void>
  fetcher?: Fetcher
  sleep?: (ms: number) => Promise<void>
}

const noChrome = 'Google Chrome was not found. Install it and try again.'

/** Detached: the lane's Chrome outlives a session and Planaria itself, like the user's own browser. */
export const startDetached = (file: string, args: string[]): Promise<void> => new Promise((resolve, reject) => {
  const child = spawn(file, args, { detached: true, stdio: 'ignore' })
  // Without this listener a missing program would end in a crash message of the whole app.
  child.once('error', (error: NodeJS.ErrnoException) => reject(new Error(error.code === 'ENOENT' ? noChrome : 'Could not open Google Chrome.')))
  child.once('spawn', () => { child.unref(); resolve() })
})

export type RunningLane = BrowserLane & { webSocketDebuggerUrl: string; browser: string; started: boolean }

/**
 * Reuse the lane's Chrome if it is running, otherwise start it and wait for it to report its port.
 * If a Chrome already has this data folder open without a debugging port (someone opened it by hand), the
 * new command only hands a window to that Chrome and exits; no port appears and this fails with a clear
 * message instead of attaching to anything else.
 */
export async function ensureLane(
  lane: LaneConfig,
  executable: string = chromeExecutable(),
  extraArgs: string[] = [],
  deps: LaunchDeps = { spawn: startDetached }
): Promise<RunningLane> {
  const fetcher = deps.fetcher ?? (fetch as unknown as Fetcher)
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const first = await probeLane(lane, fetcher)
  if (first.state === 'ours') return { ...lane, ...first, started: false }
  if (isAbsolute(executable) && !existsSync(executable)) throw new Error(process.env.PLANARIA_CHROME === executable ? `Chrome not found at ${executable}` : noChrome)
  mkdirSync(lane.userDataDir, { recursive: true, mode: 0o700 })
  rmSync(join(lane.userDataDir, 'DevToolsActivePort'), { force: true }) // stale from a Chrome that is gone
  if (lane.downloadDir) writeDownloadPrefs(lane.userDataDir, lane.downloadDir)
  await deps.spawn(executable, chromeArgs(lane, extraArgs))
  // A first start on a slow computer has taken longer than 15 s.
  for (let i = 0; i < 300; i++) {
    await sleep(150)
    const probe = await probeLane(lane, fetcher)
    if (probe.state === 'ours') return { ...lane, ...probe, started: true }
  }
  throw new Error(`Chrome did not report a debugging port for ${lane.userDataDir} within 45 s; close any Chrome window already using that folder and try again`)
}

/** Closes the lane's Chrome (all its windows) through its own debugging connection, on any platform. */
export async function closeLane(lane: LaneConfig, fetcher: Fetcher = fetch as unknown as Fetcher): Promise<boolean> {
  const probe = await probeLane(lane, fetcher)
  if (probe.state !== 'ours') return false
  const ws = new WebSocket(probe.webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve()
    ws.onerror = () => reject(new Error('cannot reach the lane browser'))
  })
  ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }))
  await new Promise<void>((resolve) => {
    ws.onclose = () => resolve()
    setTimeout(resolve, 3000)
  })
  return true
}

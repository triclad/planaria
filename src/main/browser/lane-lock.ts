// One agent session per browser lane at a time. A lock file next to the lane's data folder; a lock whose
// process is gone is stale and taken over.
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'

export interface LaneHolder {
  sessionId: string
  agent: string
  pid: number
  since: string
}

export type PidAlive = (pid: number) => boolean

const alive: PidAlive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function readHolder(lockFile: string): LaneHolder | null {
  try {
    return JSON.parse(readFileSync(lockFile, 'utf8')) as LaneHolder
  } catch {
    return null
  }
}

/** The session that has the lane now. A lock whose process is gone does not count. */
export function laneHolder(lockFile: string, isAlive: PidAlive = alive): LaneHolder | null {
  const holder = readHolder(lockFile)
  return holder && isAlive(holder.pid) ? holder : null
}

/** Take the lane for a session, or say who holds it. */
export function acquireLane(lockFile: string, holder: LaneHolder, isAlive: PidAlive = alive): { ok: true } | { ok: false; heldBy: LaneHolder } {
  mkdirSync(dirname(lockFile), { recursive: true })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockFile, 'wx', 0o600) // fails if the file exists: the atomic part
      writeSync(fd, JSON.stringify(holder))
      closeSync(fd)
      return { ok: true }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      const current = readHolder(lockFile)
      if (current && isAlive(current.pid)) return { ok: false, heldBy: current }
      rmSync(lockFile, { force: true }) // stale: its process is gone
    }
  }
  const current = readHolder(lockFile)
  if (current) return { ok: false, heldBy: current }
  throw new Error(`could not take the browser lane lock ${lockFile}`)
}

export function releaseLane(lockFile: string, sessionId: string): void {
  if (readHolder(lockFile)?.sessionId === sessionId) rmSync(lockFile, { force: true })
}

import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix } from 'node:path'

/** Opening a file in these locations can wait for macOS consent indefinitely, even
 * when stat and access both succeed. A profile's HOME is not the desktop user's HOME. */
export function protectedLocation(path: string, home = homedir(), platform: NodeJS.Platform = process.platform) {
  if (platform !== 'darwin' || !posix.isAbsolute(path)) return false
  const file = posix.normalize(path).toLowerCase()
  if (/^\/volumes(?:\/|$)/.test(file)) return true
  const root = posix.normalize(home).toLowerCase()
  const relative = file.startsWith(root + '/') ? file.slice(root.length + 1) :
    /^\/users\/[^/]+\/(.+)$/.exec(file)?.[1]
  return !!relative && /^(?:downloads|desktop|documents|library\/(?:mobile documents|cloudstorage))(?:\/|$)/.test(relative)
}

/** Also catch a symlink on PATH or a linked SDK directory. Never open the target. */
export function protectedTool(path: string) {
  if (process.platform !== 'darwin') return false
  if (protectedLocation(path)) return true
  try { return protectedLocation(realpathSync(path)) } catch { return false }
}

// Path checks that hold on macOS, Linux and Windows.
import { posix, win32 } from 'node:path'

export function pathsFor(platform: NodeJS.Platform): typeof posix {
  return platform === 'win32' ? win32 : posix
}

/**
 * Is child the folder itself or inside it? Windows and macOS file systems are case-insensitive by default,
 * so the comparison is too there; Windows paths may use either slash.
 */
export function isInside(parent: string, child: string, platform: NodeJS.Platform = process.platform): boolean {
  const p = pathsFor(platform)
  const fold = (x: string): string => (platform === 'win32' || platform === 'darwin' ? x.toLowerCase() : x)
  const a = fold(p.resolve(parent))
  const b = fold(p.resolve(child))
  return b === a || b.startsWith(a.endsWith(p.sep) ? a : a + p.sep)
}

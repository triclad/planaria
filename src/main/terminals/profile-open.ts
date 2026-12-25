import { execFile } from 'node:child_process'
import { realpath, stat } from 'node:fs/promises'
import { promisify } from 'node:util'

const openDocument = async (path: string) => {
  const program = process.platform === 'darwin' ? '/usr/bin/open' : '/usr/bin/xdg-open'
  await promisify(execFile)(program, [path])
}

/** Never forward raw arguments to the OS opener. It may interpret options, links, or shortcuts
 * as a request to launch the default browser. A web preview should use its loopback server URL. */
export async function profileOpen(mode: string, args: string[], openUrl: (url: string) => Promise<void>,
  openFile = openDocument): Promise<void> {
  if (mode !== 'open' && mode !== 'browser') throw new Error('Invalid opener')
  const targets = args[0] === '--' ? args.slice(1) : args
  const [target] = targets
  if (targets.length !== 1 || !target || /^-|[\x00-\x1f\x7f]/.test(target)) throw new Error('Expected one target')
  if (/^https?:\/\//i.test(target)) return openUrl(target)
  if (mode !== 'open' || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(target.trim())) throw new Error('Unsupported target')

  // Resolve links before testing the file type. The OS receives only an absolute local path.
  const path = await realpath(target)
  const meta = await stat(path)
  if ((!meta.isDirectory() && !meta.isFile()) ||
      /\.(?:app|desktop|url|webloc|inetloc|website|webarchive|mht(?:ml)?|[sx]?html?|svgz?)$/i.test(path)) {
    throw new Error('Unsupported document')
  }
  await openFile(path)
}

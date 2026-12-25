// Personal Chrome windows are for the user. They never get a debugging port or an automation connection.
import { sessionUrl } from './site-url'
import { spawn } from 'node:child_process'
import { lstat, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromeCandidates, defaultChromeDataDirs } from './lanes'

export interface ChromeProfile {
  directory: string
  name: string
  email?: string
}

const profileDirectory = /^(?:Default|Profile [0-9]+)$/

function label(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 256) : ''
}

async function profileCache(root: string): Promise<Record<string, unknown>> {
  try {
    const file = join(root, 'Local State')
    const stat = await lstat(file)
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024) return {}
    const cache = JSON.parse(await readFile(file, 'utf8'))?.profile?.info_cache
    if (cache && typeof cache === 'object') return cache
  } catch {
    // Chrome may be updating Local State. Directory names still identify existing profiles.
  }
  return {}
}

/** Enumerate stable Chrome only. Do not read profile contents or expose the rest of Local State. */
export async function listChromeProfiles(root = defaultChromeDataDirs()[0]): Promise<ChromeProfile[]> {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw new Error('Cannot read the local Chrome profile folder. Check file access and refresh.')
  }
  const cache = await profileCache(root)
  const profiles: ChromeProfile[] = []
  for (const entry of entries) {
    const directory = entry.name
    if (!entry.isDirectory() || !profileDirectory.test(directory)) continue
    const metadata = cache[directory] as { name?: unknown; user_name?: unknown } | undefined
    if (!metadata) {
      const prefs = await lstat(join(root, directory, 'Preferences')).catch(() => null)
      if (!prefs?.isFile()) continue
    }
    const name = label(metadata?.name) || directory
    const email = label(metadata?.user_name)
    profiles.push({ directory, name, ...(/^[^\s@]+@[^\s@]+$/.test(email) ? { email } : {}) })
  }
  return profiles.sort((a, b) => a.directory.localeCompare(b.directory, 'en', { numeric: true }))
}

async function launchChrome(args: string[]): Promise<void> {
  // Never use the lane executable override or an unrelated Chromium build for a personal profile.
  for (const file of chromeCandidates()) {
    if (file === 'chromium') continue
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(file, args, { detached: true, stdio: 'ignore' })
        child.once('error', reject)
        child.once('spawn', () => { child.unref(); resolve() })
      })
      return
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Could not open Google Chrome.')
    }
  }
  throw new Error('Google Chrome was not found. Install it and try again.')
}

export async function openChromeProfile(
  directory: string,
  root = defaultChromeDataDirs()[0],
  launch = launchChrome,
  expectedEmail?: string,
  site?: string
): Promise<void> {
  await verifyChromeProfile(directory, root, expectedEmail)
  const destination = site === undefined ? 'chrome://newtab/' : sessionUrl(site)
  await launch(windowArgs(root, directory, destination))
}

/** Bring this profile's existing window forward. Chrome opens a window only when the profile has none. */
export async function openProfileTab(profile: { directory?: string; email?: string }, page: string,
  root = defaultChromeDataDirs()[0], launch = launchChrome) {
  if (!profile.directory || !/^http:\/\/127\.0\.0\.1:\d{4,5}\/planaria-window\/[a-f0-9]{32}$/.test(page)) throw new Error('Invalid Chrome profile check')
  await verifyChromeProfile(profile.directory, root, profile.email ?? '')
  await launch(windowArgs(root, profile.directory, page).filter(arg => arg !== '--new-window'))
}

// Pin the same data root we enumerated. Chrome can otherwise resolve a different default
// when launched by a CLI with a different HOME or XDG configuration.
function windowArgs(root: string, directory: string, destination: string) {
  return [`--profile-directory=${directory}`, `--user-data-dir=${root}`, '--new-window', destination]
}

export async function verifyChromeProfile(directory: string, root = defaultChromeDataDirs()[0], expectedEmail?: string) {
  // Directory-only discovery is useful for the picker, but missing account metadata is
  // not evidence that a previously unsigned profile is still unsigned.
  const unavailable = () => new Error('Chrome profile unavailable. Refresh the list and choose a profile.')
  if (typeof directory !== 'string' || !profileDirectory.test(directory)) throw unavailable()
  if (expectedEmail === undefined) {
    if (!(await listChromeProfiles(root)).some(profile => profile.directory === directory)) throw unavailable()
    return
  }
  const metadata = (await profileCache(root))[directory] as { user_name?: unknown } | undefined
  if (!metadata || typeof metadata !== 'object' || typeof expectedEmail !== 'string' ||
      (metadata.user_name != null && typeof metadata.user_name !== 'string') ||
      label(metadata.user_name).toLowerCase() !== expectedEmail.toLowerCase() ||
      !(await lstat(join(root, directory)).catch(() => null))?.isDirectory()) throw unavailable()
}

// Pairing always uses the fixed local check path, independent of user-provided URLs.
export async function openProfileCheck(profile: { directory?: string; email?: string }, port: number, marker: string,
  root = defaultChromeDataDirs()[0], launch = launchChrome) {
  if (!profile.directory || !Number.isInteger(port) || port < 1024 || port > 65535 || !/^[a-f0-9]{32}$/.test(marker)) {
    throw new Error('Invalid Chrome profile check')
  }
  await verifyChromeProfile(profile.directory, root, profile.email ?? '')
  await launch(windowArgs(root, profile.directory, 'http://127.0.0.1:' + port + '/planaria-profile/' + marker))
}

// Fixed vendor listings. Never take a store URL or an extension ID from a renderer.
export const claudeExtensionId = 'fcoeoabgfenejglbffodgkkbkcdhcgfn'
const storePages = {
  claude: 'https://chromewebstore.google.com/detail/claude/' + claudeExtensionId,
  codex: 'https://chromewebstore.google.com/detail/chatgpt/hehggadaopoacecdllhhajmbjkdcmajg'
}

export async function openExtensionPage(profile: { directory?: string; email?: string } | undefined,
  provider: unknown, root = defaultChromeDataDirs()[0], launch = launchChrome) {
  if (!profile?.directory || (provider !== 'claude' && provider !== 'codex' && provider !== 'planaria' && provider !== 'claude-settings')) {
    throw new Error('Select a linked Chrome profile and a supported extension.')
  }
  if (provider === 'planaria' || provider === 'claude-settings') {
    await verifyChromeProfile(profile.directory, root, profile.email ?? '')
    const page = 'chrome://extensions/' + (provider === 'claude-settings' ? '?id=' + claudeExtensionId : '')
    return launch(windowArgs(root, profile.directory, page))
  }
  return openChromeProfile(profile.directory, root, launch, profile.email ?? '', storePages[provider])
}

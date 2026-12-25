// Product folders: where a product's files live on disk, and the rules that let an agent say "upload the store
// screenshots" or "save the report" without anyone picking a folder in a system dialog.
//
//   ~/Planaria/<product>/
//     planaria-files.json     rules: which files each kind means, where each kind of download goes
//     store-assets/           screenshots, icon, feature graphic, privacy policy …
//     builds/                 .aab / .apk / .ipa / site bundles
//     downloads/<YYYY-MM-DD>/ what the product's Chrome downloads (reports, exports, invoices …)
//
// The hard rule: a file can be handed to a website only from inside the product folder, after symlinks are
// resolved, and never a hidden file (.env, .git, .ssh …). Anything else is refused, because an upload cannot
// be taken back.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { isInside } from './paths'

export interface FileRule {
  /** What the agent asks for, e.g. "store-screenshots". */
  kind: string
  /** Folder (relative to the product folder) and file pattern: `*` and `{a,b}` in the file name only. */
  pattern: string
}

export interface DownloadRoute {
  /** File-name pattern, e.g. "*.csv". */
  match: string
  /** Subfolder of that day's downloads folder. */
  into: string
}

export interface FileRules {
  version: 1
  files: FileRule[]
  downloads: DownloadRoute[]
}

export const RULES_FILE = 'planaria-files.json'

export const DEFAULT_RULES: FileRules = {
  version: 1,
  files: [
    { kind: 'store-screenshots', pattern: 'store-assets/screenshots/*.{png,jpg,jpeg}' },
    { kind: 'app-icon', pattern: 'store-assets/icon.png' },
    { kind: 'feature-graphic', pattern: 'store-assets/feature-graphic.{png,jpg}' },
    { kind: 'privacy-policy', pattern: 'store-assets/privacy-policy.{html,pdf,txt}' },
    { kind: 'android-build', pattern: 'builds/*.{aab,apk}' },
    { kind: 'ios-build', pattern: 'builds/*.ipa' }
  ],
  downloads: [
    { match: '*.{csv,xlsx,json}', into: 'reports' },
    { match: '*.pdf', into: 'documents' }
  ]
}

export interface ProductFolders {
  productId: string
  root: string
  storeAssets: string
  builds: string
  downloads: string
}

/**
 * Starter products live in ~/planaria. On macOS and Windows ~/Planaria is that same folder; Linux tells the two apart, so
 * use the one name there and keep ~/Planaria only for someone who already has files in it.
 */
export function defaultFilesRoot(home: string = homedir(), platform: NodeJS.Platform = process.platform): string {
  const before = join(home, 'Planaria')
  return platform === 'linux' && !existsSync(before) ? join(home, 'planaria') : before
}

export function productFolders(filesRoot: string, productId: string): ProductFolders {
  const root = join(filesRoot, productId)
  return { productId, root, storeAssets: join(root, 'store-assets'), builds: join(root, 'builds'), downloads: join(root, 'downloads') }
}

/** Create the folders and a default rules file the user can edit. Never overwrites their rules. */
export function ensureProductFolders(folders: ProductFolders): ProductFolders {
  for (const dir of [folders.root, join(folders.storeAssets, 'screenshots'), folders.builds, folders.downloads]) mkdirSync(dir, { recursive: true })
  const rules = join(folders.root, RULES_FILE)
  if (!existsSync(rules)) writeFileSync(rules, JSON.stringify(DEFAULT_RULES, null, 2) + '\n')
  return folders
}

export function readRules(root: string): FileRules {
  try {
    const data = JSON.parse(readFileSync(join(root, RULES_FILE), 'utf8')) as Partial<FileRules>
    return { version: 1, files: data.files ?? DEFAULT_RULES.files, downloads: data.downloads ?? DEFAULT_RULES.downloads }
  } catch {
    return DEFAULT_RULES
  }
}

/** `*` and `{a,b}` in one path segment. */
export function nameMatches(pattern: string, name: string): boolean {
  const alternatives = (p: string): string[] => {
    const m = /\{([^{}]*)\}/.exec(p)
    return m ? m[1].split(',').flatMap((alt) => alternatives(p.slice(0, m.index) + alt + p.slice(m.index + m[0].length))) : [p]
  }
  return alternatives(pattern).some((p) => new RegExp('^' + p.split('*').map((s) => s.replace(/[.+?^$()|[\]\\]/g, '\\$&')).join('[^/]*') + '$', 'i').test(name))
}

export class FolderGuardError extends Error {}

/**
 * The one way a path leaves the product folder for a website. Relative paths are taken from the product
 * folder. Refused: anything that resolves (symlinks included) outside it, hidden files or folders, anything
 * that is not a regular file.
 */
export function resolveUploadPath(root: string, requested: string, platform: NodeJS.Platform = process.platform): string {
  // Windows: an NTFS alternate data stream ("shot.png:hidden") is not a file a user can see in Explorer.
  if (platform === 'win32' && requested.replace(/^[A-Za-z]:/, '').includes(':')) throw new FolderGuardError(`refused: ${requested} is not a plain file name`)
  // realpath.native resolves symlinks, and on Windows junctions too, to the real place on disk.
  const rootReal = realpathSync.native(root)
  const target = resolve(root, requested)
  let real: string
  try {
    real = realpathSync.native(target)
  } catch {
    throw new FolderGuardError(`no such file in the product folder: ${requested}`)
  }
  if (!isInside(rootReal, real, platform)) throw new FolderGuardError(`refused: ${requested} is outside the product folder`)
  if (relative(rootReal, real).split(sep).some((part) => part.startsWith('.'))) throw new FolderGuardError(`refused: ${requested} is a hidden file`)
  // A Windows shortcut (.lnk/.url) is a small file that names another path; never send it instead of the file.
  if (/\.(lnk|url)$/i.test(real)) throw new FolderGuardError(`refused: ${requested} is a shortcut, not the file`)
  if (!statSync(real).isFile()) throw new FolderGuardError(`refused: ${requested} is not a file`)
  return real
}

/** Files of a kind, by the rules file, newest first. */
export function filesOfKind(root: string, kind: string, rules: FileRules = readRules(root)): string[] {
  const rule = rules.files.find((r) => r.kind === kind)
  if (!rule) throw new FolderGuardError(`no rule for "${kind}"; kinds: ${rules.files.map((r) => r.kind).join(', ')}`)
  const dir = join(root, dirname(rule.pattern))
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  return names
    .filter((n) => !n.startsWith('.') && nameMatches(basename(rule.pattern), n))
    .map((n) => resolveUploadPath(root, join(dirname(rule.pattern), n)))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
}

export function today(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** That day's downloads folder, or a subfolder of it; never outside the product's downloads folder. */
export function downloadFolder(folders: ProductFolders, subfolder = '', now: Date = new Date()): string {
  const base = join(folders.downloads, today(now))
  const dir = resolve(base, subfolder)
  if (!isInside(base, dir)) throw new FolderGuardError(`refused: ${subfolder} is outside the downloads folder`)
  mkdirSync(dir, { recursive: true })
  return dir
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i

/** A name that is valid on macOS, Linux and Windows: no folder part, no leading dot, no reserved characters. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  let safe = base.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').replace(/[. ]+$/, '')
  if (WINDOWS_RESERVED.test(safe)) safe = `_${safe}`
  return safe || 'download'
}

/** A free name in a folder: report.csv, report-2.csv, … */
export function freeName(dir: string, name: string): string {
  const safe = safeFileName(name)
  const ext = extname(safe)
  const stem = safe.slice(0, safe.length - ext.length)
  let candidate = join(dir, safe)
  for (let i = 2; existsSync(candidate); i++) candidate = join(dir, `${stem}-${i}${ext}`)
  return candidate
}

/** Move a finished download (saved under a temporary name) to its place by the rules. */
export function fileDownload(tempPath: string, suggestedName: string, downloadDir: string, routes: DownloadRoute[]): string {
  const route = routes.find((r) => nameMatches(r.match, safeFileName(suggestedName)))
  const dir = route ? resolve(downloadDir, route.into) : downloadDir
  if (!isInside(downloadDir, dir)) throw new FolderGuardError(`route ${route?.into} leaves the downloads folder`)
  mkdirSync(dir, { recursive: true })
  const target = freeName(dir, suggestedName)
  renameSync(tempPath, target)
  return target
}

/**
 * Chrome's own download settings for the lane, for downloads the user starts by hand in that window: save to
 * the product's downloads folder without asking. Written only while the lane's Chrome is not running
 * (Chrome rewrites Preferences when it quits).
 */
export function writeDownloadPrefs(userDataDir: string, downloadDir: string): void {
  const file = join(userDataDir, 'Default', 'Preferences')
  let prefs: Record<string, unknown> = {}
  try {
    prefs = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  } catch {
    /* first run */
  }
  const download = { ...(prefs.download as object | undefined), default_directory: downloadDir, prompt_for_download: false, directory_upgrade: true }
  const savefile = { ...(prefs.savefile as object | undefined), default_directory: downloadDir }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ ...prefs, download, savefile }))
}

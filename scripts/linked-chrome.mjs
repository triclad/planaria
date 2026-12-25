// A profile that is linked to Chrome, for walks in a temporary home. Planaria finds this Chrome folder instead of the
// owner's, and a walk that records launches never starts a real browser.
import { randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, sep } from 'node:path'

export function chromeFolder(home, platform = process.platform) {
  return platform === 'darwin' ? join(home, 'Library', 'Application Support', 'Google', 'Chrome') :
    platform === 'win32' ? join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data') : join(home, '.config', 'google-chrome')
}

/** Chrome profiles as Planaria reads them: a folder each, and their names in Local State. No account, no real data. */
export function testChrome(home, names = { Default: 'Kite studio' }) {
  const real = realpathSync(home)
  if (!process.env.CI && (real === realpathSync(homedir()) || !real.startsWith(realpathSync(tmpdir()) + sep)))
    throw new Error('A test Chrome belongs in a temporary home.')
  const folder = chromeFolder(home)
  for (const name of Object.keys(names)) mkdirSync(join(folder, name), { recursive: true })
  writeFileSync(join(folder, 'Local State'), JSON.stringify({ profile: { info_cache:
    Object.fromEntries(Object.entries(names).map(([directory, name]) => [directory, { name, user_name: '' }])) } }))
}

/** The way a person makes a linked profile on the start page: choose the Chrome profile, then open it. */
export async function openLinked(local, directory = 'Default') {
  await local.click(undefined, '.profiles [data-kind=chrome]')
  await local.click(undefined, '.profiles > button.primary')
  await local.until('document.querySelector(".profiles select")', 'the Chrome profiles')
  await local.choose('.profiles select', directory)
  await local.click(undefined, '.profiles .actions button.primary')
}

/** A profile Planaria already knows when it starts. Open it with desktop.show(id). */
export function linkedProfile(home, name = 'Kite studio', userHome = home) {
  testChrome(userHome, { Default: name })
  const id = randomUUID(), data = join(home, 'app-data')
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'profiles.json'), JSON.stringify([{ id, name, directory: 'Default' }]), { mode: 0o600 })
  return { id, root: join(data, 'profiles', id) }
}

/**
 * Runs in the app's main process. A page for the linked Chrome goes to `opened` (a function of its address), and any
 * attempt to use the system's default browser is counted in __system, which a walk expects to stay empty.
 */
export function watchChrome(opened, directories = ['Default']) {
  return '(() => { const cp = process.getBuiltinModule("node:child_process"), real = cp.spawn; const opened = ' + opened + ';' +
    'const { shell } = process.getBuiltinModule("node:module").createRequire(' + JSON.stringify(join(process.cwd(), 'x.js')) + ')("electron");' +
    'globalThis.__system = []; shell.openExternal = async url => { __system.push(url) };' +
    'cp.spawn = function (file, args) { if (!/[\\\\/]Google Chrome$|[\\\\/]chrome\\.exe$|google-chrome/.test(String(file))) return real.apply(this, arguments);' +
    'const child = new (process.getBuiltinModule("node:events").EventEmitter)(); child.unref = () => {};' +
    'process.nextTick(() => { const allowed = ' + JSON.stringify(directories.map(d => '--profile-directory=' + d)) + ';' +
    'try { if (!allowed.includes(args[0])) throw new Error("Another Chrome profile"); opened(args.at(-1)); child.emit("spawn") }' +
    'catch (error) { child.emit("error", error) } }); return child } })()'
}
export const systemBrowser = app => app.main.evaluate('__system')

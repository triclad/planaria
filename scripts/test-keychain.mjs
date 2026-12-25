// A throwaway macOS keychain inside a walk's temporary home. Without one, saving a key makes macOS open a password
// dialog on the screen of the person at this Mac. The owner's own keychains are never listed, opened or changed.
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, sep } from 'node:path'

export function testKeychain(home, { platform = process.platform, run = execFileSync } = {}) {
  if (platform !== 'darwin') return
  const real = realpathSync(home)
  if (real === realpathSync(homedir()) || !real.startsWith(realpathSync(tmpdir()) + sep) || /["\\\r\n]/.test(real))
    throw new Error('A test keychain belongs in a temporary home.')
  const library = join(real, 'Library')
  const folder = join(library, 'Keychains')
  const path = join(folder, 'planaria-test.keychain-db')
  for (const dir of [library, folder, join(library, 'Preferences')]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (!lstatSync(dir).isDirectory()) throw new Error('A test keychain needs folders of its own.')
  }
  const security = (...args) => run('/usr/bin/security', args,
    { env: { HOME: real, PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'pipe'] })
  // The password protects made-up values in a folder that is deleted after the walk.
  security('create-keychain', '-p', 'walk', path)
  security('unlock-keychain', '-p', 'walk', path)
  security('set-keychain-settings', path)
  security('list-keychains', '-d', 'user', '-s', path)
  security('default-keychain', '-d', 'user', '-s', path)
  if (!security('default-keychain').includes(path)) throw new Error('The test keychain was not selected.')
  return path
}

import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { SecretStore } from '../settings/secrets'
import type { ProfileRuntime } from './profile-env'

// macOS finds the default keychain through HOME. In a profile's private home there is none, so a CLI cannot save its
// sign-in and the system offers "Reset To Defaults". Each profile gets a keychain of its own. Linking the owner's login
// keychain instead would let profiles overwrite each other's entries, such as the active GitHub CLI token.
const secret = 'profile-keychain'
// Do not call it login.keychain-db: macOS then refuses the password it was created with.
const file = 'planaria.keychain-db'

type Security = (args: string[], env: NodeJS.ProcessEnv, input?: string) => string
const security: Security = (args, env, input) => execFileSync('/usr/bin/security', args, {
  env, input: input ?? '', encoding: 'utf8', timeout: 8000, stdio: ['pipe', 'pipe', 'ignore']
})

/** Create or unlock the keychain of one profile. False means that a sign-in could not be saved. An existing keychain
 * that does not open is left alone, because replacing it would lose the sign-ins inside. */
export function openProfileKeychain(runtime: Pick<ProfileRuntime, 'root' | 'env'>, secrets: Pick<SecretStore, 'get' | 'set'>,
  run: Security = security, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== 'darwin') return true
  const home = runtime.env.HOME
  if (!home || resolve(home) !== resolve(runtime.root, 'home') || resolve(home) === resolve(homedir())) return false
  const library = join(home, 'Library')
  const folder = join(library, 'Keychains')
  const path = join(folder, file)
  // The path goes into a quoted command line of `security -i`.
  if (/["\\\r\n]/.test(path)) return false
  const env = { HOME: home, PATH: '/usr/bin:/bin' }
  try {
    for (const dir of [library, folder, join(library, 'Preferences')]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      // A link could lead these commands to the owner's own keychains.
      if (!lstatSync(dir).isDirectory()) return false
    }
    let password = secrets.get(secret)
    if (existsSync(path)) {
      if (!password || !lstatSync(path).isFile()) return false
    } else {
      if (!password) {
        password = randomBytes(24).toString('hex')
        secrets.set(secret, password)
      }
      // Standard input keeps the password out of the process list.
      run(['-i'], env, 'create-keychain -p ' + password + ' "' + path + '"\n')
    }
    // Unlock first: changing the settings of a locked keychain opens a password dialog.
    run(['-i'], env, 'unlock-keychain -p ' + password + ' "' + path + '"\n')
    // Without these options it would lock after a few idle minutes and on sleep.
    run(['set-keychain-settings', path], env)
    run(['list-keychains', '-d', 'user', '-s', path], env)
    run(['default-keychain', '-d', 'user', '-s', path], env)
    return run(['default-keychain'], env).includes(file)
  } catch { return false }
}

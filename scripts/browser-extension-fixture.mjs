// An inert registration for the app's disposable picker only. No executable
// extension code is installed, and no Chrome process ever reads this fixture.
import assert from 'node:assert/strict'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

export const listingId = 'fcoeoabgfenejglbffodgkkbkcdhcgfn'

export function registration(home, directory, state = 'installed') {
  assert.equal(dirname(home), realpathSync(tmpdir()))
  assert.match(basename(home), /^planaria-(browser-walk|pair)-[a-zA-Z0-9]{6}$/)
  assert.ok(['Default', 'Profile 2'].includes(directory))
  const root = process.platform === 'darwin' ? 'Library/Application Support/Google/Chrome' : '.config/google-chrome'
  const profile = join(home, root, directory)
  assert.equal(realpathSync(profile), profile)
  const version = state === 'outdated' ? '1.0.35' : '1.0.50'
  const path = listingId + '/' + version + '_0'
  const folder = join(profile, 'Extensions', path)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ version, manifest_version: 3 }))
  const entry = { path, from_webstore: true, manifest: { version }, disable_reasons: state === 'disabled' ? [1] : [] }
  writeFileSync(join(profile, 'Secure Preferences'), JSON.stringify({ extensions: { settings: { [listingId]: entry } } }))
}

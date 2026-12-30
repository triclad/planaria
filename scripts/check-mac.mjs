// Checks the DMG that pack-mac.mjs made, the way a downloaded copy is checked: signature, entitlements and, for a
// notarized package, Apple's stapled tickets and Gatekeeper's own verdict on a copy marked as downloaded.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { closeSync, lstatSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gatekeeperAccepts } from './mac-signing.mjs'
import { tryPacked } from './pack-launchkit.mjs'

const run = (command, args) => {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 2 ** 26 })
  if (result.error) throw result.error
  return { code: result.status ?? 1, output: `${result.stdout}${result.stderr}`.trim() }
}
/** Every program and library in a folder: a Mach-O file starts with one of these numbers, whatever its name is. */
function programs(folder) {
  return readdirSync(folder, { recursive: true }).map(name => join(folder, String(name))).filter(file => {
    if (!lstatSync(file).isFile()) return false
    const start = Buffer.alloc(4), handle = openSync(file, 'r')
    try { readSync(handle, start, 0, 4, 0) } finally { closeSync(handle) }
    return ['cffaedfe', 'cafebabe', 'feedfacf'].includes(start.toString('hex'))
  })
}

// Run checks and the caller's synchronous acceptance steps against one copy from the DMG.
export function withCheckedMac({ dmg, version, notarized, update }, use) {
  let failed = 0
  function check(what, ok, output = '') {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok || !output ? '' : '\n' + output.replace(/^/gm, '      ')}`)
    if (!ok) failed++
  }

  const work = mkdtempSync(join(tmpdir(), 'planaria-check-'))
  let mounted = false
  const mount = join(work, 'dmg'), app = join(work, 'Planaria.app')
  try {
    const attached = run('hdiutil', ['attach', dmg, '-mountpoint', mount, '-nobrowse', '-readonly', '-noautoopen'])
    check('the DMG opens', attached.code === 0, attached.output)
    if (attached.code !== 0) throw new Error('Nothing more to check.')
    mounted = true
    try {
      const copied = run('ditto', [join(mount, 'Planaria.app'), app])
      check('the app copies out of the DMG', copied.code === 0, copied.output)
    } finally {
      mounted = run('hdiutil', ['detach', mount]).code !== 0 && run('hdiutil', ['detach', mount, '-force']).code !== 0
      if (mounted) throw new Error('Cannot detach the temporary image.')
    }

    const found = run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(app, 'Contents', 'Info.plist')])
    check(`the app is version ${version}`, found.output === version, found.output)
    // Launchkit runs from inside the app, with the app's limits, before the seal is checked: running it must not change the app.
    const launchkit = join(app, 'Contents', 'Resources', 'launchkit')
    let refused = ''
    try { tryPacked(launchkit) } catch (error) { refused = String(error.message ?? error) }
    check('Launchkit runs from inside the app', !refused, refused)
    // The app's own signature seals these as plain files. Apple's notarization wants each one signed by itself.
    const nested = programs(launchkit)
    const bad = nested.filter(file => {
      const about = run('codesign', ['-dvv', file]).output
      return run('codesign', ['--verify', '--strict', file]).code !== 0
        || file === join(launchkit, 'launch') && !/flags=0x[0-9a-f]+\([^)]*runtime[^)]*\)/.test(about)
        || notarized && !(/^Authority=Developer ID Application: /m.test(about) && /^Timestamp=/m.test(about))
    })
    check(`Launchkit’s ${nested.length} programs and libraries are each signed`, nested.length > 10 && !bad.length, bad.map(file => file.slice(launchkit.length + 1)).join('\n'))
    const signature = run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app])
    check('the signature covers the app and everything inside it', signature.code === 0, signature.output)
    const details = run('codesign', ['-dvvvv', app]).output
    if (update) {
      const zip = dmg.replace(/\.dmg$/, '.zip')
      if (!lstatSync(zip).isFile() || lstatSync(zip).size !== update.size ||
          createHash('sha512').update(readFileSync(zip)).digest('base64') !== update.sha512)
        throw new Error('Application update ZIP checksum mismatch.')
      const unpacked = join(work, 'update')
      const unpack = run('/usr/bin/ditto', ['-x', '-k', zip, unpacked])
      if (unpack.code !== 0) throw new Error('Cannot unpack application update.')
      const copy = join(unpacked, 'Planaria.app')
      const contents = readdirSync(unpacked)
      const signed = run('/usr/bin/codesign', ['--verify', '--deep', '--strict', copy])
      const original = /^CDHash=([a-f0-9]+)$/m.exec(details)?.[1]
      const archived = /^CDHash=([a-f0-9]+)$/m.exec(run('codesign', ['-dvvvv', copy]).output)?.[1]
      check('the update ZIP holds the same signed application as the DMG', contents.length === 1 &&
        contents[0] === 'Planaria.app' && signed.code === 0 && !!original && original === archived &&
        readFileSync(join(copy, 'Contents/Resources/app.asar')).equals(readFileSync(join(app, 'Contents/Resources/app.asar'))))
      check('the installer policy is packaged', lstatSync(join(copy, 'Contents/Resources/app-update.yml')).isFile())
      if (notarized) check('the update has an Apple ticket', run('xcrun', ['stapler', 'validate', copy]).code === 0)
    }
    check('the hardened runtime is on', /flags=0x[0-9a-f]+\([^)]*runtime[^)]*\)/.test(details), details)
    const allowed = run('codesign', ['-d', '--entitlements', '-', '--xml', app]).output
    for (const key of ['cs.allow-jit', 'cs.disable-library-validation', 'automation.apple-events', 'device.audio-input']) check('entitlement ' + key, allowed.includes('com.apple.security.' + key), allowed)

    if (notarized) {
      check('signed with a Developer ID', /^Authority=Developer ID Application: /m.test(details), details)
      check('the signature has Apple’s timestamp', /^Timestamp=/m.test(details), details)
      for (const [name, file] of [['app', app], ['DMG', dmg]]) {
        const ticket = run('xcrun', ['stapler', 'validate', file])
        check(`Apple’s ticket is attached to the ${name}`, ticket.code === 0, ticket.output)
      }
      // Build machines can have Gatekeeper off, and then it accepts everything. Turn it on for an honest answer.
      if (!/assessments enabled/.test(run('spctl', ['--status']).output) && process.env.GITHUB_ACTIONS) run('sudo', ['-n', 'spctl', '--global-enable'])
      run('xattr', ['-w', 'com.apple.quarantine', '0081;00000000;Safari;', app])
      const verdict = run('spctl', ['-a', '-vv', '-t', 'exec', app])
      check('Gatekeeper accepts the downloaded app', gatekeeperAccepts(verdict.code, verdict.output), verdict.output)
      const image = run('spctl', ['-a', '-vv', '-t', 'open', '--context', 'context:primary-signature', dmg])
      check('Gatekeeper accepts the DMG', gatekeeperAccepts(image.code, image.output), image.output)
    } else {
      check('the ad-hoc signature is there', /^Signature=adhoc$/m.test(details), details)
      console.log('NOTE  Not notarized: macOS will block the first launch. Signing with a Developer ID and Gatekeeper were not checked.')
    }
    if (failed) throw new Error(failed + ' Mac check(s) failed.')
    return use(app)
  } finally {
    if (!mounted) rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = process.argv.find(value => value.startsWith('--manifest='))?.slice('--manifest='.length) ?? 'dist/mac-package.json'
  const meta = JSON.parse(readFileSync(manifest, 'utf8'))
  if (process.argv.includes('--notarized') && !meta.notarized) throw new Error('This package is not notarized.')
  withCheckedMac(meta, () => {})
}

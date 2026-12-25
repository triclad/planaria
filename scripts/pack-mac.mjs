// Packs the built app (out/) into a Mac DMG. With the five signing secrets: signed with the Developer ID,
// notarized by Apple, ticket stapled to the app and to the DMG. Without them: an ad-hoc package that says so.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { tryPacked } from './pack-launchkit.mjs'
import { buildInputs, hashFile, packageFolder } from './release-policy.mjs'
import { setTimeout as pause } from 'node:timers/promises'
import { builderArgs, builderEnv, SECRETS, signingPlan } from './mac-signing.mjs'

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 2 ** 26, ...options })
  if (result.error) throw result.error
  return { code: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}`, stdout: result.stdout ?? '' }
}
function must(what, result) {
  if (result.code !== 0) throw new Error(`${what}\n${result.output.trim()}`)
  return result
}

if (process.platform !== 'darwin') throw new Error('A Mac package can only be built on a Mac.')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const plan = signingPlan(process.env)
const { values } = parseArgs({ options: { output: { type: 'string' }, 'prebuilt-launchkit': { type: 'boolean' } } })
const output = packageFolder(values.output ?? 'dist')
const sourceSha256 = buildInputs()
// Launchkit goes into the app and is signed with it. The step that fetches its Python packages never sees the signing secrets.
if (values['prebuilt-launchkit']) {
  if (plan.notarized || process.env.CI) throw new Error('A signed or CI build requires a fresh Launchkit.')
  tryPacked(resolve('out/launchkit'))
} else {
  const launchkit = spawnSync(process.execPath, ['scripts/pack-launchkit.mjs'], { stdio: 'inherit',
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !(name in SECRETS))) })
  if (launchkit.status !== 0) throw new Error('Launchkit could not be packed.')
}
const secret = mkdtempSync(join(tmpdir(), 'planaria-signing-'))
try {
  const keyFile = join(secret, 'key.p8')
  const notary = plan.notarized ? ['--key', keyFile, '--key-id', plan.APPLE_API_KEY_ID, '--issuer', plan.APPLE_API_ISSUER] : []
  if (plan.notarized) {
    // Find a wrong file, password or key now, in seconds, not after the build and an upload to Apple.
    writeFileSync(keyFile, plan.APPLE_API_KEY_P8 + '\n', { mode: 0o600 })
    const p12 = join(secret, 'certificate.p12')
    writeFileSync(p12, Buffer.from(plan.MAC_CERTIFICATE_P12, 'base64'), { mode: 0o600 })
    const read = must('The certificate does not open. Check MAC_CERTIFICATE_PASSWORD, or export the .p12 again.',
      run('/usr/bin/openssl', ['pkcs12', '-in', p12, '-nokeys', '-passin', 'env:MAC_CERTIFICATE_PASSWORD']))
    const owner = /Developer ID Application: [^/\n]+/.exec(read.stdout)?.[0]
    if (!owner) throw new Error('MAC_CERTIFICATE_P12 holds another kind of certificate. It has to be a "Developer ID Application" one.')
    console.log('Certificate: ' + owner)
    must('Apple does not accept the notarization key. Check APPLE_API_KEY_P8, APPLE_API_KEY_ID and APPLE_API_ISSUER; it has to be a team key.',
      run('xcrun', ['notarytool', 'history', ...notary]))
    console.log('Notarization key: accepted by Apple')
  }

  const built = spawnSync('node_modules/.bin/electron-builder', [...builderArgs(plan), '--publish', 'never', '--config.directories.output=' + output], { stdio: 'inherit', env: builderEnv(plan, process.env, keyFile) })
  if (built.status !== 0) throw new Error('electron-builder failed.')
  const name = 'Planaria-' + version + '-arm64.dmg'
  if (!readdirSync(output).includes(name)) throw new Error('Missing freshly built ' + name)
  const dmg = join(output, name)

  if (plan.notarized) {
    // electron-builder notarized and stapled the app. The DMG is what people download, so it gets its own ticket.
    console.log('Notarizing the DMG…')
    const sent = run('xcrun', ['notarytool', 'submit', dmg, ...notary, '--wait', '--output-format', 'json'])
    let answer = {}
    try { answer = JSON.parse(sent.stdout) } catch { /* the output below says what happened */ }
    if (answer.status !== 'Accepted') {
      const log = answer.id ? run('xcrun', ['notarytool', 'log', answer.id, ...notary]).output : ''
      throw new Error(`Apple did not notarize the DMG.\n${sent.output.trim()}\n${log}`)
    }
    // The ticket can take a moment to reach the servers stapler asks.
    for (let attempt = 1; ; attempt++) {
      const stapled = run('xcrun', ['stapler', 'staple', dmg])
      if (stapled.code === 0) break
      if (attempt === 5) must('The ticket could not be attached to the DMG.', stapled)
      await pause(15_000)
    }
  }

  const result = plan.notarized
    ? `${name}: signed with the Developer ID and notarized by Apple. It opens with a double click.`
    : `${name} is NOT notarized. macOS blocks the first launch until it is allowed in System Settings › Privacy & Security. For testing only, not for the website.`
  if (buildInputs() !== sourceSha256) throw new Error('Sources changed while packaging. Rebuild this candidate.')
  // Squirrel.Mac requires a ZIP. Package the exact signed bundle used for the DMG, after stapling.
  const zip = dmg.replace(/\.dmg$/, '.zip')
  must('Could not create the application update ZIP.', run('/usr/bin/ditto', [
    '-c', '-k', '--sequesterRsrc', '--keepParent', join(output, 'mac-arm64', 'Planaria.app'), zip
  ]))
  const zipped = readFileSync(zip)
  const update = { size: zipped.length, sha512: createHash('sha512').update(zipped).digest('base64') }
  const packageSha256 = hashFile(dmg)
  const appSha256 = hashFile(join(output, 'mac-arm64', 'Planaria.app', 'Contents', 'Resources', 'app.asar'))
  writeFileSync(join(output, 'mac-package.json'), JSON.stringify({ dmg, version, notarized: plan.notarized,
    sourceSha256, packageSha256, appSha256, update }, null, 2) + '\n')
  writeFileSync(join(output, 'SHA256SUMS'), packageSha256 + '  ' + name + '\n' +
    hashFile(zip) + '  ' + name.replace(/\.dmg$/, '.zip') + '\n')
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `artifact=${plan.notarized ? 'planaria-mac-dmg' : 'planaria-mac-dmg-not-notarized'}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Mac package\n\n${result}\n`)
  console.log((process.env.GITHUB_ACTIONS && !plan.notarized ? '::warning title=Not notarized::' : '') + result)
} finally {
  rmSync(secret, { recursive: true, force: true })
}

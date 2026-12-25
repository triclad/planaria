// Stands in for Android's build tool: writes a small made-up app file where Planaria looks for it and signs it for real
// with the key that Planaria gives. bundle.mjs <app checkout> <jarsigner> <app id>, started in the android folder.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const [app0, jarsigner, appId] = process.argv.slice(2), out = 'app/build/outputs/bundle/release'
const { bundle } = await import(pathToFileURL(app0 + '/tests/helpers/bundle.ts'))
await new Promise(done => setTimeout(done, 2500))
mkdirSync(out, { recursive: true })
writeFileSync(out + '/app-release.aab', bundle({ appId, version: Number(process.env.PLANARIA_VERSION_CODE), files: { 'base/dex/classes.dex': randomBytes(1_600_000) } }))
execFileSync(jarsigner, ['-keystore', process.env.PLANARIA_KEYSTORE, '-storepass:env', 'PLANARIA_KEY_PASSWORD', '-keypass:env', 'PLANARIA_KEY_PASSWORD', out + '/app-release.aab', 'upload'], { stdio: 'ignore' })

// Installs the bundles the walkthrough made on a real Android emulator and uses the app as a person would.
// Google Play turns a bundle into APKs with bundletool; the build already downloaded that tool, so it is used from there.
//   node scripts/android-emulator.mjs <walkthrough folder> <Gradle cache of the walkthrough>
// Needs ANDROID_HOME with the emulator and the system image below, a processor with virtualization and 8 GB of free disk.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const [walk, cache] = process.argv.slice(2).map(path => resolve(path))
const appId = 'app.waternotes.mobile', image = 'system-images;android-36;google_apis;x86_64'
const sdk = process.env.ANDROID_HOME, work = mkdtempSync(join(tmpdir(), 'planaria-emulator-'))
const java = tool => process.env.JAVA_HOME_17_X64 ? join(process.env.JAVA_HOME_17_X64, 'bin', tool) : tool
const run = (file, args, options = {}) => execFileSync(file, args, { encoding: 'utf8', maxBuffer: 2 ** 26, timeout: 180_000, ...options })
// The tool that makes the phone and the one that starts it look in different folders by default.
process.env.ANDROID_AVD_HOME = join(work, 'avd')
mkdirSync(process.env.ANDROID_AVD_HOME)
const adb = (...args) => run(join(sdk, 'platform-tools', 'adb'), ['-e', ...args])
const say = line => { console.log(line); appendFileSync(join(walk, 'results.txt'), line + '\n') }

const jars = readdirSync(join(cache, 'caches', 'modules-2'), { recursive: true }).filter(name => name.endsWith('.jar')).map(name => join(cache, 'caches', 'modules-2', name))
if (!jars.some(name => /[\\/]bundletool-[\d.]+\.jar$/.test(name))) throw new Error('No bundletool in ' + cache)
writeFileSync(join(work, 'classpath'), '-cp "' + jars.join(delimiter) + '"')
const tools = readdirSync(join(sdk, 'build-tools')).filter(name => name.startsWith('36')).sort().at(-1)
run(java('keytool'), ['-genkeypair', '-keystore', join(work, 'test.jks'), '-alias', 'test', '-keyalg', 'RSA', '-validity', '30', '-dname', 'CN=Test', '-storepass', 'for-testing', '-keypass', 'for-testing'])
/** One APK with everything, signed with a throwaway key as Google would sign with the app's own. */
function apk(version) {
  const out = join(work, version + '.apks'), folder = mkdtempSync(join(work, 'apk-'))
  run(java('java'), ['@' + join(work, 'classpath'), 'com.android.tools.build.bundletool.BundleToolMain', 'build-apks', '--mode=universal', '--bundle=' + join(walk, 'store', 'version-' + version + '.aab'),
    '--output=' + out, '--aapt2=' + join(sdk, 'build-tools', tools, 'aapt2'), '--ks=' + join(work, 'test.jks'), '--ks-key-alias=test', '--ks-pass=pass:for-testing', '--key-pass=pass:for-testing'])
  run('unzip', ['-q', out, 'universal.apk', '-d', folder])
  return join(folder, 'universal.apk')
}
const [first, second, again] = [1, 2, 3].map(apk)
const ours = 'package="' + appId + '"', resumed = () => /(?:topResumedActivity|mResumedActivity)[=:].*/.exec(adb('shell', 'dumpsys', 'activity', 'activities'))?.[0] ?? ''
// While a window opens the phone may say there is nothing to read and leave the file as it was: never read an earlier screen.
const screen = () => { adb('shell', 'rm', '-f', '/sdcard/ui.xml'); adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); return adb('shell', 'cat', '/sdcard/ui.xml') }
const press = node => {
  const [, x1, y1, x2, y2] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).map(Number)
  adb('shell', 'input', 'tap', String((x1 + x2) >> 1), String((y1 + y2) >> 1))
}
async function until(text, seconds = 90) {
  let last = ''
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(700)) {
    try {
      last = screen()
      if (last.includes(ours) && last.includes(text)) return last
      // A question from the phone about its own parts, asked before the setting above: keep waiting for them. One about the app is a failure.
      if (last.includes('package="android"') && / responding"/.test(last) && !/Water|Notes/.test(last)) press(last.match(/<node [^>]*>/g).find(row => /text="Wait"/.test(row)))
    } catch { /* the screen is still moving */ }
  }
  throw new Error('Not on the screen: ' + text + '\n' + last.slice(0, 3000))
}
async function tap(match) {
  const node = (await until('')).match(/<node [^>]*>/g).find(row => row.includes(ours) && match.test(row))
  if (!node) throw new Error('Nothing to tap for ' + match)
  press(node)
  await pause(600)
}
const picture = name => writeFileSync(join(walk, name + '.png'), run(join(sdk, 'platform-tools', 'adb'), ['-e', 'exec-out', 'screencap', '-p'], { encoding: 'buffer' }))
const open = () => adb('shell', 'am', 'start', '-W', '-n', appId + '/.MainActivity')
const installed = () => /versionCode=(\d+)/.exec(adb('shell', 'dumpsys', 'package', appId))[1]

const avd = (args, options) => run(join(sdk, 'cmdline-tools', 'latest', 'bin', 'avdmanager'), args, options)
const shape = avd(['list', 'device', '-c']).split(/\s+/).includes('small_phone') ? 'small_phone' : 'pixel_6'
avd(['create', 'avd', '--force', '-n', 'planaria', '-k', image, '-d', shape], { input: 'no\n' })
const phone = spawn(join(sdk, 'emulator', 'emulator'), ['-avd', 'planaria', '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-gpu', 'swiftshader_indirect', '-memory', '3072'], { stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
for (const stream of [phone.stdout, phone.stderr]) stream.on('data', part => { log = (log + part).slice(-4000) })
try {
  const from = Date.now()
  for (;; await pause(2000)) {
    if (phone.exitCode !== null || Date.now() - from > 300_000) throw new Error('The emulator did not start\n' + log)
    try { if (adb('shell', 'getprop', 'sys.boot_completed').trim() === '1') break } catch { /* not there yet */ }
  }
  // Without a graphics card the phone's own parts can be slow at first; their "isn't responding" question must not cover the app.
  for (const [name, value] of [['hide_error_dialogs', 1], ['window_animation_scale', 0], ['transition_animation_scale', 0], ['animator_duration_scale', 0]]) adb('shell', 'settings', 'put', 'global', name, String(value))
  // After its first start the phone opens its home screen once more, which would cover the app: wait until that has settled.
  for (let calm = 0; calm < 8; await pause(2000)) {
    if (Date.now() - from > 420_000) throw new Error('The home screen did not settle: ' + resumed())
    try { calm = /launcher/i.test(resumed()) ? calm + 1 : 0 } catch { calm = 0 }
  }
  const api = adb('shell', 'getprop', 'ro.build.version.sdk').trim()
  adb('logcat', '-c')

  adb('install', first); open()
  await until('Nothing here yet')
  await tap(/class="android\.widget\.EditText"/); adb('shell', 'input', 'text', 'Water%sthe%sfern'); await pause(500)
  await tap(/class="android\.widget\.Button"/); await until('Water the fern'); picture('emulator-1')
  adb('shell', 'am', 'force-stop', appId); open(); await until('Water the fern')
  say('PASS  real      Android ' + api + ' emulator: version 1 opens, takes an entry and still has it after a restart')

  adb('install', '-r', second); open()
  if (!/add plant/i.test(await until('Water the fern')) || installed() !== '2') throw new Error('Version 2 is not what runs')
  picture('emulator-2')
  say('PASS  real      Android ' + api + ' emulator: version 2 replaces it, shows the change and keeps the entry')

  // The earlier work again under a higher number: Android takes it as an update, which it would not for version 1.
  let refused = false
  try { adb('install', '-r', first) } catch { refused = true }
  if (!refused || installed() !== '2') throw new Error('Android accepted the lower number')
  adb('install', '-r', again); open()
  if (/add plant/i.test(await until('Water the fern')) || installed() !== '3') throw new Error('Version 3 does not show the earlier work')
  picture('emulator-3')
  const crashes = adb('logcat', '-d', '-b', 'crash')
  if (adb('logcat', '-d', '-b', 'events', '-s', 'am_anr').includes(appId)) throw new Error('The app stopped responding')
  if (crashes.includes(appId)) throw new Error('The app crashed\n' + crashes.slice(0, 3000))
  say('PASS  real      Android ' + api + ' emulator: version 1 is refused as an update, version 3 brings the earlier work back and keeps the entry')
} catch (error) {
  say('FAIL  real      Android emulator · ' + String(error.message).split('\n')[0])
  console.log(String(error.message).slice(-3500))
  try { console.log(resumed() + '\n' + adb('logcat', '-d', '-b', 'crash').slice(-2000)) } catch { /* no phone */ }
  try { picture('emulator-failed') } catch { /* no screen */ }
  process.exitCode = 1
} finally { phone.kill() }

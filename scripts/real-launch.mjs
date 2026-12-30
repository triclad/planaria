// One real launch through the packaged Planaria: a new profile and product, its tests, a rehearsal, then Cloudflare.
// Nothing is a stand-in. A real site appears on the internet, so a person at this computer signs in to Cloudflare and
// answers Planaria's own confirmation; this script never does either. It needs --publish to go past the rehearsal. Run:
// Sign-in pages open only in the Chrome profile named with --chrome, a folder name such as "Profile 3" from chrome://version.
// Nothing in that profile is read here; the person sees which account is signed in there.
//   node scripts/real-launch.mjs <folder for screenshots> <path of the packaged Planaria> [--publish --chrome="Profile 3"]
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'
import { testKeychain } from './test-keychain.mjs'
import { testChrome } from './linked-chrome.mjs'

const [shotsArg, binary] = process.argv.slice(2).filter(a => !a.startsWith('--'))
if (!shotsArg || !binary) throw new Error('Name a screenshot folder and the packaged Planaria.')
const online = process.argv.includes('--publish')
const chrome = process.argv.find(a => a.startsWith('--chrome='))?.slice(9)
if (online && !chrome) throw new Error('Name the Chrome profile that signs in, for example --chrome="Profile 3".')
if (chrome && !/^(?:Default|Profile [0-9]+)$/.test(chrome)) throw new Error('Use a Chrome profile folder: Default or Profile 3.')
const shots = resolve(shotsArg)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-real-launch-')))
mkdirSync(join(home, 'app-data'), { recursive: true })
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: 'zh-CN' }))
testKeychain(home)
testChrome(home, { [chrome ?? 'Default']: 'Launch check' })
const slug = 'launch-check-' + Date.now().toString(36)
// Tokens of this computer must not decide which account is used.
const env = Object.fromEntries(Object.keys(process.env).filter(key => /^(?:CLOUDFLARE|CF|WRANGLER|ANTHROPIC|OPENAI|GITHUB|GH)_/i.test(key)).map(key => [key, undefined]))
if (online) process.env.PLANARIA_SHOW_QA = '1'
const app = await launch({ command: resolve(binary), home, shots, env, args: ['--lang=zh-CN'] })
const rows = []
const say = line => { rows.push(line); console.log(line) }
let w
async function step(name, work) {
  const from = Date.now()
  try { const note = await work(); say('PASS  ' + name + (note ? ' · ' + note : '') + ' (' + ((Date.now() - from) / 1000).toFixed(1) + ' s)') } catch (error) {
    say('FAIL  ' + name + ' · ' + String(error.message).slice(0, 1500))
    await w?.shot('failed').catch(() => {})
    throw error
  }
}
const stop = () => w.js('document.querySelector("[data-stop]")?.dataset.stop ?? ""')
const start = () => w.click(undefined, '[data-action=start]')
async function finished(seconds) {
  await w.until('document.querySelector(".publish-card.good") || document.querySelector("[data-stop]")', 'the end of the launch', seconds)
  if (await stop()) throw new Error('Stopped at ' + await stop())
}
/** Wait for the person: every stop that is theirs is allowed, a problem ends the run. */
async function withPerson(done, minutes) {
  let last = ''
  for (const end = Date.now() + minutes * 60_000; Date.now() < end; await new Promise(next => setTimeout(next, 500))) {
    if (await w.js(done)) return
    const code = await stop()
    if (code && code !== last) console.log('WAITING · ' + (last = code))
    if (code && !['signin', 'choose-account', 'approval', 'email'].includes(code)) throw new Error('Stopped at ' + code)
  }
  throw new Error('Nobody finished this within ' + minutes + ' minutes.')
}
// The copy the launch guide offers first: the starter workspace beside the products folder.
const checkout = async () => join(dirname(await w.js('window.planaria.products.root()')), 'workspaces', slug, 'bootstrap')
const address = () => w.js('document.querySelector(".publish-card.good .path")?.innerText ?? ""')
/** Asked from here, not by Planaria: does the public address show this text? */
async function shows(url, wanted) {
  if (!/^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(url)) throw new Error('Not a public address: ' + url)
  for (let i = 0; i < 24; i++) {
    const page = await fetch(url + '/?check=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : '', () => '')
    if (page.includes(wanted)) return
    await new Promise(next => setTimeout(next, 5000))
  }
  throw new Error('The public page does not show: ' + wanted)
}

try {
  await step('Start the package with an empty home and create a profile', async () => {
    w = await app.attach()
    await w.js('window.planaria.desktop.create("Launch check", ' + JSON.stringify(chrome ?? 'Default') + ', "")'); w = await app.profileWindow()
    await w.shot('profile')
  })
  await step('Create a web app', async () => {
    await w.click(undefined, '.tree .nav-products .section button.icon'); await w.click(undefined, '[data-action=new-product]')
    await w.until('document.querySelector("dialog.new-product input[name=slug]")', 'the new product form')
    await w.click(undefined, 'dialog.new-product input[value=webapp]')
    await w.type('input[name=name]', 'Launch check'); await w.type('input[name=slug]', slug)
    if (await w.js('document.querySelector("select[name=agent]").value')) await w.choose('select[name=agent]', '')
    await w.click(undefined, 'dialog.new-product button[type=submit]')
    await w.until('!document.querySelector("dialog.new-product")', 'the product', 40); await w.shot('product')
  })
  const edit = async heading => {
    const file = join(await checkout(), 'index.html')
    const page = readFileSync(file, 'utf8')
    const next = page.replace(/<h1>.*<\/h1>/, () => '<h1>' + heading + '</h1>')
    if (next === page) throw new Error('The page has no heading to change.')
    writeFileSync(file, next)
    // Saved here, so the only confirmations left are the ones that change the internet.
    const git = spawnSync('git', ['-c', 'user.name=Launch check', '-c', 'user.email=launch@local.invalid', 'commit', '-qam', heading], { cwd: await checkout() })
    if (git.status !== 0) throw new Error('The change was not saved.')
  }
  await step('Change the product and rehearse on this computer', async () => {
    await edit('Launch check version one')
    await w.click(undefined, '[data-part=version]')
    await w.choose('select[name=analytics]', 'none'); await start(); await finished(90); await w.shot('rehearsal')
    const url = await address()
    if (!(await (await fetch(url)).text()).includes('Launch check version one')) throw new Error('The rehearsal shows something else')
  })
  await step('A failing test stops the launch, and a repair lets it go on', async () => {
    const file = join(await checkout(), 'test.mjs'), good = readFileSync(file, 'utf8')
    writeFileSync(file, good + "\ntest('broken', () => { throw new Error('broken on purpose') })\n")
    await start(); await w.until('document.querySelector("[data-stop=tests]")', 'the stop', 90)
    writeFileSync(file, good)
    await w.click(undefined, '[data-action=continue]')
    await w.until('!document.querySelector("[data-stop=tests]")', 'the launch goes on', 60); await finished(90)
  })
  await step('Install the real Cloudflare tool and stop for the sign-in', async () => {
    await w.click(undefined, '[data-channel=cloudflare]'); await w.click(undefined, 'input[name=hidden]')
    await start(); await w.until('document.querySelector("[data-stop]")', 'the sign-in stop', 300); await w.shot('sign-in')
    if (await stop() !== 'signin') throw new Error('Stopped at ' + await stop())
  })
  if (online) {
    let url
    await step('The person signs in and confirms; the public site shows version one', async () => {
      await withPerson('!!document.querySelector(".publish-card.good")', 45); await w.shot('live')
      url = await address(); await shows(url, 'Launch check version one'); return url
    })
    await step('Version two replaces it after another confirmation', async () => {
      await edit('Launch check version two'); await start()
      await w.until('!document.querySelector(".publish-card.good")', 'a new run', 30)
      await withPerson('!!document.querySelector(".publish-card.good")', 30); await shows(url, 'Launch check version two'); await w.shot('version-two')
    })
    await step('Version one comes back after another confirmation', async () => {
      await w.click('回到这个版本')
      await withPerson('document.querySelectorAll(".publish-versions li").length >= 3', 30); await shows(url, 'Launch check version one'); await w.shot('restored')
    })
    say('LEFT ONLINE · ' + url + ' · its owner decides whether to delete it in Cloudflare')
  }
} catch { process.exitCode = 1 } finally {
  writeFileSync(join(shots, 'results.txt'), rows.join('\n') + '\n')
  await app.close().catch(error => { console.log(error.message); process.exitCode = 1 })
  // Leave no Cloudflare sign-in behind in the test home.
  if (online) {
    for (const id of readdirSync(join(home, 'app-data', 'profiles'))) {
      const own = join(home, 'app-data', 'profiles', id), tool = join(own, 'publish', 'tools', 'wrangler')
      const out = spawnSync(process.execPath, ['-r', join(tool, 'runtime.cjs'), join(tool, 'node_modules', 'wrangler', 'wrangler-dist', 'cli.js'), 'logout'],
        { cwd: home, env: { PATH: process.env.PATH, HOME: join(own, 'home') }, timeout: 60_000, stdio: 'ignore' })
      console.log(out.status === 0 ? 'Signed out of Cloudflare.' : 'Sign-out did not finish; remove this app in Cloudflare under My Profile, Authorized applications.')
    }
  }
  if (process.exitCode) console.log('Kept for a look: ' + home)
  else rmSync(home, { recursive: true, force: true, maxRetries: 3 })
}

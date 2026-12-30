// The guided setup of Google Cloud and GitHub, from two empty accounts to a product that can be released, walked in the
// real Planaria window.
// Real: Planaria itself, every click in it, the steps and their order, the list of changes and the yes to it, opening and
// closing the browser in its two ways, the local server for the agent, what the agent may read and press, the files written.
// STAND-INS: gh and gcloud (they answer in the real tools' words and remember what was made), the pages of Google and GitHub
// (marked as simulated), Chrome (the same engine inside Electron), the coding agent (a fixed list of moves), Google's list
// pages, and the person. No account is used. Launchkit is real, so its plan asks Google once, with a made-up sign-in that
// can only fail; nothing else leaves this computer. Linux and macOS. Run:
//   pnpm build && pnpm build:launchkit && xvfb-run -a node scripts/guided-walk.mjs <folder for screenshots> [language: zh-CN, zh-TW, en] [google or github, to walk only one]
// PLANARIA_APP=<installed or unpacked Planaria> walks that program instead of the one built here.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { guidedMessages } from '../src/main/domain/locales/guided.ts'
import { releaseMessages } from '../src/main/domain/locales/release.ts'
import { launch } from './drive-app.mjs'
import { testKeychain } from './test-keychain.mjs'

const shots = resolve(process.argv[2] ?? 'guided-walk')
const lang = process.argv[3] ?? 'zh-CN'
const only = process.argv[4]
const words = messages => (key, params = {}) => (lang === 'en' ? key : messages[key][lang === 'zh-CN' ? 0 : 1]).replace(/\{(\w+)\}/g, (_, name) => params[name])
const say = words(guidedMessages), release = words(releaseMessages)
const home = mkdtempSync(join(tmpdir(), 'planaria-guided-'))
const tools = join(home, '.local', 'bin'), world = join(home, 'world')
for (const dir of [tools, world, shots, join(home, 'app-data')]) mkdirSync(dir, { recursive: true })
const electron = createRequire(import.meta.url)('electron')
const standIns = resolve('scripts/guided-stand-ins')
const quote = text => "'" + text.replaceAll("'", "'\\''") + "'"
const program = (name, command, dir = tools) => { const file = join(dir, name); writeFileSync(file, '#!/bin/sh\nPLANARIA_WALK_WORLD=' + quote(world) + '\nexport PLANARIA_WALK_WORLD\nexec ' + command + ' "$@"\n'); chmodSync(file, 0o755); return file }
const node = quote(process.execPath) + ' --disable-warning=ExperimentalWarning --experimental-strip-types '
for (const name of ['gh', 'gcloud']) program(name, node + quote(join(standIns, 'tool.mjs')) + ' ' + name)
const sandbox = process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) ? ['--no-sandbox'] : []
const chrome = program('stand-in-chrome', [electron, ...sandbox, join(standIns, 'chrome.cjs')].map(quote).join(' '))
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: lang }))

const mina = 'mina@kite.example'
const cloud = () => JSON.parse(readFileSync(join(world, 'cloud.json'), 'utf8'))
writeFileSync(join(world, 'cloud.json'), JSON.stringify({ account: mina, login: 'mina-kite', terms: false, scopes: 'gist, read:org, repo, workflow', changes: [], projects: [], robots: [], repos: [] }))

// Google's list pages, for the account or for the service account that the token names.
const google = createServer((req, res) => {
  const url = new URL(String(req.headers['x-stand-in']))
  const who = Buffer.from(/^Bearer stand-in-(.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '', 'base64url').toString()
  const json = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
  if (!who) return json({}, 401)
  if (url.pathname.endsWith('/userinfo')) return json({ email: who, email_verified: true })
  if (url.hostname.startsWith('iamcredentials')) {
    const robot = /serviceAccounts\/(.+):generateAccessToken$/.exec(url.pathname)[1]
    const allowed = cloud().robots.find(([id]) => id === robot)?.[1].includes('user:' + who + ' roles/iam.serviceAccountTokenCreator')
    return allowed ? json({ accessToken: 'stand-in-' + Buffer.from(robot).toString('base64url'), expireTime: new Date(Date.now() + 6e5).toISOString() }) : json({}, 403)
  }
  if (url.hostname.startsWith('cloudresourcemanager')) return json({ projects: cloud().projects.map(([projectId]) => ({ projectId, displayName: projectId.startsWith('planaria-records') ? 'Planaria records' : 'Planaria products', state: 'ACTIVE' })) })
  const list = existsSync(join(world, 'analytics.json')) ? JSON.parse(readFileSync(join(world, 'analytics.json'), 'utf8')) : {}
  if (url.pathname.endsWith('/accountSummaries')) return json(list.email === who && list.editor ? { accountSummaries: [{ propertySummaries: [{ property: 'properties/4100200', displayName: 'Kite site' }] }] } : {})
  if (url.pathname.endsWith('/dataStreams')) return json({ dataStreams: [] })
  json({}, 404)
})
await new Promise(done => google.listen(0, '127.0.0.1', done))
const standIn = 'http://127.0.0.1:' + google.address().port + '/'

// Found, so nothing is downloaded. Launchkit asks Google who it is first, so it never gets as far as running this.
program('terraform', 'false')
if (!(process.platform === 'darwin' && process.env.CI)) testKeychain(home)
const app = await launch({
  command: process.env.PLANARIA_APP ?? electron, home, userHome: process.platform === 'darwin' && process.env.CI ? homedir() : home, shots, answer: 'approve', args: [...sandbox, ...(process.env.PLANARIA_APP ? [] : ['.'])],
  env: { SHELL: '/bin/bash', PATH: [tools, '/usr/bin', '/bin'].join(':'), PLANARIA_CHROME: chrome }
})
await app.main.evaluate('(() => { const require = process.getBuiltinModule("module").createRequire(' + JSON.stringify(join(process.cwd(), 'x.js')) + ');' +
  'const { shell, net } = require("electron"); globalThis.__opened = []; shell.openExternal = async u => { __opened.push(u) };' +
  'for (const owner of [globalThis, net]) { const real = owner.fetch.bind(owner); owner.fetch = (input, init = {}) => { const url = new URL(input);' +
  'if (/\\.googleapis\\.com$/.test(url.hostname)) return real(' + JSON.stringify(standIn) + ', { ...init, headers: { ...init.headers, "x-stand-in": url.href } });' +
  'if (!/^(?:127\\.0\\.0\\.1|localhost)$/.test(url.hostname)) return Promise.reject(new TypeError("fetch failed")); return real(input, init) } } })()')

let job = 0
/** The person's hand in the browser window. */
async function person(...acts) {
  const id = ++job, answer = join(world, 'hand-' + id + '.json')
  writeFileSync(join(world, 'hand.new'), JSON.stringify({ id, acts })); renameSync(join(world, 'hand.new'), join(world, 'hand.json'))
  for (let i = 0; i < 400 && !existsSync(answer); i++) await pause(100)
  if (!existsSync(answer)) throw new Error('No browser window: ' + JSON.stringify(acts))
  const said = JSON.parse(readFileSync(answer, 'utf8'))
  if (said.startsWith('FAILED')) throw new Error('In the browser: ' + said)
  return said
}
let w
const photo = name => person(['shot', join(shots, String(++w.count).padStart(2, '0') + '-' + name + '.png')])
const results = []
async function step(name, work) {
  if (only && /^(?:Google|GitHub) /.test(name) && !name.toLowerCase().startsWith(only)) return
  const from = Date.now()
  try { await work(); results.push('PASS  ' + name + ' (' + ((Date.now() - from) / 1000).toFixed(1) + ' s)') } catch (error) {
    results.push('FAIL  ' + name + ' · ' + String(error.message).slice(0, 1800)); process.exitCode = 1
    await w?.shot('failed').catch(() => {})
    throw error
  } finally { console.log(results.at(-1)) }
}
const at = (id, seconds = 40) => w.until('document.querySelector(".guided-step[data-step=' + id + '][aria-busy=false]")', 'the step ' + id, seconds)
const press = action => w.click(undefined, 'dialog.guided [data-action=' + action + ']')
const helper = (state, seconds = 40) => w.until('document.querySelector("[data-helper=' + state + ']")', 'the agent: ' + state, seconds)
const must = (ok, what) => { if (!ok) throw new Error(what) }
const changes = () => cloud().changes.length
const lines = () => w.js('[...document.querySelectorAll(".guided-change li")].map(li => li.dataset.kind)')
const checks = async () => { await w.click(undefined, '[data-part=version]'); await w.click(undefined, '[data-action=launch-checks]') }
// Cloud pages are under the resources of a product, checks and delivery under its versions.
const openPage = async name => {
  if (await w.js('!!document.querySelector("dialog.release")')) await w.click(undefined, 'dialog.release header [data-window=close]')
  if (name === 'Infrastructure') await w.click(undefined, '[data-part=resources]'); else await checks()
  await w.click(release(name), 'dialog.release nav button')
}

try {
  await step('A new profile and a product with nothing online', async () => {
    w = await app.attach()
    await w.js('window.planaria.desktop.create("Kite studio")'); w = await app.profileWindow()
    // In the profile's own folder of programs, which comes first: a real Claude Code of this computer must not start.
    const profiles = join(home, 'app-data', 'profiles')
    program('claude', node + quote(join(standIns, 'agent.mjs')), join(profiles, readdirSync(profiles)[0], 'bin'))
    must(await w.js('window.planaria.agents.detect().then(found => found.claude)'), 'No agent')
    await w.click(undefined, '.tree .nav-products .section button.icon'); await w.click(undefined, '[data-action=new-product]')
    await w.until('document.querySelector("dialog.new-product input[name=slug]")', 'the new product form')
    await w.click(undefined, 'dialog.new-product input[value=webapp]')
    await w.type('input[name=name]', 'Paper kite'); await w.type('input[name=slug]', 'paper-kite')
    if (await w.js('document.querySelector("select[name=agent]").value')) await w.choose('select[name=agent]', '')
    await w.click(undefined, 'dialog.new-product button[type=submit]')
    await w.until('!document.querySelector("dialog.new-product")', 'the product', 40)
    await checks()
  })
  await step('Google 0: the Infrastructure page says what is missing and offers one button', async () => {
    await openPage('Infrastructure')
    await w.until('document.querySelector(".release-needs [data-action=guide]")', 'the button'); await w.shot('google-start')
    await w.click(undefined, '.release-needs [data-action=guide]')
  })
  await step('Google 1: the person signs in, in a browser that nothing controls', async () => {
    await at('signin'); await w.shot('google-signin')
    await press('signin'); await w.until('document.querySelector(".guided-waiting")', 'waiting for the person')
    await photo('google-signin-page'); await person(['click', 'Allow'])
    await at('terms')
  })
  await step('Google 2: the agent points, the person accepts the terms', async () => {
    await press('lead'); await helper('yours'); await w.shot('google-terms-turn'); await photo('google-terms-page')
    await w.until('document.querySelector("[data-helper=yours] blockquote")?.innerText.includes("Agree and continue")', 'the second hint')
    must(!cloud().terms, 'The agent accepted the terms')
    await person(['click', 'I agree to the Google Cloud Platform Terms of Service'], ['click', 'Agree and continue'])
    await at('billing')
  })
  await step('Google 3: signed out in between, so the person signs in alone before the agent comes back', async () => {
    rmSync(join(world, 'google-session'))
    await w.js('new Promise(done => setTimeout(done, 2500))')
    await press('lead'); await w.until('document.querySelector("[data-action=signed-in]")', 'the wish for a sign-in', 40); await w.shot('google-sign-in-first')
    await person(['click', 'Allow'], ['text'])
    await press('signed-in'); await helper('yours'); await w.shot('google-card-turn'); await photo('google-card-page')
    await person(['type', 'Name and address', 'Mina Kite, 1 Example Street'], ['type', 'Card number', '4000 0000 0000 0000'], ['click', 'Submit and enable billing'])
    await at('projects')
    const saw = readFileSync(join(world, 'agent-saw.log'), 'utf8')
    must(saw.includes('Card number') && !/Mina Kite|4000|0000 0000/.test(saw), 'The agent was shown what the person typed')
  })
  await step('Google 4: two projects, made only after the yes', async () => {
    must(changes() === 0, 'Something was made before the first yes')
    must((await lines()).join() === 'create,create,grant', 'Another list: ' + await lines())
    await w.shot('google-projects'); await press('confirm'); await at('robot')
    must(changes() === 3, 'Not exactly the three changes')
  })
  await step('Google 5: the service account and its permissions', async () => {
    await w.shot('google-robot'); await press('confirm'); await at('permit', 90)
  })
  await step('Google 6: the person allows the service account', async () => {
    await press('signin'); await w.until('document.querySelector(".guided-waiting")', 'waiting for the person')
    await person(['click', 'Allow']); await at('analytics')
  })
  await step('Google 7: the agent fills in Analytics and asks before it saves', async () => {
    await press('lead'); await helper('asking'); await w.shot('google-analytics-question'); await photo('google-analytics-page')
    must(!existsSync(join(world, 'analytics.json')), 'Saved without a yes')
    await press('allow'); await at('product', 60)
    must(JSON.parse(readFileSync(join(world, 'analytics.json'), 'utf8')).email.endsWith('.iam.gserviceaccount.com'), 'Another user was added')
  })
  await step('Google 8: tried as the service account, then one line in launch.yaml', async () => {
    await w.shot('google-launch-file'); await press('confirm')
    await w.until('document.querySelector("[data-step=finished]")', 'the end', 60); await w.shot('google-finished')
    await press('finish')
    await w.until('!document.querySelector(".release-needs")', 'nothing missing any more'); await w.shot('google-page-after')
  })
  await step('Google again: opening the guide changes nothing and ends in the same place', async () => {
    const before = changes()
    await w.click(undefined, 'dialog.release [data-action=guide]'); await w.until('document.querySelector("[data-step=finished]")', 'the end', 60)
    must(changes() === before, 'It changed something'); await press('finish')
  })
  await step('Google and then Launchkit: it reads what the guide wrote and starts a plan as the service account', async () => {
    await openPage('Readiness'); await w.click(release('Check offline'), 'dialog.release button')
    await w.until('document.querySelector(".reading [data-state=green], .reading [data-state=red]")', 'the five readings', 60); await w.shot('launchkit-readiness')
    must(!await w.js('!!document.querySelector("dialog.release [role=alert]")'), 'Launchkit was refused')
    await openPage('Infrastructure'); await w.click(release('Run plan'), 'dialog.release button')
    await w.until('/did not accept|No connection/.test(document.body.innerText)', 'Launchkit’s answer about the sign-in', 60); await w.shot('launchkit-plan')
    await checks()
  })
  await step('GitHub 1 and 2: an account, then a code that the person types', async () => {
    await openPage('Delivery'); await w.until('document.querySelector(".release-needs [data-action=guide]")', 'the button'); await w.shot('github-start')
    await w.click(undefined, '.release-needs [data-action=guide]')
    await at('account'); await w.shot('github-account')
    must(!await w.js('!!document.querySelector("dialog.guided [data-action=lead]")'), 'The agent is offered for a sign-up')
    await press('done'); await at('allow'); await press('signin'); await w.see('KITE-2468'); await w.shot('github-code')
    await person(['type', 'Code', 'KITE-2468'], ['click', 'Authorize github']); await at('place')
  })
  await step('GitHub 3: a new organisation, with the agent pointing', async () => {
    await w.js('document.querySelector("dialog.guided details").open = true'); await w.shot('github-place')
    await press('lead'); await helper('yours'); await photo('github-plan-page')
    await person(['click', 'Create a free organization'])
    await w.until('document.querySelector("[data-helper=yours] blockquote")?.innerText.includes("Next")', 'the second hint'); await photo('github-organisation-page')
    await person(['type', 'Organization name', 'kite-club'], ['type', 'Contact email', mina], ['click', 'I hereby accept the Terms of Service'], ['click', 'Next'])
    await w.until('document.querySelector("dialog.guided select[name=owner]")?.value === "kite-club"', 'the new organisation', 30); await w.shot('github-place-chosen')
    await press('done'); await at('repository')
  })
  await step('GitHub 4 and 5: a private repository after the yes, then a real check', async () => {
    const before = changes()
    await w.shot('github-repository'); must(!cloud().repos.length, 'Made before the yes')
    await press('confirm'); await w.until('document.querySelector("[data-step=finished]")', 'the end', 60); await w.shot('github-finished')
    must(changes() === before + 1 && JSON.stringify(cloud().repos) === JSON.stringify([['kite-club/paper-kite', { private: true, push: true, actions: true }]]), 'Another repository: ' + JSON.stringify(cloud().repos))
    await press('finish')
  })
  await step('Google 9: every sign-in met a browser that was not controlled', async () => {
    const seen = readFileSync(join(world, 'sign-ins.log'), 'utf8').trim().split('\n')
    must(seen.length === 3 && seen.every(row => row.endsWith('webdriver=false')), seen.join(', '))
  })
  await step('Planaria wrote no secret, no code and no card', async () => {
    const root = join(home, 'app-data', 'profiles', readdirSync(join(home, 'app-data', 'profiles'))[0])
    for (const name of readdirSync(root).filter(name => name.endsWith('.json'))) must(!/stand-in|KITE-2468|4000 0000|PLANARIA_SETUP_KEY/.test(readFileSync(join(root, name), 'utf8')), name + ' holds a secret')
  })
} catch (error) {
  console.log(app.log().slice(-1500)); console.log(String(error.stack).slice(0, 600))
  if (existsSync(join(world, 'agent.log'))) console.log(readFileSync(join(world, 'agent.log'), 'utf8').slice(-2500))
} finally {
  await app.close()
  writeFileSync(join(world, 'stop'), '') // the browser window closes itself
  google.close()
  writeFileSync(join(shots, 'result.txt'), ['Stand-ins: gh, gcloud, the pages of Google and GitHub, Chrome (the same engine inside Electron), the coding agent, Google’s list pages, and the person.', ...results].join('\n') + '\n')
}
process.exit()

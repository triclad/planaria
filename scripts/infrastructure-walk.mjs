// The infrastructure profile, walked in the real Planaria window: five confirmed connections, optional defaults, a new product that takes them
// over, a launch into the bound Cloudflare account, then what goes wrong: a missing program, an ended sign-in, another
// account, an Analytics switch that is off, no internet.
// Real: every window and click, the text of the system questions, Planaria's reading and judging of the tools' answers,
// the files it writes, the product, the site build and the publishing steps.
// STAND-INS: gh, gcloud and wrangler are small programs that answer in the real tools' words; Google's list pages are
// answered inside this app; "the owner presses Allow" is this script. No account is used and nothing leaves this
// computer. Linux and macOS. Run:
//   pnpm build && xvfb-run -a node scripts/infrastructure-walk.mjs <folder for screenshots> [language: zh-CN, zh-TW, en] [path of a packaged Planaria]
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { infrastructureMessages } from '../src/main/domain/locales/infrastructure.ts'
import { onboardingMessages } from '../src/main/domain/locales/onboarding.ts'
import { launch } from './drive-app.mjs'
import { openLinked, testChrome, watchChrome } from './linked-chrome.mjs'
import { setupAssistant, enrollmentCases } from './enrollment-cases.mjs'
import { registrationLab } from './registration-lab.mjs'
import { trialServices, validReceipt } from '../src/main/domain/account-trial.ts'
import { workbenchMessages } from '../src/main/domain/locales/workbench.ts'

const standalone = process.argv[2] === '--enrollment'
const shots = resolve(standalone ? join('dist', 'account-tests', 'enrollment-' + randomUUID()) : process.argv[2] ?? 'infrastructure-walk')
const lang = standalone ? 'zh-CN' : process.argv[3] ?? 'zh-CN'
// Append --checklist to test the multi-service flow in a fresh profile.
const enrollment = process.argv.includes('--enrollment')
const registration = process.argv.includes('--registration')
const checklist = registration || process.argv.includes('--checklist')
const packaged = !standalone && process.argv[4] && !process.argv[4].startsWith('--') ? resolve(process.argv[4]) : undefined
const sayLabel = key => lang === 'en' ? key : workbenchMessages[key][lang === 'zh-CN' ? 0 : 1]
const say = (key, params = {}) => (lang === 'en' ? key : infrastructureMessages[key][lang === 'zh-CN' ? 0 : 1]).replace(/\{(\w+)\}/g, (_, name) => params[name])
const on = key => lang === 'en' ? key : onboardingMessages[key][lang === 'zh-CN' ? 0 : 1]
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-infrastructure-')))
// Only the disposable home belongs to this run. Screenshots stay in the caller's output directory.
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const tools = join(home, 'tools'), world = join(home, 'world')
const custom = join(tools, 'sdk', 'bin')
mkdirSync(custom, { recursive: true })
mkdirSync(join(custom, '..', 'lib'))
writeFileSync(join(custom, '..', 'lib', 'gcloud.py'), '# stand-in')
for (const dir of [tools, world, join(home, 'app-data')]) mkdirSync(dir, { recursive: true })
const lab = registration || enrollment ? await registrationLab() : undefined
const mina = lab?.accounts.gcp ?? 'mina@kite.example', theo = 'theo@lab.example'
const club = 'a'.repeat(32), secondClub = 'b'.repeat(32)

// ── Stand-ins. Each keeps who is signed in in the profile's own folder, as the real tool does. ──
// `world/allow-<tool>` is the owner pressing Allow; its text says with which account.
const common = `const fs = require('fs'), path = require('path'); const args = process.argv.slice(2), line = args.join(' ')
const world = ${JSON.stringify(world)}; const has = n => fs.existsSync(path.join(world, n))
const load = f => { try { return JSON.parse(fs.readFileSync(f)) } catch { return { accounts: [] } } }
const store = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)) }
const allowed = async name => { const f = path.join(world, 'allow-' + name); while (!fs.existsSync(f)) await new Promise(r => setTimeout(r, 60)); const who = fs.readFileSync(f, 'utf8'); fs.rmSync(f); return who }
const end = (text, code = 0) => { if (text) console.log(text); process.exit(code) }
`
const program = (name, body) => { const file = join(name === 'gcloud' && !enrollment ? custom : tools, name); writeFileSync(file, '#!' + process.execPath + '\n' + common + '(async () => {\n' + body + '\n})()\n'); chmodSync(file, 0o755) }
const gh = () => program('gh', `const file = path.join(process.env.GH_CONFIG_DIR, 'stand-in.json'), me = load(file)
if (args.includes('--active') && args.includes('--jq') && !args.includes('--show-token') &&
  process.env.GH_CONFIG_DIR === path.join(world, '..', '.config', 'gh')) end('local-owner')
if (has('offline')) end('error connecting to api.github.com\\ncheck your internet connection or https://githubstatus.com', 1)
if (line.startsWith('auth login')) { if (process.env.GH_BROWSER !== '/usr/bin/true') end('Extra browser',1); console.log('\\n! First copy your one-time code: KITE-2468\\nOpen this URL to continue in your web browser: https://github.com/login/device')
  const who = await allowed('gh'); store(file, { accounts: [...new Set([...me.accounts, who])], active: who }); end('✓ Logged in as ' + who) }
if (!me.active) end(line.startsWith('auth status') ? 'You are not logged into any GitHub hosts. To log in, run: gh auth login' : 'To get started with GitHub CLI, please run:  gh auth login', 1)
if (line.startsWith('auth status')) end('github.com\\n' + me.accounts.map(a => '  ✓ Logged in to github.com account ' + a + ' (keyring)\\n  - Active account: ' + (a === me.active)).join('\\n'))
if (line.startsWith('auth switch')) { store(file, { ...me, active: args.at(-1) }); end() }
if (line.startsWith('api user --jq')) end(me.active)
if (line.startsWith('api user/orgs')) end('kite-club')
if (line.startsWith('api graphql')) end(JSON.stringify({ data: { viewer: { id: 'U_1', login: me.active, repositories: { nodes: [{ nameWithOwner: 'kite-club/handbook' }], pageInfo: { hasNextPage: false } } } } }))
end('unknown: ' + line, 1)`)
const gcloud = () => program('gcloud', `const dir = process.env.CLOUDSDK_CONFIG, file = path.join(dir, 'stand-in.json'), key = path.join(dir, 'application_default_credentials.json'), me = load(file)
const token = who => 'stand-in-' + Buffer.from(who).toString('base64url')
const page = async () => { if (!args.includes('--no-launch-browser')) {
    if (process.env.BROWSER !== '/usr/bin/true') end('Unexpected browser launch', 1)
    console.log('Your browser has been opened to visit:\\n\\n    https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=stand-in&state=test-state&redirect_uri=http%3A%2F%2Flocalhost%3A8100%2F\\n\\n')
    return
  }
  console.log('Go to the following link in your browser:\\n\\n    https://accounts.google.com/o/oauth2/auth?response_type=code&client_id=stand-in&state=s\\n\\n')
  const answer = await new Promise(resolve => process.stdin.once('data', chunk => resolve(String(chunk).trim())))
  if (answer !== 'fictional-code') end('Wrong stand-in code', 1) }
if (line.startsWith('auth login')) { await page(); const who = await allowed('gcloud'); store(file, { accounts: [...new Set([...me.accounts, who])], active: who }); end('You are now logged in as [' + who + '].') }
if (line.startsWith('auth application-default login')) { await page(); const who = await allowed('adc'); store(key, { type: 'authorized_user', stand_in: who }); end('Credentials saved') }
if (line.startsWith('auth list --filter')) end(me.active ?? '')
if (line.startsWith('auth list')) end(me.accounts.map(a => a + (a === me.active ? '\\tACTIVE' : '')).join('\\n'))
if (line.startsWith('auth application-default print-access-token')) end(fs.existsSync(key) ? token(load(key).stand_in) : '', fs.existsSync(key) ? 0 : 1)
if (line.startsWith('auth print-access-token')) end(has('expired') ? 'Reauthentication required.' : token(me.active), has('expired') ? 1 : 0)
if (line.startsWith('config set account')) { store(file, { ...me, active: args[3] }); end() }
if (line.startsWith('config set project')) { fs.writeFileSync(path.join(world, 'chosen'), line); end() }
if (line.startsWith('services enable firebase')) end('Operation finished successfully.')
if (line.startsWith('services enable')) { fs.writeFileSync(path.join(world, 'switched-on'), line); end('Operation finished successfully.') }
if (line.startsWith('iam service-accounts describe')) end(has('reader') ? 'email: ' + args[3] : 'NOT_FOUND', has('reader') ? 0 : 1)
if (line.startsWith('iam service-accounts create')) { fs.writeFileSync(path.join(world, 'reader'), line); end('Created service account.') }
if (line.startsWith('iam service-accounts add-iam-policy-binding')) { fs.writeFileSync(path.join(world, 'reader-grant'), line); end('Updated IAM policy.') }
end('unknown: ' + line, 1)`)

// Google's list pages: the token says who asks, as the real one would.
const calls = []
const google = createServer((req, res) => {
  const url = new URL(String(req.headers['x-stand-in']))
  calls.push(url.hostname)
  const who = Buffer.from(/^Bearer stand-in-(.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '', 'base64url').toString()
  const json = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
  if (existsSync(join(world, 'offline'))) return req.socket.destroy()
  if (!who) return json({}, 401)
  if (url.pathname.endsWith('/userinfo')) return json({ email: who, email_verified: true })
  if (url.hostname.startsWith('cloudresourcemanager')) return json({ projects: who === mina ? [{ projectId: 'kite-prod', displayName: 'Kite', state: 'ACTIVE' }, { projectId: 'kite-test', displayName: 'Kite test', state: 'ACTIVE' },
    { projectId: '7old', displayName: 'Old kite', state: 'ACTIVE' },
    ...['east', 'west', 'north', 'south'].map(place => ({ projectId: 'kite-' + place, displayName: 'Kite ' + place, state: 'ACTIVE' }))] : [{ projectId: 'theo-lab', displayName: 'Lab', state: 'ACTIVE' }] })
  if (url.hostname === 'firebase.googleapis.com') {
    // Off where Firebase was never added, and for gcloud’s own project, as Google really answers.
    if (req.method === 'POST') {
      if (!existsSync(join(world, 'terms'))) return json({ error: { code: 403, status: 'PERMISSION_DENIED' } }, 403)
      writeFileSync(join(world, 'firebase-added'), url.pathname)
      return json({ name: 'operations/stand-in', done: true })
    }
    if (!existsSync(join(world, 'firebase-added')) && [undefined, 'kite-east'].includes(req.headers['x-goog-user-project'])) return json({ error: { code: 403, status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] } }, 403)
    return json({ results: [{ projectId: 'kite-prod', displayName: 'Kite', state: 'ACTIVE' }] })
  }
  if (url.hostname === 'iamcredentials.googleapis.com') return json({ accessToken: 'stand-in-' + Buffer.from(url.pathname.split('/').at(-1).split(':')[0]).toString('base64url') })
  if (!existsSync(join(world, 'switched-on'))) return json({ error: { code: 403, status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] } }, 403)
  // A service account sees nothing until the owner adds it in Analytics.
  if (url.pathname.endsWith('/accountSummaries') && who.endsWith('.gserviceaccount.com') && !existsSync(join(world, 'reader-added'))) return json({})
  if (url.pathname.endsWith('/accountSummaries')) return json({ accountSummaries: [{ propertySummaries: [{ property: 'properties/4100200', displayName: 'Kite site' }, { property: 'properties/4100300', displayName: 'Kite test site' }] }] })
  if (url.pathname.endsWith('/dataStreams')) return json({ dataStreams: [{ webStreamData: { measurementId: 'G-KITE1234' } }] })
  json({}, 404)
})
await new Promise(done => google.listen(0, '127.0.0.1', done))
google.unref()
const standIn = 'http://127.0.0.1:' + google.address().port + '/'

writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: lang }))
const trialRequest = { kind: 'sandbox', version: JSON.parse(readFileSync('package.json', 'utf8')).version, nonce: randomUUID(),
  packageSha256: '0'.repeat(64), appSha256: '0'.repeat(64), startedAt: Date.now(), services: trialServices }
if (registration) writeFileSync(join(home, 'app-data', 'trial-request.json'), JSON.stringify(trialRequest), { mode: 0o600 })
if (checklist && !registration) {
  mkdirSync(join(home, '.config', 'gh'), { recursive: true })
  writeFileSync(join(home, '.config', 'gh', 'hosts.yml'), 'owner: fictional-unlinked')
}
if (enrollment) {
  gh(); gcloud()
  for (const agent of ['codex','claude']) program(agent, setupAssistant)
}
// The acceptance window has no profile and no Chrome of its own. Every other walk uses a linked one.
if (!registration) testChrome(home, { Default: enrollment ? 'Paper Harbor' : 'Kite studio' })
const app = await launch({
  command: packaged ?? createRequire(import.meta.url)('electron'), home, shots, answer: 'approve',
  args: [...(process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) && !process.env.PLANARIA_KEEP_SANDBOX ? ['--no-sandbox'] : []),
    ...(registration ? ['--planaria-trial=' + trialRequest.nonce] : []),
    ...(process.env.PLANARIA_PASSWORD_STORE ? ['--password-store=' + process.env.PLANARIA_PASSWORD_STORE] : []), ...(packaged ? [] : ['.'])],
  env: { SHELL: '/bin/bash', XDG_CONFIG_HOME: join(home, '.config'), GH_CONFIG_DIR: join(home, '.config', 'gh'),
    CLOUDSDK_CONFIG: join(home, '.config', 'gcloud'), PATH: [tools, '/usr/bin', '/bin'].join(':') }
})
await app.main.evaluate('(() => { const require = process.getBuiltinModule("module").createRequire(' + JSON.stringify(join(process.cwd(), 'x.js')) + ');' +
  'const { shell, net, dialog } = require("electron"); const fs = require("fs");' +
  'dialog.showOpenDialog = async (_win, options) => ({ canceled: false, filePaths: [options.properties.includes("openDirectory") ? ' +
    JSON.stringify(join(home, 'paper-orbit')) + ' : ' + JSON.stringify(join(custom, 'gcloud')) + '] });' +
  // The real gh and gcloud of this computer are never found, so at first both programs are missing, as on a new one.
  'const access = fs.accessSync; fs.accessSync = (file, ...rest) => { if (/[\\\\/](?:gh|gcloud)$/.test(file) && !String(file).startsWith(' + JSON.stringify(tools) + ')) throw new Error("ENOENT"); return access(file, ...rest) };' +
  'globalThis.__opened = []; globalThis.__external = 0; globalThis.__auth = []; ' + (registration ? 'shell.openExternal = async site => {' +
  'const url = new URL(site); if (site === "https://github.com/login/device" || (url.origin === "https://accounts.google.com" && url.pathname === "/o/oauth2/v2/auth")) {' +
  '__auth.push(url.origin + url.pathname); if (globalThis.__failOpen) throw new Error("No browser"); return } ++__external };' :
  // Addresses are kept without their parameters, so no state or code reaches a log.
  'globalThis.__page = site => { if (globalThis.__pages) { __pages.push(site); return } const url = new URL(site); __auth.push(url.origin + url.pathname);' +
  'if (globalThis.__failOpen) throw new Error("No browser") };') +
  // Exercise the actual sandboxed child view against local HTTPS fixtures. No network or live accounts.
  'const {app, BrowserWindow} = require("electron"); globalThis.__wins = () => BrowserWindow.getAllWindows();' +
  'globalThis.__guest = () => __wins()[0].contentView.children.at(-1)?.webContents;' +
  'app.on("session-created", ses => ses.protocol.handle("https", request => {' +
  'const u = new URL(request.url); if (request.destination === "document" || request.mode === "navigate" || !u.pathname.endsWith(".ico")) __opened.push(u.origin+u.pathname);' +
  'return new Response(\'<html><head><link rel="icon" href="data:,"></head><body><h1>Planaria · local provider fixture</h1><button onclick="window.open(&quot;/next&quot;)">Continue</button></body></html>\',{headers:{"Content-Type":"text/html;charset=utf-8"}}) }));' +
  'for (const owner of [globalThis, net]) { const real = owner.fetch.bind(owner); owner.fetch = (input, init = {}) => { const url = new URL(input);' +
  'if (/\\.googleapis\\.com$/.test(url.hostname)) return real(' + JSON.stringify(standIn) + ', { ...init, headers: { ...init.headers, "x-stand-in": url.href } });' +
  'if (/\\.pages\\.dev$/.test(url.hostname)) { const at = ' + JSON.stringify(join(world, 'site')) + ' + (url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname);' +
  'return Promise.resolve(fs.existsSync(at) ? new Response(fs.readFileSync(at)) : new Response("", { status: 404 })) }' +
  'if (!/^(?:127\\.0\\.0\\.1|localhost)$/.test(url.hostname)) return Promise.reject(new TypeError("fetch failed"));' +
  'return real(input, init) } } })()')
if (!registration) {
  await app.main.evaluate(watchChrome('__page'))
  // The system's default browser is never used, whatever a step does.
  await app.main.evaluate('Object.defineProperty(globalThis, "__external", { get: () => __system.length }); 0')
}
const opened = () => app.main.evaluate('__opened.splice(0)')
const external = () => app.main.evaluate('__auth.splice(0)')
const googlePage = 'https://accounts.google.com/o/oauth2/v2/auth'
const githubPage = 'https://github.com/login/device'
async function browserWaiting(id, status = 'waiting') {
  await w.until('document.querySelector(' + JSON.stringify(card(id, ' [data-browser=' + status + ']')) + ')', 'external browser status')
  same(await w.js('!!document.querySelector(".embedded-page[open]")'), false, 'verification must not cover the code')
  same(await app.main.evaluate('[__external, __wins().length]'), [0,1], 'no arbitrary external pages or extra application windows')
  same(await w.js('document.body.innerText.includes("test-state")'), false, 'callback parameters stay in main')
}
// Written whole, then moved into place: a stand-in polls for this file and must never read it while it is still empty.
const allow = (name, who) => { const file = join(world, 'allow-' + name); writeFileSync(file + '.part', who); renameSync(file + '.part', file) }
const mark = (name, on = true) => on ? writeFileSync(join(world, name), '') : rmSync(join(world, name), { force: true })

let w
const results = []
async function step(name, work) {
  try { await work(); results.push('PASS  ' + name) } catch (error) {
    results.push('FAIL  ' + name + ' · ' + String(error.message).slice(0, 1500)); process.exitCode = 1
    await w?.shot('failed').catch(() => {})
    throw error
  } finally { console.log(results.at(-1)) }
}
const card = (id, rest = '') => (checklist ? '.connection-plan ' : '.infrastructure ') + '[data-service=' + id + ']' + rest
const state = (id, wanted, seconds = 15) => w.until('document.querySelector(' + JSON.stringify(card(id, '[data-state=' + wanted + '][aria-busy=false]')) + ')', id + ' is ' + wanted, seconds)
const press = (id, action) => w.click(undefined, card(id, ' [data-action=' + action + ']'))
const checkAll = async () => { await w.click(undefined, '[data-action=check-all]'); await w.until('!document.querySelector("[aria-busy=true]")', 'the check to end') }
const same = (is, should, what) => { if (JSON.stringify(is) !== JSON.stringify(should)) throw new Error(what + ': ' + JSON.stringify(is) + ' instead of ' + JSON.stringify(should)) }
const view = id => w.js('window.planaria.infrastructure.view().then(v => v.services.find(s => s.id === ' + JSON.stringify(id) + '))')
async function guest(origin, inspect = false) {
  await w.until('document.querySelector(".embedded-page[open] strong")?.innerText===' + JSON.stringify(origin), 'trusted origin')
  for (let i = 0; i < 80; i++) {
    if (await app.main.evaluate('!!__guest() && __guest().getURL().startsWith(' + JSON.stringify(origin + '/') + ') && !__guest().isLoadingMainFrame()')) break
    await pause(100)
  }
  same(await app.main.evaluate('[__external, __wins().length, new URL(__guest().getURL()).origin]'), [0, 1, origin], 'single embedded window')
  same(await w.js(`(() => {
    const bar = document.querySelector('.embedded-page header')
    const controls = [...bar.querySelectorAll('button, .embedded-address strong')]
    return bar.scrollWidth <= bar.clientWidth && controls.every(el => {
      const r = el.getBoundingClientRect()
      return r.x >= 0 && r.width > 0 && r.right <= innerWidth && r.bottom <= 78 && el.scrollWidth <= el.clientWidth + 1
    })
  })()`), true, 'web page controls and origin visible without scrolling')
  if (inspect) {
    same(await app.main.evaluate('__guest().executeJavaScript("[typeof window.planaria, typeof window.require, typeof window.process]")'),
      ['undefined','undefined','undefined'], 'no Planaria or Node access')
    same(await app.main.evaluate('(() => { const p = __guest().getLastWebPreferences(); return [p.sandbox, p.contextIsolation, !!p.nodeIntegration, !!p.preload] })()'),
      [true, true, false, false], 'unprivileged web contents')
    same(await app.main.evaluate('__wins()[0].contentView.children.at(-1).getBounds().y'), 78, 'trusted toolbar remains visible')
  }
}
async function closeGuest() {
  await w.click(undefined, '[data-action=embedded-close]')
  await w.until('!document.querySelector(".embedded-page")', 'return to Planaria')
}
async function device(id, submit = true) {
  const form = card(id, ' .infra-line')
  await w.until('document.querySelector(' + JSON.stringify(card(id, ' .device-link canvas:not([hidden])')) + ')', 'local QR code')
  same(await w.js('!!document.querySelector(".embedded-page")'), false, 'no Google OAuth webview')
  if (submit) {
    await w.type(form + ' input[name=code]', 'fictional-code')
    await w.click(undefined, form + ' button.primary')
  }
}
const scroll = async selector => { await w.js('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({ block: "start" })') }

function installMockWrangler() {
  // The download itself was checked on its own; here a stand-in takes the tool's place.
  const profile = readdirSync(join(home, 'app-data', 'profiles')).find(name => existsSync(join(home, 'app-data', 'profiles', name, 'home')))
  const tool = join(home, 'app-data', 'profiles', profile, 'publish', 'tools', 'wrangler'), dist = join(tool, 'node_modules', 'wrangler', 'wrangler-dist')
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dist, '..', 'package.json'), '{"version":"4.151.3"}'); writeFileSync(join(tool, 'runtime.cjs'), 'process.defaultApp = true\n')
  writeFileSync(join(dist, 'cli.js'), common + `(async () => { const file = path.join(process.env.HOME, '.stand-in-wrangler.json'), me = load(file), site = path.join(world, 'site'), made = path.join(world, 'made')
if (args[0] === 'login') { console.log('Attempting to login via OAuth...\\nVisit this link to authenticate: https://dash.cloudflare.com/oauth2/auth?response_type=code&state=s\\n'); store(file, { email: await allowed('wrangler'), tokenPermissions: args.slice(args.indexOf('--scopes') + 1) }); end('Successfully logged in.') }
if (args[0] === 'whoami') end(JSON.stringify(me.email ? { loggedIn: true, email: me.email, tokenPermissions: me.tokenPermissions, accounts: me.email === ${JSON.stringify(mina)} ? [{ id: '${club}', name: 'Kite club' }] : [{ id: '${secondClub}', name: 'Theo lab' }] } : { loggedIn: false }), me.email ? 0 : 1)
if (args[2] === 'list') end(JSON.stringify(fs.existsSync(made) ? [{ 'Project Name': 'paper-kite', 'Project Domains': 'paper-kite.pages.dev' }] : []))
if (args[2] === 'create') { fs.writeFileSync(made, process.env.CLOUDFLARE_ACCOUNT_ID); end('Successfully created') }
if (args[1] === 'deploy') { fs.rmSync(site, { recursive: true, force: true }); fs.cpSync(args[2], site, { recursive: true }); fs.writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({ type: 'pages-deploy', pages_project: 'paper-kite' }) + '\\n'); end('Deployment complete!') }
end('unknown', 1) })()
`)
}

async function walkRegistration() {
  const click = selector => w.click(undefined, selector)
  const visible = selector => w.until('!!document.querySelector(' + JSON.stringify(selector) + ')', selector)
  const result = join(home, 'app-data', 'trial-' + trialRequest.nonce + '.json')
  const current = id => w.js('window.planaria.infrastructure.plan().then(rows => rows.find(row => row.id === ' + JSON.stringify(id) + '))')
  const register = async (id, address) => {
    await state(id, 'signed-out')
    await opened()
    const prompts = (await app.asked()).length
    await press(id, 'register')
    await visible('[data-action=leave-registration]')
    same(await opened(), [address], 'the dedicated sign-up destination')
    same((await app.asked()).length, prompts, 'registration grants nothing')
    same(!!(await current(id)).account, false, 'opening a page must not register an account')
    await lab.register(id)
  }
  const signIn = async (id, tool) => {
    await press(id, id === 'gcp' || id === 'ga4' ? 'signin-elsewhere' : 'signin')
    if (id === 'gcp' || id === 'ga4') await device(id)
    else await visible(card(id, ' [data-action=reopen]'))
    const identity = await lab.signIn(id === 'ga4' ? 'gcp' : id)
    allow(tool, identity)
    await state(id, 'choose')
    const row = await current(id)
    same(row.account === identity && !!row.inventory?.resources.length && !row.target, true, 'verified registered identity, no default')
  }
  await step('Isolated test profile starts empty and cannot submit, create a target, activate APIs or start an agent', async () => {
    w = await app.attach()
    await visible('[data-action=trial-start]')
    await app.main.evaluate('(() => { const { BrowserWindow } = process.getBuiltinModule("module").createRequire(' +
      JSON.stringify(resolve('package.json')) + ')("electron"); const wc = BrowserWindow.getAllWindows()[0].webContents;' +
      'const send = wc.send.bind(wc); wc.send = (channel, ...args) => { if (channel === "trial:destination") __opened.push(args[0]); else send(channel, ...args) } })()')
    same(await w.js('window.planaria.trial.view().then(value => value.kind)'), 'sandbox', 'sandbox badge')
    same(await w.js('window.planaria.trial.submit()'), false, 'no unverified receipt')
    same(await w.js('Promise.all([window.planaria.infrastructure.choose("gcp", "kite-prod"), window.planaria.infrastructure.fix("ga4"), window.planaria.workbench.view()].map(p=>p.then(()=>false,()=>true)))'),
      [true, true, true], 'no write or agent capabilities')
    same(existsSync(result), false, 'no result created')
    await w.shot('trial')
    await click('[data-action=trial-start]')
    await state('gcp', 'trouble')
    gh(); gcloud(); await press('gcp', 'locate'); await state('gcp', 'signed-out')
    installMockWrangler()
  })
  await step('Register a fresh local Google identity, reject duplicates and incorrect codes, and resume the handoff', async () => {
    await register('gcp', 'https://accounts.google.com/signup')
    await w.shot('handoff')
    await click('[data-action=pause-plan]')
    await w.until('window.planaria.trial.view().then(t=>t.resume?.registering === true)')
    await w.session.send('Page.reload')
    await visible('[data-action=trial-start]')
    await click('[data-action=trial-start]')
    await visible('[data-action=leave-registration]')
    same(await opened(), [], 'no auto-registration or consent after resuming')
    await signIn('gcp','gcloud')
    await click('[data-action=next-plan]')
  })
  await step('Register separate Cloudflare and GitHub identities and exchange each grant exactly once', async () => {
    await register('cloudflare', 'https://dash.cloudflare.com/sign-up')
    await signIn('cloudflare','wrangler')
    await click('[data-action=next-plan]')
    await register('github', 'https://github.com/signup')
    await signIn('github', 'gh')
    await click('[data-action=next-plan]')
    same(await w.js('window.planaria.trial.submit()'), false, 'partial result is not enough')
  })
  await step('Firebase and Analytics share the confirmed Google identity and each have their own access check', async () => {
    for (const id of ['firebase','ga4']) {
      await state(id, 'signed-out')
      same(await w.js('!!document.querySelector("[data-action=register]")'), false, 'no extra Google identity')
      await w.choose('[name=quota-' + id + ']', 'kite-test')
      if (id === 'ga4') {
        mark('switched-on')
        await signIn(id, 'adc')
      } else {
        await press(id, 'signin')
        await state(id, 'choose')
        same((await current(id)).account === lab.accounts.gcp, true, 'same test identity')
      }
      await click('[data-action=next-plan]')
    }
    await click('[data-action=finish-plan]')
    await visible('[data-action=trial-submit]')
    await w.shot('verified')
  })
  await step('A declined record creates nothing. A second verified check produces only a redacted sandbox receipt', async () => {
    await app.main.evaluate('(() => { const { dialog } = process.getBuiltinModule("module").createRequire(' +
      JSON.stringify(resolve('package.json')) + ')("electron"); const ask = dialog.showMessageBox; dialog.showMessageBox = async () => { dialog.showMessageBox = ask; return { response: 0 } } })()')
    await click('[data-action=trial-submit]')
    same(existsSync(result), false, 'declined review')
    await click('[data-action=trial-check]')
    await visible('[data-action=trial-submit]:enabled')
    await click('[data-action=trial-submit]')
    await visible('[data-action=trial-check]:disabled')
    same(await w.js('window.planaria.trial.view().then(t => t.recorded)'), true, 'recorded')
    const report = readFileSync(result, 'utf8')
    const receipt = JSON.parse(report)
    same(validReceipt(receipt, trialRequest, Date.now()), true, 'well-formed result')
    same(validReceipt(receipt, { ...trialRequest, kind: 'assisted' }, Date.now()), false, 'no sandbox promotion')
    same(Object.values(lab.accounts).some(value => report.includes(value)) || /handbook|kite-test|KITE-2468|4100200/.test(report), false, 'no personal details in evidence')
    same(await w.js('window.planaria.trial.submit()'), false, 'recorded once')
    same(existsSync(join(world, 'chosen')) || existsSync(join(world, 'made')), false, 'no product or default created')
    await w.shot('recorded')
  })
}

async function walkChecklist() {
  const click = selector => w.click(undefined, selector)
  const visible = selector => w.until('document.querySelector(' + JSON.stringify(selector) + ')', selector)
  const exists = selector => w.js('!!document.querySelector(' + JSON.stringify(selector) + ')')
  const choose = id => click('[data-plan-option=' + id + '] input')
  const open = () => click('[data-action=connect-services]')
  const profileRoot = () => {
    const profiles = join(home, 'app-data', 'profiles')
    return join(profiles, readdirSync(profiles).find(id => existsSync(join(profiles, id, 'home'))))
  }
  const next = () => click('[data-action=next-plan]')
  const width = (width, height) => w.session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const fits = async () => same(await w.js(`[...document.querySelectorAll('.desk, .connection-plan, .connection-plan article, .desk-plan, .desk-filter')].every(el => el.scrollWidth <= el.clientWidth + 1)`), true, 'fits horizontally')
  const total = () => w.js('document.querySelectorAll(".plan-options input:checked").length')
  const check = async id => {
    await state(id, 'choose')
    same(await exists('.connection-plan select[name^="target-"], .connection-plan [data-action=guide]'), false, 'no setup or defaults')
    same((await view(id)).target, undefined, 'no inherited target')
  }
  let local
  await step('Before profile creation the tool scan distinguishes system settings from this profile without executing a sign-in', async () => {
    local = w = await app.attach()
    // The profile name can also be submitted with Enter. Keep human keyboard input out of the
    // checklist while exercising both views of the same window with the test driver.
    if (process.platform !== 'linux') await app.main.evaluate('__wins()[0].hide()') // A hidden window never paints on Linux.
    await local.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await local.until('document.querySelectorAll(".local-summary[open] [data-local-tool]").length === 3')
    await local.click(undefined, '.local-summary summary')
    await local.click(undefined, '[data-action=local-setup]')
    await local.until('document.querySelector(".local-summary[open]")')
    await local.click(undefined, '.local-summary [data-action=rescan]')
    same(await local.js('window.planaria.desktop.localSetup().then(s => s.services.github)'),
      { installed: false, profileConfig: false, systemConfig: true }, 'an unlinked system configuration')
    same(await local.js('document.body.innerText.includes("fictional-unlinked")'), false, 'no config content exposed')
    same(await app.asked(), [], 'no prompts for detection')
    await local.shot('device-scan')
  })
  await step('Manual continuation opens the new program form and imports a local checkout without turning any account green', async () => {
    await openLinked(local)
    w = await app.profileWindow()
    await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await visible('.profile-start [data-action=inspect-local]:enabled')
    await w.js("window.planaria.theme.set('midnight')")
    await w.shot('local-checks')
    await visible('.profile-start[data-ready=false]')
    same(await exists('[data-action=create-program]'), false, 'no success inferred from tool presence')
    same(await exists('[data-local-service=gcp] input:checked:disabled'), true, 'Google prerequisite')
    await click('[data-local-service=firebase] input')
    await click('[data-local-service=ga4] input')
    await click('[data-local-service=gcp] input')
    await click('[data-local-service=cloudflare] input')
    await click('[data-action=inspect-local]')
    same(await app.asked(), [], 'no login when a tool is missing')
    await click('[data-action=continue-anyway]')
    await visible('.profile-start[data-ready=false][data-manual=true]')
    same(await exists('[data-local-service][data-ok=true]'), false, 'manual choice is not verification')
    await w.shot('manual-continue')
    await click('[data-action=create-program]')
    await visible('dialog.new-product input[name=slug]')
    await click('dialog.new-product header [data-window=close]')
    await w.until('!document.querySelector("dialog.new-product")')
    execFileSync('git', ['init','-q',join(home,'paper-orbit')], { env: { HOME: home, PATH: '/usr/bin:/bin' } })
    await click('[data-action=import-program]')
    await w.until('window.planaria.products.list().then(items => items.some(p => p.name === "paper-orbit"))', 'newly imported checkout')
    // The import ends by opening the product. A click before that would be overtaken by it.
    await w.until('!document.querySelector(".profile-start")', 'the imported product')
    await click('[data-action=local-setup]')
    await visible('.profile-start[data-ready=false]')
    same(await exists('[data-local-service][data-ok=true]'), false, 'no hidden adoption')
    same(await app.main.evaluate('[__external, __wins().length]'), [0,1], 'one window throughout import')
  })
  await step('A new named profile can start a multi-service checklist in the same window', async () => {
    await click('[data-action=open-workbench]')
    await visible('.desk [data-action=connect-services]')
    same(await app.main.evaluate('process.getBuiltinModule("module").createRequire(' + JSON.stringify(resolve('package.json')) +
      ')("electron").BrowserWindow.getAllWindows().length'), 1, 'one window')
    await w.shot('new-workspace')
    await click('[data-method=resources]')
    await w.see(sayLabel('No recent resource lists'))
    await click('.desk-empty button')
    await open()
    await visible('[data-action=begin-plan]:disabled')
    same(await total(), 0, 'no preselection')
  })
  await step('A failed local save reports the problem and lets the owner leave without starting a connection', async () => {
    const blocked = join(profileRoot(), 'connection-plan.json')
    mkdirSync(blocked)
    await choose('github')
    await click('.connection-plan header [data-window=close]')
    await w.see(say('Could not save the checklist. Check write access to this profile.'))
    await w.click(say('Close without saving'))
    await w.until('!document.querySelector(".connection-plan")')
    renameSync(blocked, blocked + '.stand-in')
    same(await w.js('window.planaria.workbench.view().then(v => !!v.resume)'), false, 'no accidental draft')
    await open()
    await visible('[data-action=begin-plan]:disabled')
    same(await total(), 0, 'can start afresh')
    await choose('firebase')
    same(await exists('[data-plan-option=gcp] input:checked:disabled'), true, 'Firebase prerequisite')
    await choose('ga4')
    await choose('firebase')
    same(await total(), 2, 'Analytics still needs Google')
    await choose('ga4')
    same(await total(), 0, 'last prerequisite disappears')
    await choose('gcp'); await choose('ga4'); await choose('ga4')
    same(await total(), 1, 'explicit Google choice survives')
    await click('[data-action=toggle-all]')
    same(await total(), 5, 'five services')
    await fits()
    await w.shot('choose-services')
    await width(840, 580); await fits(); await width(1280, 820)
  })
  await step('Pausing, viewing Skills and skipping blocked services never start login or read provider data', async () => {
    await click('[data-action=begin-plan]')
    await state('gcp', 'trouble')
    await next(); await state('cloudflare', 'signed-out')
    await next(); await state('github', 'trouble')
    await next()
    await visible('[data-plan-result=ga4]')
    same(await w.js('document.querySelectorAll("[data-plan-result]").length'), 5, 'including blocked dependents')
    await w.shot('pending')
    await click('[data-plan-result=gcp]')
    await click('[data-action=pause-plan]')
    await w.see(sayLabel('Resume setup'))
  })
  await step('A paused checklist survives a renderer reload with only the selected steps and position', async () => {
    const draft = () => w.js('window.planaria.workbench.view().then(v => v.resume)')
    const saved = await draft()
    same(JSON.parse(readFileSync(join(profileRoot(), 'connection-plan.json'), 'utf8')), saved, 'only the displayed draft on disk')
    same(Object.keys(saved).sort(), ['page','selected','skipped'], 'only navigation data')
    same(saved.page, 'gcp', 'current step')
    same(saved.selected.length, 5, 'all choices saved')
    same(saved.skipped, ['cloudflare','github'], 'go back without losing other skips')
    await w.session.send('Page.reload')
    await visible('.profile-start')
    await click('[data-action=open-workbench]')
    await w.see(sayLabel('Resume setup'))
    same(await draft(), saved, 'draft survives reload')
    await open(); await state('gcp', 'trouble')
    await click('[data-action=plan-skills]')
    await visible('.desk-service[data-service=gcp][aria-pressed=true]')
    same(await exists('dialog[open]'), false, 'owner has not started a task')
    await open()
    await state('gcp', 'trouble')
    await click('[data-action=edit-plan]')
    await click('[data-action=begin-plan]')
    same(await opened(), [], 'nothing opened during planning')
    same(await app.asked(), [], 'no approvals on navigation')
    same(calls.length, 0, 'no network requests')
    const ask = (await app.asked()).length
    await press('gcp', 'install')
    await guest('https://cloud.google.com', true)
    const identity = await app.main.evaluate('__guest().id')
    const bounds = '__wins()[0].contentView.children.at(-1).getBounds()'
    await click('.embedded-page [data-window=restore]')
    await visible('.embedded-page[data-maximized=false]')
    same(await app.main.evaluate(bounds + '.x > 0 && ' + bounds + '.y > 78'), true, 'web page fits the compact dialog')
    await click('.embedded-page [data-window=maximize]')
    await visible('.embedded-page[data-maximized=true]')
    same(await app.main.evaluate(bounds + '.x'), 0, 'maximized browser reaches left edge')
    await click('.embedded-page [data-window=minimize]')
    await visible('[data-restore-window=browser]')
    await visible('[data-restore-window=connect]')
    same(await exists('dialog[open]'), false, 'minimizing nested setup returns to the workspace')
    same(await app.main.evaluate('__wins()[0].contentView.children.length'), 1, 'minimized remote view is detached')
    await click('[data-restore-window=browser]')
    await visible('.embedded-page[open]')
    await guest('https://cloud.google.com', true)
    same(await app.main.evaluate('__guest().id'), identity, 'same page restored')
    await app.main.evaluate('__guest().executeJavaScript("document.querySelector(\'button\').click()")')
    await w.until('window.planaria.embedded.get().then(state=>state?.back && !state.loading)', 'in-place page navigation')
    same(await app.main.evaluate('[__wins().length, __wins()[0].contentView.children.length, new URL(__guest().getURL()).pathname]'),
      [1, 2, '/next'], 'popup replaced by navigation')
    await app.main.evaluate('__guest().executeJavaScript("void window.open(\'https://unrelated.example.invalid/\')")')
    await w.until('window.planaria.embedded.get().then(state=>state?.trouble==="blocked")', 'cross-site popup blocked')
    same(await opened(), ['https://cloud.google.com/sdk/docs/install', 'https://cloud.google.com/next'], 'only allowed navigation')
    await closeGuest()
    same(await app.main.evaluate('[__external, __wins()[0].contentView.children.length]'), [0,1], 'guest disposed')
    same(await external(), [], 'help needs no Chrome')
    same((await app.asked()).length, ask, 'no extra approvals')
    await click('[data-restore-window=connect]')
    await visible('.connection-plan[open]')
  })
  await step('Registration opens in the linked Chrome only, can be resumed, and an existing account can be used instead', async () => {
    gh(); gcloud(); await press('gcp', 'locate'); await state('gcp', 'signed-out')
    installMockWrangler()
    // Exercise the regular product path too. An account owner can switch back to an existing account.
    const approvals = (await app.asked()).length
    await external()
    await press('gcp', 'register')
    await visible('[data-action=leave-registration]')
    same(await external(), ['https://accounts.google.com/signup'], 'signup opens only the official registration page, in the linked Chrome')
    same(await exists('.embedded-page'), false, 'no sign-up inside Planaria')
    same(await opened(), [], 'nothing loaded in the window')
    await visible('.connection-plan[open]')
    await click('[data-action=pause-plan]')
    await w.see(sayLabel('Resume setup'))
    await open()
    await visible('[data-action=leave-registration]')
    same(await external(), [], 'resuming registration opens no new tabs')
    await click('[data-action=leave-registration]')
    same(await exists('[data-action=leave-registration]'), false, 'can choose an existing account instead')
    same((await app.asked()).length, approvals, 'no consent during signup navigation')
    same(calls.length, 0, 'no service reads from the registration page')
  })
  await step('Only the current login is active. The owner can cancel and explicitly try again', async () => {
    await press('gcp', 'signin-elsewhere')
    await device('gcp', false)
    same(await exists('[data-action=next-plan]:disabled'), true, 'cannot start two logins')
    same(await exists('[data-plan-step=github]:disabled'), true, 'cannot change services while waiting')
    await press('gcp', 'cancel'); await state('gcp', 'signed-out')
    same((await view('gcp')).account, undefined, 'cancelled identity')
    await press('gcp', 'signin-elsewhere')
    await device('gcp', false)
    await click('.connection-plan header [data-window=close]')
    await visible('.signin-close[open]')
    await click('[data-action=cancel-signin-close]')
    await w.until('!document.querySelector("dialog[open]")', 'save the plan after explicit sign-in cancellation')
    await open()
    await state('gcp', 'signed-out')
    same((await view('gcp')).account, undefined, 'close and cancel leaves account unconnected')
    await press('gcp', 'signin')
    await browserWaiting('gcp')
    same(await external(), [googlePage], 'one browser and one Google callback')
    same((await view('gcp')).signing.page, undefined, 'no OAuth parameters returned to the renderer')
    allow('gcloud', mina); await check('gcp')
    same(await opened(), [], 'Google OAuth stays out of embedded browsers')
    await visible('.connection-plan .accounts-inventory')
    await w.shot('google-list')
    await width(840, 580); await fits(); await w.shot('narrow-list'); await width(1280, 820)
    await next()
  })
  await step('Cloudflare and GitHub each require a separate confirmation without publication or workflow options', async () => {
    const before = (await app.asked()).length
    await state('cloudflare', 'signed-out')
    await press('cloudflare', 'signin')
    await visible(card('cloudflare', ' [data-action=reopen]'))
    same(await external(), ['https://dash.cloudflare.com/oauth2/auth'], 'Cloudflare opens in the linked Chrome')
    same(await exists('.embedded-page'), false, 'no sign-in inside Planaria')
    allow('wrangler', mina); await check('cloudflare'); await next()
    await state('github', 'signed-out')
    same(await exists('.connection-plan [name=workflows]'), false, 'no extra workflow scope')
    await press('github', 'signin'); await w.see('KITE-2468')
    await browserWaiting('github')
    same(await external(), [githubPage], 'GitHub device page in browser')
    same(!!(await view('github')).account, false, 'opening the browser is not consent')
    allow('gh', 'mina'); await check('github')
    same(await exists('.infra-code'), false, 'the challenge is removed after sign-in')
    await w.see('kite-club/handbook')
    same((await app.asked()).length - before, 2, 'two confirmations')
    await opened(); await next()
  })
  await step('Firebase can recover from denial. Analytics quota is independent of all default choices', async () => {
    await state('firebase', 'signed-out')
    await w.choose('[name=quota-firebase]', 'kite-east')
    await press('firebase', 'signin'); await state('firebase', 'trouble')
    same((await view('firebase')).trouble, 'firebase-off', 'Firebase is not set up')
    await w.choose('[name=quota-firebase]', 'kite-prod')
    await press('firebase', 'signin'); await check('firebase'); await next()
    same(await opened(), [], 'no extra browser login')
    await state('ga4', 'signed-out')
    same(await exists('[data-action=signin]:disabled'), true, 'quota is required')
    await w.choose('[name=quota-ga4]', 'kite-test')
    await w.shot('quota')
    mark('switched-on')
    await press('ga4', 'signin')
    await browserWaiting('ga4')
    same(await external(), [googlePage], 'Analytics via the browser')
    allow('adc', mina); await check('ga4')
    await next()
    await visible('[data-plan-result=ga4]')
    same(await w.js('document.querySelectorAll("[data-plan-result] [data-complete=true]").length'), 5, 'connected')
    same(await w.js('window.planaria.infrastructure.view().then(v => v.ready)'), 0, 'no defaults')
    if (existsSync(join(world, 'chosen')) || existsSync(join(world, 'made'))) throw new Error('A default or a site was created')
    await w.shot('results')
  })
  await step('Search cached IDs, labels and account terms. Copy only a visible ID without calling providers', async () => {
    const before = calls.length
    const asked = (await app.asked()).length
    await click('[data-action=finish-plan]')
    await visible('[data-method=resources][aria-pressed=true]')
    same(await w.js('window.planaria.workbench.view().then(v => !!v.resume)'), false, 'draft cleared at completion')
    same(await w.js('document.querySelectorAll(".desk-service").length'), 5, 'lists for five services')
    await w.shot('all-resources')
    await w.session.send('Emulation.setDeviceMetricsOverride', { width: 1320, height: 840, deviceScaleFactor: 1.25, mobile: false })
    await pause(250)
    const capture = await w.session.send('Page.captureScreenshot', { format: 'webp', quality: 91 })
    writeFileSync(join(shots, 'resources.webp'), Buffer.from(capture.data, 'base64'))
    await width(1280, 820)
    await w.type('.desk-search input', 'Kite test')
    same(await w.js('document.querySelectorAll(".desk-service").length'), 2, 'two services match')
    await w.shot('search-resources')
    await w.type('.desk-search input', 'mina handbook')
    await visible('.desk-service[data-service=github][aria-pressed=true]')
    same(await w.js('document.querySelectorAll(".desk-service").length'), 1, 'one repository')
    await w.js('globalThis.__copied = null; navigator.clipboard.writeText = async value => { globalThis.__copied = value }; true')
    await click('[data-action=copy-resource]')
    same(await w.js('globalThis.__copied'), 'kite-club/handbook', 'copied only the ID')
    await w.type('.desk-search input', '7old')
    await visible('.accounts-inventory li small')
    await click('[data-method=all]')
    same(await exists('.accounts-inventory li small'), true, 'view-only resource also appears under All')
    await w.type('.desk-search input', 'east west')
    await visible('.desk-empty')
    await click('.desk-empty button')
    await width(840,580); await fits(); await click('[data-method=resources]'); await fits()
    await width(1280,820)
    same((await app.asked()).length, asked, 'no dialogs while searching')
    same(calls.length, before, 'no provider reads while searching')
  })
  await step('Fresh profile accounts show green without defaults and a local recheck never opens a login page', async () => {
    const asks = (await app.asked()).length
    await click('[data-action=local-setup]')
    await visible('.profile-start[data-ready=true] [data-action=create-program]')
    await visible('.profile-start[data-ready=true] [data-action=import-program]')
    same(await exists('[data-action=continue-anyway]'), false, 'manual override not required')
    same(await w.js('document.querySelectorAll("[data-local-service][data-ok=true]").length'), 5, 'all accounts verified')
    same((await app.asked()).length, asks, 'opening the page is local')
    await opened()
    await click('[data-action=inspect-local]')
    await visible('.profile-start[data-ready=true] [data-action=inspect-local]:enabled')
    same((await app.asked()).length, asks + 1, 'one approval for the requested read')
    same(await opened(), [], 'no browser fallback')
    same(await w.js('window.planaria.infrastructure.view().then(v=>v.ready)'), 0, 'no default required or changed')
    await w.shot('verified-accounts')
    // Sixteen minutes later only the lists are old. The accounts stay green, and nothing is asked or read for that.
    const before = calls.length, asked = (await app.asked()).length
    await app.main.evaluate('globalThis.__now = Date.now, Date.now = () => __now() + 16 * 60000, 1')
    await w.session.send('Page.reload')
    await visible('.profile-start[data-ready=true] [data-action=create-program]')
    same(await w.js('document.querySelectorAll("[data-local-service][data-ok=true]").length'), 5, 'accounts stay connected')
    same(await w.js('window.planaria.infrastructure.view().then(v=>v.services.filter(s=>s.state==="unchecked"&&s.passedAt&&!s.inventory).length)'), 5, 'the lists really are old')
    same(await w.js('[...document.querySelectorAll("[data-local-service] .local-account strong")].filter(e=>e.textContent===' + JSON.stringify(on('Connected')) + ').length'), 5, 'each says connected')
    same([calls.length, (await app.asked()).length], [before, asked], 'no read and no question')
    await w.shot('still-connected')
    await app.main.evaluate('Date.now = __now, 1')
    await w.session.send('Page.reload')
    await visible('.profile-start[data-ready=true] [data-action=create-program]')
    await click('[data-action=open-workbench]')
    await click('[data-method=resources]')
  })
  await step('Reopening a verified checklist is local. A changed Google identity hides all related lists', async () => {
    const before = calls.length
    await open(); await click('[data-action=toggle-all]'); await click('[data-action=begin-plan]')
    await visible('[data-plan-result=gcp]')
    same(calls.length, before, 'verified results are local')
    await click('[data-plan-result=gcp]')
    const file = join(profileRoot(), 'home', '.config', 'gcloud', 'stand-in.json')
    writeFileSync(file, JSON.stringify({ accounts: [mina, theo], active: theo }))
    const asked = (await app.asked()).length
    await press('gcp','check')
    await state('gcp','wrong-account')
    same((await app.asked()).length, asked + 1, 'one check confirmation')
    same(calls.slice(before).some(host => /firebase|analytics/.test(host)), false, 'no related provider calls')
    await click('[data-action=pause-plan]')
    await w.until('document.querySelectorAll(".desk-service").length === 2', 'only independent resources shown')
    same(await exists('.desk-service[data-service=gcp], .desk-service[data-service=firebase], .desk-service[data-service=ga4]'), false, 'no mismatched resources')
    await click('[data-action=local-setup]')
    await visible('.profile-start[data-ready=false] [data-local-service=gcp][data-ok=false]')
    same(await exists('[data-action=create-program]'), false, 'stale accounts are not green')
  })
  await step('Reading a system username does not link it. Only a verified profile session can turn a selected account green', async () => {
    const before = (await app.asked()).length
    await w.click(undefined, '[data-action=all-profiles]', { closesView: true })
    await local.click(undefined, '.profiles [data-kind=named]')
    await local.type('.profiles input','Kite lab')
    await local.click(undefined,'.profiles button.primary')
    w = await app.profileWindow()
    await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await visible('[data-local-service=github] [data-action=local-identity]')
    await click('[data-local-service=github] [data-action=local-identity]')
    await w.see('local-owner')
    same((await app.asked()).length, before + 1, 'one separate confirmation to display a public name')
    same(await w.js('window.planaria.workbench.view().then(v=>v.connections.length)'),0,'system login has not been copied')
    same(await exists('[data-local-service][data-ok=true]'), false, 'no trust based on system configuration')
    await w.shot('local-identity')
    await click('[data-local-service=github] [data-action=local-identity]')
    same(await w.js('document.body.innerText.includes("local-owner")'), false, 'the identity can be hidden immediately')
    for (const id of ['firebase','ga4','gcp','cloudflare']) await click('[data-local-service=' + id + '] input')
    const id = await w.js('window.planaria.desktop.current().then(p=>p.id)')
    const dir = join(home,'app-data','profiles',id,'home','.config','gh')
    writeFileSync(join(dir,'stand-in.json'), JSON.stringify({ accounts: ['mina'], active: 'mina' }))
    await click('[data-action=inspect-local]')
    await visible('.profile-start[data-ready=true] [data-local-service=github][data-ok=true]')
    same((await app.asked()).length, before + 2, 'one read-only check for selected profile services')
    same((await view('github')).account, 'mina', 'real profile login wins')
    same((await view('github')).target, undefined, 'no GitHub owner selected')
    same(await w.js('window.planaria.workbench.view().then(v=>v.connections.map(c=>c.id))'),['github'],'no other service touched')
    same(await app.main.evaluate('[__external,__wins().length]'),[0,1],'never launches a second browser or window')
  })
}

async function walkProfile() {
  await step('The Local window explains that sign-ins belong to a profile', async () => {
    w = await app.attach()
    await w.openSettings('infrastructure')
    await w.see(say('Open a profile first')); await w.shot('local')
    await w.click(say('Create or open a profile'))
    await openLinked(w)
    w = await app.profileWindow()
    await w.openSettings('infrastructure')
  })
  await step('Two missing programs are named, and noticed once they are installed', async () => {
    await state('github', 'trouble'); await state('gcp', 'trouble')
    await w.see(say('One free program is missing: {tool}', { tool: 'GitHub CLI' })); await w.shot('missing-programs')
    await press('gcp', 'install'); await guest('https://cloud.google.com')
    same(await opened(), ['https://cloud.google.com/sdk/docs/install'], 'the page that opened')
    await closeGuest()
    gh(); gcloud()
    await press('gcp', 'locate')
    await state('github', 'signed-out'); await state('gcp', 'signed-out')
    await w.shot('connect-existing')
  })
  await step('Google Cloud lists and filters projects, keeping older IDs view-only', async () => {
    await press('gcp', 'signin-elsewhere')
    await device('gcp', false); await w.shot('google-waiting')
    await device('gcp')
    same(await opened(), [], 'no embedded Google OAuth page')
    allow('gcloud', mina); await state('gcp', 'choose')
    same((await view('gcp')).target, undefined, 'no project default')
    const before = await view('gcp')
    same(before.inventory.resources.length, 7, 'inventory size')
    same(before.targets.length, 6, 'eligible defaults')
    await w.click(undefined, card('gcp', ' .infra-inventory summary')); await scroll('.infrastructure h1'); await w.shot('project-list')
    same(await w.js(`(() => {
      const heading = document.querySelector('.infra-inventory[open] .account-row')
      const count = heading.querySelector('strong').getBoundingClientRect()
      const checked = heading.querySelector('small').getBoundingClientRect()
      return checked.left >= count.right + 6 || checked.top >= count.bottom + 6
    })()`), true, 'resource count is separated from the check time')
    await w.type(card('gcp', ' input[type=search]'), '7old')
    same(await w.js('document.querySelectorAll(".infra-inventory[open] li").length'), 1, 'filtered list')
    await w.click(undefined, card('gcp', ' .infra-inventory summary'))
  })
  await step('GitHub distinguishes accessible repositories from owners', async () => {
    await app.main.evaluate('globalThis.__failOpen = true')
    await press('github', 'signin'); await w.see('KITE-2468')
    await browserWaiting('github', 'failed')
    same(await external(), [githubPage], 'a failed launch keeps the same challenge visible')
    const before = (await app.asked()).length
    await app.main.evaluate('globalThis.__failOpen = false')
    await press('github', 'reopen'); await browserWaiting('github')
    same(await external(), [githubPage], 'retry the fixed URL without the device code')
    same((await app.asked()).length, before, 'no extra consent prompt')
    same(await opened(), [], 'no embedded page over the challenge')
    await scroll(card('github')); await w.shot('github-code')
    allow('gh', 'mina'); await state('github', 'choose')
    same((await view('github')).inventory.resources[0].target, 'kite-club/handbook', 'repository')
    same((await view('github')).targets.map(v => v.id), ['mina', 'kite-club'], 'owners')
  })
  await step('Cloudflare connects without selecting its only account as a default', async () => {
    installMockWrangler()
    await press('cloudflare', 'signin')
    await w.until('document.querySelector(' + JSON.stringify(card('cloudflare', ' [data-action=reopen]')) + ')', 'Cloudflare’s page')
    allow('wrangler', mina); await state('cloudflare', 'choose')
  })
  await step('Firebase names a project where it is not set up, and works with another without a second Google login', async () => {
    await state('firebase', 'signed-out')
    await opened()
    same(await w.js('document.querySelector(".infrastructure [data-service=firebase] [data-action=signin]").disabled'), true, 'quota is required')
    await w.choose('[name=quota-firebase]', 'kite-east')
    await press('firebase', 'signin'); await state('firebase', 'trouble')
    same((await view('firebase')).trouble, 'firebase-off', 'Firebase is not set up')
    await w.see(say('Firebase is not set up in {project} yet', { project: 'kite-east' }))
    await scroll(card('firebase')); await w.shot('firebase-off')
    await press('firebase', 'fix'); await w.see(say('Google did not add Firebase to {project}', { project: 'kite-east' }))
    if (!(await app.asked()).at(-1).includes('kite-east')) throw new Error('The question does not name the project')
    await external()
    await w.click(undefined, card('firebase', ' [data-page=firebaseTerms]'))
    let terms = []
    for (let i = 0; i < 50 && !terms.length; i++) { terms = await external(); await new Promise(done => setTimeout(done, 100)) }
    same(terms, ['https://console.firebase.google.com/'], 'the terms page in the linked Chrome')
    mark('terms'); await press('firebase', 'fix'); await state('firebase', 'choose')
    same(readFileSync(join(world, 'firebase-added'), 'utf8'), '/v1beta1/projects/kite-east:addFirebase', 'the one project that was chosen')
    await press('firebase', 'quota')
    await w.choose('[name=quota-firebase]', 'kite-prod')
    await press('firebase', 'apply-quota'); await state('firebase', 'choose')
    same((await view('firebase')).quotaProject, 'kite-prod', 'Firebase quota')
    same(await opened(), [], 'no Firebase browser login')
    await scroll(card('firebase')); await w.shot('firebase-analytics')
  })
  await step('Analytics: two switches are off, Planaria asks and turns them on', async () => {
    same(await w.js('document.querySelector(".infrastructure [data-service=ga4] [data-action=signin]").disabled'), true, 'quota is required')
    await w.choose('[name=quota-ga4]', 'kite-prod')
    // The way that needs no sign-in page: a reading account that the owner adds in Analytics.
    const reader = 'planaria-reader@kite-prod.iam.gserviceaccount.com'
    await press('ga4', 'prepare-reader'); await state('ga4', 'no-target')
    const setup = (await app.asked()).at(-1)
    if (!setup.includes(reader) || !setup.includes('analyticsdata.googleapis.com')) throw new Error('The question does not say what it makes: ' + setup)
    if (!readFileSync(join(world, 'reader-grant'), 'utf8').includes('--member=user:' + mina + ' --role=roles/iam.serviceAccountTokenCreator')) throw new Error('Wrong permission')
    same(await opened(), [], 'no sign-in page')
    await w.see(reader); await scroll(card('ga4')); await w.shot('analytics-reader')
    mark('reader-added'); await press('ga4', 'check'); await state('ga4', 'choose')
    same((await view('ga4')).serviceAccount, reader, 'reads through the service account')
    // Back to the person’s own sign-in, which is still off.
    mark('switched-on', false)
    await w.js('window.planaria.infrastructure.readThrough(null, "kite-prod")'); await state('ga4', 'expired')
    await press('ga4', 'signin-elsewhere'); await device('ga4')
    allow('adc', mina); await state('ga4', 'trouble')
    await scroll(card('ga4')); await w.shot('analytics-switches')
    await press('ga4', 'fix'); await state('ga4', 'choose')
    const asked = (await app.asked()).at(-1)
    if (!asked.includes('kite-prod') || !asked.includes('analyticsadmin.googleapis.com')) throw new Error('The question does not say what it changes: ' + asked)
    if (!readFileSync(join(world, 'switched-on'), 'utf8').includes('--project=kite-prod --account=' + mina)) throw new Error('Wrong project')
    await w.see(say('{count} connected · {ready} defaults', { count: 5, ready: 0 }))
    same(await w.js('window.planaria.infrastructure.view().then(v => v.services.map(s => !!s.target))'), Array(5).fill(false), 'no defaults')
    if (existsSync(join(world, 'chosen'))) throw new Error('A quota selection changed the CLI project')
    await scroll('.infrastructure h1'); await w.shot('five-connected')
  })
  await step('Changing Analytics quota reuses the existing login and leaves defaults empty', async () => {
    await opened()
    await press('ga4', 'quota')
    await w.choose('[name=quota-ga4]', 'kite-test')
    await press('ga4', 'apply-quota'); await state('ga4', 'choose')
    same((await view('ga4')).quotaProject, 'kite-test', 'the new quota project')
    same((await view('gcp')).target, undefined, 'GCP default remains unset')
    same(await opened(), [], 'no new login')
  })
  await step('Only explicit selections turn these accounts into defaults', async () => {
    for (const [id, target] of [['gcp', 'kite-prod'], ['github', 'kite-club'], ['cloudflare', club], ['firebase', 'kite-prod'], ['ga4', '4100200']]) {
      await w.choose('[name=target-' + id + ']', target)
      await state(id, 'ready')
    }
    await w.see(say('{count} connected · {ready} defaults', { count: 5, ready: 5 })); await scroll('.infrastructure h1'); await w.shot('five-ready')
  })
  await step('A new product takes over all five', async () => {
    await w.click(undefined, '.infrastructure header [data-window=close]')
    await w.click(undefined, '[data-action=local-setup]')
    await w.click(undefined, '.profile-start[data-ready=true] [data-action=create-program]')
    await w.until('document.querySelector("dialog.new-product input[name=slug]")', 'the new product form')
    await w.click(undefined, 'dialog.new-product input[value=webapp]')
    await w.type('input[name=name]', 'Paper kite'); await w.type('input[name=slug]', 'paper-kite')
    await w.see('kite-club/paper-kite'); await scroll('.product-accounts'); await w.shot('new-product')
    if (await w.js('document.querySelector("select[name=agent]").value')) await w.choose('select[name=agent]', '')
    await w.click(undefined, 'dialog.new-product button[type=submit]')
    await w.until('!document.querySelector("dialog.new-product")', 'the product', 40)
    const row = await w.js('window.planaria.infrastructure.view().then(v => v.products[0])')
    same(Object.values(row.services).map(s => s.relation), Array(5).fill('profile'), 'what the product follows')
    const yaml = readFileSync(join(await w.js('window.planaria.products.root()'), 'paper-kite', 'launch.yaml'), 'utf8')
    for (const text of ['kite-club/paper-kite', '4100200']) if (!yaml.includes(text)) throw new Error('launch.yaml lacks ' + text)
  })
  await step('Only publishing requests Pages access, and a wrong account cannot deploy', async () => {
    // ProductNav loads status after the product is created. Long labels can wrap and
    // move Versions under the pointer while those results are still arriving.
    const product = '.nav-products [data-product-row][data-open=true]'
    await w.until(`document.querySelector('${product} [data-part=resources][data-tone=good]')`,
      'the new product to show its linked resources in the sidebar')
    await w.click(undefined, product + ' [data-part=version]')
    await w.click(undefined, '[data-channel=cloudflare]')
    await w.until('document.querySelector(".publish-bound")?.innerText.includes("Kite club")', 'the bound account')
    same(await w.js('[document.querySelector("select[name=analytics]").value, document.querySelector("input[name=measurementId]").value, document.querySelector("input[name=propertyId]").value]'), ['ga4', 'G-KITE1234', '4100200'], 'the counting form')
    await w.shot('launch-filled-in')
    // Somebody else is signed in to Cloudflare now: nothing may be published.
    const wrangler = join(home, 'app-data', 'profiles', readdirSync(join(home, 'app-data', 'profiles'))[0], 'home', '.stand-in-wrangler.json')
    same(JSON.parse(readFileSync(wrangler)).tokenPermissions, ['account:read', 'user:read'], 'inventory scopes')
    await w.choose('select[name=analytics]', 'none')
    await w.click(undefined, '[data-action=start]')
    await w.until('document.querySelector("[data-stop=signin]")', 'Pages permission required for publishing', 60)
    if (existsSync(join(world, 'made'))) throw new Error('The inventory login was used for publishing')
    await w.click(undefined, '[data-stop=signin] [data-action=signin]'); allow('wrangler', theo)
    await w.until('document.querySelector("[data-stop=other-account]")', 'the stop', 60); await w.shot('launch-other-account')
    if (existsSync(join(world, 'made'))) throw new Error('A site was made in the wrong account')
    await w.click(undefined, '[data-stop=other-account] [data-action=signin]'); allow('wrangler', mina)
    await w.until('document.querySelector(".publish-card.good")', 'the site', 60); await w.shot('launch-done')
    same(JSON.parse(readFileSync(wrangler)).tokenPermissions, ['account:read', 'user:read', 'pages:write'], 'publishing scopes')
    same(readFileSync(join(world, 'made'), 'utf8'), club, 'the account the site was made in')
    await w.click(undefined, '.publish header [data-window=close]')
  })
  await step('The account workspace lets the owner choose a live site for the domain token', async () => {
    await w.click(undefined, '[data-action=workbench]')
    await w.click(undefined, '[data-method=api]')
    await w.click(undefined, '.desk-service[data-service=cloudflare]')
    await w.click(undefined, '.desk-plan [data-action=manual]')
    const id = await w.js('document.querySelector("dialog.desk-dialog select[name=website] option:nth-child(2)")?.value')
    if (!id) throw new Error('Missing product choice')
    await w.choose('dialog.desk-dialog select[name=website]', id)
    await w.click(undefined, '[data-action=site-guide]')
    await w.until('document.querySelector("dialog.publish [data-channel=cloudflare][aria-pressed=true]")', 'the website guide')
    // Buying a domain is optional, so its form waits until the owner asks for it.
    await w.click(undefined, 'dialog.publish [data-action=domain-want]')
    await w.until('document.querySelector("dialog.publish [data-domain=key]")', 'the existing domain form')
    await w.click(undefined, '.publish header [data-window=close]')
    await w.until('document.querySelector(".desk-service[data-service=cloudflare][aria-pressed=true]")', 'return to Cloudflare')
  })
  await step('An ended Google sign-in is said plainly, and one sign-in repairs it', async () => {
    await w.openSettings('infrastructure'); await state('gcp', 'ready')
    mark('expired'); await checkAll(); await state('gcp', 'expired')
    await scroll('.infrastructure h1'); await w.shot('ended')
    await press('gcp', 'signin-elsewhere'); await device('gcp'); mark('expired', false); allow('gcloud', mina); await state('gcp', 'ready')
  })
  await step('Another Google account changes nothing until the owner decides', async () => {
    const file = join(home, 'app-data', 'profiles', readdirSync(join(home, 'app-data', 'profiles'))[0], 'home', '.config', 'gcloud', 'stand-in.json')
    writeFileSync(file, JSON.stringify({ accounts: [mina, theo], active: theo }))
    await checkAll(); await state('gcp', 'wrong-account'); await scroll('.infrastructure h1'); await w.shot('another-account')
    same((await view('gcp')).account, mina, 'the bound account')
    await press('gcp', 'switch-back'); await state('gcp', 'ready')
  })
  await step('A product gets its own target after a question, and can come back', async () => {
    await w.choose('[data-product] td:nth-of-type(1) select', 'to:kite-test')
    await w.until('document.querySelector("[data-product] td[data-relation=own]")', 'its own project')
    if (!(await app.asked()).at(-1).includes('kite-prod → kite-test')) throw new Error('No question before the change')
    await w.js('document.querySelector("article").scrollTo(0, 99999)'); await w.shot('product-differs')
    await w.choose('[data-product] td:nth-of-type(1) select', 'profile')
    await w.until('document.querySelectorAll("[data-product] td[data-relation=profile]").length === 5', 'the profile’s again')
  })
  await step('Without internet nothing is lost', async () => {
    mark('offline'); await checkAll(); await state('github', 'trouble'); await state('gcp', 'trouble')
    await scroll('.infrastructure h1'); await w.shot('offline')
    same((await view('gcp')).target.id, 'kite-prod', 'the default')
    mark('offline', false); await checkAll(); await w.see(say('{count} connected · {ready} defaults', { count: 5, ready: 5 }))
  })
  await step('A default can be cleared without changing a product or the Analytics quota project', async () => {
    await press('gcp', 'clear-default')
    await state('gcp', 'choose')
    same((await view('gcp')).target, undefined, 'no default for future products')
    same((await view('ga4')).quotaProject, 'kite-test', 'the independent quota project')
    same(await w.js('window.planaria.infrastructure.view().then(v => v.products[0].services.gcp.target)'), 'kite-prod', 'prior product binding')
  })
  await step('Nothing secret is written by Planaria', async () => {
    const root = join(home, 'app-data', 'profiles', readdirSync(join(home, 'app-data', 'profiles'))[0])
    for (const name of ['infrastructure.json', 'connections.json']) if (/token|stand-in/i.test(readFileSync(join(root, name), 'utf8'))) throw new Error(name + ' holds a secret')
  })
}

async function walkEnrollment() {
  const local = await app.attach()
  if (process.platform !== 'linux') await app.main.evaluate('__wins()[0].hide()') // A hidden window never paints on Linux.
  await local.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await openLinked(local)
  w = await app.profileWindow()
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  installMockWrangler()
  await enrollmentCases({ app, w, lab, step, same, opened, external, view, allow, mark, world, home })
}

try { await (enrollment ? walkEnrollment() : registration ? walkRegistration() : checklist ? walkChecklist() : walkProfile()) } finally {
  await app.close()
  await lab?.close()
  google.close()
  writeFileSync(join(shots, 'result.txt'), ['Stand-ins: gh, gcloud, wrangler, Google’s list pages, the public address, and the person who presses Allow.', ...results].join('\n') + '\n')
}

// The real desktop, an isolated profile, fake CLIs and an intercepted browser launch.
// No model, provider, system login or real device code is used in this walk.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'
import { openLinked, testChrome, watchChrome } from './linked-chrome.mjs'

const [, , folder, language = 'zh-CN', executable] = process.argv
const shots = resolve(folder || mkdtempSync(join(tmpdir(), 'planaria-signin-shots-')))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-signin-')))
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const passwordStore = process.env.PLANARIA_PASSWORD_STORE
const bin = join(home, 'bin')
const env = { HOME: home, USERPROFILE: home, ZDOTDIR: home, SHELL: join(bin, 'zsh'),
  PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: join(home, '.config'), GH_CONFIG_DIR: join(home, '.config/gh'),
  CLOUDSDK_CONFIG: join(home, '.config/gcloud'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' }
for (const key of Object.keys(process.env)) {
  if (/^(?:GH_|GITHUB_|GIT_|GOOGLE_|CLOUDSDK_|PLANARIA_|CLAUDE_|CODEX_|CLOUDFLARE_|AWS_|OPENAI_|ANTHROPIC_|SSH_|XDG_CONFIG_|BASH_ENV|ZDOTDIR|HISTFILE|.*(?:TOKEN|PASSWORD|SECRET|API_KEY))/.test(key))
    delete process.env[key]
}
mkdirSync(bin)
symlinkSync(process.execPath, join(bin, 'node'))
mkdirSync(join(home, 'app-data'))
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: language }))
testChrome(home, { Default: 'Paper Harbor' })
const mode = name => writeFileSync(join(home, 'mode'), name)
mode('signed-out')
const cli = '#!' + process.execPath + '\nconst lab = ' + JSON.stringify(home) + '\n' + String.raw`
const fs = require('node:fs'), { join, basename } = require('node:path')
const { env } = process
const name = basename(process.argv[1])
const args = process.argv.slice(2).join(' ')
const has = key => fs.existsSync(join(lab, key))
const done = (text, code = 0) => { console.log(text); process.exit(code) }
if (name === 'zsh' && args.includes('command -v')) {
  fs.writeFileSync(join(lab, 'unexpected-shell'), 'login script')
  process.exit(1)
}
if (!env.HOME?.startsWith(join(lab, 'app-data', 'profiles') + '/') ||
    (name === 'gh' ? env.GH_CONFIG_DIR !== join(env.HOME, '.config', 'gh') : !env.PLANARIA_PROFILE_ID)) process.exit(8)
if (name === 'claude' || name === 'codex') {
  if (env.PLANARIA_SETUP_KEY || !env.CLAUDE_CONFIG_DIR.startsWith(env.HOME) || !env.CODEX_HOME.startsWith(env.HOME)) process.exit(9)
  if (args !== (name === 'claude' ? 'auth login' : 'login')) process.exit(10)
  fs.appendFileSync(join(lab, 'assistant-login'), name + '\n')
  process.stdin.on('data', text => fs.appendFileSync(join(lab, 'assistant-code'), text))
  const interval = setInterval(() => { if (has('assistant-approved')) done('Local login fixture complete') }, 75)
} else if (name === 'zsh') {
  if (!args.includes('planaria_gui') || !env.PLANARIA_SETUP_KEY) process.exit(11)
  const mode = fs.readFileSync(join(lab, 'mode'), 'utf8')
  if (mode === 'stalled') setTimeout(() => {}, 60000)
  else if (mode === 'signed-out') {
    process.stdout.write('\u001b[31mNot log')
    setTimeout(() => done('ged in · Please run /login\u001b[0m', 1), 80)
  } else if (mode === 'codex' && !args.includes('exec codex ')) process.exit(12)
  else {
    const url = args.match(/http:\/\/127\.0\.0\.1:\d+\/mcp/)?.[0]
    const call = async name => {
      const res = await fetch(url, { method:'POST', headers:{Authorization:'Bearer ' + env.PLANARIA_SETUP_KEY, 'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{}}}) })
      const result = (await res.json()).result
      if (!result || result.isError || JSON.stringify(result).includes('KITE-')) process.exit(13)
    }
    setTimeout(async () => { await call('connection_status'); await call('open_panel'); done('Handed off') }, 800)
  }
} else if (name === 'gh') {
  const file = join(env.GH_CONFIG_DIR, 'approved')
  if (args.startsWith('auth login ')) {
    if (env.GH_BROWSER !== '/usr/bin/true') process.exit(14)
    fs.appendFileSync(join(lab, 'attempts'), '+')
    console.log('! First copy your one-time code: KITE-2468\nOpen this URL to continue in your web browser: https://github.com/login/device')
    setInterval(() => {
      if (has('allow')) { fs.writeFileSync(file, 'ok'); done('Signed in') }
      if (has('expired')) done('The device code expired', 1)
    }, 85)
  } else if (!fs.existsSync(file)) done('Sign in first', 1)
  else if (args.startsWith('auth status')) done('github.com\n  ✓ Logged in to github.com account paper-owner (keyring)')
  else if (args.startsWith('api user --jq')) done('paper-owner')
  else if (args.startsWith('api user/orgs')) done('kite-club')
  else if (args.startsWith('api graphql')) done(JSON.stringify({data:{viewer:{id:'U_1',login:'paper-owner',repositories:{nodes:[{nameWithOwner:'kite-club/handbook'}],pageInfo:{hasNextPage:false}}}}}))
  else process.exit(15)
}
`
for (const name of ['zsh','claude','codex','gh']) writeFileSync(join(bin, name), cli, { mode: 0o700 })
const app = await launch({
  command: executable ? resolve(executable) : createRequire(import.meta.url)('electron'),
  args: [...(process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) && !process.env.PLANARIA_KEEP_SANDBOX ? ['--no-sandbox'] : []),
    ...(passwordStore ? ['--password-store=' + passwordStore] : []),
    ...(executable ? [] : ['.'])], home, shots, env, answer: 'approve'
})
const electron = 'process.getBuiltinModule("module").createRequire(' + JSON.stringify(resolve('package.json')) + ')("electron")'
const oneWindow = async () => assert.equal(await app.main.evaluate(electron + '.BrowserWindow.getAllWindows().length'), 1)
const pass = name => console.log('PASS  ' + name)
let w
const click = selector => w.click(undefined, selector)
const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
const see = selector => w.until(query(selector), selector, 10)
const gone = selector => w.until('!' + query(selector), 'dismiss ' + selector, 10)
const flag = name => writeFileSync(join(home, name), 'ok')
const restore = name => click('[data-restore-window=' + name + ']')
const control = (container, action) => click(container + ' [data-window=' + action + ']')
const resize = (width, height) => w.session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
const login = '[data-action=assist-login]'
const session = '.tab-strip'
const panel = 'dialog.connection-plan[open]'
const device = panel + ' [data-browser=waiting]'
const checkSize = async selector => {
  const boxes = await w.js('[...document.querySelectorAll(' + JSON.stringify(selector) + ')].filter(el=>el.clientWidth).map(el=>[el.className,el.clientWidth,el.scrollWidth])')
  assert.ok(boxes.length)
  for (const [name, width, content] of boxes) assert.ok(content <= width + 1, name + ' content overflow')
}
try {
  await app.main.evaluate('(()=>{ const {app}=' + electron + '; globalThis.__launches=[];' +
    'app.on("session-created", ses=>ses.protocol.handle("https",()=>new Response("local fixture"))) })()')
  await app.main.evaluate(watchChrome('url=>{__launches.push(url==="https://github.com/login/device"?"device":"unexpected")}'))
  const local = await app.attach()
  await local.until('document.querySelector(".profiles input")')
  if (process.platform !== 'linux') await app.main.evaluate(electron + '.BrowserWindow.getAllWindows()[0].hide()') // A hidden window never paints on Linux.
  await openLinked(local)
  w = await app.profileWindow()
  await w.session.send('Emulation.setFocusEmulationEnabled',{enabled:true})
  await see(login + ':enabled')
  await w.choose('.local-assist select:first-of-type','github')
  await click(login)
  await see('[data-assist=needs-login]')
  await see('[data-action=assist-sign-in]')
  await see('[data-action=assist-switch]')
  assert.equal((await w.text()).includes('Please run /login'),false)
  assert.equal((await app.asked()).length,0)
  assert.deepEqual(await app.main.evaluate('__launches'),[])
  await see('footer [data-installed-agent=claude] [data-service-icon=claude]')
  await gone('footer [data-installed-agent] .dot.running')
  await w.shot('assistant-login')
  pass('An unsigned assistant is explained before any GitHub request')

  await control(session,'maximize')
  await see('.sessions[data-maximized=true]')
  assert.equal(await w.js('document.querySelector(".sidebar").clientWidth'),0)
  await control(session,'restore')
  await control(session,'minimize')
  await see(login)
  await click('.tab-strip .tab[aria-pressed=false]')
  await see('[data-assist=needs-login]')
  await resize(840,580)
  await checkSize('.connection-assist,.assist-buttons,.window-controls')
  await w.shot('session-controls')
  pass('Session minimize, restore and maximize retain the failed step at minimum size')

  await click('[data-action=assist-sign-in]')
  await see('[data-assist=signing]')
  await see('.terminal-panel')
  await w.until('window.planaria.sessions.list().then(list=>list.filter(s=>s.panel?.assistantLogin==="claude").length===1)')
  await click('[data-action=assist-sign-in]')
  await see('.terminal-panel [data-signin=waiting]')
  await see('.terminal-panel .terminal[data-ready=true]')
  const paste = text => w.js('(()=>{const data=new DataTransfer();data.setData("text/plain",' + JSON.stringify(text) + ');' +
    'document.querySelector(".terminal-panel .xterm-helper-textarea").dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}))})()')
  await paste('example-code#example-state\n')
  for (let i = 0; i < 40 && !existsSync(join(home, 'assistant-code')); i++) await new Promise(done => setTimeout(done, 100))
  assert.equal(readFileSync(join(home, 'assistant-code'), 'utf8').trim(), 'example-code#example-state')
  pass('A code pasted into the sign-in terminal reaches the vendor CLI')
  flag('assistant-approved')
  await see('.terminal-panel [data-signin=done]')
  await w.shot('signin-done')
  await see('[data-assist=signed-in]')
  assert.equal(readFileSync(join(home, 'assistant-login'),'utf8'),'claude\n')
  assert.equal(await w.js('window.planaria.sessions.list().then(list=>list.filter(s=>s.panel?.assistantLogin).length)'),1)
  assert.equal((await app.asked()).length,0)
  await control('.terminal-toolbar','minimize')
  await control(session,'close')
  await see(login)
  pass('Only a user click starts a fixed profile-local assistant login, with no automatic retry')

  mode('stalled')
  await click(login)
  await see('[data-assist=working]')
  await control(session,'close')
  await click('[data-action=keep-session]')
  await see('[data-assist=working]')
  await control(session,'close')
  await click('[data-action=stop-close]')
  await see(login)
  await w.until('window.planaria.sessions.list().then(list=>!list.some(s=>s.connectionAction&&!s.endedAt))')
  pass('Closing a running task requires confirmation and honors Keep open')

  mode('signed-out')
  await click(login)
  await see('[data-assist=needs-login]')
  await click('[data-action=assist-manual]')
  await see(panel + ' [data-action=signin]')
  assert.equal((await app.asked()).length,0)
  await control(panel,'maximize')
  await see('dialog[open][data-maximized=true]')
  await control(panel,'restore')
  await control(panel,'minimize')
  await gone('dialog[open]')
  await see('[data-restore-window=quick]')
  await restore('quick')
  await see(panel + ' [data-action=signin]')
  await control(panel,'close')
  await see(login)
  pass('The owner can skip AI and restore the same service panel without starting consent')

  await click('[data-action=updates]')
  await see('dialog.updates[open]')
  await w.type('.updates-filter input','gcloud')
  await control('dialog.updates','minimize')
  await see('[data-restore-window=updates]')
  await click('[data-action=updates]')
  await see('dialog.updates[open]')
  assert.equal(await w.js('document.querySelector(".updates-filter input").value'),'gcloud')
  await checkSize('dialog.updates > header,.window-controls')
  await control('dialog.updates','close')
  pass('Opening the update center again restores its search without resetting it')

  await resize(1280,820)
  mode('codex')
  await click('.tab-strip .tab[aria-pressed=false]')
  await see('[data-assist=needs-login]')
  await click('[data-action=assist-switch]')
  await see('[data-assist=working]')
  await see(device)
  await see('[data-progress=opened]')
  await w.see('KITE-2468')
  assert.deepEqual(await app.main.evaluate('__launches'),['device'])
  assert.equal((await app.asked()).length,1)
  await gone('.embedded-page')
  await w.shot('device')
  pass('Switching to Codex requests exactly the selected GitHub sign-in with owner consent')

  await click(device + ' [data-action=reopen]')
  assert.deepEqual(await app.main.evaluate('__launches'),['device','device'])
  assert.equal(readFileSync(join(home, 'attempts'),'utf8'),'+')
  await control(panel,'close')
  await see('.signin-close[open]')
  await click('[data-action=keep-signin]')
  await gone('.signin-close')
  await see(device)
  await control(panel,'close')
  await click('[data-action=minimize-signin]')
  await gone('dialog[open]')
  await see('[data-restore-window=quick] [data-verified=false]')
  await w.shot('parked')
  assert.equal(await w.js('window.planaria.infrastructure.plan().then(r=>!!r.find(s=>s.id==="github").account)'),false)
  pass('Reopening the browser keeps one challenge and leaves the service pending')

  flag('allow')
  await w.until('document.querySelector("dialog[data-minimized] .accounts-inventory")','background refresh',15)
  await see('[data-restore-window=quick] [data-verified=true]')
  await restore('quick')
  await w.see('kite-club/handbook')
  await gone('.infra-code')
  assert.equal(await w.js('window.planaria.infrastructure.plan().then(r=>!!r.find(s=>s.id==="github").target)'),false)
  await w.shot('verified')
  await control(panel,'close')
  await see('[data-local-service=github][data-ok=true]')
  pass('Authorization refreshes the minimized panel and local checks without choosing defaults')

  await w.openSettings('infrastructure')
  await see('dialog.infrastructure[open]')
  await control('dialog.infrastructure','maximize')
  await see('dialog.infrastructure[data-maximized=true]')
  await control('dialog.infrastructure','minimize')
  await see('[data-restore-window=infra]')
  await restore('infra')
  await see('dialog.infrastructure[open][data-maximized=true]')
  await control('dialog.infrastructure','restore')
  await control('dialog.infrastructure','close')
  await oneWindow()
  assert.equal(existsSync(join(home,'attempts')),true)
  pass('Infrastructure restores at its previous size within one application window')

  // This path launches an ordinary account Skill with no login/registration action.
  mode('signed-out')
  await click('[data-action=workbench]')
  await see('.desk-service[data-service=github]')
  await click('.desk-service[data-service=github]')
  await w.choose('.desk-plan > select','account')
  await w.choose('.desk-run select','claude')
  await click('[data-action=run-skills]')
  await see('[data-assist=needs-login]')
  await see('[data-action=assist-sign-in]')
  assert.equal((await w.text()).includes('Please run /login'),false)
  assert.equal(await w.js('window.planaria.sessions.list().then(list=>list.some(s=>s.agent==="claude"&&s.connectionTask?.id==="github"&&!s.connectionAction&&s.assistantNeedsLogin))'),true)
  await w.shot('workbench-account')
  const count = (await app.asked()).length
  await click('[data-action=assist-switch]')
  await w.until('window.planaria.sessions.list().then(list=>list.some(s=>s.agent==="codex"&&s.connectionTask?.id==="github"&&!s.connectionAction&&s.assistantNeedsLogin))')
  await see('[data-assist=needs-login]')
  await click('[data-action=assist-back]')
  await see('.desk-service[data-service=github]')
  assert.equal(await w.js('document.querySelector(".desk-plan > select").value'),'account')
  assert.equal((await app.asked()).length,count)
  assert.equal(existsSync(join(home,'unexpected-shell')),false)
  pass('Account Skills explain a missing assistant login and switching preserves the original task without starting authorization')
} catch (error) {
  await w?.shot('failed').catch(()=>{})
  throw error
} finally { await app.close() }

// A newcomer's whole way through the real app: direction → idea → product → tests → development → launch guide.
// Real: every window, click, Git commit, test run, site build, local server, signing key and Android build.
// Stand-ins, named in the output: the coding agent (its edit is applied from here), Cloudflare (a local program with
// wrangler's output format) and Google Play (tests/helpers/play.mjs, with an invented service account). Run:
//   node scripts/walkthrough.mjs <folder for screenshots> [path of a packaged Planaria] [--no-android]
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { FakePlay } from '../tests/helpers/play.mjs'
import { launch } from './drive-app.mjs'
import { testKeychain } from './test-keychain.mjs'
import { linkedProfile, systemBrowser, watchChrome } from './linked-chrome.mjs'

const [shotsArg = 'walkthrough', appArg] = process.argv.slice(2).filter(a => !a.startsWith('--'))
const android = !process.argv.includes('--no-android')
const shots = resolve(shotsArg)
const home = mkdtempSync(join(tmpdir(), 'planaria-newcomer-'))
const cloud = join(home, 'stand-in-cloudflare')
mkdirSync(cloud, { recursive: true })
// macOS finds the login keychain through the home folder, and another home would make it ask the person at the screen.
// A CI Mac is thrown away afterwards, so the walk uses its own home there. On your own Mac it gets a test keychain.
const userHome = process.platform === 'darwin' && process.env.CI ? homedir() : home
if (userHome === home) testKeychain(home)
// Signing in needs a Chrome of the profile's own, so the product lives in a linked profile.
const owner = linkedProfile(home, 'Kite studio', userHome)
const guideRoot = join(owner.root, 'publish')

// Stand-in for wrangler, started by the app as a real child process.
const tool = join(guideRoot, 'tools', 'wrangler')
const dist = join(tool, 'node_modules', 'wrangler', 'wrangler-dist')
mkdirSync(dist, { recursive: true })
writeFileSync(join(dist, '..', 'package.json'), '{"version":"4.151.3"}')
writeFileSync(join(tool, 'runtime.cjs'), 'process.defaultApp = true\n')
writeFileSync(join(dist, 'cli.js'), `const fs = require('fs'), path = require('path'); const root = ${JSON.stringify(cloud)}
const args = process.argv.slice(2), at = name => path.join(root, name), has = name => fs.existsSync(at(name))
const project = args[args.indexOf('--project-name') + 1]
if (args[0] === 'whoami') { const loggedIn = has('allowed'); console.log(JSON.stringify(loggedIn ? { loggedIn, accounts: [{ id: 'a'.repeat(32), name: 'Stand-in account' }] } : { loggedIn })); process.exitCode = loggedIn ? 0 : 1 }
else if (args.includes('--device')) { console.log('To authorize Wrangler, please visit:\\n\\n  https://dash.cloudflare.com/device\\n\\nand enter the code:\\n\\n  KITE-2468\\n\\nYou have 5 minutes to approve this request.'); setTimeout(() => {}, 300000) }
else if (args[0] === 'login') { console.log('Visit this link to authenticate: https://dash.cloudflare.com/oauth2/auth?state=x\\n'); const t = setInterval(() => { if (has('allowed')) { clearInterval(t); console.log('Successfully logged in.') } }, 100) }
else if (args[2] === 'list') console.log(JSON.stringify(fs.existsSync(at('sites')) ? fs.readdirSync(at('sites')).map(name => ({ 'Project Name': name, 'Project Domains': name + '.pages.dev' })) : []))
else if (args[2] === 'create') { fs.mkdirSync(at('sites/' + args[3]), { recursive: true }); console.log('Successfully created') }
else if (args[1] === 'deploy') { const to = at('sites/' + project); fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(args[2], to, { recursive: true }); fs.writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({ type: 'pages-deploy', pages_project: project }) + '\\n') }
else process.exitCode = 1
`)

// The sandbox of a proxy may keep its certificate here; a home folder of our own would hide it.
if (process.platform === 'linux' && existsSync(join(homedir(), '.pki'))) cpSync(join(homedir(), '.pki'), join(home, '.pki'), { recursive: true })

const command = appArg ? resolve(appArg) : createRequire(import.meta.url)('electron')
const args = [...(process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) && !process.env.PLANARIA_KEEP_SANDBOX ? ['--no-sandbox'] : []),
  ...(process.env.PLANARIA_PASSWORD_STORE ? ['--password-store=' + process.env.PLANARIA_PASSWORD_STORE] : []), '--lang=zh-CN', ...(appArg ? [] : ['.'])]
mkdirSync(join(home, 'app-data'), { recursive: true })
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: 'zh-CN' }))
// Google Play for one invented app. Its key file is made up here and works nowhere else.
const play = new FakePlay('app.waternotes.mobile')
const playServer = await play.serve()
const keyFile = join(home, 'service-account.json')
writeFileSync(keyFile, play.keyFile)

const app = await launch({ command, args, home, userHome, shots, answer: 'approve', env: process.platform === 'linux' ? { SHELL: '/bin/bash' } : {} })
// Pages the app opens in a browser are noted, and pages.dev answers from the stand-in's folder.
await app.main.evaluate('(() => { const require = process.getBuiltinModule("module").createRequire(' + JSON.stringify(join(process.cwd(), 'x.js')) + ');' +
  'const { shell, net, dialog } = require("electron"); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [' + JSON.stringify(keyFile) + '] }); const fs = require("fs"), path = require("path"); globalThis.__opened = []; globalThis.__page = u => { __opened.push(u); if (u.includes("oauth2")) setTimeout(() => fs.writeFileSync(path.join(' + JSON.stringify(cloud) + ', "allowed"), ""), 900) };' +
  // The launch guide's test visit opens the site in a hidden window of its own: answer pages.dev and the counting
  // service there too. Stand-ins: the site comes from the stand-in folder, gtag.js and its collection address are local.
  'const { app } = require("electron"); app.on("session-created", s => s.protocol.handle("https", async req => { const url = new URL(req.url);' +
  'if (url.hostname.endsWith(".pages.dev")) { const file = path.join(' + JSON.stringify(cloud) + ', "sites", url.hostname.slice(0, -10), url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname);' +
  'return fs.existsSync(file) ? new Response(fs.readFileSync(file), { headers: { "content-type": file.endsWith(".js") ? "text/javascript" : "text/html" } }) : new Response("", { status: 404 }) }' +
  'if (url.hostname === "www.googletagmanager.com") return new Response("(function(){var w=window,id=" + JSON.stringify(url.searchParams.get("id")) + ";function send(en){navigator.sendBeacon(\\"https://region1.google-analytics.com/g/collect?v=2&tid=\\"+id+\\"&en=\\"+en)}" +' +
  '"function handle(a){a=Array.prototype.slice.call(a);if(a[0]===\\"config\\")send(\\"page_view\\");if(a[0]===\\"event\\")send(a[1])}var dl=w.dataLayer=w.dataLayer||[];dl.forEach(handle);var push=dl.push;dl.push=function(x){push.call(dl,x);handle(x)}})()", { headers: { "content-type": "text/javascript" } });' +
  'if (url.hostname.endsWith("google-analytics.com")) return new Response(null, { status: 204 });' +
  'return net.fetch(req, { bypassCustomProtocolHandlers: true }) }));' +
  'shell.showItemInFolder = p => { __opened.push(p) }; const real = net.fetch.bind(net); net.fetch = async (u, o) => { const url = new URL(u); if (["oauth2.googleapis.com", "androidpublisher.googleapis.com"].includes(url.hostname)) return fetch(' + JSON.stringify(playServer + '/?to=') + ' + encodeURIComponent(u), o); if (!url.hostname.endsWith(".pages.dev")) return real(u, o);' +
  'const file = path.join(' + JSON.stringify(cloud) + ', "sites", url.hostname.slice(0, -10), url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname); return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response("", { status: 404 }) } })()')

await app.main.evaluate(watchChrome('__page'))

const results = []
let w
const say = line => { results.push(line); console.log(line) }
async function step(name, kind, work) {
  const from = Date.now()
  try {
    const note = await work()
    say('PASS  ' + kind.padEnd(9) + name + (note ? ' · ' + note : '') + ' (' + ((Date.now() - from) / 1000).toFixed(1) + ' s)')
    return true
  } catch (error) {
    say('FAIL  ' + kind.padEnd(9) + name + ' · ' + String(error.message).split('\n')[0])
    console.log(String(error.message).slice(-1800))
    await w?.shot('failed-' + name.replace(/\W+/g, '-').slice(0, 30)).catch(() => {})
    process.exitCode = 1
    return false
  }
}
const panel = 'dialog.publish article'
const stopCode = () => w.js('document.querySelector("[data-stop]")?.dataset.stop ?? ""')
const stopped = (code, seconds) => w.until('document.querySelector("[data-stop=' + code + ']")', 'the stop “' + code + '”', seconds)
// After an answer the window shows the old stop for a moment, until the guide has gone on. `answered` names that stop.
const finished = (seconds, answered) => w.until((answered ? '!document.querySelector("[data-stop=' + answered + ']") && ' : '') +
  '(document.querySelector(".publish-card.good") || document.querySelector("[data-stop]"))', 'the end of the launch' + (answered ? ' after the stop “' + answered + '”' : ''), seconds).then(async () => {
  const code = await stopCode()
  if (code) throw new Error('Stopped at ' + code + ': ' + (await w.js('document.querySelector("[data-stop]").innerText')).replace(/\n+/g, ' '))
})

try {
  await step('Open the window', 'real', async () => { w = await app.attach(); await w.see('新建产品'); await w.shot('first-window')
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
    const shown = await w.js('document.querySelector("footer .app-version")?.innerText ?? ""')
    if (shown !== 'Planaria ' + version) throw new Error('The window says “' + shown + '”, the package is ' + version)
    return shown
  })
  await step('Open the profile that is linked to Chrome', 'real', async () => {
    await w.js('window.planaria.desktop.show(' + JSON.stringify(owner.id) + ')'); w = await app.profileWindow()
    await w.until('document.querySelector(".nav-products")', 'the profile'); await w.shot('profile')
  })
  await step('New product offers four templates', 'real', async () => {
    await w.click(undefined, '.tree .nav-products .section button.icon')
    await w.until('document.querySelector("dialog.new-product input[name=template]")', 'the templates')
    const offered = await w.js('[...document.querySelectorAll("dialog.new-product input[name=template]")].map(i => i.value)')
    if (offered.length !== 4) throw new Error('Offered: ' + offered)
    for (const id of offered) {
      await w.click(undefined, 'dialog.new-product input[value=' + id + ']')
      await w.until('document.querySelector("dialog.new-product input[value=' + id + ']").checked', 'the chosen template ' + id)
    }
    await w.shot('templates')
    await w.click(undefined, 'dialog.new-product header [data-window=close]')
    await w.until('!document.querySelector("dialog.new-product")', 'the closed form')
    return offered.join(', ')
  })
  await step('The infrastructure profile opens', 'real', async () => {
    await w.openSettings('infrastructure')
    await w.until('document.querySelector("dialog.infrastructure header")', 'the infrastructure profile'); await w.shot('infrastructure')
    await w.click(undefined, 'dialog.infrastructure header [data-window=close]')
    await w.until('!document.querySelector("dialog.infrastructure")', 'the closed page')
    return 'signing in is walked in infrastructure-walk.mjs'
  })
  await step('Compare a direction and choose a candidate', 'real', async () => {
    if (!await w.js('document.querySelector("details.nav-explore, .nav-products details").open')) await w.click(undefined, '.nav-products details > summary')
    await w.click('方向选型', 'button.subitem')
    await w.type('.direction-form input', '给室内植物爱好者的小工具')
    await w.type('.direction-form textarea', '新手常忘记浇水，也不知道多久浇一次。')
    await w.click('保存方向')
    await w.type('input[aria-label="候选标题"]', '浇水小本子')
    await w.click('加候选'); await w.click('加样例数据'); await w.click('生成选型报告')
    await w.see('停止条件'); await w.shot('direction-report')
    await w.click('选定这个候选'); await w.click('打开这个创意'); await w.see('接下来要验证的事项'); await w.shot('idea')
    return 'market data is the built-in SAMPLE set'
  })
  const workspace = () => join(owner.root, 'workspaces', 'water-notes', 'bootstrap')
  await step('Create the product from the idea', 'real', async () => {
    await w.click('从创意新建产品')
    await w.type('input[name=slug]', 'water-notes')
    await w.shot('new-product')
    await w.click(undefined, 'dialog.new-product button[type=submit]')
    await w.see('运行测试'); await w.shot('product-created')
    if (/Paid test|\$200/.test(readFileSync(join(workspace(), '.planaria', 'brief.md'), 'utf8'))) throw new Error('The brief gives the agent the paid-test budget')
  })
  await step('Run the tests in the terminal', 'real', async () => {
    await w.click('运行测试')
    await w.until('/pass 2/.test(document.querySelector(".xterm-rows")?.innerText)', 'two passing tests', 30)
    await w.shot('tests')
  })
  await step('Develop the product', 'STAND-IN', async () => {
    const edit = (file, change) => writeFileSync(join(workspace(), file), change(readFileSync(join(workspace(), file), 'utf8')))
    edit('index.html', s => s.replace('lang="en"', 'lang="zh-CN"').replace(/<h1>.*<\/h1>/, '<h1>今天给谁浇水？</h1>').replace('New task', '添加一盆植物').replace('>Add<', '>添加<'))
    edit('app.js', s => s.replace('Saved in this browser.', '已保存在这个浏览器里。'))
    edit('README.md', s => s.replace('An interactive workspace with local data.', '给室内植物爱好者的浇水小本子：记下每盆植物，勾选今天已浇水。数据只存在自己的设备上。'))
    return 'no coding agent is signed in here, so its edit was applied by this script'
  })
  await w.click('water-notes'.length && 'bootstrap', 'button.subitem').catch(() => {})
  await step('Open the launch guide', 'real', async () => { await w.click('发布引导', 'button.subitem'); await w.see('先彩排'); await w.shot('guide') })
  await step('Choose how visits are counted', 'real', async () => {
    await w.choose('select[name=analytics]', 'ga4'); await w.type('input[name=measurementId]', 'G-WATER123'); await w.shot('counting')
  })
  await step('Rehearse on this computer', 'real', async () => {
    await w.click(undefined, '[data-action=start]'); await finished(60); await w.shot('rehearsed')
    if (!(await w.js('document.querySelector("[data-measured]")?.dataset.measured')).includes('rehearsed')) throw new Error('The rehearsal did not check the consent bar and tag')
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(await w.js('document.querySelector("' + panel + '").innerText'))[0]
    const page = await (await fetch(url)).text()
    if (!page.includes('今天给谁浇水')) throw new Error('The rehearsal does not show the edited page')
    return url + ' serves the edited page'
  })
  await step('A failing test stops the launch in plain words', 'real', async () => {
    const file = join(workspace(), 'test.mjs')
    const good = readFileSync(file, 'utf8')
    writeFileSync(file, good + "\ntest('broken', () => { throw new Error('broken on purpose') })\n")
    await w.click(undefined, '[data-action=start]'); await stopped('tests', 60); await w.shot('test-failed')
    writeFileSync(file, good)
    await w.click(undefined, '[data-action=continue]'); await finished(60, 'tests')
    return 'repaired and continued'
  })
  await step('Go back to the earlier version', 'real', async () => {
    await w.click('回到这个版本'); await w.see('已恢复', 30); await w.shot('rolled-back')
  })
  await step('Website: stop at the sign-in, then publish and verify', 'STAND-IN', async () => {
    await w.click(undefined, '[data-channel=cloudflare]')
    await w.click(undefined, 'input[name=hidden]')
    await w.click(undefined, '[data-action=start]'); await stopped('signin', 60); await w.shot('website-sign-in')
    await w.click('在另一台设备上登录'); await w.see('KITE-2468', 10); await w.shot('website-sign-in-code')
    await w.click('改用绑定的 Chrome'); await w.see('登录页已在绑定的 Chrome 里打开', 10); await w.shot('website-signing-in')
    await w.until('!document.querySelector("[data-stop=signin]")', 'the end of the sign-in', 30)
    // Nothing here can read Google Analytics, so the guide asks the owner to look at the live view.
    await stopped('see-data', 90); await w.shot('website-see-data')
    await w.click(undefined, '[data-action=done]'); await finished(60, 'see-data'); await w.shot('website-live')
    const asked = await app.asked()
    if (!asked.some(text => text.includes('把这个网站放到互联网上吗'))) throw new Error('The approval question did not appear')
    if (!readFileSync(join(cloud, 'sites', 'water-notes', '_headers'), 'utf8').includes('noindex')) throw new Error('noindex is missing')
    return 'Cloudflare and Google Analytics answered from local programs; the approval dialog and the live view were answered by this script'
  })
  if (android) {
    let state = ''
    await step('Android: choose the ID, add the project, find the tools', 'real', async () => {
      await w.click(undefined, '[data-channel=android]')
      await w.click(undefined, '[data-action=start]'); await stopped('appid', 30); await w.shot('android-id')
      await w.click(undefined, '[data-action=continue]')
      await w.until('!document.querySelector("[data-stop=appid]")', 'the next step', 30)
      let running = ''
      for (const end = Date.now() + 900_000; Date.now() < end && !await stopCode(); await new Promise(done => setTimeout(done, 500))) {
        const now = await w.js('document.querySelector("[data-state=running]")?.dataset.step ?? ""')
        if (now && now !== running) console.log('  … ' + (running = now) + ' ' + new Date().toISOString().slice(11, 19))
      }
      state = await stopCode(); await w.shot('android-' + state)
      return 'stopped at ' + state
    })
    if (state === 'sdk') say('SKIP  Android build · Android Studio is not on this computer, and the guide says so')
    else await step('Android: signing key, signed bundle, store files', 'real', async () => {
      if (state !== 'play-account') throw new Error('Stopped at ' + state)
      const dir = join(guideRoot, 'launches', readdirSync(join(guideRoot, 'launches'))[0], 'store')
      const files = readdirSync(dir)
      for (const [picture, width, height] of [['icon-512.png', 512, 512], ['banner-1024x500.png', 1024, 500]]) {
        const head = readFileSync(join(dir, picture))
        if (head.readUInt32BE(16) !== width || head.readUInt32BE(20) !== height) throw new Error(picture + ' has the wrong size')
      }
      for (const file of ['app-release.aab', 'icon-512.png', 'banner-1024x500.png', 'listing.txt']) if (!files.includes(file)) throw new Error('Missing ' + file)
      cpSync(dir, join(shots, 'store'), { recursive: true })
      await w.click(undefined, '[data-action=done]'); await stopped('play-app', 20); await w.shot('android-upload')
      return files.join(', ')
    })
    if (state === 'play-account') {
      const lane = join(guideRoot, 'launches', readdirSync(join(guideRoot, 'launches'))[0], 'store')
      const keep = version => cpSync(join(lane, 'app-release.aab'), join(shots, 'store', 'version-' + version + '.aab'))
      const note = id => w.js('document.querySelector("[data-step=' + id + ']")?.innerText ?? ""')
      const until = async (code, seconds) => {
        await w.until('document.querySelector("[data-stop]") && !document.querySelector("[data-state=running]")', 'the next stop', seconds)
        if (await stopCode() !== code) throw new Error('Stopped at ' + await stopCode() + ' instead of ' + code + ': ' + (await w.js('document.querySelector("[data-stop]").innerText')).replace(/\n+/g, ' '))
      }
      await step('Google Play: first file by hand, then a key, then read back', 'STAND-IN', async () => {
        const inspected = await note('inspect')
        if (!/第 1 版，面向安卓级别 36。不需要用户给任何权限/.test(inspected)) throw new Error('The finished file says: ' + inspected)
        play.uploadByHand(readFileSync(join(lane, 'app-release.aab')), 1); keep(1)
        await w.click(undefined, '[data-action=done]'); await until('play-key', 20); await w.shot('android-key')
        await w.click(undefined, '[data-action=play-key]')
        await w.until('!document.querySelector("[data-stop=play-key]")', 'the end of the key step', 30)
        await until('play-try', 60); await w.shot('android-testers')
        if (!(await note('verify')).includes('完全一致')) throw new Error('Not read back: ' + await note('verify'))
        await w.click(undefined, '[data-action=done]'); await until('play-submit', 20); await w.shot('android-submit')
        return 'Google Play answered from a local program; reading the real bundle is real'
      })
      await step('Google Play: send a new version, then the earlier one again', 'STAND-IN', async () => {
        const kotlin = join(workspace(), 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml')
        writeFileSync(kotlin, readFileSync(kotlin, 'utf8').replace('>Add<', '>Add plant<'))
        await w.click(undefined, '[data-action=done]')
        await w.until('document.querySelector("[data-step=save][data-state=done]") && !document.querySelector("[data-stop=play-submit]")', 'a new run', 60)
        await until('play-try', 900); keep(2); await w.shot('android-second')
        if (play.releases.map(r => r.versionCodes + r.status).join() !== '2completed') throw new Error('Google Play has ' + JSON.stringify(play.releases))
        await w.click('重新发这一版')
        await w.until('[...document.querySelectorAll(".publish-versions li")].some(li => li.innerText.includes("第 3 版")) || document.querySelector("dialog.publish [role=alert]")', 'version 3', 900)
        const alert = await w.js('document.querySelector("dialog.publish [role=alert]")?.innerText ?? ""')
        if (alert) throw new Error(alert)
        keep(3); await w.shot('android-again')
        if (play.releases.map(r => r.versionCodes + r.status).join() !== '3completed') throw new Error('Google Play has ' + JSON.stringify(play.releases))
        const asked = (await app.asked()).filter(text => /测试员/.test(text))
        if (asked.length !== 2) throw new Error('Approval was asked ' + asked.length + ' times')
        return 'versions 2 and 3 are real signed bundles; both sends were approved by this script'
      })
      // The emulator check installs exactly these files and borrows bundletool from the build's own downloads.
      if (process.env.PLANARIA_WALK_CACHE) writeFileSync(process.env.PLANARIA_WALK_CACHE, join(guideRoot, 'tools', 'gradle-cache'))
    }
  }
  await step('Website: install the real Cloudflare tool and open its sign-in page', 'real', async () => {
    rmSync(tool, { recursive: true, force: true })
    await w.click(undefined, '[data-channel=cloudflare]')
    await w.click(undefined, '[data-action=start]'); await stopped('signin', 150); await w.shot('real-tool-sign-in')
    const before = (await app.main.evaluate('__opened')).length
    await w.click(undefined, '[data-action=signin]')
    for (let i = 0; i < 300 && (await app.main.evaluate('__opened')).length === before; i++) await new Promise(done => setTimeout(done, 100))
    const url = (await app.main.evaluate('__opened')).slice(before)[0] ?? ''
    if (!url.startsWith('https://dash.cloudflare.com/oauth2/auth?')) throw new Error('No sign-in page was opened')
    if ((await systemBrowser(app)).length) throw new Error('The system’s default browser was used')
    return 'nobody signed in'
  })
  await step('The journey shows the site as online', 'real', async () => {
    await w.click(undefined, 'dialog.publish header [data-window=close]')
    await w.click('产品旅程', 'button.subitem')
    await w.until('[...document.querySelectorAll(".journey-step.done")].some(li => li.textContent.includes("用发布引导让网站上线"))', 'the finished website step')
    await w.js('(() => { const li = [...document.querySelectorAll(".journey-step.done")].find(li => li.textContent.includes("用发布引导让网站上线")); li.closest("details").open = true; li.scrollIntoView({ block: "center" }) })()')
    const rail = await w.js('[...document.querySelectorAll(".journey-rail li")].find(li => li.innerText.includes("发布上架"))?.innerText + "|" + [...document.querySelectorAll(".journey-stage summary")].find(s => s.innerText.includes("发布上架"))?.innerText')
    if (!/已上线.*\|/s.test(rail) || !/\|.*已上线/s.test(rail) || rail.includes('受阻')) throw new Error('The release stage says: ' + rail)
    await w.shot('journey')
    return rail.split('|')[1].replace(/\s+/g, ' ')
  })
} finally {
  const logs = existsSync(join(guideRoot, 'launches')) ? readdirSync(join(guideRoot, 'launches')).map(d => join(guideRoot, 'launches', d, 'details.log')).filter(existsSync) : []
  for (const [n, log] of logs.entries()) cpSync(log, join(shots, 'details-' + n + '.log'))
  writeFileSync(join(shots, 'results.txt'), [process.platform + ' ' + process.arch + (appArg ? ' · packaged app' : ' · compiled project'), ...results, ''].join('\n'))
  if (process.exitCode) for (const log of logs) console.log('--- technical details ---\n' + readFileSync(log, 'utf8').slice(-3500))
  if (process.exitCode) console.log('--- app log ---\n' + app.log().slice(-1500))
  await app.close()
}

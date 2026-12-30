// Buying a domain, walked in the real Planaria window: product → website → key → search → price → order → own address.
// Real: every window, click, the system question's text, the order's record on disk, the keychain, the site build.
// STAND-INS: Cloudflare as a whole. wrangler, api.cloudflare.com (prices, orders, DNS) and the public addresses are
// answered by this script on this computer. No request reaches Cloudflare, no domain is ordered, no money moves. Run:
//   pnpm build && node scripts/domain-walk.mjs <folder for screenshots> [path of a packaged Planaria]
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { FakeRegistrar, standInKey } from '../tests/helpers/registrar.mjs'
import { launch } from './drive-app.mjs'
import { testKeychain } from './test-keychain.mjs'
import { linkedProfile, systemBrowser, watchChrome } from './linked-chrome.mjs'

const [shotsArg = 'domain-walk', appArg] = process.argv.slice(2)
const shots = resolve(shotsArg)
const home = mkdtempSync(join(tmpdir(), 'planaria-domain-'))
const cloud = join(home, 'stand-in-cloudflare')
mkdirSync(cloud, { recursive: true })
const userHome = process.platform === 'darwin' && process.env.CI ? homedir() : home
if (userHome === home) testKeychain(home)
const owner = linkedProfile(home, 'Kite studio', userHome)
const guideRoot = join(owner.root, 'publish')

// ── Stand-ins ──
const fake = new FakeRegistrar({ account: 'a'.repeat(32), site: 'paper-kite', host: 'paper-kite.pages.dev' })
const refused = []
const server = createServer(async (req, res) => {
  const url = new URL(String(req.headers['x-stand-in']))
  let body = ''
  for await (const chunk of req) body += chunk
  try {
    let answer
    if (url.hostname === 'api.cloudflare.com') answer = await fake.fetch(url.href, { method: req.method, headers: { authorization: req.headers.authorization }, body: body || undefined })
    else {
      const pointed = fake.attached.includes(url.hostname) && [...fake.records.values()].flat().some(r => r.name === url.hostname && r.content === fake.host)
      const file = join(cloud, 'sites', 'paper-kite', url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname)
      answer = (url.hostname === fake.host || pointed) && existsSync(file) ? new Response(readFileSync(file)) : new Response('', { status: 404 })
    }
    res.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/octet-stream' })
    res.end(Buffer.from(await answer.arrayBuffer()))
  } catch (error) { refused.push(String(error)); req.socket.destroy() }
})
await new Promise(done => server.listen(0, '127.0.0.1', done))
const standIn = 'http://127.0.0.1:' + server.address().port + '/'

const tool = join(guideRoot, 'tools', 'wrangler')
const dist = join(tool, 'node_modules', 'wrangler', 'wrangler-dist')
mkdirSync(dist, { recursive: true })
writeFileSync(join(dist, '..', 'package.json'), '{"version":"4.151.3"}')
writeFileSync(join(tool, 'runtime.cjs'), 'process.defaultApp = true\n')
writeFileSync(join(dist, 'cli.js'), `const fs = require('fs'), path = require('path'); const at = name => path.join(${JSON.stringify(cloud)}, name)
const args = process.argv.slice(2), project = args[args.indexOf('--project-name') + 1]
if (args[0] === 'whoami') console.log(JSON.stringify({ loggedIn: true, accounts: [{ id: 'a'.repeat(32), name: 'Stand-in account' }] }))
else if (args[2] === 'list') console.log(JSON.stringify(fs.existsSync(at('sites')) ? fs.readdirSync(at('sites')).map(name => ({ 'Project Name': name, 'Project Domains': name + '.pages.dev' })) : []))
else if (args[2] === 'create') { fs.mkdirSync(at('sites/' + args[3]), { recursive: true }); console.log('Successfully created') }
else if (args[1] === 'deploy') { const to = at('sites/' + project); fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(args[2], to, { recursive: true }); fs.writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({ type: 'pages-deploy', pages_project: project }) + '\\n') }
else process.exitCode = 1
`)

const command = appArg ? resolve(appArg) : createRequire(import.meta.url)('electron')
const args = [...(process.platform === 'linux' && process.getuid() === 0 || process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : []),
  ...(process.env.PLANARIA_PASSWORD_STORE ? ['--password-store=' + process.env.PLANARIA_PASSWORD_STORE] : []), '--lang=zh-CN', ...(appArg ? [] : ['.'])]
mkdirSync(join(home, 'app-data'), { recursive: true })
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: 'zh-CN' }))
const app = await launch({ command, args, home, userHome, shots, answer: 'approve', env: process.platform === 'linux' ? { SHELL: '/bin/bash' } : {} })
// Both of the app's network paths end at the stand-in; any other Cloudflare address fails instead of leaving.
await app.main.evaluate('(() => { const require = process.getBuiltinModule("module").createRequire(' + JSON.stringify(join(process.cwd(), 'x.js')) + ');' +
  'const { net, dialog } = require("electron"); globalThis.__opened = []; globalThis.__press = 1;' +
  'dialog.showMessageBox = async (...a) => { const o = a.at(-1); __asked.push([o.message, o.detail, "[" + o.buttons.join("] [") + "]"].join("\\n")); return { response: __press } };' +
  'for (const [owner, name] of [[globalThis, "fetch"], [net, "fetch"]]) { const real = owner[name].bind(owner); owner[name] = (input, init = {}) => { const url = new URL(input);' +
  'if (/(?:^|\\.)(?:cloudflare\\.com|pages\\.dev|paper-kite\\.app)$/.test(url.hostname)) return real(' + JSON.stringify(standIn) + ', { ...init, headers: { ...init.headers, "x-stand-in": url.href } });' +
  'return real(input, init) } } })()')
await app.main.evaluate(watchChrome('u => { __opened.push(u) }'))
const press = value => app.main.evaluate('globalThis.__press = ' + (value ? 1 : 0))

const results = []
let w
const say = line => { results.push(line); console.log(line) }
async function step(name, kind, work) {
  try {
    const note = await work()
    say('PASS  ' + kind.padEnd(9) + name + (note ? ' · ' + note : ''))
  } catch (error) {
    say('FAIL  ' + kind.padEnd(9) + name + ' · ' + String(error.message).split('\n')[0])
    console.log(String(error.message).slice(-1800))
    await w?.shot('failed').catch(() => {})
    process.exitCode = 1
    throw error
  }
}
const same = (is, should, what) => { if (JSON.stringify(is) !== JSON.stringify(should)) throw new Error(what + ': ' + JSON.stringify(is) + ' instead of ' + JSON.stringify(should)) }
const domainStop = async (code, seconds = 30) => {
  const note = 'document.querySelector("[data-domain-stop=' + code + ']")'
  await w.until(note, 'the note “' + code + '”', seconds)
  // A note that explains why nothing was bought is no use outside the visible part of the panel.
  await w.until('(() => { const r = ' + note + '.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + 20); return !!at && ' + note + '.contains(at) })()', 'the note “' + code + '” in view', 5)
}
const total = () => w.js('document.querySelector("[data-total]")?.dataset.total ?? ""')
const accept = async renew => { await w.click(undefined, 'input[name=renew][value=' + renew + ']'); await w.click(undefined, 'input[name=agreed]') }

try {
  await step('Create a product and put its website online', 'STAND-IN', async () => {
    w = await app.attach(); await w.see('新建产品')
    await w.js('window.planaria.desktop.show(' + JSON.stringify(owner.id) + ')'); w = await app.profileWindow()
    await w.click(undefined, '.tree .nav-products .section button.icon'); await w.click(undefined, '[data-action=new-product]'); await w.until('document.querySelector("dialog.new-product input[name=slug]")', 'the new product form')
    await w.click(undefined, 'dialog.new-product input[value=webapp]')
    await w.type('input[name=name]', 'Paper kite'); await w.type('input[name=slug]', 'paper-kite')
    if (await w.js('document.querySelector("select[name=agent]").value')) await w.choose('select[name=agent]', '')
    await w.until('!document.querySelector("dialog.new-product button[type=submit]").disabled', 'the create button')
    await w.click(undefined, 'dialog.new-product button[type=submit]'); await w.see('运行测试', 40)
    await w.click(undefined, '[data-part=version]'); await w.see('先彩排')
    await w.click(undefined, '[data-channel=cloudflare]'); await w.choose('select[name=analytics]', 'none')
    if (await w.js('!!document.querySelector(".own-domain")')) throw new Error('The domain panel shows before a site is live')
    await w.click(undefined, '[data-action=start]')
    await w.until('document.querySelector(".publish-card.good") || document.querySelector("[data-stop]")', 'the end of the launch', 90)
    same(await w.js('document.querySelector("[data-stop]")?.dataset.stop ?? ""'), '', 'The launch stopped')
    return 'wrangler answered from a local program'
  })
  await step('The launch is complete without a domain: the step is optional, can be skipped and taken up again', 'real', async () => {
    const plan = want => w.until('document.querySelector(".own-domain[data-domain-plan=' + want + ']")', 'the domain step: ' + want)
    const quiet = async () => { if (await w.js('!!document.querySelector("[data-domain=key], input[name=domain], input[name=domainKey]")')) throw new Error('The panel asks for something before the owner wants a domain') }
    await plan('open'); await quiet()
    same(await w.js('document.querySelector(".own-domain [data-optional]").innerText'), '可选', 'Label')
    await w.js('document.querySelector(".own-domain").scrollIntoView({ block: "center" })'); await w.shot('domain-optional')
    await w.click(undefined, '[data-action=domain-skip]'); await plan('skipped'); await quiet(); await w.shot('domain-skipped')
    // The choice is kept when the guide is closed and opened again.
    await w.click(undefined, 'dialog.publish header [data-window=close]'); await w.click(undefined, '[data-part=version]')
    await w.click(undefined, '[data-channel=cloudflare]'); await plan('skipped')
    same(await app.main.evaluate('__opened'), [], 'Pages opened'); same(fake.calls, [], 'Requests')
    await w.click(undefined, '[data-action=domain-want]'); await plan('wanted')
  })
  await step('The panel says what the owner has to set up, and opens Cloudflare’s own pages', 'real', async () => {
    await w.until('document.querySelector("[data-domain=key]")', 'the key card')
    await w.js('document.querySelector("[data-domain=key]").scrollIntoView({ block: "start" })'); await w.shot('domain-key')
    for (const id of ['payment', 'contact', 'token']) await w.click(undefined, '[data-domain=key] [data-link=' + id + ']')
    const pages = await app.main.evaluate('__opened')
    if (pages.length !== 3 || !pages.every(u => u.startsWith('https://dash.cloudflare.com/'))) throw new Error('Opened ' + pages)
    same(await systemBrowser(app), [], 'Pages in the system’s default browser')
  })
  await step('A key without the right rows is not kept; the right one goes to the system keychain', 'real', async () => {
    fake.denied.add('registrar')
    await w.type('input[name=domainKey]', standInKey); await w.click(undefined, '[data-action=domain-key]'); await domainStop('key')
    fake.denied.clear()
    await w.type('input[name=domainKey]', standInKey); await w.click(undefined, '[data-action=domain-key]')
    await w.until('document.querySelector("input[name=domain]")', 'the search')
    const files = readdirSync(join(home, 'app-data'), { recursive: true }).map(f => join(home, 'app-data', String(f)))
    const plain = files.filter(f => { try { return readFileSync(f).includes(standInKey) } catch { return false } })
    same(plain, [], 'The key is readable in')
  })
  await step('Search shows what is free, with first-year and renewal price', 'STAND-IN', async () => {
    await w.type('input[name=domain]', 'paper kite'); await w.click(undefined, '[data-action=domain-search]')
    await w.until('document.querySelector("[data-offer=\\"paper-kite.app\\"][data-state=free]")', 'a free name')
    await w.js('document.querySelector(".domain-offers").scrollIntoView({ block: "center" })'); await w.shot('domain-search')
    const row = await w.js('document.querySelector("[data-offer=\\"paper-kite.app\\"]").innerText')
    if (!row.includes('8.20 USD') || !row.includes('12.20 USD')) throw new Error(row)
  })
  await step('The full price needs a renewal choice and the agreement before it can be bought', 'real', async () => {
    await w.click(undefined, '[data-offer="paper-kite.app"] button'); await w.until('document.querySelector("[data-quote]")', 'the full price')
    same(await total(), '8.20 USD', 'Total'); same(await w.js('document.querySelector("[data-action=domain-buy]").disabled'), true, 'Buy is off')
    await accept('off'); same(await w.js('document.querySelector("[data-action=domain-buy]").disabled'), false, 'Buy is on')
    await w.js('document.querySelector("[data-quote]").scrollIntoView({ block: "center" })'); await w.shot('domain-price')
  })
  await step('Cancel in the system’s question buys nothing, and so does a script in the window', 'real', async () => {
    await press(false)
    await w.click(undefined, '[data-action=domain-buy]'); await domainStop('declined')
    // What an injected script could try: the same message, without the owner. It meets the same question.
    const tried = await w.js('(async () => { const [p] = await planaria.products.list(); const s = { product: p.id }; const v = await planaria.domains.view(s);' +
      'const a = await planaria.domains.buy(s, { quote: v.quote.id, renew: false, agreed: true }).then(r => r.stop?.code, e => String(e));' +
      'const b = await planaria.domains.buy(s, { quote: "made-up", renew: false, agreed: true }).then(() => "bought", e => "refused"); return [a, b] })()')
    same(tried, ['declined', 'refused'], 'The script got')
    same(fake.orders, [], 'Orders')
    await press(true)
  })
  await step('A price that moved after the confirmation stops the order', 'STAND-IN', async () => {
    fake.pricing = { ...fake.pricing, registration_cost: '9.20' }
    await accept('off').catch(() => {})
    if (await w.js('document.querySelector("[data-action=domain-buy]").disabled')) await w.click(undefined, 'input[name=agreed]')
    await w.click(undefined, '[data-action=domain-buy]'); await domainStop('changed'); await w.shot('domain-price-changed')
    same(fake.orders, [], 'Orders'); same(await total(), '9.20 USD', 'New total')
  })
  await step('The order leaves once; its lost answer is looked up, and the site opens at the new domain', 'STAND-IN', async () => {
    fake.mode = 'never-answered'
    await accept('off'); await w.click(undefined, '[data-action=domain-buy]')
    await w.until('document.querySelector("[data-domain=works]")', 'the working domain', 60)
    await w.js('document.querySelector("[data-domain=works]").scrollIntoView({ block: "start" })'); await w.shot('domain-works')
    same(fake.orders, [{ domain_name: 'paper-kite.app', years: 1, auto_renew: false }], 'Orders')
    same(refused.length, 1, 'Answers that were cut off')
    const question = (await app.asked()).findLast(text => text.includes('paper-kite.app'))
    for (const part of ['9.20 USD', '12.20 USD', '1 年', '不自动续费', '不能退款', 'Stand-in account', '[确认购买]']) if (!question.includes(part)) throw new Error('The system question lacks ' + part + ':\n' + question)
    const [file] = readdirSync(join(guideRoot, 'domains')).filter(f => f.endsWith('.json'))
    const record = JSON.parse(readFileSync(join(guideRoot, 'domains', file), 'utf8'))
    same([record.purchases.length, record.purchases[0].state, record.connection.state], [1, 'bought', 'works'], 'Record')
    writeFileSync(join(shots, 'system-question.txt'), question + '\n')
  })
  await step('The key is forgotten once the domain works', 'real', async () => {
    same(await w.js('(async () => { const [p] = await planaria.products.list(); return (await planaria.domains.view({ product: p.id })).key })()'), false, 'Key kept')
  })
} catch { /* already reported */ } finally {
  writeFileSync(join(shots, 'results.txt'), [process.platform + ' ' + process.arch + (appArg ? ' · packaged app' : ' · compiled project') + ' · Cloudflare simulated, nothing bought', ...results, ''].join('\n'))
  if (process.exitCode) console.log('--- app log ---\n' + app.log().slice(-2500))
  await app.close()
  server.close()
}

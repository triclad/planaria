// A newcomer's way through paid market research in the real app: set a cap, confirm, and see a call over the cap
// refused. Real: every window and click, the native question, the spending guard, its ledger and the key store.
// Stand-ins: the paid MCP server and its sign-in page (a local program with invented prices; nothing is bought, no
// account is used), the person who signs in, and the coding agent (a small program that calls the guard the way the agent would). Linux only. Run:
//   node scripts/walkthrough-research.mjs <folder for screenshots>
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'
import { openLinked, testChrome, watchChrome } from './linked-chrome.mjs'

const shots = resolve(process.argv[2] ?? 'walkthrough-research')
const home = mkdtempSync(join(tmpdir(), 'planaria-research-'))
const results = []
const say = line => { results.push(line); console.log(line) }

// ── The stand-in for the paid server: AIsa's four free tools and batch_use, prices invented ──
const prices = { 'store-search': [600_000, 'exact'], 'ad-library': [900_000, 'upper_bound'], 'listing-search': [150_000, 'estimate'] }
const ran = []
const at = 'https://tools.aisa.one'
const auth = { live: undefined, renew: undefined, codes: new Map(), revoked: 0 }
const issue = () => ({ access_token: auth.live = randomUUID(), refresh_token: auth.renew = randomUUID(), token_type: 'Bearer', expires_in: 3600 })
const server = createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk
  const url = new URL(req.url, at)
  const json = (body, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)) }
  if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return json({ resource: at + '/mcp', authorization_servers: [at + '/as'] })
  if (url.pathname.startsWith('/.well-known/oauth-authorization-server')) return json({ issuer: at + '/as', authorization_endpoint: at + '/as/authorize',
    token_endpoint: at + '/as/token', registration_endpoint: at + '/as/register', revocation_endpoint: at + '/as/revoke', code_challenge_methods_supported: ['S256'] })
  if (url.pathname === '/as/register') return json({ client_id: 'stand-in', redirect_uris: JSON.parse(raw).redirect_uris }, 201)
  if (url.pathname === '/as/authorize') {
    const back = new URL(url.searchParams.get('redirect_uri')), code = randomUUID()
    auth.codes.set(code, url.searchParams.get('code_challenge')); back.searchParams.set('code', code); back.searchParams.set('state', url.searchParams.get('state'))
    res.writeHead(302, { location: back.href }); return res.end()
  }
  if (url.pathname === '/as/token') {
    const form = new URLSearchParams(raw)
    const good = form.get('grant_type') === 'refresh_token' ? !!auth.renew && form.get('refresh_token') === auth.renew :
      auth.codes.get(form.get('code')) === createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')
    return good ? json(issue()) : json({ error: 'invalid_grant' }, 400)
  }
  if (url.pathname === '/as/revoke') { auth.revoked++; auth.live = auth.renew = undefined; res.writeHead(200); return res.end() }
  if (!auth.live || req.headers.authorization !== 'Bearer ' + auth.live)
    return json({}, 401, { 'www-authenticate': 'Bearer resource_metadata="' + at + '/.well-known/oauth-protected-resource/mcp"' })
  const m = JSON.parse(raw || '{}')
  if (m.id === undefined) { res.writeHead(202); return res.end() }
  const reply = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
  const calls = m.params?.arguments?.calls ?? []
  const result = m.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stand-in', version: '1' } } :
    m.method === 'tools/list' ? { tools: ['search', 'batch_quote', 'batch_use', 'open_social_view'].map(name => ({ name, inputSchema: { type: 'object' } })) } :
    m.params.name === 'batch_quote' ? reply({ results: calls.map(c => ({ call_id: c.call_id, successful: true, data: {
      currency: 'USD', estimate_kind: prices[c.tool][1], may_exceed_estimate: prices[c.tool][1] === 'estimate',
      estimated_cost_micros_usd: prices[c.tool][0], ...(prices[c.tool][1] === 'estimate' ? {} : { max_cost_micros_usd: prices[c.tool][0] }) } })) }) :
    m.params.name === 'batch_use' ? (ran.push(...calls.map(c => c.tool)), reply({ results: calls.map(c => ({ call_id: c.call_id, successful: true, data: { apps: [{ app: 'SAMPLE Leaf Log', installs: 100000 }] } })) })) :
    reply({ tools: Object.keys(prices) })
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }))
}).listen(0, '127.0.0.1')
await new Promise(done => server.on('listening', done))
const upstream = 'http://127.0.0.1:' + server.address().port

// ── The stand-in for the agent ──
const bin = join(home, 'stand-in-bin')
mkdirSync(bin, { recursive: true })
writeFileSync(join(bin, 'agent.mjs'), `import { writeFileSync } from 'node:fs'
const args = process.argv.slice(2), config = JSON.parse(args[args.indexOf('--mcp-config') + 1]), [name, entry] = Object.entries(config.mcpServers)[0]
console.log('[stand-in agent] MCP server given to the agent: ' + name + ' → ' + entry.url.replace(/[0-9a-f]{48}/, '<token>'))
let id = 1
const rpc = async (method, params) => (await (await fetch(entry.url, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: id++, method, params }) })).json()).result
await rpc('initialize', {})
console.log('Tools offered: ' + (await rpc('tools/list')).tools.map(t => t.name).join(', '))
for (const tool of ['store-search', 'ad-library', 'listing-search']) {
  const r = await rpc('tools/call', { name: 'batch_use', arguments: { calls: [{ call_id: tool, tool, arguments: {} }] } })
  console.log((r.isError ? 'REFUSED ' : 'RAN     ') + tool + (r.isError ? ': ' + r.content[0].text : ''))
}
writeFileSync('market.json', JSON.stringify({ version: 1, spentUsd: 0.6, calls: [{ tool: 'store-search', quoteUsd: 0.6, kind: 'capped' }],
  rows: [{ app: 'SAMPLE Leaf Log', store: 'android', installs: 100000, source: 0 }, { app: 'SAMPLE Drip', store: 'android', installs: 5000000, source: 0 }], unknowns: ['没有工具返回收入数据'] }))
console.log('market.json written')
`)
writeFileSync(join(bin, 'claude'), '#!/bin/sh\n[ "$1" = --version ] && { echo "2.1.0 (stand-in)"; exit; }\nexec "' + process.execPath + '" "' + join(bin, 'agent.mjs') + '" "$@"\n')
chmodSync(join(bin, 'claude'), 0o755)

mkdirSync(join(home, 'app-data'), { recursive: true })
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: 'zh-CN' }))
testChrome(home, { Default: '我的工作' })
if (existsSync(join(homedir(), '.pki'))) cpSync(join(homedir(), '.pki'), join(home, '.pki'), { recursive: true })
const app = await launch({ command: createRequire(import.meta.url)('electron'), args: [...(process.getuid() === 0 || process.env.CI ? ['--no-sandbox'] : []),
  ...(process.env.PLANARIA_PASSWORD_STORE ? ['--password-store=' + process.env.PLANARIA_PASSWORD_STORE] : []), '--lang=zh-CN', '.'],
  home, shots, env: { SHELL: '/bin/bash', PATH: bin + ':' + process.env.PATH } })
// aisa.one is answered by the stand-in, so no request leaves this computer. The native question is shown for real,
// photographed, and then answered. Without a system keychain the sign-in is stored unprotected, for this fake one only.
await app.attach()  // the key store answers only once the app is ready
const keychain = await app.main.evaluate('(() => { const { dialog, desktopCapturer, safeStorage } = process.getBuiltinModule("module").createRequire(' + JSON.stringify(join(process.cwd(), 'x.js')) + ')("electron");' +
  'const real = globalThis.fetch; const local = u => { const url = new URL(u); return url.hostname.endsWith("aisa.one") ? ' + JSON.stringify(upstream) + ' + url.pathname + url.search : u }; globalThis.fetch = (u, o) => real(local(u), o);' +
  // The person at the sign-in page: allows after a moment, or never answers.
  'globalThis.__pages = []; globalThis.__page = u => { __pages.push(u); if (globalThis.__person !== "away") setTimeout(() => real(local(u)).catch(() => {}), 2500) };' +
  'const show = dialog.showMessageBox.bind(dialog); globalThis.__asked = []; globalThis.__pictures = []; dialog.showMessageBox = async (win, o) => { __asked.push(o.message + "\\n" + o.detail); const stop = new AbortController();' +
  'const shown = show(win, { ...o, signal: stop.signal }); await new Promise(r => setTimeout(r, 1200)); const [screen] = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1360, height: 900 } }).catch(() => []);' +
  'if (screen) __pictures.push(screen.thumbnail.toPNG().toString("base64")); stop.abort(); await shown; return { response: globalThis.__answer ?? 1 } };' +
  'const has = safeStorage.isEncryptionAvailable(); if (!has) safeStorage.setUsePlainTextEncryption?.(true); return has })()')
await app.main.evaluate(watchChrome('__page'))
let w
async function step(name, kind, work) {
  try { const note = await work(); say('PASS  ' + kind.padEnd(9) + name + (note ? ' · ' + note : '')) }
  catch (error) { say('FAIL  ' + kind.padEnd(9) + name + ' · ' + String(error.message).split('\n')[0]); console.log(String(error.message).slice(-1500)); process.exitCode = 1; await w?.shot('failed').catch(() => {}); throw error }
}
const picture = async name => {
  const all = await app.main.evaluate('__pictures')
  if (!all.length) throw new Error('No picture of the question')
  writeFileSync(join(shots, name + '.png'), Buffer.from(all.at(-1), 'base64'))
}
try {
  await step('Open a profile that is linked to Chrome', 'real', async () => {
    const local = await app.attach(); await local.see('产品旅程')
    await openLinked(local)
    w = await app.profileWindow(); await w.see('档案设置')
  })
  await step('Add the server from the research panel', 'real', async () => {
    await w.click('方向选型'); await w.type('.direction-form input', '给室内植物爱好者的小工具'); await w.click('保存方向')
    await w.type('input[aria-label="候选标题"]', '浇水小本子'); await w.click('加候选'); await w.see('还没有市场数据')
    await w.shot('no-server'); await w.click('添加 AIsa'); await w.see('已把 AIsa 加到这个档案')
  })
  await step('Set the cap; the panel says a sign-in is needed', 'real', async () => {
    await w.see('还没登录 aisa'); await w.type('.direction-study input[type=number]', '1')
    await w.js('document.querySelector(".direction-study").scrollIntoView({ block: "center" })'); await w.shot('signed-out')
  })
  const profiles = join(home, 'app-data', 'profiles')
  await step('Say so when Claude Code was never set up in this profile', 'real', async () => {
    await w.click('用 MCP 调研…'); await w.see('还没完成首次设置', 10); await w.shot('agent-not-ready')
    if (ran.length) throw new Error('A call ran')
    for (const id of readdirSync(profiles)) writeFileSync(join(profiles, id, 'home', '.claude', '.claude.json'), '{"hasCompletedOnboarding":true}')
  })
  await step('Research without a sign-in does not start', 'real', async () => {
    await w.click('用 MCP 调研…'); await w.see('请先登录这个 MCP 服务器', 15); await w.shot('sign-in-first')
    if (ran.length || await w.js('!!document.querySelector(".xterm-rows")')) throw new Error('Research started')
    if ((await app.asked()).length) throw new Error('The spending question came before the sign-in')
    return 'no spending question was shown'
  })
  const row = () => w.js('document.querySelector(".direction-signin").innerText.replace(/\\s+/g, " ")')
  const pages = () => app.main.evaluate('__pages.length')
  await step('A waiting sign-in can be opened again, cancelled, or left by closing the panel', 'STAND-IN', async () => {
    await app.main.evaluate('globalThis.__person = "away"; 0')
    await w.click('登录…'); await w.see('重新打开登录页', 10); await w.see('取消登录')
    await w.until('document.querySelector("dialog.directions header [data-window=close]").disabled === false', 'a close button that works while waiting', 5)
    await w.js('document.querySelector(".direction-study").scrollIntoView({ block: "center" })'); await w.shot('waiting')
    if (await w.js('[...document.querySelectorAll("button")].find(b => b.innerText.includes("用 MCP 调研"))?.disabled') !== true) throw new Error('Research can be started while the sign-in waits')
    const before = await pages(); await w.click('重新打开登录页'); await new Promise(done => setTimeout(done, 800))
    if (await pages() !== before + 1) throw new Error('The sign-in page was not opened again')
    await w.click('取消登录'); await w.see('登录已取消', 10); await w.shot('cancelled')
    if (!(await row()).includes('登录…') || /重新打开/.test(await row())) throw new Error('After cancelling the row says: ' + await row())
    await w.click('登录…'); await w.see('取消登录', 10); await w.until('true', '', 1); await new Promise(done => setTimeout(done, 800))
    const back = new URL(await app.main.evaluate('__pages.at(-1)')).searchParams.get('redirect_uri')
    await w.click(undefined, 'dialog.directions header [data-window=close]'); await new Promise(done => setTimeout(done, 800))
    if (await fetch(back).then(() => true, () => false)) throw new Error('Still waiting for the browser after the panel was closed')
    await w.click('方向选型'); await w.click('给室内植物爱好者的小工具', 'dialog nav button'); await w.see('还没登录 aisa', 10)
    // A cap that no research has used yet is not kept when the panel closes, so set it again.
    const cap = await w.js('document.querySelector(".direction-study input[type=number]").value'); await w.type('.direction-study input[type=number]', '1')
    return 'page opened again; cancelled; closing the panel also stopped the wait; the cap of 1 dollar set before closing now reads ' + cap
  })
  await step('Sign in through the browser', 'STAND-IN', async () => {
    // The first page is closed by mistake; the person signs in on the page opened again.
    await w.click('登录…'); await w.see('重新打开登录页', 10); await new Promise(done => setTimeout(done, 1200)); await w.js('document.querySelector("dialog.directions article").scrollTo(0, 0)'); await w.shot('signing-in')
    await app.main.evaluate('globalThis.__person = "here"; 0'); await w.click('重新打开登录页')
    await w.see('已登录 aisa', 15); await w.js('document.querySelector(".direction-study").scrollIntoView({ block: "center" })'); await w.shot('signed-in')
    const files = readdirSync(join(home, 'app-data'), { recursive: true }).map(String).filter(f => /oauth.*\.bin$/.test(f))
    if (files.some(f => readFileSync(join(home, 'app-data', f)).includes(auth.live))) throw new Error('The token is stored readable')
    return (keychain ? 'kept in this computer’s keychain' : 'no keychain here: plain storage was switched on for the fake sign-in') + '; finished on the page opened again'
  })
  await step('The question before anything runs, answered with Cancel', 'real', async () => {
    await app.main.evaluate('globalThis.__answer = 0'); await w.click('用 MCP 调研…')
    await new Promise(done => setTimeout(done, 2500)); await picture('question')
    if (!(await app.asked()).at(-1).includes('$1.00')) throw new Error('The question does not name the cap of 1 dollar')
    if (await w.js('document.body.innerText.includes("调研已在终端里开始")')) throw new Error('Research started after Cancel')
    if (ran.length) throw new Error('A call ran after Cancel')
    return (await app.asked()).at(-1).split('\n')[3]
  })
  await step('A call that would pass the cap does not run', 'STAND-IN', async () => {
    // The profile's own bin folder comes first on its PATH, so the stand-in goes there.
    for (const id of readdirSync(profiles)) cpSync(join(bin, 'claude'), join(profiles, id, 'bin', 'claude'))
    await app.main.evaluate('globalThis.__answer = 1'); await w.click('用 MCP 调研…'); await w.see('调研已在终端里开始', 15)
    await w.shot('started'); await w.click(undefined, 'dialog.directions header [data-window=close]')
    await w.until('/market.json written/.test(document.querySelector(".xterm-rows")?.innerText)', 'the end of the research', 20); await w.shot('terminal-refused')
    if (ran.join() !== 'store-search') throw new Error('These calls reached the server: ' + ran.join())
    return 'only store-search ($0.60) reached the server; $0.90 over the $1 cap and the estimate-only call did not'
  })
  await step('Load the result', 'real', async () => {
    await w.click('方向选型'); await w.click('给室内植物爱好者的小工具', 'dialog nav button'); await w.click('载入调研结果'); await w.see('已载入 2 行', 10)
    if (await w.js('document.querySelector(".direction-study input[type=number]").value') !== '1') throw new Error('The cap of 1 dollar was not kept')
    await w.see('拒绝了 2 次收费调用')
    await w.shot('loaded'); await w.click('生成选型报告'); await w.see('停止条件'); await w.shot('report')
    const ledgers = readdirSync(join(home, 'app-data'), { recursive: true }).map(String).filter(f => /ledgers.*\.json$/.test(f))
    const ledger = JSON.parse(readFileSync(join(home, 'app-data', ledgers[0]), 'utf8'))
    const refused = ledger.entries.filter(e => e.state === 'refused').length
    return refused + ' refusals in the ledger; mentioned in the panel: ' + (await w.js('/拒绝了 2 次收费调用/.test(document.querySelector("dialog.directions").innerText)') ? 'yes' : 'no')
  })
  await step('An expired sign-in stops the next research and asks again', 'STAND-IN', async () => {
    auth.live = auth.renew = undefined; const before = ran.length, asked = (await app.asked()).length
    await w.click('用 MCP 调研…'); await w.until('document.querySelector("dialog.directions .error")', 'a message', 15)
    await w.until('document.querySelector(".direction-signin").innerText.includes("登录已过期")', 'the server’s row to say expired without reopening the panel', 5); await w.shot('expired-message')
    const message = await w.js('document.querySelector("dialog.directions .error").innerText'), now = await row()
    if (ran.length !== before) throw new Error('A call ran')
    if ((await app.asked()).length !== asked) throw new Error('The spending question came before the sign-in')
    if (!now.includes('登录…')) throw new Error('No sign-in button: ' + now)
    await w.js('document.querySelector(".direction-study").scrollIntoView({ block: "center" })'); await w.shot('expired')
    await w.click('登录…'); await w.see('已登录 aisa', 15); await w.click('退出登录'); await w.see('还没登录 aisa', 10); await w.shot('signed-out-again')
    return 'message: “' + message + '”; next to the server at once: “' + now + '”; no spending question; signing in again works; signed out at the server: ' + (auth.revoked ? 'yes' : 'no')
  })
} catch { /* each step needs the one before it, so the first failure ends the walk */ } finally {
  writeFileSync(join(shots, 'results.txt'), results.join('\n') + '\n')
  if (process.exitCode) console.log('--- app log ---\n' + app.log().slice(-1200))
  await app.close(); server.close()
}

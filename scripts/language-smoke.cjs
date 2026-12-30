// Offline Electron check. Run against the compiled project or pass an app.asar path.
// The two profiles, sample project and screenshots stay inside a new temporary folder.
const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'planaria-language-ui-'))
const appRoot = path.resolve(process.argv[2] || '.')
process.env.HOME = root
process.env.SHELL = '/bin/zsh'
delete process.env.ELECTRON_RENDERER_URL
app.setPath('userData', root)
fs.writeFileSync(path.join(root, 'language.json'), JSON.stringify({ setting: 'zh-TW' }))
app.setAppPath(appRoot)
console.log('Local test folder', root)

const profiles = ['Workshop', 'Studio'].map((name, index) => ({
  id: randomUUID(), name, directory: 'Profile ' + (9001 + index), email: name.toLowerCase() + '@example.invalid'
}))
fs.writeFileSync(path.join(root, 'profiles.json'), JSON.stringify(profiles))

const dir = path.join(root, 'profiles', profiles[1].id)
const repoPath = path.join(dir, 'sample')
fs.mkdirSync(repoPath, { recursive: true })
fs.writeFileSync(path.join(dir, 'planaria.json'), JSON.stringify({
  version: 1, workspaces: [], lanes: [],
  products: [{ id: 'sample-board', name: 'Paper Lantern', repoPath, addedAt: '2026-01-01' }]
}))

// A fake gh in this profile only. No GitHub login, browser or live API.
fs.mkdirSync(path.join(dir, 'bin'), { recursive: true })
const viewer = { login: 'example-viewer', id: 'fictional-user', repositories: {
  nodes: [{ nameWithOwner: 'example-team/sample-board' }], pageInfo: { hasNextPage: false, endCursor: null }
} }
fs.writeFileSync(path.join(dir, 'bin', 'gh'), '#!/bin/sh\ncat >/dev/null\necho \'' +
  JSON.stringify({ data: { viewer } }) + '\'\n', { mode: 0o700 })
const exported = path.join(root, 'example-report.md')
let approvals = 0
// The app's own panel can only be pressed by a person. A window that counts as hidden asks with the system dialog, which this script answers.
require('electron').BrowserWindow.prototype.isVisible = () => false
dialog.showMessageBox = async (_win, opts) => {
  if (opts.message === '验证账号并列出资源？') {
    assert.match(opts.detail, /example-viewer/)
    return { response: 1 }
  }
  assert.deepEqual(opts.buttons, ['取消', '僅核准這次'])
  assert.match(opts.message, /調研公開資料/)
  assert.match(opts.detail, /可能產生費用/)
  approvals++
  return { response: 0 }
}
dialog.showSaveDialog = async (_win, opts) => {
  assert.equal(opts.title, '匯出調研報告')
  return { canceled: false, filePath: exported }
}
global.fetch = async () => { throw Error('Unexpected network request') }
const pty = require('node:module').createRequire(path.join(appRoot, 'out/main/index.js'))('node-pty')
let starts = 0
pty.spawn = () => {
  starts++
  return { onData() {}, write() {}, resize() {}, onExit() {}, kill() {} }
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const js = (win, expr) => win.webContents.executeJavaScript(expr)
async function wait(win, expr) {
  for (let i = 0; i < 140; i++) {
    if (await js(win, expr)) return
    await pause(70)
  }
  throw new Error('Missing ' + expr + '\n' + (await js(win, 'document.body.innerText')).slice(-800))
}
async function click(win, selector, label) {
  const target = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(el => !el.disabled' +
    (label ? ' && el.textContent.trim() === ' + JSON.stringify(label) : '') + ')'
  await wait(win, '!!' + target)
  await js(win, target + '.click()')
  await pause(80)
}
const ideaButton = (win, label) => click(win, 'dialog.ideas[open] article button', label)

async function change(win, selector, value) {
  const target = 'document.querySelector(' + JSON.stringify(selector) + ')'
  await wait(win, '!!' + target)
  await js(win, '{const el=' + target + ';Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,' +
    JSON.stringify(value) + ');el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}))};void 0')
  await pause(80)
}
async function shot(win, file) {
  win.focus()
  await pause(300)
  const image = await win.webContents.capturePage()
  assert(!image.isEmpty())
  fs.writeFileSync(path.join(root, file + '.png'), image.resize({ width: 1280 }).toPNG())
}
async function openProfile(main, profile) {
  const loaded = new Promise(resolve => app.once('browser-window-created', (_event, win) => {
    win.webContents.setBackgroundThrottling(false)
    win.webContents.once('did-finish-load', () => resolve(win))
  }))
  await click(main, 'button.item[title="' + profile.directory + '"] + [data-action="separate-profile"]')
  const win = await loaded
  assert.equal((await js(win, 'window.planaria.desktop.current()')).id, profile.id)
  assert.deepEqual(await js(win, 'window.planaria.ideas.list()'), [])
  return win
}

async function check(main) {
  const lang = (win, code) => wait(win, 'document.documentElement.lang === ' + JSON.stringify(code))
  const shows = (win, label) => wait(win, 'document.body.innerText.includes(' + JSON.stringify(label) + ')')
  await lang(main, 'zh-TW')
  await wait(main, '!!document.querySelector(".profiles [data-kind=named][aria-pressed=true]")')
  await click(main, '.profiles [data-kind=chrome]')
  await shows(main, '載入 Chrome 設定檔')
  await change(main, '#language', 'zh-CN')
  const a = await openProfile(main, profiles[0])
  const b = await openProfile(main, profiles[1])
  const all = async code => {
    for (const win of [a,b,main]) {
      await lang(win, code)
      assert.equal(await js(win, 'document.querySelector("#language").value'), code)
    }
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'language.json'), 'utf8')).setting, code)
  }
  await all('zh-CN')
  await shows(a, '账号工作台')
  await shows(b, '账号工作台')
  await wait(b, 'document.querySelectorAll(".desk-service").length === 14')
  await shows(a, '寻找产品创意')
  await shot(a, '01-zh-CN')
  await click(a, '[data-action=ideas]')
  await wait(a, 'document.querySelectorAll(".discover-hypothesis").length >= 3')
  await shot(a, '02-ideas')
  await click(a, '.discover-hypothesis')
  const title = 'New product · 工作筆記 {user}'
  await change(a, 'input[name=title]', title)
  const readDraft = () => js(a, "Array.from(document.querySelectorAll('form textarea,form input,form select'),el=>el.value)")
  const draft = await readDraft()
  assert(draft.includes(title))
  await change(b, '#language', 'zh-TW')
  await all('zh-TW')
  assert.deepEqual(await readDraft(), draft)
  await ideaButton(a, '儲存創意')
  await wait(a, '!!document.querySelector(".idea-report")')
  await ideaButton(a, '匯出 Markdown')
  await shows(a, '已儲存 Markdown 報告')
  const report = fs.readFileSync(exported,'utf8')
  assert(report.includes(title) && report.includes('## 目標使用者'))
  await ideaButton(a, '用 AI 研究…')
  await shows(a, '已取消研究。')
  assert.equal(approvals, 1)
  assert.equal(starts, 0)
  await shot(a, '03-zh-TW')
  await ideaButton(a, '從創意新增產品')
  await wait(a, '!!document.querySelector("#product-brief")')
  const brief = await js(a, 'document.querySelector("#product-brief").value')
  assert(brief.includes('適用對象為'))
  await change(b, '#language', 'en')
  await all('en')
  await shows(a, 'Choose a starter')
  assert.equal(await js(a, 'document.querySelector("#product-brief").value'), brief)
  await click(a, '[aria-label="Close new product"]')
  await wait(a, '!document.querySelector("dialog.new-product")')
  await click(a, '[aria-label="Close ideas"]')
  await click(a, '[data-action=new-product]')
  await click(a, '.new-product button', 'Use example')
  await change(b, '#language', 'zh-CN')
  await click(a, 'input[name=template][value=api]')
  const prompt = 'document.querySelector("#product-brief").value'
  assert((await js(a, prompt)).includes('开发阅读清单 API'))
  await change(a, '#product-brief', 'My brief · 草稿')
  await change(b, '#language', 'en')
  await click(a, 'input[name=template][value=landing]')
  assert.equal(await js(a, prompt), 'My brief · 草稿')
  await click(a, '[aria-label="Close new product"]')
  await click(a, 'dialog.new-product [data-action=discard]')
  await wait(a, '!document.querySelector("dialog.new-product")')
  await click(a, '.profile-toolbar button', 'Terminal')
  await wait(a, '!!document.querySelector(".xterm")')
  await js(a, 'window.terminalElement = document.querySelector(".xterm"); void 0')
  const sessions = await js(a, 'window.planaria.sessions.list()')
  await shot(b, '04-en')
  await change(b, '#language', 'zh-CN')
  await all('zh-CN')
  await shows(a, '停止会话')
  assert(await js(a, 'window.terminalElement === document.querySelector(".xterm")'))
  assert.equal(starts, 1)
  assert.deepEqual(await js(a, 'window.planaria.sessions.list()'), sessions)
  assert.deepEqual(await js(b, 'window.planaria.ideas.list()'), [])
  await click(b, '.sidebar [data-action=accounts]')
  await change(b, 'dialog.accounts input[name=account]', 'example-viewer')
  await click(b, 'dialog.accounts [data-action=save]')
  await click(b, 'dialog.accounts [data-action=discover]')
  await wait(b, '!!document.querySelector(".accounts-inventory li")')
  await shot(b, '07-accounts')
  await click(b, 'dialog.accounts [data-action=close]')
  assert.deepEqual((await js(a, 'window.planaria.accounts.view()')).connections, [])
  await wait(b, 'document.querySelector(".desk-service[data-service=github]").innerText.includes("example-viewer")')
  await click(b, 'button.item', 'Paper Lantern')
  await click(b, '[data-part=resources]')
  await shows(b, '云服务与基础设施')
  await shot(b, '05-resources')
  await click(b, '[data-resource=github]')
  await change(b, 'select[name=discoveredTarget]', 'example-team/sample-board')
  await click(b, '.resource-account [data-action=bind]')
  await wait(b, 'document.querySelector(".resource-account").innerText.includes("example-team/sample-board")')
  const product = await js(b, 'window.planaria.resources.view("sample-board")')
  assert.equal(product.bindings[0].identity.account, 'example-viewer')
  assert.equal(product.bindings[0].target, 'example-team/sample-board')
  await shot(b, '08-binding')
  await click(b, '.release nav button', 'GA4 报告')
  await shows(b, '选择 GA4 媒体资源')
  await click(b, '.release nav button', '云服务配置')
  await wait(b, '!!document.querySelector(".release article h1")')
  await shot(b, '06-cloud')
  await click(b, '[aria-label="关闭发布窗口"]')
  await click(b, 'button.subitem', '档案设置')
  await shows(b, 'MCP 服务器')
  await click(b, '[aria-label="关闭设置"]')
  await click(b, 'button[title="浏览器设置"]')
  await shows(b, '打开绑定的 Chrome')
  await change(main, '#language', 'system')
  await wait(b, 'document.querySelector("#language").value==="system"')
  const state = await js(b, 'window.planaria.language.current()')
  await lang(b, state.language)
  assert.equal(state.setting, 'system')
  console.log('PASS · saved setting, three windows, live draft, Markdown, approval, starter, profile isolation, persistent terminal, resources, reports, setup, browser, system preference')
  for (const win of BrowserWindow.getAllWindows()) win.hide()
  await pause(300)
  app.exit(0)
}

app.once('browser-window-created', (_event, win) => {
  // Deterministic agent availability without running any installed command-line tools.
  ipcMain.removeHandler('agents:detect')
  ipcMain.handle('agents:detect', () => ({ codex: true, claude: true, gemini: false, opencode: false }))
  win.webContents.once('did-finish-load', () => {
    check(win).catch(error => { console.error(error); app.exit(1) })
  })
})
setTimeout(() => { console.error('Smoke test timed out'); app.exit(1) }, 50000)
require(path.join(appRoot, 'out/main/index.js'))

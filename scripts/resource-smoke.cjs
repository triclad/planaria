// Local Electron smoke test. Synthetic profiles, gcloud, Google responses and one-shot approval.
// Use the compiled project, or pass a path to a packaged app.asar as the first argument.
const { app, BrowserWindow, dialog } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'planaria-resources-ui-'))
const appRoot = path.resolve(process.argv[2] || '.')
process.env.HOME = root
process.env.SHELL = '/bin/zsh'
delete process.env.ELECTRON_RENDERER_URL
app.setPath('userData', root)
fs.writeFileSync(path.join(root, 'language.json'), JSON.stringify({ setting: 'en' }))
app.setAppPath(appRoot)
console.log('Local test folder', root)

const profiles = ['Workshop', 'Studio'].map((name, i) => ({
  id: randomUUID(), name, email: name.toLowerCase() + '@example.invalid', directory: i ? 'Profile 2' : 'Default'
}))
fs.writeFileSync(path.join(root, 'profiles.json'), JSON.stringify(profiles))
for (const profile of profiles) {
  const dir = path.join(root, 'profiles', profile.id)
  const repoPath = path.join(dir, 'sample')
  fs.mkdirSync(repoPath, { recursive: true })
  fs.mkdirSync(path.join(dir, 'bin'))
  fs.writeFileSync(path.join(dir, 'bin/gcloud'), '#!/bin/sh\ncase "$2" in\nlist) echo ' + profile.email +
    ';;\nprint-access-token) echo synthetic-' + profile.name + ';;\n*) exit 1;;\nesac\n', { mode: 0o700 })
  fs.writeFileSync(path.join(dir, 'planaria.json'), JSON.stringify({
    version: 1, workspaces: [], lanes: [],
    products: [{ id: 'paper-board', name: '纸鸢清单 · Demo', repoPath, addedAt: '2026-01-01' }]
  }))
}

let mismatch = false
let queries = 0
let approvals = 0
dialog.showMessageBox = async (_win, options) => {
  assert.match(options.message, /^Read GA4 · (Workshop|Studio)$/)
  assert(options.detail.includes('Property 12345'))
  approvals++
  return { response: 1 }
}
global.fetch = async (url, init) => {
  assert.equal(init.redirect, 'error')
  if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
    assert.equal(init.headers.Authorization, 'Bearer synthetic-Workshop')
    return Response.json({ email_verified: true, email: profiles[mismatch ? 1 : 0].email })
  }
  if (url === 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/reader@fictional-ops.iam.gserviceaccount.com:generateAccessToken') {
    assert.equal(init.headers.Authorization, 'Bearer synthetic-Workshop')
    assert.deepEqual(JSON.parse(init.body), { scope: ['https://www.googleapis.com/auth/analytics.readonly'], lifetime: '600s' })
    return Response.json({ accessToken: 'synthetic-reader' })
  }
  assert.equal(url, 'https://analyticsdata.googleapis.com/v1beta/properties/12345:runReport')
  assert.equal(init.headers.Authorization, 'Bearer synthetic-reader')
  const request = JSON.parse(init.body)
  assert.equal(request.dateRanges[0].startDate, '7daysAgo')
  assert.equal(request.dimensions[0].name, 'eventName')
  queries++
  const rows = [['page_view', 214, 86, 0], ['task_created', 103, 49, 30], ['task_completed', 87, 40, 20]]
  return Response.json({
    rowCount: rows.length, metadata: { timeZone: 'Asia/Singapore' },
    dimensionHeaders: request.dimensions, metricHeaders: request.metrics.map(m => ({ ...m, type: 'TYPE_INTEGER' })),
    rows: rows.map(([value, ...values]) => ({ dimensionValues: [{ value }], metricValues: values.map(n => ({ value: String(n) })) }))
  })
}

const pause = ms => new Promise(r => setTimeout(r, ms))
const js = (win, expr) => win.webContents.executeJavaScript(expr)
const wait = async (win, expr) => {
  for (let i = 0; i < 120; i++) {
    if (await js(win, expr)) return
    await pause(70)
  }
  throw Error('Missing ' + expr + '\n' + (await js(win, 'document.body.innerText')).slice(-800))
}
async function click(win, selector, label) {
  const expr = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(b=>!b.disabled' +
    (label ? '&& b.textContent.trim()===' + JSON.stringify(label) : '') + ')'
  await wait(win, '!!' + expr)
  await js(win, expr + '.click()')
  await pause(120)
}
const button = (win, label) => click(win, 'dialog[open] button', label)
async function change(win, label, value) {
  const selector = '[aria-label="' + label + '"]'
  const el = 'document.querySelector(' + JSON.stringify(selector) + ')'
  await wait(win, '!!' + el)
  await js(win, '{const el=' + el + '; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,' +
    JSON.stringify(value) + ');el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}))};void 0')
  await pause(100)
}
async function shot(win, file) {
  win.focus()
  await pause(300)
  const pic = await win.webContents.capturePage()
  fs.writeFileSync(path.join(root, file + '.png'), pic.resize({ width: 1280 }).toPNG())
}
async function check(main) {
  const [a,b] = await Promise.all(profiles.map(async p => {
    await click(main, 'button.item[title="' + p.directory + '"] + [data-action="separate-profile"]')
    await pause(480)
    const w = BrowserWindow.getAllWindows().find(win => win.getTitle().includes(p.name))
    assert(w)
    w.webContents.setBackgroundThrottling(false)
    return w
  }))
  for (const win of [a, b]) {
    await wait(win, 'document.querySelectorAll(".desk-service").length === 14')
    await click(win, 'button.item', '纸鸢清单 · Demo')
  }
  await click(a, 'button.subitem', 'Resources')
  await wait(a, 'document.querySelectorAll("[data-resource]").length === 14')
  await click(a, '[data-resource="aws"]')
  await change(a, 'Resource target', '000000000000')
  await button(a, 'Save binding')
  await wait(a, 'document.querySelector(".resources [role=status]")?.innerText.includes("saved")')
  await button(a, 'All resources')
  await shot(a, 'resources')
  await change(a, 'Search resources', 'ga4')
  await click(a, '[data-resource="ga4"]')
  await change(a, 'Resource target', 'G-EXAMPLE')
  await button(a, 'Save binding')
  await wait(a, '!!document.querySelector(".resources [role=alert]")')
  await change(a, 'Resource target', '12345')
  await change(a, 'Service account', 'reader@fictional-ops.iam.gserviceaccount.com')
  await button(a, 'Save binding')
  await wait(a, 'document.querySelector(".resources [role=status]")?.innerText.includes("saved")')
  await shot(a, 'ga4-binding')
  await click(a, '.resources button', 'GA4 reports')
  await change(a, 'Report template', 'events')
  await change(a, 'Date range', '7')
  await button(a, 'Save report')
  await wait(a, 'document.querySelector(".ga4-reports [role=status]")?.innerText.includes("saved")')
  await click(a, 'button[aria-label="Close release"]')
  await click(a, '.subitem', 'GA4 reports')
  await wait(a, 'document.querySelector("[aria-label=\\"Report template\\"]")?.value==="events"')
  await click(b, '.subitem', 'GA4 reports')
  await wait(b, 'document.querySelector(".ga4-reports")?.innerText.includes("Choose a GA4 property")')
  assert.equal(await js(b, 'document.querySelector("[aria-label=\\"Date range\\"]").value'), '28')
  assert.equal(await js(b, '(async()=> (await window.planaria.resources.view("paper-board")).bindings.length)()'), 0)
  await button(a, 'Run report')
  await wait(a, 'document.querySelectorAll(".ga4-results tbody tr").length===3')
  assert(await js(a, '(async()=> !!(await window.planaria.resources.view("paper-board")).lastGa4Read)()'))
  await js(a, 'document.querySelector(".ga4-results").scrollIntoView({block:"end"})')
  await shot(a, 'ga4-events')
  mismatch = true
  await button(a, 'Run report')
  await wait(a, 'document.querySelector(".ga4-reports [role=alert]")?.innerText.includes("verify")')
  assert.equal(await js(a, 'document.querySelectorAll(".ga4-results").length'), 0)
  assert.equal(queries, 1)
  assert.equal(approvals, 2)
  assert.equal(await js(a, '(async()=> (await window.planaria.resources.view("paper-board")).lastGa4Read)()'), undefined)
  await shot(a, 'ga4-mismatch')
  for (const win of BrowserWindow.getAllWindows()) win.hide()
  await pause(400)
  console.log('PASS · 14 services, two profiles, saved settings, simulated report and blocked identity mismatch')
  app.exit(0)
}
app.once('browser-window-created', (_event, win) => win.webContents.once('did-finish-load', () => {
  check(win).catch(error => { console.error(error); app.exit(1) })
}))
setTimeout(() => { console.error('Smoke test timed out'); app.exit(1) }, 50000)
require(path.join(appRoot, 'out/main/index.js'))

// Local Electron smoke test. Synthetic profiles, gcloud, Google and PostHog responses and one-shot approval.
// Use the compiled project, or pass a path to a packaged app.asar as the first argument.
const { app, BrowserWindow, dialog, net, safeStorage, webContents } = require('electron')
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

// No linked Chrome: entering a linked profile opens the real browser.
const profiles = ['Workshop', 'Studio'].map(name => ({ id: randomUUID(), name, email: name.toLowerCase() + '@example.invalid' }))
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
const asked = []
// The key of this test is made up, so it must not touch the login keychain.
safeStorage.isEncryptionAvailable = () => true
safeStorage.encryptString = text => Buffer.from(text)
safeStorage.decryptString = data => data.toString()
const sample = ['Direct', 'Organic Search', 'Referral', 'Organic Social', 'Email']
const labels = { sessionDefaultChannelGroup: sample, pagePath: ['/', '/pricing', '/docs/getting-started', '/blog/how-we-plan-a-week', '/sign-up'],
  eventName: ['page_view', 'session_start', 'task_created', 'sign_up'], deviceCategory: ['desktop', 'mobile', 'tablet'], country: ['Singapore', 'Taiwan', 'Japan', 'Germany'] }
const day = i => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)
const wave = i => Math.round(60 + i * 2 + 22 * Math.sin(i / 1.6))
const setup = { keyEvents: [{ eventName: 'purchase', countingMethod: 'ONCE_PER_EVENT' }], customDimensions: [] }
const online = { charts: [], created: 0 }
const own = []
net.fetch = async (url, init) => {
  assert.equal(init.headers.Authorization, 'Bearer phx_' + 'a'.repeat(32))
  assert(url.startsWith('https://eu.posthog.com/api/projects/4100/'))
  const body = init.body && JSON.parse(init.body)
  if (url.endsWith('/query/')) {
    const sql = body.query.query
    if (!sql.includes('GROUP BY')) return Response.json({ results: [[1840, 2210, 6120, 9400, 1510, 1900, 6300, 8100, 'Europe/Berlin']] })
    if (sql.includes('ORDER BY label')) return Response.json({ results: Array.from({ length: 28 }, (_, i) => [day(i), wave(i), wave(i) * 3]) })
    return Response.json({ results: sample.map((name, i) => [name, 900 - i * 190, 600 - i * 130]) })
  }
  if (url.endsWith('/dashboards/')) { online.created++; return Response.json({ id: 77 }) }
  if (url.endsWith('/insights/')) { assert.deepEqual(body.dashboards, [77]); online.charts.push(online.charts.length + 1); return Response.json({ id: online.charts.length }) }
  assert(url.endsWith('/dashboards/77/'))
  return Response.json({ id: 77, tiles: online.charts.map(id => ({ insight: { id } })) })
}
// The app's own panel can only be pressed by a person. A window that counts as hidden asks with the system dialog, which this script answers.
require('electron').BrowserWindow.prototype.isVisible = () => false
dialog.showMessageBox = async (_win, options) => {
  asked.push(options.message)
  if (!/^Read GA4 · /.test(options.message)) {
    assert.match(options.message, / · Workshop$/)
    return { response: 1 }
  }
  assert(options.detail.includes('Property · 12345'))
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
    assert.deepEqual(JSON.parse(init.body), { scope: ['https://www.googleapis.com/auth/analytics.' + (asked.at(-1).startsWith('Change') ? 'edit' : 'readonly')], lifetime: '600s' })
    return Response.json({ accessToken: 'synthetic-reader' })
  }
  assert.equal(init.headers.Authorization, 'Bearer synthetic-reader')
  const request = init.body && JSON.parse(init.body)
  const list = /^https:\/\/analyticsadmin\.googleapis\.com\/v1beta\/properties\/12345\/(keyEvents|customDimensions)/.exec(url)
  if (list) {
    if (request) { assert(asked.at(-1).startsWith('Change')); setup[list[1]].push(request) }
    return Response.json(request || { [list[1]]: setup[list[1]] })
  }
  if (url === 'https://analyticsdata.googleapis.com/v1beta/properties/12345:batchRunReports') {
    assert(request.requests.length <= 5)
    return Response.json({ reports: request.requests.map(({ dimensions, metrics, dateRanges }) => {
      const by = dimensions?.[0].name, now = dateRanges[0].endDate === 'yesterday'
      const rows = !by ? [['', now ? [1840, 2210, 6120, 96] : [1510, 1900, 6300, 80]]]
        : by === 'date' ? Array.from({ length: 28 }, (_, i) => [day(i).replaceAll('-', ''), [wave(i), wave(i) * 3]])
        : labels[by].map((name, i) => [name, [900 - i * 190, 600 - i * 130]])
      return { rowCount: rows.length, metadata: { timeZone: 'Asia/Singapore' }, dimensionHeaders: dimensions, metricHeaders: metrics,
        rows: rows.map(([value, values]) => ({ dimensionValues: by ? [{ value }] : undefined, metricValues: values.map(n => ({ value: String(n) })) })) }
    }) })
  }
  if (url === 'https://analyticsdata.googleapis.com/v1beta/properties/12345/metadata') {
    return Response.json({ dimensions: [{ apiName: 'country', uiName: 'Country', category: 'Geography' }, { apiName: 'customEvent:plan_type', uiName: 'Plan type', category: 'Custom', customDefinition: true }],
      metrics: [{ apiName: 'totalRevenue', uiName: 'Total revenue', category: 'Revenue', type: 'TYPE_CURRENCY' }] })
  }
  assert.equal(url, 'https://analyticsdata.googleapis.com/v1beta/properties/12345:runReport')
  if (request.dimensions[0].name === 'customEvent:plan_type') {
    own.push(request)
    return Response.json({ rowCount: 2, metadata: { timeZone: 'Asia/Singapore', currencyCode: 'SGD' }, dimensionHeaders: request.dimensions,
      metricHeaders: request.metrics.map(m => ({ ...m, type: m.name === 'totalRevenue' ? 'TYPE_CURRENCY' : 'TYPE_FLOAT' })),
      rows: [['pro', 420.5, .64], ['free', 0, .31]].map(([value, ...values]) => ({ dimensionValues: [{ value }], metricValues: values.map(n => ({ value: String(n) })) })) })
  }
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
  await pause(300)
  const pic = await win.webContents.capturePage()
  fs.writeFileSync(path.join(root, file + '.png'), pic.resize({ width: 1280 }).toPNG())
}
async function check(main) {
  // One window. Each profile has its own renderer in it, replaced on every switch.
  const enter = async (from, slot) => {
    void js(from, from === main ? 'void window.planaria.desktop.show(' + JSON.stringify(profiles[slot].id) + ')' : 'void window.planaria.desktop.switchTo(' + slot + ')').catch(() => {})
    for (let i = 0; i < 120; i++) {
      await pause(70)
      for (const contents of webContents.getAllWebContents()) {
        if (contents === main.webContents || contents === from.webContents || contents.isDestroyed() || contents.isLoading()) continue
        const id = await contents.executeJavaScript('window.planaria?.desktop.current().then(p=>p?.id)').catch(() => {})
        if (id !== profiles[slot].id) continue
        contents.setBackgroundThrottling(false)
        const win = { webContents: contents }
        await click(win, 'button.item', '纸鸢清单 · Demo')
        return win
      }
    }
    throw Error('Could not enter ' + profiles[slot].name)
  }
  let a = await enter(main, 0)
  await click(a, '[data-part=resources]')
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
  await click(a, '.resources button', 'Analytics')
  const single = win => js(win, 'document.querySelector(".board-single").open=true')
  await wait(a, '!!document.querySelector(".board-single")')
  await single(a)
  await change(a, 'Report template', 'events')
  await change(a, 'Date range', '7')
  await button(a, 'Save report')
  await wait(a, 'document.querySelector(".ga4-reports [role=status]")?.innerText.includes("saved")')
  await click(a, 'button[aria-label="Close release"]')
  await click(a, '[data-part=numbers]')
  await wait(a, '!!document.querySelector(".board-single")')
  await single(a)
  await wait(a, 'document.querySelector("[aria-label=\\"Report template\\"]")?.value==="events"')
  const b = await enter(a, 1)
  await click(b, '[data-part=numbers]')
  await wait(b, '!!document.querySelector(".board-single")')
  await single(b)
  await wait(b, 'document.querySelector(".ga4-reports")?.innerText.includes("Choose a GA4 property")')
  assert.equal(await js(b, 'document.querySelector("[aria-label=\\"Date range\\"]").value'), '28')
  assert.equal(await js(b, '(async()=> (await window.planaria.resources.view("paper-board")).bindings.length)()'), 0)
  a = await enter(b, 0)
  await click(a, '[data-part=numbers]')
  await wait(a, '!!document.querySelector(".board-single")')
  await single(a)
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
  mismatch = false

  await js(a, 'document.querySelector(".board-single").open=false')
  await click(a, '[data-do="read"]')
  await wait(a, 'document.querySelectorAll(".board-cards article").length===6')
  assert.equal(await js(a, 'document.querySelectorAll(".board-trend polyline").length'), 2)
  await js(a, 'document.querySelector(".board").scrollIntoView({block:"start"})')
  await shot(a, 'board-ga4')
  await click(a, '[data-do="setup"]')
  await wait(a, 'document.querySelector(".board-now")?.innerText.includes("purchase")')
  await click(a, '.board-suggest button')
  await click(a, '.board-suggest button')
  await js(a, 'document.querySelector(".board-setup").scrollIntoView({block:"end"})')
  await shot(a, 'board-ga4-settings')
  await click(a, '[data-do="apply"]')
  await wait(a, 'document.querySelector(".board-now")?.innerText.includes("generate_lead")')
  assert.deepEqual(setup.keyEvents.map(row => row.eventName), ['purchase', 'sign_up', 'generate_lead'])

  // A report of the owner's own: all fields, a custom dimension, a filter, saved as a card and read.
  await click(a, '[data-do="new-own"]')
  await click(a, '[data-do="fields"]')
  await wait(a, '!!document.querySelector("option[value=\\"customEvent:plan_type\\"]")')
  await change(a, 'Name', 'Revenue by plan')
  await change(a, 'Split by', 'customEvent:plan_type')
  await change(a, 'Number 1', 'totalRevenue')
  await change(a, 'Number 2', 'engagementRate')
  await change(a, 'Filter field', 'country')
  await change(a, 'Filter text', 'Singapore')
  await js(a, 'document.querySelector(".own-form").scrollIntoView({block:"center"})')
  await shot(a, 'own-report-form')
  await click(a, '[data-do="save-own"]')
  await wait(a, 'document.querySelectorAll("[data-own]").length===1')
  await click(a, '[data-do="run-own"]')
  await wait(a, 'document.querySelector("[data-own]")?.innerText.includes("420.50")')
  assert(await js(a, 'document.querySelector("[data-own]").innerText.includes("64%")'))
  await js(a, 'document.querySelector("[data-own]").scrollIntoView({block:"center"})')
  await shot(a, 'own-report')
  assert.deepEqual(own[0].dimensionFilter, { filter: { fieldName: 'country', stringFilter: { matchType: 'CONTAINS', value: 'Singapore', caseSensitive: false } } })
  await click(a, '[data-do="read"]')
  await wait(a, 'document.querySelector("[data-do=read]")?.disabled===false')
  assert.equal(own.length, 2)
  await click(a, '[data-do="edit-own"]')
  await change(a, 'Name', 'Paid plans')
  await click(a, '[data-do="save-own"]')
  await wait(a, 'document.querySelector("[data-own]")?.innerText.includes("Paid plans")')

  await click(a, 'button[data-source="posthog"]')
  await change(a, 'PostHog region', 'eu')
  await change(a, 'Project ID', '4100')
  await click(a, '[data-do="place"]')
  await change(a, 'PostHog personal API key', 'phx_' + 'a'.repeat(32))
  await shot(a, 'board-posthog-connect')
  await click(a, '[data-do="key"]')
  await click(a, '[data-do="read"]')
  await wait(a, 'document.querySelector(".board")?.dataset.source==="posthog"')
  await click(a, '[data-do="build"]')
  await wait(a, '!!document.querySelector("[data-do=open-online]")')
  await js(a, 'document.querySelector(".boards").scrollIntoView({block:"start"})')
  await shot(a, 'board-posthog')
  assert.deepEqual([online.created, online.charts.length], [1, 6])
  assert(!(await js(a, '(async()=>JSON.stringify(await window.planaria.dashboard.view("paper-board")))()')).includes('phx_'))
  assert.deepEqual(asked.slice(-8), ['Read the GA4 dashboard', 'Read GA4 settings', 'Change GA4 settings', 'Read GA4 fields', 'Read a GA4 report', 'Read the GA4 dashboard', 'Read PostHog', 'Create a PostHog dashboard'].map(text => text + ' · Workshop'))
  for (const win of BrowserWindow.getAllWindows()) win.hide()
  await pause(400)
  console.log('PASS · 14 services, two profiles, saved settings, simulated report, blocked identity mismatch, both dashboards, GA4 settings and an own GA4 report')
  app.exit(0)
}
app.once('browser-window-created', (_event, win) => win.webContents.once('did-finish-load', () => {
  check(win).catch(error => { console.error(error); app.exit(1) })
}))
setTimeout(() => { console.error('Smoke test timed out'); app.exit(1) }, 50000)
require(path.join(appRoot, 'out/main/index.js'))

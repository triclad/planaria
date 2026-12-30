// Local Electron smoke test of the last minutes, BigQuery, findings and the task list: a problem in the numbers becomes an
// issue, an assistant works on it in its own worktree, and the stage follows. The window, files, worktree and terminal are
// real. Google, GitHub, the approval and the assistants are stand-ins, so nothing leaves this computer.
const { app, BrowserWindow, dialog, net, safeStorage, webContents } = require('electron')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'planaria-tasks-ui-'))
const appRoot = path.resolve(process.argv[2] || '.')
process.env.HOME = root
process.env.SHELL = '/bin/zsh'
delete process.env.ELECTRON_RENDERER_URL
app.setPath('userData', root)
fs.writeFileSync(path.join(root, 'language.json'), JSON.stringify({ setting: process.env.TASKS_LANGUAGE || 'en' }))
app.setAppPath(appRoot)
console.log('Local test folder', root)

const profile = { id: randomUUID(), name: 'Workshop', email: 'workshop@example.invalid' }
fs.writeFileSync(path.join(root, 'profiles.json'), JSON.stringify([profile]))
const dir = path.join(root, 'profiles', profile.id), repoPath = path.join(dir, 'sample')
fs.mkdirSync(repoPath, { recursive: true })
fs.mkdirSync(path.join(dir, 'bin'))
const git = (...args) => execFileSync('git', ['-C', repoPath, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { stdio: 'ignore' })
git('init', '-b', 'main')
fs.writeFileSync(path.join(repoPath, 'README.md'), 'Sample')
git('add', '.'); git('commit', '-m', 'Start')
fs.writeFileSync(path.join(dir, 'planaria.json'), JSON.stringify({ version: 1, workspaces: [], lanes: [], products: [{ id: 'paper-board', name: 'Paper Board', repoPath, addedAt: '2026-01-01' }] }))
// Every assistant is a stand-in: a real one on this computer must never start in a test.
for (const agent of ['claude', 'codex', 'gemini', 'opencode']) fs.writeFileSync(path.join(dir, 'bin', agent), '#!/bin/sh\n[ "$1" = --version ] && echo 1.0.0 && exit\nfor last; do :; done\nprintf %s "$last" > ' + JSON.stringify(path.join(root, 'prompt.txt')) + '\necho "Stand-in proposes one change"\nsleep 60\n', { mode: 0o700 })

fs.writeFileSync(path.join(dir, 'bin', 'gcloud'), '#!/bin/sh\ncase "$2" in\nlist) echo ' + profile.email + ';;\nprint-access-token|application-default) echo synthetic;;\n*) exit 1;;\nesac\n', { mode: 0o700 })
// Only looked at to see that it is a file.
for (const home of [path.join(dir, 'home'), dir]) { fs.mkdirSync(path.join(home, '.config', 'gcloud'), { recursive: true }); fs.writeFileSync(path.join(home, '.config', 'gcloud', 'application_default_credentials.json'), '{}') }
// Keeps every request it gets. It answers for one repository and one issue at a time.
const hub = path.join(root, 'hub')
fs.mkdirSync(hub)
fs.writeFileSync(path.join(dir, 'bin', 'gh'), '#!/bin/sh\n[ "$1" = --version ] && echo "gh version 2.80.0" && exit\ncd ' + JSON.stringify(hub) + String.raw`
echo "$4" >> asked.txt
case "$*" in
*"--method POST"*) n=$(($(ls | grep -c '^issue-') + 1)); cat > issue-$n.json; echo "{\"number\":$n,\"state\":\"open\"}";;
*issues[?]*) echo "[]";;
*pulls[?]*) cat pulls.json 2>/dev/null || echo "[]";;
*issues/*) echo "{\"number\":1,\"state\":\"open\"}";;
*) echo "{\"full_name\":\"example-garden/site\",\"private\":true,\"has_issues\":true}";;
esac
`, { mode: 0o700 })

// The key of this test is made up, so it must not touch the login keychain.
safeStorage.isEncryptionAvailable = () => true
safeStorage.encryptString = text => Buffer.from(text)
safeStorage.decryptString = data => data.toString()
const day = 86400000, date = ago => new Date(Date.now() - ago * day).toISOString().slice(0, 10)
const labels = { sessionDefaultChannelGroup: ['Organic Search', 'Direct', 'Referral', 'Email'], pagePath: ['/', '/pricing', '/docs/start', '/sign-up'], eventName: ['page_view', 'session_start', 'sign_up'], deviceCategory: ['desktop', 'mobile'], country: ['Singapore', 'Taiwan', 'Japan'] }
let minute = 0, reads = 0
// Both are asked through Electron's own network or Node's, so both lead here. Anything else fails the test.
const google = async (url, init) => {
  if (url === 'https://openidconnect.googleapis.com/v1/userinfo') return Response.json({ email_verified: true, email: profile.email })
  assert.equal(init.headers.Authorization, 'Bearer synthetic')
  const request = init.body && JSON.parse(init.body)
  if (url.endsWith('/properties/12345:runRealtimeReport')) {
    const by = request.dimensions?.[0].name
    if (!by) minute++
    const rows = !by ? [['', 40 + minute]] : by === 'minutesAgo' ? Array.from({ length: 28 }, (_, i) => [String(i).padStart(2, '0'), 2 + (i * 7) % 9])
      : ({ unifiedScreenName: ['Home', 'Pricing', 'Start here'], eventName: ['page_view', 'sign_up'], country: ['Singapore', 'Japan'] })[by].map((name, i) => [name, 30 - i * 9])
    return Response.json({ rowCount: rows.length, dimensionHeaders: request.dimensions, metricHeaders: request.metrics, rows: rows.map(([value, n]) => ({ dimensionValues: by ? [{ value }] : undefined, metricValues: [{ value: String(n) }] })) })
  }
  if (url.endsWith('/properties/12345:batchRunReports')) {
    reads++
    return Response.json({ reports: request.requests.map(({ dimensions, metrics, dateRanges }) => {
      const by = dimensions?.[0].name, now = dateRanges[0].endDate === 'yesterday'
      const rows = !by ? [['', now ? [1130, 1400, 3100, 12] : [1240, 1500, 3300, 15]]]
        : by === 'date' ? Array.from({ length: 28 }, (_, i) => [date(28 - i).replaceAll('-', ''), i < 21 ? [48 + i % 5, 120 + i % 9] : [17 + i % 4, 40 + i % 5]]) : labels[by].map((name, i) => [name, [520 - i * 130, 600 - i * 140]])
      return { rowCount: rows.length, metadata: { timeZone: 'UTC' }, dimensionHeaders: dimensions, metricHeaders: metrics, rows: rows.map(([value, values]) => ({ dimensionValues: by ? [{ value }] : undefined, metricValues: values.map(n => ({ value: String(n) })) })) }
    }) })
  }
  assert(url.startsWith('https://bigquery.googleapis.com/bigquery/v2/projects/example-garden-1/'), url)
  if (url.includes('/tables?')) return Response.json({ tables: [28, 2, 1].map(ago => ({ tableReference: { tableId: 'events_' + date(ago).replaceAll('-', '') } })) })
  if (request.dryRun) return Response.json({ statementType: /^\s*DELETE/i.test(request.query) ? 'DELETE' : 'SELECT', totalBytesProcessed: '97000000', location: 'EU' })
  assert(Number(request.maximumBytesBilled) > 97000000)
  const own = !request.query.startsWith('WITH visits')
  const rows = own ? [['Singapore', '1840.5'], ['Japan', '920'], ['Taiwan', '310.25']]
    : [['total', 'true', '', 1180, 1420, 3150, 5200], ['total', 'false', '', 1260, 1530, 3340, 5600], ...Array.from({ length: 28 }, (_, i) => ['trend', 'true', date(28 - i).replaceAll('-', ''), 46 + i % 6, 50 + i % 6, 118 + i % 9, 200]),
      ...[['channels', 'Organic Search'], ['channels', 'Direct'], ['pages', '/'], ['pages', '/pricing'], ['events', 'page_view'], ['devices', 'desktop'], ['countries', 'Singapore']].map(([card, name], i) => [card, 'true', name, 600 - i * 60, 640 - i * 60, 900 - i * 60, 1200])]
  return Response.json({ jobComplete: true, totalRows: String(rows.length), totalBytesProcessed: '97000000', schema: { fields: (own ? ['country', 'revenue'] : ['card', 'now', 'label', 'a', 'b', 'c', 'd']).map((name, i) => ({ name, type: own && i ? 'FLOAT' : 'STRING' })) }, rows: rows.map(row => ({ f: row.map(v => ({ v: String(v) })) })) })
}
net.fetch = google
global.fetch = google
const asked = []
let answer = 1
// The app's own panel can only be pressed by a person. A window that counts as hidden asks with the system dialog, which this script answers.
require('electron').BrowserWindow.prototype.isVisible = () => false
dialog.showMessageBox = async (_win, options) => { asked.push(options); return { response: answer } }

const pause = ms => new Promise(r => setTimeout(r, ms))
const js = (win, expr) => win.webContents.executeJavaScript(expr)
const wait = async (win, expr) => {
  for (let i = 0; i < 120; i++) { if (await js(win, expr)) return; await pause(70) }
  throw Error('Missing ' + expr + '\n' + (await js(win, 'document.body.innerText')).slice(-800))
}
async function click(win, selector) {
  const expr = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(b=>!b.disabled)'
  await wait(win, '!!' + expr)
  await js(win, expr + '.click()')
  await pause(150)
}
async function change(win, selector, value) {
  const el = 'document.querySelector(' + JSON.stringify(selector) + ')'
  await wait(win, '!!' + el)
  await js(win, '{const el=' + el + '; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,' + JSON.stringify(value) + ');el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}))};void 0')
  await pause(100)
}
async function shot(win, file, selector) {
  if (selector) await js(win, 'document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"start"})')
  await pause(300)
  // The first picture after a change can still show the frame before it.
  await win.webContents.capturePage(); await pause(200)
  fs.writeFileSync(path.join(root, file + '.png'), (await win.webContents.capturePage()).resize({ width: 1280 }).toPNG())
}

const text = (win, selector) => js(win, 'document.querySelector(' + JSON.stringify(selector) + ')?.innerText||""')

async function check(main) {
  void js(main, 'void window.planaria.desktop.show(' + JSON.stringify(profile.id) + ')').catch(() => {})
  let win
  for (let i = 0; i < 120 && !win; i++) {
    await pause(70)
    for (const contents of webContents.getAllWebContents()) {
      if (contents === main.webContents || contents.isDestroyed() || contents.isLoading()) continue
      if (await contents.executeJavaScript('window.planaria?.desktop.current().then(p=>p?.id)').catch(() => {}) === profile.id) win = { webContents: contents }
    }
  }
  assert(win, 'Could not enter the profile')
  win.webContents.setBackgroundThrottling(false)
  await js(win, 'window.planaria.resources.save("paper-board",' + JSON.stringify({ id: 'ga4', via: 'native', target: '12345', google: { account: profile.email } }) + ')')
  await js(win, 'window.planaria.resources.save("paper-board",' + JSON.stringify({ id: 'gcp', via: 'native', target: 'example-garden-1' }) + ')')
  const open = async action => {
    await wait(win, '[...document.querySelectorAll("button.item")].some(b=>b.innerText.includes("Paper Board"))')
    if (!await js(win, '!!document.querySelector("[data-part=tasks]")')) await js(win, '[...document.querySelectorAll("button.item")].find(b=>b.innerText.includes("Paper Board")).click()')
    await click(win, '[data-part="' + ({ analytics: 'numbers' }[action] ?? action) + '"]')
  }

  // One lasting yes: problems in the numbers become issues.
  await open('tasks')
  await click(win, '.tracker .board-place summary')
  await change(win, '.tracker .board-place input', 'example-garden/site')
  await click(win, '[data-do="repo"]')
  await wait(win, 'document.querySelector(".tracker .board-place summary")?.innerText.includes("example-garden/site")')
  assert.equal(asked.length, 0)
  await js(win, 'document.querySelector(".tracker .board-place").open=true')
  await click(win, '[data-do="auto"]')
  await wait(win, 'document.querySelector("[data-do=auto]")?.checked')
  assert.match(asked.at(-1).detail, /without asking again|不再询问|不再詢問/)
  await js(win, 'document.querySelector("dialog[open] [data-window=close]")?.click()')

  await open('analytics')
  await click(win, '[data-source="ga4"]')
  await click(win, '[data-do="live"]')
  await wait(win, 'document.querySelectorAll(".live-bars i").length===30')
  assert.equal(await text(win, '.live .board-total strong'), '41')
  await shot(win, 'tasks-live', '.live')
  await click(win, '[data-do="live"]')
  await click(win, '[data-do="read"]')
  await wait(win, '!!document.querySelector("[data-finding=down]")')
  await shot(win, 'tasks-findings', '.findings')
  for (let i = 0; i < 80 && !fs.existsSync(path.join(hub, 'issue-1.json')); i++) await pause(100)
  const issue = JSON.parse(fs.readFileSync(path.join(hub, 'issue-1.json'), 'utf8'))
  assert.match(issue.body, /planaria-task/)
  await click(win, '[data-do="skills"]')
  await wait(win, '!document.querySelector("[data-do=skills]")')
  assert(fs.existsSync(path.join(dir, 'home', '.claude', 'skills', 'ga4-analysis', 'SKILL.md')) || fs.existsSync(path.join(dir, '.claude', 'skills', 'ga4-analysis', 'SKILL.md')), 'Skill not installed')

  await click(win, '[data-source="bigquery"]')
  await click(win, '[data-do="warehouse"]')
  await wait(win, 'document.querySelector(".board-place summary")?.innerText.includes("analytics_12345")')
  answer = 0
  await click(win, '[data-do="read"]')
  await wait(win, '!!document.querySelector(".boards [role=alert]")')
  answer = 1
  await click(win, '[data-do="read"]')
  await wait(win, 'document.querySelectorAll(".board-cards article").length>=5')
  assert.match(asked.at(-1).detail, /97 MB/)
  await shot(win, 'tasks-bigquery', '.boards')
  await js(win, 'document.querySelector(".question-form").closest("details").open=true')
  const ask = async (name, sql) => { await change(win, '.question-form input', name); await change(win, '.question-form textarea', sql); await click(win, '[data-do="question"]'); await wait(win, '[...document.querySelectorAll("[data-question]")].some(r=>r.innerText.includes(' + JSON.stringify(name) + '))') }
  await ask('Revenue by country', 'SELECT country, SUM(revenue) AS revenue FROM `example-garden-1.shop.orders` GROUP BY country')
  await click(win, '[data-question] [data-do="ask"]')
  await wait(win, '!!document.querySelector("[data-answer] table")')
  await shot(win, 'tasks-question', '[data-question]')
  await ask('Clean up', 'DELETE FROM `example-garden-1.shop.orders` WHERE true')
  const before = asked.length
  await click(win, '[data-question]:nth-child(2) [data-do="ask"]')
  await wait(win, '!!document.querySelector(".boards [role=alert]")')
  assert.equal(asked.length, before)

  await js(win, 'document.querySelector("dialog[open] [data-window=close]")?.click()')
  await open('tasks')
  await wait(win, 'document.querySelector("[data-task]")?.innerText.includes("#1")')
  if (!await js(win, '!!document.querySelector("[data-do=follow]")')) await click(win, '[data-task] [data-do="inspect"]')
  await click(win, '[data-do="follow"]')
  await change(win, '.task-editor .draft-fields input', 'Look at the numbers again in a week')
  await click(win, '.task-editor [data-action="read-source"]')
  await wait(win, 'document.querySelector(".task-references textarea").value.includes("GA4")')
  await wait(win, '!!document.querySelector(".draft-tools option[value*=ga4-analysis]")')
  await change(win, '[data-action="task-skill"]', 'skill:ga4-analysis')
  await wait(win, 'document.querySelector(".draft-fields textarea").value.includes("ga4-analysis")')
  await shot(win, 'tasks-context', '.task-editor')
  await click(win, '.task-editor [data-action="save-task"]')
  await wait(win, 'document.querySelectorAll("[data-task]").length===2')
  await shot(win, 'tasks-list', '.tracker')
  await click(win, '[data-stage="todo"][data-task] [data-do="start"]')
  for (let i = 0; i < 100 && !fs.existsSync(path.join(root, 'prompt.txt')); i++) await pause(100)
  assert.match(fs.readFileSync(path.join(root, 'prompt.txt'), 'utf8'), /Closes example-garden\/site#1/)
  let view = await js(win, 'window.planaria.tracker.view("paper-board")')
  const task = view.tasks.find(row => row.issue)
  const follow = view.tasks.find(row => row.parent === task.id)
  assert.match(follow.detail, /ga4-analysis/)
  assert.doesNotMatch(follow.detail, /GA4|→/)
  assert.equal(task.stage, 'working')
  const tree = (await js(win, 'window.planaria.tracker.view("paper-board")')).tasks.find(row => row.id === task.id).worktree
  const place = execFileSync('git', ['-C', repoPath, 'worktree', 'list', '--porcelain']).toString().split('\n\n').find(row => row.includes(tree.branch)).split('\n')[0].slice(9)
  fs.writeFileSync(path.join(place, 'fix.txt'), 'x')
  const commit = (...args) => execFileSync('git', ['-C', place, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { stdio: 'ignore' })
  commit('add', '.'); commit('commit', '-m', 'Repair')
  view = await js(win, 'window.planaria.tracker.view("paper-board")')
  assert.equal(view.tasks.find(row => row.id === task.id).trace.ahead, 1)
  fs.writeFileSync(path.join(hub, 'pulls.json'), '[{"number":7,"state":"closed","merged_at":"2026-01-01T00:00:00Z"}]')
  await open('tasks')
  await click(win, '[data-do="sync"]')
  await wait(win, 'document.querySelector(".tracker").innerText.includes("PR #7")')
  await shot(win, 'tasks-linked', '.tracker')
  const saved = ['tasks', 'dashboards'].map(name => fs.readFileSync(path.join(dir, name, fs.readdirSync(path.join(dir, name))[0]), 'utf8')).join('')
  assert(!/1130|1840/.test(saved))
  assert(!fs.existsSync(path.join(hub, 'issue-2.json')))
  for (const w of BrowserWindow.getAllWindows()) w.hide()
  console.log('PASS · last minutes, a finding filed once as an issue, skills installed, BigQuery with its size first, DELETE refused, follow-up, worktree, commit and merged pull request on one task')
  app.exit(0)
}
app.once('browser-window-created', (_event, win) => win.webContents.once('did-finish-load', () => {
  check(win).catch(error => { console.error(error); app.exit(1) })
}))
setTimeout(() => { console.error('Smoke test timed out'); app.exit(1) }, 60000)
require(path.join(appRoot, 'out/main/index.js'))

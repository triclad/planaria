// Records the chapters in the real app: node record.mjs [chapter ids to film]. Earlier chapters are still walked through.
import { spawn, execFileSync, execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
const { launch, Window } = await import(process.env.PLANARIA_APP + '/scripts/drive-app.mjs')
import { standIn } from './standin.mjs'
import old from './walkthrough.mjs'
import { clicks as first } from './clicks.mjs'
import { more } from './clicks-accounts.mjs'
import { worlds } from './worlds.mjs'
import { readdirSync } from 'node:fs'

const clicks = { ...first, ...more }, id0 = process.argv[2], lesson = (await import(`./${id0}.mjs`)).default, before = clicks[id0].before
const chapters = [...old.filter(c => before.includes(c.id)), { id: id0, beats: lesson.beats.map((b, n) => ({ ...b, n })).filter(b => b.kind === 'app').map(b => ({ ...b, do: clicks[id0][b.n] })) }]
const film = id => id === id0
const here = import.meta.dirname, app0 = process.env.PLANARIA_APP, home = '/home/me', out = here + '/raw'
const audio = JSON.parse(readFileSync(here + '/audio.json', 'utf8'))
process.chdir(app0)
for (const f of readdirSync(home, { withFileTypes: true })) rmSync(home + '/' + f.name, { recursive: true, force: true }); mkdirSync(home + '/app-data', { recursive: true }); mkdirSync(out, { recursive: true }); mkdirSync(here + '/shots', { recursive: true })
writeFileSync(home + '/app-data/language.json', JSON.stringify({ setting: 'zh-CN' }))
execSync(`cp -r /root/.pki ${home}/ 2>/dev/null || true`)
const world = clicks[id0].world && worlds[clicks[id0].world]({ home, app0, cloud: home + '/.stand-in', site: 'planaria-launch-test-1222', appId: 'app.packinglist.mobile' })
const env = {}; for (const k of Object.keys(process.env)) if (/CLAUDE|ANTHROPIC|TOKEN|SECRET|KEY|^GIT_|^CCR|^NODE_OPTIONS/i.test(k)) env[k] = undefined
const app = await launch({ command: createRequire(app0 + '/x.js')('electron'), args: ['--no-sandbox', ...(process.env.PLANARIA_PASSWORD_STORE ? ['--password-store=' + process.env.PLANARIA_PASSWORD_STORE] : []), '--lang=zh-CN', '--force-device-scale-factor=2', '.'], home, shots: here + '/shots', env: { ...env, SHELL: '/bin/bash', GDK_SCALE: '2', ...world?.env } })
let w = await app.attach(); await w.see('产品旅程')
const el = code => app.main.evaluate(`(async () => { const e=process.getBuiltinModule("module").createRequire('${app0}/x.js')("electron"); ${code} })()`)
await el(`const b=e.BrowserWindow.getAllWindows()[0]; globalThis.__win=b; b.setMenuBarVisibility(false); b.setBounds({x:0,y:0,width:1280,height:800})`)
await w.choose('footer select[aria-label="主题"]', 'light')
await standIn(home, app, app0); await world?.ready(app)
// Another window of the app opens in the same place.
await el(`e.app.on('browser-window-created', (_, b) => b.once('ready-to-show', () => { if (!globalThis.__win || b.getBounds().width === 1280) { b.setMenuBarVisibility(false); b.setBounds({ x: 0, y: 0, width: 1280, height: 800 }) } }))`)
// The app's fictional sample numbers follow from a candidate's ID. Fixed IDs keep the same numbers in every take.
await app.main.evaluate(`(() => { const crypto = process.getBuiltinModule('crypto'), real = crypto.randomUUID, ids = ['fd4f0862-4a3c-45f3-9d41-88d0991c65ea', 'fc1f91b9-d5ff-43c8-8d0c-ec7fb9068655']
  crypto.randomUUID = (...a) => ids.length && new Error().stack.split('\\n')[2].includes('addCandidate') ? ids.shift() : real(...a) })()`)

const x11 = (...a) => execFileSync(process.env.PY ?? 'python3', [here + '/x.py', ...a.map(String)], { encoding: 'utf8' })
const watcher = spawn(process.env.PY ?? 'python3', [here + '/xwatch.py'])
let log, last = [640, 640]
const now = () => Date.now() / 1000
const slow = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
async function glide(session, x, y, [ox, oy] = [0, 0]) {
  const [fx, fy] = last, tx = x + ox, ty = y + oy, far = Math.hypot(tx - fx, ty - fy)
  const time = Math.min(.9, .25 + far / 1400), from = now()
  for (let t = 0; t < 1;) {
    t = Math.min(1, (now() - from) / time)
    const px = fx + (tx - fx) * slow(t), py = fy + (ty - fy) * slow(t)
    log?.mouse.push([now(), px, py])
    await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px - ox, y: py - oy })
    await pause(14)
  }
  last = [tx, ty]
}
async function press(session, x, y, off = [0, 0]) {
  await glide(session, x, y, off); await pause(120); log?.clicks.push([now(), ...last])
  for (const type of ['mousePressed', 'mouseReleased']) { await session.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await pause(60) }
  await pause(200)
}
async function spot(win, selector, label, { disabled, nth } = {}) {
  const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].filter(el => ${disabled ? 'true' : '!el.disabled'} && el.getClientRects().length${label ? ` && (el.innerText.trim() === ${JSON.stringify(label)} || el.title === ${JSON.stringify(label)})` : ''}).at(${nth ?? -1})`
  await win.until('!!' + find, selector + ' ' + (label ?? ''))
  const at = () => win.js(`(() => { const r = ${find}.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2, r.top, r.bottom, innerHeight]) })()`).then(JSON.parse)
  let [x, y, top, bottom, h] = await at()
  if (top < 90 || bottom > h - 60) { await win.js(`${find}.scrollIntoView({ block: 'center', behavior: 'smooth' })`); await pause(650); [x, y] = await at() }
  return [x, y]
}
const VIEW = [190, 118]  // where the browser page sits in the picture
const c = {
  app, get w() { return w }, pause, world, home,
  /** From here on the window of the profile is the one that is used. */
  async profileWindow() { w = await app.profileWindow(); await w.see('产品旅程'); await el(`globalThis.__win = e.BrowserWindow.getAllWindows().find(b => /·/.test(b.getTitle())); __win.setMenuBarVisibility(false); __win.setBounds({ x: 0, y: 0, width: 1280, height: 800 }); __win.moveTop()`) ; await pause(400) },
  /** A point in the stand-in Chrome, which lies over the window at the same place as `browse`. */
  async chromePoint(name) { const [x, y] = await world.person(['where', name]); await glide(w.session, x + 160, y + 64) },
  async chromeClick(name) { await c.chromePoint(name); log?.clicks.push([now(), ...last]); await world.person(['click', name]) },
  async chromeType(name, text) { await c.chromePoint(name); await world.person(['type', name, text]) }, packing: process.env.PACKING_LIST, work: home + '/planaria/workspaces/packing-list/bootstrap',
  async click(label, selector = 'button') { const [x, y] = await spot(w, selector, label); await press(w.session, x, y) },
  async clickNth(label, nth) { const [x, y] = await spot(w, 'button', label, { nth }); await press(w.session, x, y) },
  async hover(selector, label, disabled) {
    const [x, y] = await spot(w, selector, typeof label === 'string' ? label : undefined, { disabled }).catch(() => [130, 300]); await glide(w.session, x, y) },
  point: (x, y) => glide(w.session, x, y),
  async type(selector, text, win = w) {
    const [x, y] = await spot(win, selector); await press(win.session, x, y)
    await win.js(`document.querySelector(${JSON.stringify(selector)}).select?.()`)
    for (const ch of text) { await win.session.send('Input.insertText', { text: ch }); await pause(48) }
    await pause(250)
  },
  /** Scroll the panel's own scroller: 'start' of a thing, 'bottom', 'cards' or a distance. */
  async scroll(selector, to) {
    await w.js(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => e.getClientRects().length); let s = els.at(-1); const target = s
      while (s && s.scrollHeight <= s.clientHeight + 4) s = s.parentElement
      if (!s) return
      const to = ${JSON.stringify(to)}
      if (to === 'start') target.scrollIntoView({ block: 'start', behavior: 'smooth' })
      else if (to === 'cards') [...document.querySelectorAll('dialog button')].find(b => b.innerText.trim() === '选定这个候选').scrollIntoView({ block: 'center', behavior: 'smooth' })
      else s.scrollTo({ top: to === 'bottom' ? s.scrollHeight : to, behavior: 'smooth' }) })()`)
    await pause(900)
  },
  async scrollTo(selector, text) { await w.js(`(() => { const s = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.innerText.includes(${JSON.stringify(text)})); s.closest('details').open = true; s.scrollIntoView({ block: 'start', behavior: 'smooth' }) })()`); await pause(900) },
  /** Shows a page in a plain browser window over the app. */
  async browse(url) {
    c.offX = undefined; if (url.startsWith('http://127')) c.localUrl ??= url
    await el(`const win = new e.BaseWindow({ x: 160, y: 64, width: 960, height: 690, frame: false, parent: globalThis.__win, backgroundColor: '#ffffff' }); globalThis.__web = win
      const bar = new e.WebContentsView(), page = new e.WebContentsView(); bar.setBounds({ x: 0, y: 0, width: 960, height: 54 }); page.setBounds({ x: 0, y: 54, width: 960, height: 636 })
      win.contentView.addChildView(bar); win.contentView.addChildView(page)
      await bar.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<title>bar</title><body style="margin:0;background:%23e4e6ee;font:15px Inter,sans-serif;display:flex;align-items:center;gap:14px;height:54px;padding:0 18px;color:%23555b6e">浏览器<div style="flex:1;background:%23fff;border-radius:18px;padding:8px 18px;color:%2322263a">${url}</div>'.replaceAll('%23', '#')))
      await page.webContents.loadURL(${JSON.stringify(url)})`)
    c.page = await app.attach(t => t.url.startsWith(url.replace(/\/$/, '')))
    await c.pause(400)
  },
  async pagePoint(selector) { const [x, y] = await spot(c.page, selector); await glide(c.page.session, x, y, [c.offX ?? 160, 118]) },
  pagePointAt: (x, y) => glide(c.page.session, x, y, [160, 118]),
  async scrollStep(text) { await w.js(`[...document.querySelectorAll('.publish-steps li')].find(li => li.innerText.includes(${JSON.stringify(text)}))?.scrollIntoView({ block: 'center', behavior: 'smooth' })`); await pause(900) },
  async pageClick(selector) { const [x, y] = await spot(c.page, selector); await press(c.page.session, x, y, [c.offX ?? 160, 118]) },
  async closeBrowser() { await el('globalThis.__web?.destroy(); globalThis.__web = undefined'); await pause(200) },
  /** The system's own question: put it in the middle, as a window manager would. */
  async dialogShown() {
    for (let i = 0; i < 300; i++) {
      const row = x11('list').trim().split('\n').map(l => l.split(' ')).find(l => +l[3] < 2400 && +l[3] > 300 && +l[4] > 150 && !['1920'].includes(l[3]))
      if (row) { const W = +row[3], H = +row[4]; c.box = { x: +row[1], y: +row[2], W, H }; await pause(250); return }
      await pause(100)
    }
    throw new Error('No question appeared')
  },
  async dialogPress(which) {
    const { x, y, W, H } = c.box, px = x + W * (which === 'ok' ? .75 : .25), py = y + H - 36
    await glide(w.session, px / 2, py / 2).catch(() => {}); log?.clicks.push([now(), px / 2, py / 2]); x11('click', Math.round(px), Math.round(py)); await pause(400)
  }
}
c.page = undefined
const pageType = Window.prototype.type
Object.defineProperty(Window.prototype, 'type', { value: pageType })

let grab
async function start(id) {
  log = { id, beats: [], mouse: [[now(), ...last]], clicks: [] }
  grab = spawn('ffmpeg', ['-y', '-loglevel', 'info', '-f', 'x11grab', '-framerate', '30', '-draw_mouse', '0', '-video_size', '2560x1600', '-i', process.env.DISPLAY, '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '6', '-pix_fmt', 'yuv444p', `${out}/${id}.mkv`], { stdio: ['pipe', 'ignore', 'pipe'] })
  let text = ''; grab.stderr.on('data', d => { text += d })
  while (!/start: ([\d.]+)/.test(text)) await pause(30)
  log.t0 = +/start: ([\d.]+)/.exec(text)[1]; await pause(400)
}
async function finish() {
  log.end = now(); await pause(300); grab.stdin.write('q'); await new Promise(r => grab.on('exit', r))
  writeFileSync(`${out}/${log.id}.json`, JSON.stringify(log)); log = undefined
}
/** Notes where a thing is, so the finished video can point at it when the words come. */
c.mark = async (at, selector, { text, label, pad = 6, until, first, nth, smallest } = {}) => {
  const box = Array.isArray(selector) ? selector : JSON.parse(await w.js(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => e.getClientRects().length${text ? ` && e.innerText.includes(${JSON.stringify(text)})` : ''}); if (!els.length) return 'null'
    ${smallest ? "els.sort((a, b) => a.innerText.length - b.innerText.length); els.splice(0, els.length, ...els.filter(e => e.innerText.length === els[0].innerText.length || e.innerText.length < 12))" : ''}
    ${first || nth ? `els.splice(0, els.length, els[${nth ?? 0}])` : ''}
    const rs = els.map(e => e.getBoundingClientRect()); const x = Math.min(...rs.map(r => r.left)), y = Math.min(...rs.map(r => r.top)); return JSON.stringify([x, y, Math.max(...rs.map(r => r.right)) - x, Math.max(...rs.map(r => r.bottom)) - y]) })()`))
  if (!box) throw new Error('nothing to point at: ' + selector + ' ' + (text ?? ''))
  log?.beats.at(-1).marks.push({ at, box: [box[0] - pad, box[1] - pad, box[2] + pad * 2, box[3] + pad * 2], label, until, t: now() })
}
/** Waits until about when these words are spoken. */
c.when = async (b, words) => { const t = c.start + c.dur * (b.say.indexOf(words) / b.say.length) - Date.now(); if (t > 0) await pause(t) }
/** The lines of the report from the one that starts with `a` to the one that starts with `b`, as a box on the screen. */
c.lines = async (a, b, last) => { const r = JSON.parse(await w.js(`(() => { const p = [...document.querySelectorAll('dialog pre, .direction-report')].at(-1), walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode)
    const find = (s, last) => { for (const n of nodes) { const k = last ? n.data.lastIndexOf(s) : n.data.indexOf(s); if (k >= 0) return [n, k] } }
    const [n1, k1] = find(${JSON.stringify(a)}, ${!!last}), [n2, k2] = find(${JSON.stringify(b)}, ${!!last}); const g = document.createRange(); g.setStart(n1, k1); const e = n2.data.indexOf('\\n', k2); g.setEnd(n2, e < 0 ? n2.data.length : e); const q = g.getBoundingClientRect(); return JSON.stringify([q.x, q.y, q.width, q.height]) })()`)); return r }
c.reportTo = async (text, gap) => { await w.js(`(() => { const p = [...document.querySelectorAll('dialog pre, .direction-report')].at(-1); let s = p; while (s && (s.scrollHeight <= s.clientHeight + 4 || !/auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; s.scrollTo({ top: s.scrollTop + p.getBoundingClientRect().top - s.getBoundingClientRect().top - ${gap ?? 20}, behavior: 'smooth' }) })()`); await pause(900) }
c.append = async (selector, text) => { await w.js(`(() => { const t = document.querySelector(${JSON.stringify(selector)}); t.focus(); t.setSelectionRange(t.value.length, t.value.length); t.scrollTop = 1e6 })()`); for (const ch of text) { await w.session.send('Input.insertText', { text: ch }); await pause(42) } await w.js(`document.querySelector(${JSON.stringify(selector)}).scrollTop = 1e6`); await pause(200) }
c.count = async name => { await w.choose('select[name=analytics]', await w.js(`[...document.querySelector('select[name=analytics]').options].find(o => o.text === ${JSON.stringify(name)}).value`)) }
c.read = (f, raw) => readFileSync(f, raw ? undefined : 'utf8'); c.store = () => { const all = home + '/app-data/publish/launches'; return all + '/' + readdirSync(all)[0] + '/store' }
const inProfile = () => { const all = home + '/app-data/profiles/', find = (d, k) => { for (const f of readdirSync(d, { withFileTypes: true })) if (f.isDirectory()) { if (f.name === 'bootstrap') return d + '/' + f.name; const x = k && !/node_modules|\.git/.test(f.name) && find(d + '/' + f.name, k - 1); if (x) return x } }; return find(all, 6) }
c.putInProfile = commit => execSync(`git -C "${c.packing}" archive ${commit} | tar x -C "${inProfile()}"`); c.write = (f, t) => writeFileSync(f, t)
c.put = commit => execSync(`git -C "${c.packing}" archive ${commit} | tar x -C "${c.work}"`)
c.preview = () => c.localUrl
c.pageScroll = async sel => { await c.page.js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'start', behavior: 'smooth' })`); await pause(700) }
c.pageWidth = async width => { const x = Math.round((960 - width) / 2); await el(`const v = globalThis.__web.contentView.children[1]; for (let i = 1; i <= 24; i++) { const k = i / 24, W = Math.round(960 + (${width} - 960) * k); v.setBounds({ x: Math.round((960 - W) / 2), y: 54, width: W, height: 636 }); await new Promise(r => setTimeout(r, 26)) }`); c.offX = 160 + x; await pause(200) }
let failed = false
try {
  for (const ch of chapters) {
    const on = film(ch.id); if (on) await start(ch.id)
    for (const [i, b] of ch.beats.entries()) {
      // Things between two lines that the video skips.
      if (on) await clicks[id0].prep?.[b.n]?.(c, b)
      const from = now(), dur = audio[`${ch.id}-${b.n}`]?.dur ?? 1
      if (on) log.beats.push({ n: b.n, from, dur, marks: [] })
      c.dur = dur * 1000; c.start = Date.now()
      try { await b.do?.(c, b) } catch (e) { throw new Error(`${ch.id}-${i}: ${e.message.slice(0, 900)}`) }
      if (on) log.beats.at(-1).acted = now()
      const rest = from + dur + .5 - now()
      if (on && rest > 0) await pause(rest * 1000)
      if (on) { log.beats.at(-1).to = now(); if (b.shot || true) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', '2560x1600', '-i', process.env.DISPLAY, '-frames:v', '1', `${here}/shots/${ch.id}-${b.n ?? i}.png`]) }
    }
    if (on) { await pause(500); await finish() }
    console.log('done', ch.id)
  }
} catch (e) { console.log('FAIL', e.message); failed = true; if (log) await finish(); await w.shot('fail').catch(() => {}) }
watcher.kill(); world?.stop?.(); await app.close(); process.exit(failed ? 1 : 0)

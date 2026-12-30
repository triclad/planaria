// Creatives, social posts and an ad test through the real app: the menu, every click, the sign-ins with PKCE and their
// return to this computer, the clock that sends a scheduled post, the files and the stored state are real. Floniks, X,
// Bluesky, Meta and TikTok are stand-ins (growth-stand-ins.cjs), so nothing is paid, posted or advertised. Run after pnpm build:
//   node scripts/growth-walk.mjs <folder for screenshots>
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'
import { linkedProfile, systemBrowser, watchChrome } from './linked-chrome.mjs'
import { testKeychain } from './test-keychain.mjs'

const shots = resolve(process.argv[2] ?? 'growth-walk'), home = mkdtempSync(join(tmpdir(), 'planaria-growth-'))
const userHome = process.platform === 'darwin' && process.env.CI ? homedir() : home
if (userHome === home) testKeychain(home)
const owner = linkedProfile(home, 'Kite studio', userHome), repo = join(home, 'paper-kite')
mkdirSync(repo)
writeFileSync(join(repo, 'README.md'), '# Paper kite\n')
const git = (...args) => execFileSync('git', ['-c', 'user.name=Kite', '-c', 'user.email=kite@example.com', ...args], { cwd: repo })
git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-qm', 'Start')
mkdirSync(join(home, 'app-data'), { recursive: true })
writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: 'zh-CN' }))

// The assistant that writes is a small program with one fixed answer, found the way the real one is.
const writes = process.platform !== 'win32', tools = join(home, 'tools'), ideas = ['第一次放风筝，我把线缠在了路灯上。', '纸风筝怕雨，你们下雨天怎么收？', '周末海边见。'].map(text => ({ why: '有具体细节', text, picture: '海边的纸风筝' }))
if (writes) { mkdirSync(tools, { recursive: true }); writeFileSync(join(tools, 'claude'), "#!/bin/sh\ncat <<'END'\n" + JSON.stringify({ ideas }) + '\nEND\n'); chmodSync(join(tools, 'claude'), 0o755) }

const app = await launch({ command: createRequire(import.meta.url)('electron'), home, userHome, shots, answer: 'approve', ...(writes ? { env: { PATH: tools + ':' + process.env.PATH } } : {}),
  args: [...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox'] : []), '--lang=zh-CN', '.'] })
const here = JSON.stringify(join(process.cwd(), 'scripts', 'x.js'))
await app.main.evaluate('(() => { const require = process.getBuiltinModule("module").createRequire(' + here + '); const { net, dialog } = require("electron");' +
  'dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [' + JSON.stringify(repo) + '] });' +
  'globalThis.__growth = require("./growth-stand-ins.cjs")({ net, picture: ' + JSON.stringify(join(process.cwd(), 'resources', 'icon.png')) + ' }) })()')
await app.main.evaluate(watchChrome('url => __growth.visit(url)'))
const seen = () => app.main.evaluate('__growth.seen')
const must = (ok, message) => { if (!ok) throw new Error(message) }

let w
try {
  await (await app.attach()).js('window.planaria.desktop.show(' + JSON.stringify(owner.id) + ')')
  w = await app.profileWindow()
  await w.js('window.planaria.products.add()')
  await w.js('location.reload()')
  await w.until('document.querySelector("[data-product-row]")', 'the product')
  if (!await w.js('!!document.querySelector("[data-part=creatives]")')) await w.click(undefined, '.product-row .fold')
  await w.until('document.querySelector("[data-part=social] small")?.innerText === "未连接"', 'the state before connecting')
  await w.shot('menu-before')
  // Every part opens as a page over the whole window, and no state in the menu is cut, however long it is.
  const menuFits = () => w.js('[...document.querySelectorAll("[data-part] small")].every(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= el.closest("button").getBoundingClientRect().right)')
  must(await menuFits(), 'A state in the menu is cut')
  await w.js('{ const el = document.querySelector("[data-part=numbers] small"); el.dataset.was = el.textContent; el.firstChild.data = "Counting, reading not set up" }; void 0')
  must(await menuFits(), 'A long state in the menu is cut')
  await w.js('document.querySelector("[data-part=numbers]").scrollIntoView({ block: "center" })')
  await w.shot('menu-long')
  await w.js('{ const el = document.querySelector("[data-part=numbers] small"); el.firstChild.data = el.dataset.was }; void 0')
  for (const part of ['analysis', 'tasks', 'version', 'resources', 'creatives', 'social', 'ads', 'numbers']) {
    await w.click(undefined, '[data-part=' + part + ']')
    await w.until('!!document.querySelector("dialog.product-page[open]")', part)
    const box = await w.js('(() => { const r = document.querySelector("dialog.product-page[open]").getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom].map(Math.round) })()')
    must(box.every(side => side === 0), part + ' does not fill the window: ' + box)
    await w.shot('page-' + part)
    await w.click(undefined, 'dialog.product-page[open] header [data-window=close]')
    await w.until('!document.querySelector("dialog.product-page[open]")', part + ' closed')
  }

  await w.click(undefined, '[data-part=creatives]')
  await w.click(undefined, '[data-action=sign-in-floniks]')
  await w.until('document.querySelector(".growth select[name=model]")?.options.length === 2', 'the models')
  await w.until('document.querySelector("[data-option=image_size]")', 'the choices of the model')
  await w.choose('.growth select[data-option=image_size]', '1')
  await w.type('.growth textarea[name=prompt]', '一只纸风筝飞过安静的海湾')
  await w.shot('make')
  await w.click(undefined, '[data-action=make]')
  await w.until('document.querySelector(".growth-grid img")?.naturalWidth > 0', 'the picture')
  must(/80 积分/.test((await app.asked()).at(-1)), 'The question does not name the exact price')
  await w.shot('creatives')

  await w.click('发帖', '.growth-grid button')
  await w.until('document.querySelector(".growth-paper .growth-media img")?.naturalWidth > 0', 'the picture in the new post')
  // Without an account the post can be kept. Connecting is on the page for accounts.
  await w.type('.growth textarea[name=post]', '先写好，回头再发')
  await w.click(undefined, '[data-action=save-draft]')
  await w.until('document.querySelector("[data-draft]")', 'the draft')
  must(await w.js('document.querySelector("[data-action=post]").disabled'), 'A post without an account can be sent')
  await w.shot('draft')
  await w.click(undefined, '[data-action=open-draft]')
  await w.click(undefined, '[data-action=to-accounts]')
  must(await w.js('!document.querySelector(".growth textarea")'), 'The page for accounts also writes posts')
  await w.until('!document.querySelector("[data-action=connect-x]")?.disabled', 'the networks that are open')
  must(await w.js('!document.querySelector("[data-action=connect-linkedin]") && !document.querySelector(".growth input")'), 'A network without an app can be connected, or something must be pasted')
  await w.shot('connect')
  await w.click(undefined, '[data-action=connect-x]')
  await w.until('document.querySelector("[data-network=x][data-on=true] [data-account] input")?.checked', 'the X account')
  must(await w.js('document.querySelectorAll("[data-connect] li[data-network]").length') === 6, 'The networks are gone after the first account')
  await w.until('!document.querySelector("[data-action=connect-bluesky]")?.disabled', 'the networks again')
  await w.shot('accounts')
  await w.click(undefined, '[data-action=connect-bluesky]')
  await w.until('document.querySelector("[data-network=bluesky][data-on=true] [data-account] input")?.checked', 'the Bluesky account')
  await w.shot('channels')
  await w.click(undefined, '[data-action=write-post]')
  await w.until('document.querySelectorAll("[data-post-to]").length === 2', 'both accounts in the post')
  await w.until('document.querySelector(".growth textarea[name=post]").value === "先写好，回头再发" && document.querySelector(".growth-paper .growth-media img")?.naturalWidth > 0', 'the words and the picture after connecting')
  if (writes) {
    await w.click(undefined, '[data-action=suggest]')
    await w.until('document.querySelectorAll("[data-idea]").length === 3', 'the suggested posts')
    await w.shot('ideas')
    await w.click(undefined, '[data-idea]:first-child [data-action=use-idea]')
    await w.until('document.querySelector(".growth textarea[name=post]").value === ' + JSON.stringify(ideas[0].text), 'the chosen draft in the post')
    must(!(await seen()).posts.length, 'A suggestion was posted')
    await w.js('(() => { const el = document.querySelector(".growth textarea[name=post]"); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true })) })()')
  }
  await w.type('.growth textarea[name=post]', '周末去放风筝吧 https://kite.example/')
  await w.shot('post')
  await w.click(undefined, '[data-action=post]')
  await w.until('document.querySelectorAll(".growth-list li[data-status=sent]").length === 2', 'the posts')
  const question = (await app.asked()).at(-1)
  must(question.includes('周末去放风筝吧') && question.includes('$0.20'), 'The question does not show the post and its price')

  // A scheduled post goes out by the app's own clock, without a second question.
  await w.type('.growth textarea[name=post]', '这一条是定时发的')
  await w.choose('.growth select[name=when]', 'at')
  const at = new Date(Math.ceil((Date.now() + 65_000) / 60_000) * 60_000), two = n => String(n).padStart(2, '0')
  // A date field takes no typed text at once, so it is set the way React sees it.
  await w.js('(() => { const el = document.querySelector(".growth input[name=at]"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ' + JSON.stringify(at.getFullYear() + '-' + two(at.getMonth() + 1) + '-' + two(at.getDate()) + 'T' + two(at.getHours()) + ':' + two(at.getMinutes())) + '); el.dispatchEvent(new Event("input", { bubbles: true })) })()')
  await w.click(undefined, '[data-post-to=x]')
  await w.click(undefined, '[data-action=post]')
  await w.until('document.querySelectorAll(".growth-list li[data-status=scheduled]").length === 1', 'the scheduled post')
  await w.shot('scheduled')
  const questions = (await app.asked()).length
  await w.click(undefined, '[data-shelf=sent]')
  for (let i = 0; i < 40 && (await seen()).posts.length < 3; i++) await new Promise(done => setTimeout(done, 5000))
  await w.until('document.querySelectorAll(".growth-list li[data-status=sent]").length === 3', 'the scheduled post going out')
  must((await seen()).posts[2][2] >= at.getTime(), 'The post went out too early')
  must((await app.asked()).length === questions, 'A scheduled post was asked for twice')
  await w.shot('posts')

  await w.click(undefined, '.growth header [data-window=close]')
  await w.click(undefined, '[data-part=ads]')
  await w.until('document.querySelector(".growth [data-platform]")', 'the ads')
  must(!await w.js('!!document.querySelector("[data-growth-tab]")'), 'Ads share a window with the creatives')
  await w.click(undefined, '[data-platform=tiktok]')
  await w.click(undefined, '[data-action=sign-in-tiktok]')
  await w.click(undefined, '[data-action=ad-places]')
  await w.choose('.growth select[name=account]', '7001'); await w.choose('.growth select[name=page]', 'tt-1')
  await w.click(undefined, '[data-action=link-ads]')
  await w.until('document.querySelector("[data-action=create-test]")?.disabled', 'the TikTok form, which needs a video')
  await w.shot('tiktok')
  await w.click(undefined, '[data-platform=meta]')
  await w.click(undefined, '[data-action=sign-in-meta]')
  await w.click(undefined, '[data-action=ad-places]')
  await w.choose('.growth select[name=account]', '1001'); await w.choose('.growth select[name=page]', '2001')
  await w.click(undefined, '[data-action=link-ads]')
  for (const [name, value] of Object.entries({ name: '风筝首测', link: 'https://kite.example/', headline: '纸风筝', countries: 'SG, US', budget: '200', stop: '1.5' })) await w.type('.growth input[name=' + name + ']', value)
  await w.type('.growth textarea[name=text]', '这个周末，去海边放风筝。')
  await w.js('(() => { const el = document.querySelector(".growth select[name=creative]"); el.value = el.options[1].value; el.dispatchEvent(new Event("change", { bubbles: true })) })()')
  await w.shot('ad-form')
  await w.click(undefined, '[data-action=create-test]')
  await w.until('document.querySelector("[data-action=start-test]")', 'the prepared test')
  must(!(await seen()).tools.some(([name]) => name === 'ads_activate_entity'), 'Preparing already started the ad')
  await w.click(undefined, '[data-action=start-test]')
  await w.until('document.querySelector("[data-test][data-state=started]")', 'the running test')
  must((await app.asked()).at(-1).includes('200'), 'The question does not name the amount')
  await w.click(undefined, '[data-action=read-test]')
  await w.until('document.querySelector("[data-verdict=stop]")', 'the stop line')
  await w.shot('ad-running')
  await w.click(undefined, '.growth header [data-window=close]')
  await w.until('document.querySelector("[data-part=ads] small")?.innerText === "1 个投放中"', 'the state of the ads in the menu')
  await w.shot('menu-after')
  await w.click(undefined, '[data-part=ads]')
  await w.click(undefined, '[data-action=pause-test]')
  await w.until('document.querySelector("[data-test][data-state=paused]")', 'the paused test')

  const { tools, posts, uploads, scopes, unknown } = await seen()
  must(tools.filter(([name]) => name === 'single_task').length === 1 && uploads.length === 3, 'Uploaded ' + uploads.length + ' files')
  must(scopes['floniks.com'] === 'mcp.pixify' && scopes['x.com'].includes('tweet.write') && !/dm|follows|like/.test(scopes['x.com']) && !/catalog|instagram/.test(scopes['mcp.facebook.com']), 'More permissions than needed: ' + JSON.stringify(scopes))
  must(posts.map(([network]) => network).sort().join() === 'bluesky,bluesky,x' && posts.find(([network]) => network === 'x')[1].made_with_ai === true, 'Posts were not sent once per account')
  must(!(await systemBrowser(app)).length, 'The system’s default browser was used')
  must(!unknown.some(url => /floniks|x\.com|bsky|plc|planaria|tiktok|facebook/.test(url)), 'A real address was reached: ' + unknown)
  const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(f => f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)])
  for (const file of files(owner.root).filter(f => f.endsWith('.json') || f.endsWith('.bin'))) must(!/x-token|x-again|bluesky-token|bluesky-again|floniks-token|tiktok-token|meta-token/.test(readFileSync(file, 'latin1')), 'A key is readable in ' + file)
  console.log('PASS  creatives, posts and an ad test (Floniks, X, Bluesky, TikTok and Meta are stand-ins)')
} catch (error) {
  console.log('FAIL  ' + error.message)
  await w?.shot('failed').catch(() => {})
  console.log(app.log().slice(-1200))
  process.exitCode = 1
} finally { await app.close() }

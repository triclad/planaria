// Starts the real Planaria window for the website's pictures: light theme, scale 2, an empty home folder, and the example
// product 出门清单 in the wanted language. Languages: zh (Simplified), tw (Traditional), en.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { worlds } from '../blog-video/worlds.mjs'
import { speak, typed } from './words.mjs'

export const app0 = resolve(process.env.PLANARIA_APP), shots = resolve(process.argv[2]), lang = process.argv[3], say = typed[lang]
if (!say) throw new Error('Languages: zh, tw, en')
const code = { zh: 'zh-CN', tw: 'zh-TW', en: 'en' }[lang]
const { launch } = await import(pathToFileURL(join(app0, 'scripts/drive-app.mjs')))
const locales = join(app0, 'src/main/domain/locales'), catalog = {}
for (const file of readdirSync(locales)) if (!/^import \{/m.test(readFileSync(join(locales, file), 'utf8'))) for (const words of Object.values(await import(pathToFileURL(join(locales, file))))) for (const [key, text] of Object.entries(words)) if (!catalog[key] || file === 'app.ts') catalog[key] = text
export const t = key => { if (!catalog[key]) throw new Error('The app has no words for: ' + key); return lang === 'en' ? key : catalog[key][lang === 'zh' ? 0 : 1] }

// Its path shows in the pictures. It must be new, so nothing of a real person is in them.
export const home = process.argv[4] ? resolve(process.argv[4]) : mkdtempSync(join(tmpdir(), 'planaria-shots-'))
if (process.argv[4]) { mkdirSync(home, { recursive: true }); if (readdirSync(home).length) throw new Error(home + ' is not empty') }
export const work = join(home, 'planaria/workspaces/packing-list/bootstrap'), cloud = join(home, 'stand-in')
mkdirSync(cloud); mkdirSync(join(home, 'app-data')); mkdirSync(shots, { recursive: true })
writeFileSync(join(home, 'app-data/language.json'), JSON.stringify({ setting: code }))
const tool = join(home, 'app-data/publish/tools/wrangler'), dist = join(tool, 'node_modules/wrangler/wrangler-dist')
mkdirSync(dist, { recursive: true })
writeFileSync(join(dist, '../package.json'), '{"version":"4.151.3"}')
writeFileSync(join(tool, 'runtime.cjs'), 'process.defaultApp = true\n')
// Answers in the format of Cloudflare's tool. Nothing leaves this computer.
writeFileSync(join(dist, 'cli.js'), `const fs = require('fs'), path = require('path'); const args = process.argv.slice(2), at = name => path.join(${JSON.stringify(cloud)}, name)
const project = args[args.indexOf('--project-name') + 1]
if (args[0] === 'whoami') console.log(JSON.stringify({ loggedIn: true, accounts: [{ id: 'a'.repeat(32), name: ${JSON.stringify(say.account)} }] }))
else if (args[2] === 'list') console.log(JSON.stringify(fs.existsSync(at('sites')) ? fs.readdirSync(at('sites')).map(name => ({ 'Project Name': name, 'Project Domains': name + '.pages.dev' })) : []))
else if (args[2] === 'create') { fs.mkdirSync(at('sites/' + args[3]), { recursive: true }); console.log('Successfully created') }
else if (args[1] === 'deploy') { const to = at('sites/' + project); fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(args[2], to, { recursive: true }); fs.writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({ type: 'pages-deploy', pages_project: project }) + '\\n') }
else process.exitCode = 1
`)
export const put = (change = s => s, folder = work) => { for (const file of readdirSync(join(import.meta.dirname, 'example'))) writeFileSync(join(folder, file === 'gitignore' ? '.gitignore' : file), change(speak(readFileSync(join(import.meta.dirname, 'example', file), 'utf8'), lang), file)) }

/** Other stand-ins, from tools/blog-video/worlds.mjs. */
export const world = process.env.WORLD && worlds[process.env.WORLD]({ home, app0, lang: code, cloud, site: 'packing-list-demo', appId: 'app.packinglist.mobile' })
const env = { SHELL: '/bin/bash', ...world?.env }; for (const k of Object.keys(process.env)) if (/CLAUDE|ANTHROPIC|TOKEN|SECRET|KEY|^GIT_|^CCR|^NODE_OPTIONS/i.test(k)) env[k] = undefined
process.chdir(app0)
export const app = await launch({ command: createRequire(join(app0, 'x.js'))('electron'), args: ['--no-sandbox', ...(process.env.PLANARIA_PASSWORD_STORE ? ['--password-store=' + process.env.PLANARIA_PASSWORD_STORE] : []), '--lang=' + (lang === 'en' ? 'en-US' : code), '--force-device-scale-factor=2', '.'], home, shots, env, answer: 'approve' })
export const electron = script => app.main.evaluate(`(async () => { const e = process.getBuiltinModule("module").createRequire(${JSON.stringify(join(app0, 'x.js'))})("electron"); ${script} })()`)
await electron(`const fs = process.getBuiltinModule('fs'), path = process.getBuiltinModule('path'), real = e.net.fetch.bind(e.net)
  e.net.fetch = async (u, o) => { const url = new URL(u); if (!url.hostname.endsWith('.pages.dev')) return real(u, o)
    const file = path.join(${JSON.stringify(cloud)}, 'sites', url.hostname.slice(0, -10), url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname)
    return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response('', { status: 404 }) }`)
// The fictional sample numbers follow from a candidate's ID. Fixed IDs keep the numbers the same in every run.
await app.main.evaluate(`(() => { const crypto = process.getBuiltinModule('crypto'), real = crypto.randomUUID, ids = ['fd4f0862-4a3c-45f3-9d41-88d0991c65ea', 'fc1f91b9-d5ff-43c8-8d0c-ec7fb9068655']
  crypto.randomUUID = (...a) => ids.length && new Error().stack.split('\\n')[2].includes('addCandidate') ? ids.shift() : real(...a) })()`)
await world?.ready(app)
export let w = await app.attach(); await w.see(t('Product journey'))
export const size = (width, height, which = 0) => electron(`const b = e.BrowserWindow.getAllWindows().sort((a, b) => a.id - b.id).at(${which}); b.setMenuBarVisibility(false); b.setContentBounds({ x: 0, y: 0, width: ${width}, height: ${height} })`).then(() => pause(500))
await size(1180, 737)
await w.choose(`footer select[aria-label="${t('Theme')}"]`, 'light')

/** A profile of its own, which the pages about accounts need. */
export async function profile() { await w.js('window.planaria.desktop.create(' + JSON.stringify(say.studio) + ')'); w = await app.profileWindow(); await w.see(t('Product journey')); await size(1180, 737, -1); return w }
/** The example product through the app's own form. */
export async function product(folder) {
  await w.click(undefined, '.tree .group:last-child button.icon'); await w.until('document.querySelector("dialog.new-product input[name=slug]")', 'the form')
  await w.click(undefined, 'dialog.new-product input[value=webapp]'); await w.type('input[name=name]', say.first); await w.type('input[name=slug]', 'packing-list')
  if (await w.js('document.querySelector("select[name=agent]").value')) await w.choose('select[name=agent]', '')
  await w.click(undefined, 'dialog.new-product button[type=submit]'); await w.until('!document.querySelector("dialog.new-product")', 'the product', 40); await w.see(t('Run tests'), 40)
}
export const areas = {}
/** A picture of the whole window, and where its open panel is, so pictures.py can cut it out. */
export async function shot(name, selector, win = w) {
  await win.js('document.activeElement?.blur()'); await win.session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await pause(400)
  if (selector) areas[name] = JSON.parse(await win.js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify([r.x, r.y, r.width, r.height]) })()`))
  await win.shot(name)
  renameSync(join(shots, String(win.count).padStart(2, '0') + '-' + name + '.png'), join(shots, name + '.png'))
}
export const save = async () => { writeFileSync(join(shots, 'areas' + (process.env.WORLD ? '-' + process.env.WORLD : '') + '.json'), JSON.stringify(areas, null, 1)); world?.stop?.(); await app.close() }

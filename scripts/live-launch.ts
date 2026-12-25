// A real launch of one product with the launch guide, without the rest of the app: rehearsal first, then the website
// on Cloudflare with visit counting. The owner signs in on another device with the code this prints. Bundle and run:
//   node_modules/.bin/rolldown scripts/live-launch.ts --platform node --format cjs -e electron -o /tmp/live-launch.cjs
//   xvfb-run -a node_modules/.bin/electron --no-sandbox /tmp/live-launch.cjs <product> <results> <site> '<analytics JSON>'
// Everything here is real: the build, the local server, wrangler, Cloudflare, the public address and the test visit.
// The approval question is answered yes by this script, because the owner asked for this launch in the chat.
import { app, net } from 'electron'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseAnalytics } from '../src/main/domain/analytics'
import { translate } from '../src/main/domain/language'
import { publishMessages } from '../src/main/domain/locales/publish'
import { runCommand } from '../src/main/publish/commands'
import { wranglerArgs } from '../src/main/publish/tool'
import { systemFetch, visitSite } from '../src/main/publish/desktop'
import { PublishGuide } from '../src/main/publish/guide'
import { gitWithEnv } from '../src/main/workspaces/worktrees'

const [productArg, outArg, site, choiceArg] = process.argv.slice(-4)
const product = resolve(productArg), out = resolve(outArg)
const analytics = parseAnalytics(JSON.parse(choiceArg))
mkdirSync(out, { recursive: true })
const lines: string[] = []
const say = (line: string) => { lines.push(line); console.log(line); writeFileSync(join(out, 'results.txt'), lines.join('\n') + '\n') }
const zh = (key: string, params?: Record<string, string | number>) => translate('zh-CN', publishMessages, key, params)

app.on('window-all-closed', () => { /* the launch decides when to end */ })
app.whenReady().then(async () => {
  const root = join(out, 'guide')
  const target = { product: 'packing-list', name: '出门清单', addedAt: new Date(0).toISOString(), cwd: product, starter: false }
  const guide = new PublishGuide({
    env: process.env, node: process.execPath, root, git: gitWithEnv(process.env), fetch: systemFetch((input, init) => net.fetch(input as string, init)),
    approve: async (title, detail) => { say('确认框：' + title + ' / ' + detail.replace(/\n/g, ' / ') + ' → 继续'); return true },
    open: async url => { say('打开：' + url) }, changed() {}, visit: visitSite, text: zh
  })
  const show = (name: string, view: Awaited<ReturnType<PublishGuide['start']>>) => {
    say('\n## ' + name)
    for (const step of view.steps) say(`- ${step.state === 'done' ? '✓' : step.state} ${zh(step.title)}${step.note ? '：' + zh(step.note.text, step.note.params) : ''}`)
    if (view.stop) say('停在：' + view.stop.code + ' ' + JSON.stringify(view.stop.params ?? {}))
    if (view.measured) say('统计：' + view.measured.state)
    if (view.url) say('网址：' + view.url)
  }
  guide.choose(target, 'rehearsal', { analytics })
  show('彩排', await guide.start(target, 'rehearsal'))
  if (process.env.REHEARSE_ONLY) { guide.close(); app.exit(0); return }
  guide.choose(target, 'cloudflare', { site, hidden: true })
  let view = await guide.start(target, 'cloudflare')
  show('网站（登录前）', view)
  if (process.env.PREPARE_ONLY) { guide.close(); app.exit(0); return }
  if (view.stop?.code === 'signin') {
    // A device code lasts 5 minutes. Ask for a new one until the owner signs in, for at most 30 minutes.
    const until = Date.now() + 30 * 60_000
    const poll = setInterval(() => {
      const device = guide.view(target, 'cloudflare').device
      if (device) writeFileSync(join(out, 'code.txt'), device.url + ' ' + device.code + ' ' + new Date().toISOString() + '\n')
    }, 1000)
    while (Date.now() < until) {
      try { view = await guide.signIn(target, true) } catch (error) { say('登录没完成：' + String(error).slice(0, 200)); continue }
      if (view.stop?.code !== 'signin') break
    }
    clearInterval(poll)
    show('网站', view)
  }
  // Leave this machine signed out of the owner's Cloudflare account.
  const tool = join(root, 'tools', 'wrangler')
  if (readdirSync(tool, { withFileTypes: true }).length) {
    const { code } = await runCommand(process.execPath, wranglerArgs(tool, ['logout']), { cwd: out, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 60_000, log: () => {} })
    say('退出 Cloudflare：' + (code ? '失败' : '已退出'))
  }
  guide.close()
  app.exit(0)
}).catch(error => { console.error(error); app.exit(2) })

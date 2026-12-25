// Visit counting, walked in a real Electron window on a real product. Bundle and run:
//   node_modules/.bin/rolldown scripts/counting-walk.ts --platform node --format cjs -e electron -o /tmp/counting-walk.cjs
//   xvfb-run -a node_modules/.bin/electron --no-sandbox /tmp/counting-walk.cjs <product folder> <folder for results>
//
// Real: the launch guide's rehearsal (save, tests, build, tag, local server, compare), the hidden visitor window, the
// consent bar, the loader and every request the page makes. Stand-ins, named in the results: Google's and PostHog's
// scripts and collection addresses. This machine cannot reach them, so a local answer stands in for each, and only the
// online judgement (page views, test event, double counting) uses them. Nothing reaches a real analytics account.
import { app, BrowserWindow, net, session } from 'electron'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { judgeVisit, type AnalyticsChoice } from '../src/main/domain/analytics'
import { translate } from '../src/main/domain/language'
import { publishMessages } from '../src/main/domain/locales/publish'
import { PublishGuide } from '../src/main/publish/guide'
import { visitSite } from '../src/main/publish/desktop'
import { gitWithEnv } from '../src/main/workspaces/worktrees'

const [productArg, outArg] = process.argv.slice(-2)
const product = resolve(productArg), out = resolve(outArg)
mkdirSync(out, { recursive: true })
const lines: string[] = []
const say = (line: string) => { lines.push(line); console.log(line) }

// Stand-ins for the services. Each behaves like the real one in the one way the judgement reads: what it sends.
const standIns: Record<string, (url: URL) => string> = {
  'www.googletagmanager.com': url => url.pathname === '/gtag/js' ? `(function(){var w=window,id=${JSON.stringify(url.searchParams.get('id'))};
    function send(en){navigator.sendBeacon('https://region1.google-analytics.com/g/collect?v=2&tid='+id+'&en='+en+'&dl='+encodeURIComponent(location.href))}
    function handle(a){a=Array.prototype.slice.call(a);if(a[0]==='config')send('page_view');if(a[0]==='event')send(a[1])}
    var dl=w.dataLayer=w.dataLayer||[];dl.forEach(handle);var push=dl.push;dl.push=function(x){push.call(dl,x);handle(x)}})()`
    // A container with one Google Analytics tag for G-PACK1234. GTM-TWICE has a second one by mistake.
    : `(function(){var w=window,twice=${JSON.stringify(url.searchParams.get('id') === 'GTM-TWICE')};
    function send(en){navigator.sendBeacon('https://region1.google-analytics.com/g/collect?v=2&tid=G-PACK1234&en='+en)}
    send('page_view');if(twice)send('page_view');var dl=w.dataLayer=w.dataLayer||[];var push=dl.push;
    dl.push=function(x){push.call(dl,x);if(x&&x.event&&x.event.indexOf('gtm.')!==0)send(x.event)}})()`,
  'eu-assets.i.posthog.com': () => `(function(){var w=window,stub=w.posthog,cfg=stub._i[0][1];
    var real={capture:function(e,p){fetch(cfg.api_host+'/e/',{method:'POST',keepalive:true,body:JSON.stringify({event:e,properties:p||{}})})}};
    w.posthog=real;real.capture('$pageview');stub.forEach(function(c){real[c[0]].apply(real,c.slice(1))})})()`
}
const answer = (request: Request): Promise<Response> | Response => {
  const url = new URL(request.url)
  const script = standIns[url.hostname]
  if (script) return new Response(script(url), { headers: { 'content-type': 'text/javascript' } })
  if (/google-analytics\.com$|\.i\.posthog\.com$/.test(url.hostname)) return new Response(null, { status: 204 })
  return net.fetch(request, { bypassCustomProtocolHandlers: true })
}

app.on('session-created', created => { created.protocol.handle('https', answer) })
app.on('window-all-closed', () => { /* the walk decides when to end */ })
process.on('exit', code => console.log('exit', code))
app.whenReady().then(async () => {
  const root = mkdtempSync(join(tmpdir(), 'counting-walk-'))
  const git = gitWithEnv(process.env)
  let guide: PublishGuide | undefined
  const target = { product: 'packing-list', name: '出门清单', addedAt: new Date(0).toISOString(), cwd: product, starter: false }
  guide = new PublishGuide({
    env: process.env, node: process.execPath, root, git, fetch: (input, init) => net.fetch(input as string, init),
    approve: async () => true, open: async () => {}, changed() { if (process.env.WALK_DEBUG) console.log('changed', JSON.stringify(guide?.view(target, 'rehearsal').steps.map(s => s.id + ':' + s.state))) }, visit: visitSite,
    text: (key, params) => translate('zh-CN', publishMessages, key, params)
  })
  const choices: [string, AnalyticsChoice][] = [
    ['GA4', { provider: 'ga4', measurementId: 'G-PACK1234' }],
    ['GTM', { provider: 'gtm', containerId: 'GTM-PACK12', measurementId: 'G-PACK1234' }],
    ['GTM + PostHog', { provider: 'gtm', containerId: 'GTM-PACK12', measurementId: 'G-PACK1234', posthog: { projectKey: 'phc_' + 'p'.repeat(40), region: 'eu' } }],
    ['PostHog', { provider: 'posthog', projectKey: 'phc_' + 'p'.repeat(40), region: 'eu' }]
  ]
  let failures = 0
  for (const [name, choice] of choices) {
    say('\n## ' + name)
    guide.choose(target, 'rehearsal', { analytics: choice })
    const view = await guide.start(target, 'rehearsal')
    for (const step of view.steps) say(`- ${step.state === 'done' ? '✓' : step.state} ${translate('zh-CN', publishMessages, step.title)}${step.note ? '：' + translate('zh-CN', publishMessages, step.note.text, step.note.params) : ''}`)
    if (view.stop || view.measured?.state !== 'rehearsed') { failures++; say('  停在：' + JSON.stringify(view.stop)); continue }
    say('  彩排（真跑，离线）：' + view.measured.state)
    // The same window, this time with the stand-ins answering: what the live site would send.
    const visit = await visitSite(view.url!, { nonce: 'walk' + name.toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(8, '0').slice(0, 8), offline: false, signal: new AbortController().signal })
    const verdict = judgeVisit(choice as Exclude<AnalyticsChoice, { provider: 'none' }>, visit, true)
    say(`  线上判断（替身服务）：同意条 ${visit.banner}，同意前请求 ${visit.before.length} 个，同意后 ${visit.after.length} 个 → ${JSON.stringify(verdict)}`)
    if (!verdict.ok) failures++
    if (name === 'GA4') {
      // A picture of what a first-time visitor sees, for the tutorial.
      const partition = 'walk-shot'
      const win = new BrowserWindow({ show: true, width: 420, height: 760, webPreferences: { partition, sandbox: true } })
      await win.loadURL(view.url!)
      await new Promise(done => setTimeout(done, 1500))
      writeFileSync(join(out, 'consent-bar.png'), (await win.webContents.capturePage()).toPNG())
      win.destroy()
      await session.fromPartition(partition).clearStorageData()
    }
  }

  say('\n## 一次访问被统计两次（替身容器里多了一个 GA4 代码）')
  guide.choose(target, 'rehearsal', { analytics: { provider: 'gtm', containerId: 'GTM-TWICE', measurementId: 'G-PACK1234' } })
  const twice = await guide.start(target, 'rehearsal')
  const visit = await visitSite(twice.url!, { nonce: 'walktwice', offline: false, signal: new AbortController().signal })
  const verdict = judgeVisit({ provider: 'gtm', containerId: 'GTM-TWICE', measurementId: 'G-PACK1234' }, visit, true)
  say('  ' + JSON.stringify(verdict))
  if (verdict.ok || verdict.problem !== 'double-count') failures++

  say('\n## 网站里已有 GA4 代码时改用 GTM')
  writeFileSync(join(product, 'index.html'), (await import('node:fs')).readFileSync(join(product, 'index.html'), 'utf8')
    .replace('</head>', '<script async src="https://www.googletagmanager.com/gtag/js?id=G-PACK1234"></script></head>'))
  const stopped = await guide.start(target, 'rehearsal')
  say('  ' + JSON.stringify(stopped.stop))
  if (stopped.stop?.code !== 'double-tag') failures++
  // The guide saved this change as a version of the product: walk a disposable copy, never the real one.

  say('\n' + (failures ? failures + ' 项没通过' : '全部通过'))
  writeFileSync(join(out, 'results.txt'), lines.join('\n') + '\n')
  guide.close()
  app.exit(failures ? 1 : 0)
}).catch(error => { console.error(error); app.exit(2) })

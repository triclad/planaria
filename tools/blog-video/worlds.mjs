// The outside world of the lessons and pictures that need accounts. Everything here answers on this computer: no request
// reaches Google, GitHub, Cloudflare or Google Play, nothing is ordered or uploaded, and no real account is used.
// Based on the app's own walks (scripts/guided-walk.mjs, infrastructure-walk.mjs, domain-walk.mjs, walkthrough.mjs).
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const from = file => import(pathToFileURL(file))
const quote = text => "'" + text.replaceAll("'", "'\\''") + "'"
const serve = answer => new Promise(done => { const s = createServer(answer); s.listen(0, '127.0.0.1', () => done('http://127.0.0.1:' + s.address().port + '/')); s.unref() })
/** Both of the app's network paths end at a local server for the addresses that match; the address travels in a header. */
const redirect = (app, app0, match, server, refuse) => app.main.evaluate(`(() => { const { net } = process.getBuiltinModule('module').createRequire(${JSON.stringify(app0 + '/x.js')})('electron')
  for (const owner of [globalThis, net]) { const real = owner.fetch.bind(owner); owner.fetch = (input, init = {}) => { const url = new URL(input)
    if (${match}.test(url.hostname)) return real(${JSON.stringify(server)}, { ...init, headers: { ...init.headers, 'x-stand-in': url.href } })
    ${refuse ? "if (!/^(?:127\\.0\\.0\\.1|localhost)$/.test(url.hostname)) return Promise.reject(new TypeError('fetch failed'))" : ''}
    return real(input, init) } } })()`)

const mina = 'mina@kite.example'
export const worlds = {
  /** Google Cloud and GitHub before anything is set up, a Chrome of our own and an agent with a fixed list of moves. */
  guided({ home, app0, lang = 'zh-CN', scale = 2 }) {
    const tools = join(home, '.local', 'bin'), world = join(home, '.world'), stand = join(app0, 'scripts/guided-stand-ins')
    for (const dir of [tools, world]) mkdirSync(dir, { recursive: true })
    const program = (name, command, dir = tools) => { mkdirSync(dir, { recursive: true }); const file = join(dir, name); writeFileSync(file, '#!/bin/sh\nPLANARIA_WALK_WORLD=' + quote(world) + '\nexport PLANARIA_WALK_WORLD\nexec ' + command + ' "$@"\n'); chmodSync(file, 0o755); return file }
    const node = quote(process.execPath) + ' --disable-warning=ExperimentalWarning --experimental-strip-types '
    for (const name of ['gh', 'gcloud']) program(name, node + quote(join(stand, 'tool.mjs')) + ' ' + name)
    program('terraform', 'false')
    const chrome = program('stand-in-chrome', 'env STAND_IN_LANG=' + lang + ' ' + [createRequire(app0 + '/x.js')('electron'), '--no-sandbox', '--force-device-scale-factor=' + scale, join(import.meta.dirname, 'chrome.cjs')].map(quote).join(' '))
    const cloud = () => JSON.parse(readFileSync(join(world, 'cloud.json'), 'utf8'))
    writeFileSync(join(world, 'cloud.json'), JSON.stringify({ account: mina, login: 'mina-kite', terms: false, scopes: 'gist, read:org, repo, workflow', changes: [], projects: [], robots: [], repos: [] }))
    let job = 0
    const w = {
      env: { PATH: [tools, '/usr/bin', '/bin'].join(':'), PLANARIA_CHROME: chrome },
      async ready(app) {
        const google = await serve((req, res) => {
          const url = new URL(String(req.headers['x-stand-in'])), who = Buffer.from(/^Bearer stand-in-(.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '', 'base64url').toString()
          const json = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
          if (!who) return json({}, 401)
          if (url.pathname.endsWith('/userinfo')) return json({ email: who, email_verified: true })
          if (url.hostname.startsWith('iamcredentials')) {
            const robot = /serviceAccounts\/(.+):generateAccessToken$/.exec(url.pathname)[1]
            return cloud().robots.find(([id]) => id === robot)?.[1].includes('user:' + who + ' roles/iam.serviceAccountTokenCreator')
              ? json({ accessToken: 'stand-in-' + Buffer.from(robot).toString('base64url'), expireTime: new Date(Date.now() + 6e5).toISOString() }) : json({}, 403)
          }
          if (url.hostname.startsWith('cloudresourcemanager')) return json({ projects: cloud().projects.map(([projectId]) => ({ projectId, displayName: projectId.startsWith('planaria-records') ? 'Planaria records' : 'Planaria products', state: 'ACTIVE' })) })
          const list = existsSync(join(world, 'analytics.json')) ? JSON.parse(readFileSync(join(world, 'analytics.json'), 'utf8')) : {}
          if (url.pathname.endsWith('/accountSummaries')) return json(list.email === who && list.editor ? { accountSummaries: [{ propertySummaries: [{ property: 'properties/4100200', displayName: 'Demo site' }] }] } : {})
          if (url.pathname.endsWith('/dataStreams')) return json({ dataStreams: [] })
          json({}, 404)
        })
        await redirect(app, app0, '/\\.googleapis\\.com$/', google, true)
      },
      /** The agent goes into the profile's own folder of programs, which comes first: no real agent of this computer starts. */
      agent() { const all = join(home, 'app-data', 'profiles'); program('claude', node + quote(join(stand, 'agent.mjs')), join(all, readdirSync(all)[0], 'bin')) },
      /** The person's hand in the browser window. */
      async person(...acts) {
        const id = ++job, answer = join(world, 'hand-' + id + '.json')
        writeFileSync(join(world, 'hand.new'), JSON.stringify({ id, acts })); renameSync(join(world, 'hand.new'), join(world, 'hand.json'))
        for (let i = 0; i < 400 && !existsSync(answer); i++) await pause(50)
        if (!existsSync(answer)) throw new Error('No browser window: ' + JSON.stringify(acts))
        await pause(20)
        const said = JSON.parse(readFileSync(answer, 'utf8'))
        if (String(said).startsWith('FAILED')) throw new Error('In the browser: ' + said)
        return said
      },
      startAway() { writeFileSync(join(world, 'start-away'), '') },
      stop() { writeFileSync(join(world, 'stop'), '') }
    }
    return w
  },

  /** Four accounts that say yes, for the page where they are all ready. */
  accounts({ home, app0 }) {
    const tools = join(home, 'tools'), club = 'a'.repeat(32), node = process.execPath
    mkdirSync(tools, { recursive: true })
    const common = `const fs = require('fs'), path = require('path'); const args = process.argv.slice(2), line = args.join(' ')
const load = f => { try { return JSON.parse(fs.readFileSync(f)) } catch { return {} } }, store = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)) }
const end = (text, code = 0) => { if (text) console.log(text); process.exit(code) }
`
    const program = (name, body) => { const file = join(tools, name); writeFileSync(file, '#!' + node + '\n' + common + body); chmodSync(file, 0o755) }
    program('gh', `const file = path.join(process.env.GH_CONFIG_DIR, 'stand-in.json'), me = load(file)
if (line.startsWith('auth login')) { console.log('\\n! First copy your one-time code: KITE-2468\\nOpen this URL to continue in your web browser: https://github.com/login/device'); store(file, { active: 'mina-kite' }); setTimeout(() => end('✓ Logged in as mina-kite'), 200) }
else if (!me.active) end('You are not logged into any GitHub hosts. To log in, run: gh auth login', 1)
else if (line.startsWith('auth status')) end('github.com\\n  ✓ Logged in to github.com account mina-kite (keyring)\\n  - Active account: true')
else if (line.startsWith('api user --jq')) end('mina-kite')
else if (line.startsWith('api user/orgs')) end('kite-club')
else if (line.startsWith('api graphql')) end(JSON.stringify({ data: { viewer: { id: 'U_1', login: 'mina-kite', repositories: { nodes: [], pageInfo: { hasNextPage: false } } } } }))
else end('unknown: ' + line, 1)`)
    program('gcloud', `const dir = process.env.CLOUDSDK_CONFIG, file = path.join(dir, 'stand-in.json'), key = path.join(dir, 'application_default_credentials.json'), me = load(file), token = 'stand-in'
const page = () => console.log('Your browser has been opened to visit:\\n\\n    https://accounts.google.com/o/oauth2/auth?response_type=code&client_id=stand-in&state=s\\n\\n')
if (line.startsWith('auth login')) { page(); store(file, { active: '${mina}' }); setTimeout(() => end('You are now logged in as [${mina}].'), 200) }
else if (line.startsWith('auth application-default login')) { page(); store(key, { type: 'authorized_user' }); setTimeout(() => end('Credentials saved'), 200) }
else if (line.startsWith('auth list --filter')) end(me.active ?? '')
else if (line.startsWith('auth list')) end(me.active ? me.active + '\\tACTIVE' : '')
else if (/print-access-token/.test(line)) end(token)
else end('ok')`)
    return {
      env: { PATH: [tools, '/usr/bin', '/bin'].join(':') },
      async ready(app) {
        const google = await serve((req, res) => {
          const url = new URL(String(req.headers['x-stand-in'])), json = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
          if (url.pathname.endsWith('/userinfo')) return json({ email: mina, email_verified: true })
          if (url.hostname.startsWith('cloudresourcemanager')) return json({ projects: [{ projectId: 'mina-products', displayName: 'My products', state: 'ACTIVE' }] })
          if (url.pathname.endsWith('/accountSummaries')) return json({ accountSummaries: [{ propertySummaries: [{ property: 'properties/4100200', displayName: 'Packing list' }] }] })
          if (url.pathname.endsWith('/dataStreams')) return json({ dataStreams: [{ webStreamData: { measurementId: 'G-EXAMPLE12' } }] })
          json({}, 404)
        })
        await redirect(app, app0, '/\\.googleapis\\.com$/', google, true)
        await app.main.evaluate(`(() => { const { shell } = process.getBuiltinModule('module').createRequire(${JSON.stringify(app0 + '/x.js')})('electron'); shell.openExternal = async () => {} })()`)
      },
      /** Cloudflare's tool, in the place where Planaria keeps it for this profile. */
      cloudflare(name) {
        const all = join(home, 'app-data', 'profiles'), tool = join(all, readdirSync(all).find(n => existsSync(join(all, n, 'home'))), 'publish', 'tools', 'wrangler'), dist = join(tool, 'node_modules', 'wrangler', 'wrangler-dist')
        mkdirSync(dist, { recursive: true }); writeFileSync(join(dist, '..', 'package.json'), '{"version":"4.151.3"}'); writeFileSync(join(tool, 'runtime.cjs'), 'process.defaultApp = true\n')
        writeFileSync(join(dist, 'cli.js'), common + `const file = path.join(process.env.HOME, '.stand-in-wrangler.json'), me = load(file)
if (args[0] === 'login') { console.log('Visit this link to authenticate: https://dash.cloudflare.com/oauth2/auth?response_type=code&state=s\\n'); store(file, { email: '${mina}' }); setTimeout(() => end('Successfully logged in.'), 200) }
else if (args[0] === 'whoami') end(JSON.stringify(me.email ? { loggedIn: true, email: me.email, accounts: [{ id: '${club}', name: ${JSON.stringify(name)} }] } : { loggedIn: false }), me.email ? 0 : 1)
else end('[]')`)
      }
    }
  },

  /** Cloudflare as a shop for domains. `site` is already online at the stand-in of standin.mjs, in `cloud`/sites. */
  domain({ app0, cloud, site, name = 'my-packing-list' }) {
    return {
      env: {},
      async ready(app) {
        const { FakeRegistrar, standInKey } = await from(join(app0, 'tests/helpers/registrar.mjs'))
        const fake = this.fake = new FakeRegistrar({ account: 'a'.repeat(32), site, host: site + '.pages.dev' })
        this.key = standInKey; fake.taken = new Set([name + '.com']); fake.pricing = { currency: 'USD', registration_cost: '8.20', renewal_cost: '12.20' }
        // Example prices, so that the list does not show the same number for every ending.
        for (const [end, first, later] of [['dev', '12.20', '12.20'], ['net', '11.80', '11.80'], ['org', '7.50', '10.10'], ['co', '26.00', '26.00'], ['io', '50.00', '50.00'], ['ai', '80.00', '80.00']])
          fake.rows[name + '.' + end] = { name: name + '.' + end, registrable: true, tier: 'standard', pricing: { currency: 'USD', registration_cost: first, renewal_cost: later } }
        const server = await serve(async (req, res) => {
          const url = new URL(String(req.headers['x-stand-in'])); let body = ''
          for await (const chunk of req) body += chunk
          let answer
          if (url.hostname === 'api.cloudflare.com') answer = await fake.fetch(url.href, { method: req.method, headers: { authorization: req.headers.authorization }, body: body || undefined })
          else {
            const pointed = fake.attached.includes(url.hostname) && [...fake.records.values()].flat().some(r => r.name === url.hostname && r.content === fake.host)
            const sub = url.hostname.endsWith('.pages.dev') ? url.hostname.slice(0, -10) : pointed ? site : ''
            const file = join(cloud, 'sites', sub || '-', url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname)
            answer = existsSync(file) ? new Response(readFileSync(file)) : new Response('', { status: 404 })
          }
          res.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/octet-stream' }); res.end(Buffer.from(await answer.arrayBuffer()))
        })
        await redirect(app, app0, '/(?:^|\\.)(?:cloudflare\\.com|pages\\.dev|' + name + '\\.[a-z]+)$/', server)
        await app.main.evaluate(`(() => { const { shell } = process.getBuiltinModule('module').createRequire(${JSON.stringify(app0 + '/x.js')})('electron'), real = shell.openExternal; shell.openExternal = async u => /oauth2/.test(u) ? real(u) : undefined })()`)
      }
    }
  },

  /** Google Play, and Android Studio's tools: a small made-up app file, signed for real with the key Planaria makes. */
  android({ home, app0, appId, guideRoot = join(home, 'app-data', 'publish') }) {
    const jdk = join(home, '.jdk'), sdk = join(home, 'Android', 'Sdk'), real = '/usr/lib/jvm/' + readdirSync('/usr/lib/jvm').find(n => existsSync(join('/usr/lib/jvm', n, 'bin/jarsigner')) && existsSync(join('/usr/lib/jvm', n, 'release')))
    mkdirSync(join(jdk, 'bin'), { recursive: true }); writeFileSync(join(jdk, 'release'), 'JAVA_VERSION="21.0.1"\n')
    const script = (name, text) => { writeFileSync(join(jdk, 'bin', name), '#!/bin/sh\n' + text + '\n'); chmodSync(join(jdk, 'bin', name), 0o755) }
    for (const name of ['keytool', 'jarsigner', 'jar']) script(name, 'unset JAVA_TOOL_OPTIONS\nexec ' + quote(join(real, 'bin', name)) + ' "$@"')
    script('java', 'unset JAVA_TOOL_OPTIONS\nexec ' + quote(process.execPath) + ' --disable-warning=ExperimentalWarning --experimental-strip-types ' + quote(join(import.meta.dirname, 'bundle.mjs')) + ' ' + quote(app0) + ' ' + quote(join(jdk, 'bin', 'jarsigner')) + ' ' + quote(appId))
    const w = {
      env: { JAVA_HOME: jdk, ANDROID_HOME: sdk },
      /** Android Studio appears: Planaria looks for these two folders. */
      install() { mkdirSync(join(sdk, 'licenses'), { recursive: true }); writeFileSync(join(sdk, 'licenses', 'android-sdk-license'), 'stand-in') },
      async ready(app) {
        const { FakePlay } = await from(join(app0, 'tests/helpers/play.mjs')), { gradleVersion } = await from(join(app0, 'src/main/publish/android-template.ts'))
        const lib = join(guideRoot, 'tools', 'gradle-' + gradleVersion, 'lib'); mkdirSync(lib, { recursive: true }); writeFileSync(join(lib, 'gradle-gradle-cli-main-' + gradleVersion + '.jar'), '')
        const play = this.play = new FakePlay(appId), server = await play.serve(), keyFile = join(home, 'service-account.json')
        writeFileSync(keyFile, play.keyFile)
        await app.main.evaluate(`(() => { const { shell, net, dialog } = process.getBuiltinModule('module').createRequire(${JSON.stringify(app0 + '/x.js')})('electron'), real = net.fetch.bind(net)
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${JSON.stringify(keyFile)}] }); shell.showItemInFolder = () => {}
          net.fetch = async (u, o) => ['oauth2.googleapis.com', 'androidpublisher.googleapis.com'].includes(new URL(u).hostname) ? fetch(${JSON.stringify(server + '/?to=')} + encodeURIComponent(u), o) : real(u, o) })()`)
      }
    }
    return w
  }
}

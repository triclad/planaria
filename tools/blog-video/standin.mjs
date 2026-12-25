// A local program that answers like Cloudflare's wrangler. Taken from the app's scripts/walkthrough.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
export async function standIn(home, app, app0) {
  const cloud = join(home, '.stand-in'); mkdirSync(cloud, { recursive: true })
  const tool = join(home, 'app-data', 'publish', 'tools', 'wrangler'), dist = join(tool, 'node_modules', 'wrangler', 'wrangler-dist')
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dist, '..', 'package.json'), '{"version":"4.151.3"}')
  writeFileSync(join(tool, 'runtime.cjs'), 'process.defaultApp = true\n')
  writeFileSync(join(dist, 'cli.js'), `const fs = require('fs'), path = require('path'); const root = ${JSON.stringify(cloud)}
const args = process.argv.slice(2), at = name => path.join(root, name), has = name => fs.existsSync(at(name))
const project = args[args.indexOf('--project-name') + 1]
if (args[0] === 'whoami') { const loggedIn = has('allowed'); console.log(JSON.stringify(loggedIn ? { loggedIn, accounts: [{ id: 'a'.repeat(32), name: '演示账号（Cloudflare 替身）' }] } : { loggedIn })); process.exitCode = loggedIn ? 0 : 1 }
else if (args.includes('--device')) { console.log('To authorize Wrangler, please visit:\\n\\n  https://dash.cloudflare.com/device\\n\\nand enter the code:\\n\\n  DEMO-0000\\n\\nYou have 5 minutes to approve this request.'); setTimeout(() => {}, 300000) }
else if (args[0] === 'login') { console.log('Visit this link to authenticate: https://dash.cloudflare.com/oauth2/auth?state=x\\n'); const t = setInterval(() => { if (has('allowed')) { clearInterval(t); console.log('Successfully logged in.') } }, 100) }
else if (args[2] === 'list') console.log(JSON.stringify(fs.existsSync(at('sites')) ? fs.readdirSync(at('sites')).map(name => ({ 'Project Name': name, 'Project Domains': name + '.pages.dev' })) : []))
else if (args[2] === 'create') { fs.mkdirSync(at('sites/' + args[3]), { recursive: true }); console.log('Successfully created') }
else if (args[1] === 'deploy') { const to = at('sites/' + project); fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(args[2], to, { recursive: true }); fs.writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({ type: 'pages-deploy', pages_project: project }) + '\\n') }
else process.exitCode = 1
`)
  await app.main.evaluate('(() => { const require = process.getBuiltinModule("module").createRequire(' + JSON.stringify(app0 + '/x.js') + ');' +
    'const { shell, net } = require("electron"); const fs = require("fs"), path = require("path"); globalThis.__opened = []; shell.openExternal = async u => { __opened.push(u); if (u.includes("oauth2")) setTimeout(() => fs.writeFileSync(path.join(' + JSON.stringify(cloud) + ', "allowed"), ""), globalThis.__allowAfter ?? 900) };' +
    'const real = net.fetch.bind(net); net.fetch = async (u, o) => { const url = new URL(u); if (!url.hostname.endsWith(".pages.dev")) return real(u, o);' +
    'const file = path.join(' + JSON.stringify(cloud) + ', "sites", url.hostname.slice(0, -10), url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname); return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response("", { status: 404 }) } })()')
}

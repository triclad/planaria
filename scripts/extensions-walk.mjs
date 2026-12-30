// The page for skills, plugins and MCP servers in the real app. By default the two assistants, GitHub and the MCP registry are
// stand-ins on this computer. With --real it uses the installed Claude Code and Codex and reads the public services; the plugin
// then comes from a local marketplace folder. Nothing reaches a model or an account either way.
// Usage after pnpm build: node scripts/extensions-walk.mjs [screenshots] [zh-CN|zh-TW|en] [app binary] [--real=marketplace-folder]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './drive-app.mjs'

const real = process.argv.find(arg => arg.startsWith('--real='))?.slice(7)
const [folder, language = 'en', executable] = process.argv.slice(2).filter(arg => !arg.startsWith('--'))
if (process.platform === 'win32') throw new Error('The stand-in programs require macOS or Linux.')
const shots = resolve(folder || mkdtempSync(join(tmpdir(), 'planaria-extensions-shots-')))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-extensions-')))
process.once('exit', () => rmSync(home, { recursive: true, force: true, maxRetries: 2 }))
const programs = real && Object.fromEntries(['claude', 'codex', 'git'].map(name => [name, realpathSync(execFileSync('/usr/bin/which', [name], { encoding: 'utf8' }).trim())]))
for (const key of Object.keys(process.env)) if (/^(?:GH_|GITHUB_|GIT_|GOOGLE_|CLAUDE|CODEX_|OPENAI_|ANTHROPIC_|PLANARIA_(?!KEEP|PASSWORD|SHOW)|.*(?:TOKEN|SECRET|API_KEY))/.test(key)) delete process.env[key]
const bin = join(home, 'bin'), passwordStore = process.env.PLANARIA_PASSWORD_STORE
mkdirSync(bin); symlinkSync(process.execPath, join(bin, 'node'))

/** Runs as its own program, so it may use nothing from this file. */
function assistant(agent) {
  const { existsSync, readFileSync, writeFileSync } = require('fs'), { join } = require('path')
  const args = process.argv.slice(2), claude = agent === 'claude', file = join(process.env.HOME, '.' + agent + '-stand-in.json')
  const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { markets: [], on: {} }
  const save = () => { writeFileSync(file, JSON.stringify(state)); console.log('{}') }
  const ids = state.markets.flatMap(() => ['kite-notes@kite-market', 'sail-review@kite-market']), about = { 'kite-notes@kite-market': 'Keeps the notes of a kite workshop in one place', 'sail-review@kite-market': 'Checks a sail plan against the wind table' }
  const row = id => ({ pluginId: id, id, name: id.split('@')[0], marketplaceName: 'kite-market', version: '1.0.0', description: about[id], installed: id in state.on, enabled: !!state.on[id], ...(claude && id in state.on ? { mcpServers: { 'kite-notes': { type: 'http', url: 'https://notes.kite.example/mcp' } } } : {}) })
  if (args[0] !== 'plugin') return console.log('9.9.9')
  if (args[1] === 'list') return console.log(JSON.stringify({ installed: ids.filter(id => id in state.on).map(row), available: ids.filter(id => !(id in state.on)).map(row) }))
  if (args[1] === 'marketplace' && args[2] === 'list') { const rows = state.markets.map(repo => ({ name: 'kite-market', repo, marketplaceSource: { source: repo } })); return console.log(JSON.stringify(claude ? rows : { marketplaces: rows })) }
  if (args[1] === 'marketplace' && args[2] === 'add') { state.markets = [args[3]]; return save() }
  if (args[1] === 'marketplace' && args[2] === 'remove') { state.markets = []; return save() }
  if (args[1] === 'install' || args[1] === 'add' || args[1] === 'enable') state.on[args[2]] = true
  if (args[1] === 'disable') state.on[args[2]] = false
  if (args[1] === 'uninstall' || args[1] === 'remove') delete state.on[args[2]]
  save()
}
for (const agent of ['claude', 'codex']) if (real) symlinkSync(programs[agent], join(bin, agent)); else writeFileSync(join(bin, agent), '#!' + process.execPath + '\n(' + assistant + ')(' + JSON.stringify(agent) + ')\n', { mode: 0o700 })
mkdirSync(join(home, 'app-data')); writeFileSync(join(home, 'app-data', 'language.json'), JSON.stringify({ setting: language }))

const app = await launch({
  command: executable ? resolve(executable) : createRequire(import.meta.url)('electron'),
  args: [...(process.platform === 'linux' && (process.getuid() === 0 || process.env.CI) && !process.env.PLANARIA_KEEP_SANDBOX ? ['--no-sandbox'] : []),
    ...(passwordStore ? ['--password-store=' + passwordStore] : []), ...(executable ? [] : ['.'])], home, shots, answer: 'approve',
  env: { SHELL: process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash', PATH: bin + ':/usr/bin:/bin', XDG_CONFIG_HOME: join(home, '.config'), GIT_CONFIG_NOSYSTEM: '1' }
})
const electron = 'process.getBuiltinModule("module").createRequire(' + JSON.stringify(resolve('package.json')) + ')("electron")'
const pass = name => console.log('PASS  ' + name)

/** GitHub and the registry, answered inside the main process. Every other address is refused, so the walk stays offline. */
function services(net) {
  const files = {
    '.claude-plugin/marketplace.json': JSON.stringify({ name: 'kite-market', plugins: [{}, {}] }),
    '.mcp.json': JSON.stringify({ mcpServers: { tides: { type: 'http', url: 'https://tides.kite.example/mcp' } } }),
    'skills/tide-table/SKILL.md': '---\nname: tide-table\ndescription: Read a tide table and pick the hours for a launch\n---\nAsk for the harbour first. Then compare the two high waters.\n',
    'skills/line-check/SKILL.md': '---\nname: line-check\ndescription: Go through the lines of a kite before it flies\n---\nStart at the bridle.\n', 'skills/line-check/check.py': 'print("ok")\n'
  }
  const answer = url => {
    const at = new URL(url)
    if (at.host === 'api.github.com' && at.pathname.includes('/kite-studio/market/')) return Response.json({ sha: 'a'.repeat(40), tree: [...Object.entries(files).map(([path, text]) => ({ path, mode: '100644', type: 'blob', size: text.length })),
      ...['skills/tide-table', 'skills/line-check'].map(path => ({ path, mode: '040000', type: 'tree', sha: 'b'.repeat(40) }))] })
    if (at.host === 'raw.githubusercontent.com') return new Response(files[at.pathname.split('/').slice(4).join('/')])
    if (at.host === 'registry.modelcontextprotocol.io') return Response.json({ metadata: {}, servers: [
      { server: { name: 'example.kite/weather', title: 'Kite weather', description: 'Wind and rain for a launch site', remotes: [{ type: 'streamable-http', url: 'https://weather.kite.example/mcp' }] } },
      { server: { name: 'example.kite/stock', title: 'Kite stock', description: 'Cloth and spars in the workshop', packages: [{ registryType: 'npm', identifier: '@kite/stock', version: '1.2.0', transport: { type: 'stdio' } }] } },
      { server: { name: 'example.kite/orders', title: 'Kite orders', description: 'Orders of the shop', remotes: [{ type: 'streamable-http', url: 'https://orders.kite.example/mcp', headers: [{ name: 'X-Key', isSecret: true }] }] } }] })
    return new Response('', { status: 404 })
  }
  globalThis.fetch = async url => answer(String(url))
  net.fetch = async url => answer(String(url?.url ?? url))
}

let w
const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
const press = selector => w.click(undefined, selector)
const shown = (selector, seconds = 20) => w.until(q(selector), selector, seconds)
const gone = selector => w.until('!' + q(selector), 'no ' + selector)
const idle = () => w.until('![...document.querySelectorAll(".ext-actions button")].some(b=>b.disabled)', 'the end of the step', 60)
const card = name => '.ext-card[data-row="' + name + '"] '
const tab = id => press('.ext-tabs [data-tab=' + id + ']')
const width = (width, height) => w.session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
try {
  if (!real) await app.main.evaluate('(' + services + ')(' + electron + '.net)')
  const local = await app.attach()
  await local.until('document.querySelector(".profiles [data-kind=named][aria-pressed=true]")')
  await local.type('.profiles input', 'Paper Harbor')
  await local.click(undefined, '.profiles button.primary')
  w = await app.profileWindow()
  await w.session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await width(1440, 900)
  const { id } = await w.js('window.planaria.desktop.current()'), root = join(home, 'app-data', 'profiles', id), own = join(root, 'home')
  assert.ok(existsSync(own), 'The profile has a home of its own')
  if (real) for (const agent of ['claude', 'codex']) execFileSync(join(bin, agent), ['plugin', 'marketplace', 'add', resolve(real)], { stdio: 'ignore', env: { PATH: bin + ':/usr/bin:/bin', HOME: own, CLAUDE_CONFIG_DIR: join(own, '.claude'), CODEX_HOME: join(own, '.codex') } })

  await press('[data-action=extensions]')
  await shown('.extensions[data-extension-tab=installed] .ext-empty')
  await w.until('!' + q('.ext-page section > p[role=status]'), 'the plugin list', 60)
  await w.shot('installed-empty')

  await tab('mcp')
  await press(card('notion') + '[data-action=add-server]')
  await shown(card('notion') + '.ext-done')
  assert.deepEqual((await app.asked()), [], 'A common service is not a program: no question')
  await w.shot('mcp')
  await w.type('input[name=registry]', real ? 'github' : 'kite')
  await press('[data-action=search-registry]')
  await shown('.ext-row ~ .ext-grid .ext-card', 30)
  await w.js(q('.ext-row ~ .ext-grid') + '.scrollIntoView({block:"center"})')
  await w.shot('registry')
  if (!real) {
    await press(card('example.kite/stock') + '[data-action=add-server]')
    await shown(card('example.kite/stock') + '.ext-done')
    assert.match((await app.asked()).at(-1), /npx -y @kite\/stock@1\.2\.0/)
    assert.equal(await w.js(q(card('example.kite/orders') + 'button')), null)
  }
  const launcher = () => readFileSync(join(root, 'bin', 'planaria-claude'), 'utf8')
  assert.match(launcher(), /mcp\.notion\.com/)
  pass('An added server reaches the next session of the profile')

  const repo = real ? 'anthropics/skills' : 'kite-studio/market'
  await w.type('.ext-add input', 'https://github.com/' + repo)
  await press('[data-action=add-repo]')
  await shown('[data-repo="' + repo + '"]', 60)
  await w.shot('repository')
  if (!real) {
    await press(card('tide-table') + '[data-action=read-skill]')
    await shown('dialog.ext-reader[open]')
    await w.see('compare the two high waters')
    await w.shot('read')
    await press('dialog.ext-reader [data-window=close]')
    await press(card('tide-table') + '[data-action=install-skill]')
    await shown(card('tide-table') + '.ext-done')
    for (const dir of ['.claude', '.agents']) assert.match(readFileSync(join(own, dir, 'skills', 'tide-table', 'SKILL.md'), 'utf8'), /high waters/)
    assert.match((await app.asked()).at(-1), /tide-table/)
    await press('[data-action=add-market]')
    await shown('.ext-market .ext-done')
  }
  pass('A GitHub repository shows its skills, marketplace and servers')

  await tab('skills')
  await shown(card('infra-preflight'))
  await press(card('infra-preflight') + '[data-action=install-skill]')
  await shown(card('infra-preflight') + '.ext-done')
  await w.shot('skills')

  await tab('plugins')
  await shown('[data-market=kite-market]')
  await w.shot('plugins-all')
  await press('[data-market=kite-market]')
  const plugin = card('kite-notes@kite-market')
  await press(plugin + '[data-action=install-plugin]')
  await shown(plugin + '[role=switch]', 90)
  await idle()
  assert.match((await app.asked()).at(-1), /kite-notes[\s\S]*Claude Code, Codex/)
  await press(plugin + '[role=switch]')
  await w.until(q(plugin + '[role=switch]') + '?.checked===false', 'the plugin is off', 60)
  await idle()
  await press(plugin + '[role=switch]')
  await w.until(q(plugin + '[role=switch]') + '?.checked===true', 'the plugin is on', 60)
  await idle()
  await press(plugin + '[data-action=plugin-server]')
  await gone(plugin + '[data-action=plugin-server]')
  await w.shot('plugins')
  pass('A plugin installs for both assistants, switches off and on, and hands its server to the profile')

  await tab('installed')
  await shown(card('infra-preflight')); await shown(plugin)
  await w.shot('installed')
  await width(1000, 700)
  await w.shot('narrow')
  await width(1440, 900)
  await press(card('notion') + '[data-action=disconnect]')
  await gone(card('notion'))
  assert.doesNotMatch(launcher(), /mcp\.notion\.com/)
  await press(plugin + '[data-action=remove-plugin]')
  await gone(plugin)
  // The settings dialog keeps its own copy of the servers. It must not bring back what was removed here.
  await tab('mcp')
  await w.js('window.planaria.setup.get()').then(info => assert.ok(!info.prefs.servers.some(row => row.name === 'notion')))
  const outside = await w.js('document.documentElement.scrollWidth > innerWidth')
  assert.equal(outside, false)
  pass('Removing a server and a plugin takes them out of the profile')
} catch (error) {
  await w?.shot('failure').catch(() => {})
  console.log(await app.asked().catch(() => []))
  throw error
} finally { await app.close?.() }
console.log('PASS · skills, plugins and MCP servers of one profile' + (real ? ', with the installed Claude Code and Codex' : ''))
process.exit(0)

// Stand-ins for gh and gcloud in the guided walk. Signing in waits for the page in the stand-in Chrome; everything else is
// answered by the small Google Cloud and GitHub of the tests, whose state lives in one file.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Cloud } from '../../tests/helpers/cloud.ts'

const [name, ...args] = process.argv.slice(2)
const line = args.filter(v => v !== '--quiet').join(' ')
const world = process.env.PLANARIA_WALK_WORLD
const at = file => join(world, file)
const store = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file + '.new', JSON.stringify(value)); renameSync(file + '.new', file) }
const load = (file, or) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return or } }
const end = (text = '', code = 0) => { if (text) process.stdout.write(text + '\n'); process.exit(code) }
const allowed = async tool => { const file = at('allow-' + tool); while (!existsSync(file)) await new Promise(done => setTimeout(done, 60)); const who = readFileSync(file, 'utf8'); rmSync(file); return who }

const cloud = new Cloud()
const saved = load(at('cloud.json'))
Object.assign(cloud, saved, { billing: saved.billing, projects: new Map(saved.projects.map(([id, p]) => [id, { billed: p.billed, roles: new Set(p.roles), apis: new Set(p.apis) }])),
  robots: new Map(saved.robots.map(([id, rows]) => [id, new Set(rows)])), repos: new Map(saved.repos) })

if (name === 'gh') {
  const file = join(process.env.GH_CONFIG_DIR, 'stand-in.json'), me = load(file, {})
  if (line.startsWith('auth login')) {
    console.log('\n! First copy your one-time code: KITE-2468\nOpen this URL to continue in your web browser: https://github.com/login/device')
    store(file, { active: await allowed('gh') }); end('✓ Logged in')
  }
  if (!me.active) end('You are not logged into any GitHub hosts. To log in, run: gh auth login', 1)
  if (line.startsWith('auth status')) end('github.com\n  ✓ Logged in to github.com account ' + me.active + ' (keyring)\n  - Active account: true')
  if (line.startsWith('api user --jq')) end(me.active)
  if (line.startsWith('api user/orgs')) end(load(at('orgs.json'), []).join('\n'))
  if (line.startsWith('api graphql')) end(JSON.stringify({ data: { viewer: { id: 'U_1', login: me.active, repositories: { nodes: [...cloud.repos.keys()].map(nameWithOwner => ({ nameWithOwner })), pageInfo: { hasNextPage: false } } } } }))
} else {
  const dir = process.env.CLOUDSDK_CONFIG, file = join(dir, 'stand-in.json'), key = join(dir, 'application_default_credentials.json'), me = load(file, {})
  const page = tool => console.log('Your browser has been opened to visit:\n\n    https://accounts.google.com/o/oauth2/auth?response_type=code&client_id=stand-in&tool=' + tool + '\n\n')
  if (line.startsWith('auth login')) { page('gcloud'); store(file, { active: await allowed('gcloud') }); end('You are now logged in.') }
  if (line.startsWith('auth application-default login')) {
    page('adc'); await allowed('adc')
    store(key, { type: 'impersonated_service_account', delegates: [], source_credentials: { type: 'authorized_user', client_id: 'stand-in', client_secret: 'stand-in', refresh_token: 'stand-in' }, service_account_impersonation_url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + /--impersonate-service-account=(\S+)/.exec(line)[1] + ':generateAccessToken' })
    end('Credentials saved')
  }
  if (line.startsWith('auth list --filter')) end(me.active)
  if (line.startsWith('auth list')) end(me.active ? me.active + '\tACTIVE' : '')
  if (line.startsWith('auth print-access-token')) end('stand-in-' + Buffer.from(me.active).toString('base64url'))
  if (line.startsWith('config set')) end()
}
const before = cloud.changes.length
const { code, output } = await cloud.run(name, args.filter(v => v !== '--quiet'), {})
if (cloud.changes.length > before) store(at('cloud.json'), { ...load(at('cloud.json')), changes: cloud.changes,
  projects: [...cloud.projects].map(([id, p]) => [id, { billed: p.billed, roles: [...p.roles], apis: [...p.apis] }]), robots: [...cloud.robots].map(([id, rows]) => [id, [...rows]]), repos: [...cloud.repos] })
end(output, code)

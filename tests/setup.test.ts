import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { SkillCatalog } from '../src/main/integrations/skills'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { externalCommand, saveSetup, toolInfo } from '../src/main/terminals/setup'
import { profileFlags } from '../src/main/browser/profile-mcp'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "planaria studio's "))
  const runtime = profileRuntime(root, { id: 'studio', name: 'Studio' }, {PATH:'/bin:/usr/bin', USER:'local', GH_TOKEN:'do-not-pass'})
  return { root, runtime }
}

it('saves isolated MCP preferences and injects both launch formats', () => {
  const {runtime,root} = fixture()
  const servers = [{name:'reports', url:'https://reports.example.invalid/mcp'}]
  saveSetup(runtime,{...runtime.prefs,plugins:false,servers})
  const restored = profileRuntime(root,runtime.profile)
  expect(restored.prefs.servers).toEqual(servers)
  expect(restored.env.PLANARIA_PLUGINS).toBe('0')
  expect(profileFlags('claude',undefined,servers).join(' ')).toContain(servers[0].url)
  expect(profileFlags('codex','launcher',servers)).toContain('mcp_servers.reports.url="' + servers[0].url + '"')
  for (const url of ['file:///tmp','https://owner@example.invalid','https://example.invalid/?secret=1']) {
    expect(()=>saveSetup(runtime,{...runtime.prefs,servers:[{name:'docs',url}]})).toThrow()
  }
  expect(()=>saveSetup(runtime,{...runtime.prefs,servers:[{name:'planaria_tab',url:servers[0].url}]})).toThrow()
  expect(()=>saveSetup(runtime,{...runtime.prefs,shell:'custom' as never})).toThrow()
})

it.skipIf(process.platform==='win32')('starts available shells with profile-specific environment and working directory', () => {
  const {runtime,root} = fixture()
  const launcher = join(root,'test.command')
  for (const shell of toolInfo(runtime).shells) {
    saveSetup(runtime,{...runtime.prefs,shell})
    const script = externalCommand(runtime,runtime.directory)
    expect(script).not.toContain('do-not-pass')
    writeFileSync(launcher,script,{mode:0o700})
    const result = execFileSync('/bin/sh',[launcher],{
      input:'echo "MARKER-$PLANARIA_PROFILE_ID-$HOME-$PWD"\ncommand -v open\ncommand -v xdg-open\ncommand -v "$BROWSER"\nexit\n',
      encoding:'utf8',timeout:7000
    })
    expect(result).toContain('MARKER-studio-' + runtime.env.HOME + '-' + realpathSync(runtime.directory))
    for (const name of ['open', 'xdg-open', 'planaria-profile-browser']) expect(result).toContain(join(root, 'bin', name))
  }
})

it.skipIf(process.platform==='win32')('upgrades the original Bash profile without replacing user edits', () => {
  const { runtime } = fixture()
  const file = join(runtime.env.HOME!, '.bash_profile')
  const generated = readFileSync(file, 'utf8')
  const original = generated.slice(generated.indexOf('[[ $-'))
  expect(original).not.toContain('PLANARIA_BIN')
  writeFileSync(file, original)
  saveSetup(runtime, runtime.prefs)
  expect(readFileSync(file, 'utf8')).toEqual(generated)
  const edited = '# custom shell\n' + original
  writeFileSync(file, edited)
  saveSetup(runtime, runtime.prefs)
  expect(readFileSync(file, 'utf8')).toEqual(edited)
})

it.skipIf(process.platform==='win32')('renews only its own older startup files, and puts Homebrew before programs for another processor', () => {
  const { runtime } = fixture(), file = join(runtime.env.HOME!, '.zprofile'), body = readFileSync(file, 'utf8')
  expect(body.indexOf('/opt/homebrew/bin')).toBeLessThan(body.indexOf('PATH="$PLANARIA_BIN'))
  const older = body.split('\n').filter(line => !line.includes('/opt/homebrew')).join('\n')
  writeFileSync(file, older)
  saveSetup(runtime, runtime.prefs)
  expect(readFileSync(file, 'utf8')).toBe(body)
  writeFileSync(file, older + '# mine\n')
  saveSetup(runtime, runtime.prefs)
  expect(readFileSync(file, 'utf8')).toBe(older + '# mine\n')
})

it('installs industry and local skills only in the current profile, preserving existing files', async () => {
  const {runtime,root} = fixture()
  const home = runtime.env.HOME!
  const dir = join(root,'.agents','skills','review')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'SKILL.md'),'# Review')
  writeFileSync(join(dir,'.env'),'private')
  const catalog = new SkillCatalog(home,root)
  const item = catalog.local()[0]
  expect(item.name).toBe('review')
  await catalog.install(item.id)
  await expect(catalog.install(item.id)).rejects.toThrow('already exists')
  await expect(catalog.install('../review')).rejects.toThrow()
  const kit = catalog.industry()[0]
  await catalog.install(kit.id)
  for (const kind of ['.claude','.agents']) {
    expect(readFileSync(join(home,kind,'skills','review','SKILL.md'),'utf8')).toBe('# Review')
    expect(existsSync(join(home,kind,'skills','review','.env'))).toBe(false)
    expect(existsSync(join(home,kind,'skills',kit.name,'SKILL.md'))).toBe(true)
  }
})

it('loads public skills at one Git commit, rejecting traversal and links', async () => {
  const {runtime,root} = fixture()
  const catalog = new SkillCatalog(runtime.env.HOME!,root)
  const sha='a'.repeat(40)
  const request = vi.fn(async (url:string) => url.includes('/git/trees/') ? Response.json({sha,tree:[
    {mode:'100644',size:6,path:'skills/.curated/example/SKILL.md'},
    {mode:'120000',size:6,path:'skills/.curated/example/link'},
    {mode:'100644',size:6,path:'skills/.curated/example/../secret'}
  ]}) : new Response('sample'))
  vi.stubGlobal('fetch',request)
  try {
    await expect(catalog.cloud('../bad')).rejects.toThrow()
    const [item] = await catalog.cloud('example/pack')
    await catalog.install(item.id)
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1][0]).toContain('/' + sha + '/')
  } finally { vi.unstubAllGlobals() }
})

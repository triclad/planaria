import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { nodeInTerminal } from '../src/main/terminals/shells'
import { load } from 'js-yaml'
import { templates, suggestSlug, type BootstrapInput } from '../src/main/domain/bootstrap'
import { PlanariaService } from '../src/main/service'
import { StateStore } from '../src/main/settings/store'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { PtyManager, type PtyFactory } from '../src/main/terminals/pty-manager'
import { gitWithEnv } from '../src/main/workspaces/worktrees'
import { ownLaunchkit } from '../src/main/release/launchkit'
import { readLaunch, readReport } from '../src/main/release/manifest'

const draft: BootstrapInput = {
  name: '摘录 & 小记', slug: 'sample-notes', template: 'webapp', prompt: '给读者做一个本地的读书笔记检索工具。'
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'starter profile-'))
  const runtime = profileRuntime(root, { id:'example', name:'Private' }, {PATH:process.platform==='win32' ? process.env.PATH : '/usr/bin:/bin'})
  const store = new StateStore(join(root,'planaria.json'))
  const spawn = vi.fn<PtyFactory['spawn']>(() => ({ onData() {}, onExit() {} }) as never)
  const terminals = new PtyManager({spawn}, {data() {}, changed() {}}, '/bin/sh', runtime)
  const git = gitWithEnv(runtime.env)
  const service = new PlanariaService(store, terminals, join(root,'workspaces'), git)
  return { service, store, spawn, git, root }
}

it('creates a clean baseline, keeps the brief private and starts the selected agent in its profile worktree',async()=>{
  const {service, store, spawn, git, root} = fixture()
  const result = await service.bootstrapProduct({...draft,agent:'codex',repo:'fictional/sample-notes',domain:'notes.example.test',project:'sample-project',property:'4100200'})
  const {workspace,product,session} = result
  expect(product.repoPath).toBe(join(root,'products',draft.slug))
  expect((await git(['branch','--show-current'],product.repoPath)).trim()).toBe('main')
  expect(await git(['remote'],product.repoPath)).toBe('')
  expect(workspace).toMatchObject({productId:product.id,baseRef:'main',starter:'webapp',branch:'planaria/example/bootstrap'})
  expect(session).toMatchObject({agent:'codex',workspaceId:workspace.id,profileId:'example'})
  expect(spawn.mock.calls[0][2].cwd).toBe(workspace.path)
  expect(spawn.mock.calls[0][1].join(' ')).toContain('.planaria/brief.md')
  const brief = join(workspace.path,'.planaria','brief.md')
  expect(readFileSync(brief,'utf8')).toBe(draft.prompt)
  if (process.platform !== 'win32') expect(lstatSync(brief).mode & 0o077).toBe(0)
  expect(existsSync(join(product.repoPath,'.planaria'))).toBe(false)
  expect(await git(['status','--porcelain'],workspace.path)).toBe('')
  expect((await git(['check-ignore','.planaria/brief.md'],workspace.path)).trim()).toBe('.planaria/brief.md')
  expect(JSON.stringify([result,store.read(),spawn.mock.calls])).not.toContain(draft.prompt)
  expect(readLaunch(workspace.path)?.manifest).toMatchObject({
    name:draft.name,slug:draft.slug,repo:'fictional/sample-notes',project:'sample-project',property:'4100200',events:['item_created']
  })
  expect(load(readFileSync(join(workspace.path,'launch.yaml'),'utf8'))).toMatchObject({google:{create_project:false}})
  const later = await service.createWorkspace(product.id,'second')
  expect(later.starter).toBeUndefined()
  expect(existsSync(join(later.path,'.planaria'))).toBe(false)
  expect(() => service.startBuild(later.id,'codex')).toThrow()
  // A later change is tried the same way as the first version, in its own worktree.
  expect(service.runStarter(later.id,'preview').workspaceId).toBe(later.id)
})

it('supports starter-only, explicit follow-up and fixed commands, never runs an arbitrary program',async()=>{
  const {service, spawn} = fixture()
  const {workspace,session} = await service.bootstrapProduct({...draft,prompt:''})
  expect(session).toBeUndefined()
  expect(spawn).not.toHaveBeenCalled()
  expect(readFileSync(join(workspace.path,'.planaria/brief.md'),'utf8')).toBe(templates[1].example)
  expect(service.startBuild(workspace.id,'claude').agent).toBe('claude')
  const server = service.runStarter(workspace.id,'preview')
  expect(service.runStarter(workspace.id,'preview').id).toBe(server.id)
  expect(spawn.mock.calls[1][1]).toEqual(nodeInTerminal(['server.mjs']).args)
  expect(spawn.mock.calls[1][2].env.PORT).toBe('0')
  service.runStarter(workspace.id,'test')
  expect(spawn.mock.calls[2][1]).toEqual(nodeInTerminal(['--test','test.mjs']).args)
  expect(() => service.runStarter(workspace.id,'arbitrary' as never)).toThrow()
  expect(() => service.startBuild(workspace.id,'shell' as never)).toThrow()
  expect(() => fixture().service.startBuild(workspace.id,'codex')).toThrow()
})

it('preserves an existing folder and serializes duplicate requests without overwriting',async()=>{
  const {service} = fixture()
  const folder = join(service.productRoot(),'already-here')
  mkdirSync(folder,{recursive:true})
  writeFileSync(join(folder,'README.md'),'original')
  await expect(service.bootstrapProduct({...draft,slug:'already-here'})).rejects.toThrow(/already exists/)
  expect(readFileSync(join(folder,'README.md'),'utf8')).toBe('original')
  const attempts = await Promise.allSettled([service.bootstrapProduct(draft),service.bootstrapProduct(draft)])
  expect(attempts.map(a=>a.status).sort()).toEqual(['fulfilled','rejected'])
  expect(service.listProducts()).toHaveLength(1)
  await expect(service.bootstrapProduct(draft)).rejects.toThrow(/another slug/)
})

it('keeps a usable local starter if the agent fails to launch',async()=>{
  const {service,spawn} = fixture()
  spawn.mockImplementationOnce(()=>{throw new Error('private failure detail')})
  const result = await service.bootstrapProduct({...draft,agent:'codex'})
  expect(result.warning).toContain('Product saved')
  expect(result.warning).not.toContain('private failure detail')
  expect(service.startBuild(result.workspace.id,'claude').agent).toBe('claude')
})

it('rejects unsafe fields before touching disk and excludes secrets from errors',async()=>{
  const {service,spawn} = fixture()
  for(const field of [
    {slug:'../elsewhere'}, {slug:'--bad'}, {slug:'null'}, {name:'bad\nname'}, {domain:'https://example.test'},
    {template:'constructor'}, {repo:'bad/name.git'}, {repo:'../../outside'}, {project:'--bad'}, {property:'properties/1'}, {agent:'shell'},
    {prompt:'a'.repeat(8001)}, {prompt:'token=private-input-marker'}, {name:'-----BEGIN PRIVATE KEY-----'}
  ]) {
    const request = service.bootstrapProduct({...draft,...field} as BootstrapInput)
    await expect(request).rejects.toThrow()
    await expect(request).rejects.not.toThrow('private-input-marker')
  }
  expect(existsSync(service.productRoot())).toBe(false)
  expect(service.listProducts()).toEqual([])
  expect(spawn).not.toHaveBeenCalled()
})

it('does not write through a linked products root',async()=>{
  const {service, root} = fixture()
  const elsewhere = join(root,'elsewhere')
  mkdirSync(elsewhere)
  symlinkSync(elsewhere,service.productRoot(),'junction')
  await expect(service.bootstrapProduct(draft)).rejects.toThrow('regular directory')
  expect(existsSync(join(elsewhere,draft.slug))).toBe(false)
})

it('makes deterministic slugs for translated, numeric and short product names',()=>{
  for (const name of ['笔记','2','A','A simple notebook','déjà vu','✨','app'.repeat(62)]) {
    const slug = suggestSlug(name)
    expect(slug).toMatch(/^[a-z][a-z0-9-]{1,28}[a-z0-9]$/)
    expect(suggestSlug(name)).toBe(slug)
  }
  expect(suggestSlug('笔记')).not.toBe(suggestSlug('绘画'))
})

const cli = ownLaunchkit(resolve('out/launchkit'))
it.skipIf(!cli).each(templates)('checks $id with the bundled Launchkit offline', async ({ id, event }) => {
  const { service, root } = fixture()
  const { workspace } = await service.bootstrapProduct({ ...draft, template: id })
  const { manifest } = readLaunch(workspace.path)!
  expect(manifest).toMatchObject({ slug: draft.slug, events: [event] })
  const report = join(root, 'report.json')
  const result = spawnSync(cli!, ['ready', '--no-web', '--no-google', '--no-cloudflare', '--json', report], {
    cwd: workspace.path, encoding: 'utf8',
    env: { HOME: root, USERPROFILE: root, SystemRoot: process.env.SystemRoot, TEMP: root, TMP: root }
  })
  // New starters still have launch steps to complete.
  expect(result.status, result.error?.message ?? result.stderr).toBe(2)
  expect(readReport(readFileSync(report, 'utf8'), manifest)).toHaveLength(5)
})


it('checks the same normalized worktree path as Git',async()=>{
  const {service, root} = fixture()
  const other = join(root,'other')
  mkdirSync(other)
  mkdirSync(join(root,'workspaces'))
  symlinkSync(other,join(root,'workspaces','sample-notes'),'junction')
  await expect(service.bootstrapProduct({...draft,slug:'sample--notes'})).rejects.toThrow('regular directories')
  expect(existsSync(join(other,'bootstrap'))).toBe(false)
  expect(existsSync(join(service.productRoot(),'sample--notes'))).toBe(false)
})

it('ignores inherited repository paths when creating a fresh checkout',async()=>{
  const {root} = fixture()
  const other = join(root,'other-index')
  const parent = {HOME:root,PATH:process.platform === 'win32' ? process.env.PATH : '/bin:/usr/bin',GIT_DIR:join(root,'other.git'),GIT_WORK_TREE:root,GIT_INDEX_FILE:other}
  const git = gitWithEnv(parent)
  const dir = join(root,'new')
  mkdirSync(dir)
  await git(['init','-q','--template='],dir)
  writeFileSync(join(dir,'test.txt'),'sample')
  await git(['add','test.txt'],dir)
  expect(existsSync(join(dir,'.git/index'))).toBe(true)
  expect(existsSync(other)).toBe(false)
  expect(parent.GIT_INDEX_FILE).toBe(other)
})

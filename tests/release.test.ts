import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { criteria, type ReleaseAction } from '../src/main/domain/release'
import { ReleaseCenter } from '../src/main/release/center'
import { execute, type Run } from '../src/main/release/github'
import { ownLaunchkit } from '../src/main/release/launchkit'
import { readLaunch, readReport } from '../src/main/release/manifest'
import { profileRuntime } from '../src/main/terminals/profile-env'
import type { StartOptions } from '../src/main/terminals/pty-manager'

const yaml = [
  'version: 1', 'product: {name: Example, slug: example, domain: example.test}',
  'surfaces: {web: {repo: fictional/example}, ios: {bundle_id: test.example.app}}',
  'google: {gcp_project: fictional-app}', 'analytics: {events: {signup_click: {}}}'
].join('\n')
const sha = 'f'.repeat(40)
const service = 'operator@fictional-ops.iam.gserviceaccount.com'
function fixture(run?: Run) {
  const root = mkdtempSync(join(tmpdir(),'delivery-'))
  const runtime = profileRuntime(root, { id:'sample', name:'Studio' }, {PATH:[root, ...process.platform === 'win32' ? [process.env.PATH ?? ''] : ['/bin','/usr/bin']].join(delimiter)})
  for (const tool of ['launch','terraform']) writeFileSync(join(root, tool + (process.platform === 'win32' ? '.exe' : '')),'', {mode:0o700})
  const target = { product:'example', cwd:runtime.directory }
  const file = join(target.cwd, 'launch.yaml')
  writeFileSync(file, yaml)
  const approve = vi.fn(async () => false)
  const terminal = vi.fn((_t: unknown, _p: NonNullable<StartOptions['program']>, _e: Record<string,string>) => 'pty')
  const agent = vi.fn(async (_t: unknown, _agent: string, _text: string) => 'session')
  const host = {selectEvidence: vi.fn(async ():Promise<string|undefined> => undefined), approve, terminal, agent, open: vi.fn(async (_url:string) => {}), changed: vi.fn()}
  const center = new ReleaseCenter(runtime, host, run)
  const act = (action: ReleaseAction, login='operator') => center.perform(target, {product:target.product, action, login, agent:'codex'})
  return { root, file, runtime, host, act, center, target, view: () => center.view(target) }
}
function report(state: string) {
  return JSON.stringify({
    kind:'launch-readiness', version:1, product:'Example', domain:'example.test', launched:state === 'green',
    criteria:Object.fromEntries(criteria.map(c => [c,{state,missing:[]}])),
    items: state === 'red' ? [{criterion:'observable',slot:'analytics.events',status:'fail',fix:'do-not-forward'}] : []
  })
}
function bind(f: ReturnType<typeof fixture>) {
  f.center.configure({agent:service, ops:'fictional-ops', parent:'folders/123', ...{token:'not-allowed'}})
  writeFileSync(join(f.runtime.env.CLOUDSDK_CONFIG!, 'application_default_credentials.json'),JSON.stringify({
    type:'impersonated_service_account',source_credentials:{type:'authorized_user'},
    service_account_impersonation_url:'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' + service + ':generateAccessToken'
  }))
}

it('separates Analytics accounts from properties and never infers a report target from defaults', () => {
  const f = fixture()
  const manifest = () => readLaunch(f.target.cwd, { analytics:'111' })!.manifest
  expect(manifest().property).toBeUndefined()
  expect(manifest().analyticsAccount).toBe('111')
  writeFileSync(f.file,yaml.replace('fictional-app}', 'fictional-app, ga4: {account: accounts/222, property: properties/333}}'))
  expect(manifest()).toMatchObject({ property:'properties/333', analyticsAccount:'accounts/222' })
  writeFileSync(f.file,yaml.replace('fictional-app}', 'fictional-app, ga4: {property: accounts/123}}'))
  expect(manifest).toThrow('google.ga4.property')
})

it('blocks direct release commands against a conflicting target or an inferred Google property', async () => {
  const f = fixture()
  const run = vi.fn<Run>()
  const targets = { github:'another/example', ga4:'345' }
  const center = new ReleaseCenter(f.runtime, { ...f.host, targets: () => targets }, run)
  for (const action of ['push','create','deploy','status','plan','apply','ready','review','evidence'] as const) {
    await expect(center.perform(f.target, { ...f.target, action, agent:'claude' })).rejects.toThrow('Resources')
  }
  expect(f.host.agent).not.toHaveBeenCalled()
  expect(f.host.terminal).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
})

it('validates product and evidence, never forwards arbitrary YAML or CLI error text',async()=>{
  const f = fixture()
  const m = readLaunch(f.target.cwd)!.manifest
  expect(m.events).toEqual(['signup_click'])
  expect(() => readReport(report('green').replace('Example','Another'),m)).toThrow()
  expect(() => readReport(report('green').replace('green','unknown'),m)).toThrow()
  writeFileSync(f.file,yaml.replace('fictional/example','../outside'))
  expect(f.view).toThrow('repo')
  writeFileSync(f.file,'[do-not-forward')
  expect(f.view).toThrow('Cannot read launch.yaml')
  await expect(f.act('constructor' as never)).rejects.toThrow('Unsupported')
})

it('derives change events and forwards only safe repair slots to agents',async()=>{
  let state='green'
  const f = fixture(async (_file,args) => {
    expect(args).toEqual(expect.arrayContaining(['--no-web','--no-google','--no-cloudflare']))
    writeFileSync(args.at(-1)!,report(state))
    return {code:state === 'green' ? 0 : 2, stdout:'do-not-forward'}
  })
  await f.act('offline')
  expect(f.view().activity.some(a=>a.phase==='launched')).toBe(false)
  state='red'
  await f.act('offline')
  expect(f.view().activity.some(a=>a.phase==='regressed')).toBe(true)
  await f.act('instrument')
  expect(f.host.agent.mock.calls[0][2]).toContain('analytics.events')
  expect(JSON.stringify([f.host.agent.mock.calls,f.view()])).not.toContain('do-not-forward')
  const restored = new ReleaseCenter(f.runtime, f.host)
  expect(restored.view(f.target).activity).toEqual(f.view().activity)
  expect(restored.view({...f.target,workspace:'other'}).activity).toEqual([])
})

it('requires impersonation, a pending plan and owner consent before starting apply',async()=>{
  const f = fixture()
  await expect(f.act('plan')).rejects.toThrow('google.agent')
  bind(f)
  expect(readFileSync(join(f.root,'organization.json'),'utf8')).not.toContain('not-allowed')
  await expect(f.act('apply')).rejects.toThrow('fresh plan')
  await f.act('plan')
  await expect(f.act('plan')).rejects.toThrow('running')
  const plan = f.host.terminal.mock.calls[0][1]
  expect(plan.args).toContain('google')
  plan.onExit(2)
  expect(f.view().planned).toBe(true)
  await f.act('apply')
  expect(f.host.terminal).toHaveBeenCalledTimes(1)
  f.host.approve.mockResolvedValue(true)
  await f.act('apply')
  const apply = f.host.terminal.mock.calls[1][1]
  expect(apply.args[0]).toBe('apply')
  expect(apply.args).not.toContain('--auto-approve')
  apply.onExit(null)
  expect(f.view().activity[0].phase).toBe('cancelled')
  await expect(f.act('apply')).rejects.toThrow('fresh plan')
})

it('invalidates plans on manifest edits during approval and mismatched ADC',async()=>{
  const f = fixture()
  bind(f)
  await f.act('plan')
  f.host.terminal.mock.calls[0][1].onExit(2)
  f.host.approve.mockImplementation(async () => {writeFileSync(f.file,yaml+'\n# changed');return true})
  await expect(f.act('apply')).rejects.toThrow('Manifest changed')
  f.center.configure({agent:service.replace('operator','other'), ops:'fictional-ops'})
  await expect(f.act('plan')).rejects.toThrow('impersonating')
  expect(f.host.terminal).toHaveBeenCalledTimes(1)
})

it('dispatches private initialization only after checking the same successful preview, user and revision',async()=>{
  const inputs: unknown[] = []
  let remote = sha
  const f = fixture(async (tool,args,_cwd,_env,body) => {
    expect(tool).toBe('gh')
    if (body) {
      expect(args).toContain('repos/fictional/launch-control/actions/workflows/init.yml/dispatches')
      inputs.push(JSON.parse(body).inputs)
    }
    return {code:0,stdout:JSON.stringify(body ? {workflow_run_id:inputs.length} : args.includes('user') ? {login:'operator'} :
      args.at(-1)!.endsWith('/runs/1') ? {id:1,head_sha:sha,path:'.github/workflows/init.yml',event:'workflow_dispatch',status:'completed',conclusion:'success'} : {sha:remote})}
  })
  f.host.approve.mockResolvedValue(true)
  await expect(f.act('preview','second')).rejects.toThrow('mismatch')
  await f.act('preview')
  await expect(f.act('preview')).rejects.toThrow('before dispatching')
  await expect(f.act('create')).rejects.toThrow('preview')
  await f.act('status')
  remote='b'.repeat(40)
  await expect(f.act('create')).rejects.toThrow('changed')
  remote=sha
  await f.act('create')
  expect(inputs).toEqual([false,true].map(apply=>expect.objectContaining({visibility:'private',repo:'example',apply})))
  await expect(f.act('create')).rejects.toThrow('preview')
})

it('pushes a reviewed immutable ref through an isolated Git directory and dispatches the mobile workflow',async()=>{
  const commands: string[][] = []
  const f = fixture(async (tool,args,cwd,env,body) => {
    commands.push(args)
    if(tool==='gh') {
      if(body) expect(JSON.parse(body)).toEqual({ref:'feature',inputs:{expected_sha:sha}})
      return {stdout:JSON.stringify({sha,login:'operator',workflow_run_id:123}),code:0}
    }
    if(args.includes('push')){
      expect(cwd).not.toBe(f.target.cwd)
      expect(env.GIT_ALTERNATE_OBJECT_DIRECTORIES).toBe('/objects')
    }
    return {code:0,stdout:args.includes('--verify') ? sha : args.includes('symbolic-ref') ? 'feature' : args.includes('--git-path') ? '/objects' : ''}
  })
  await f.act('push')
  expect(commands.some(c=>c.includes('push'))).toBe(false)
  f.host.approve.mockResolvedValue(true)
  await f.act('push')
  expect(commands.find(c=>c.includes('push'))?.at(-1)).toBe(sha+':refs/heads/feature')
  await f.act('ios')
  expect(commands.at(-1)).toContain('repos/fictional/example/actions/workflows/ios-testflight.yml/dispatches')
  await expect(f.act('android')).rejects.toThrow('before dispatching')
  await f.act('vercel')
  expect(f.host.open).toHaveBeenCalledWith('https://vercel.com/new')
})

const launch = ownLaunchkit(resolve('out/launchkit'))
it.skipIf(!launch)('runs the bundled Launchkit offline checklist', async()=>{
  const f = fixture(execute)
  f.center.choose(launch!)
  await f.act('offline')
  expect(f.view().report?.readings).toHaveLength(5)
  expect(f.view().activity[0].phase).toBe('pending')
})

it('pins owner-reviewed evidence to the product and strips external fields',async()=>{
  const run = vi.fn<Run>(async (_tool,args) => {
    const body = readFileSync(args[args.indexOf('--evidence')+1],'utf8')
    expect(body).not.toContain('do-not-pass')
    expect(body).toContain('repo.ci')
    writeFileSync(args.at(-1)!,report('green'))
    return {stdout:'',code:0}
  })
  const f = fixture(run)
  bind(f)
  const path = join(f.root,'evidence.json')
  f.host.selectEvidence.mockResolvedValue(path)
  const evidence = (slug:string) => writeFileSync(path,JSON.stringify({slug,items:[
    {criterion:'maintainable',slot:'repo.ci',status:'ok',fix:'do-not-pass'}]}))
  evidence('wrong')
  await expect(f.act('review')).rejects.toThrow('slug')
  evidence('example')
  await f.act('review')
  expect(run).not.toHaveBeenCalled()
  f.host.approve.mockResolvedValue(true)
  await f.act('review')
  expect(f.view().report?.evidence).toBe(1)
  expect(f.view().activity[0].phase).toBe('launched')
})

it('writes a reviewed workflow once and never overwrites a product workflow',async()=>{
  const f = fixture()
  const path = join(f.target.cwd,'.github/workflows/ios-testflight.yml')
  await f.act('draftIos')
  expect(existsSync(path)).toBe(false)
  f.host.approve.mockResolvedValue(true)
  await f.act('draftIos')
  const contents = readFileSync(path,'utf8')
  expect(contents).toContain('--skip_submission true')
  expect(contents).toContain('inputs.expected_sha')
  expect(contents).toContain('persist-credentials: false')
  await expect(f.act('draftIos')).rejects.toThrow('already exists')
  expect(readFileSync(path,'utf8')).toBe(contents)
})

it('rejects a stale plan and treats a signal or no-change exit as ineligible',async()=>{
  const f = fixture()
  bind(f)
  const now = vi.spyOn(Date,'now')
  try {
    const start = Date.now()
    for (const code of [0, null, 2]) {
      await f.act('plan')
      f.host.terminal.mock.calls.at(-1)![1].onExit(code)
      expect(f.view().planned).toBe(code===2)
    }
    now.mockReturnValue(start + 16*60*1000)
    await expect(f.act('apply')).rejects.toThrow('fresh plan')
    expect(f.host.approve).not.toHaveBeenCalled()
  } finally { now.mockRestore() }
})

it('strips resource suffixes from supplemental verification failures',()=>{
  const f = fixture()
  const body = JSON.parse(report('red'))
  body.items[0].slot='verify.gtm.on_page[private-reference]'
  expect(readReport(JSON.stringify(body),f.view().manifest!)[1].missing).toEqual(['verify.gtm.on_page'])
})

it('generates protected workflows with an exact SHA check before checkout and internal-only Android upload',async()=>{
  const {deliveryTemplate,workflows} = await import('../src/main/domain/workflows')
  const {load} = await import('js-yaml')
  const m = {...fixture().view().manifest!,android:'test.example.app'}
  for (const platform of Object.keys(workflows) as Array<keyof typeof workflows>) {
    const text = deliveryTemplate(platform,m)
    expect(load(text)).toMatchObject({on:{workflow_dispatch:{inputs:{expected_sha:{required:true}}}},permissions:{contents:'read'}})
    expect(text.indexOf('GITHUB_REF_PROTECTED')).toBeLessThan(text.indexOf('actions/checkout@'))
    if (platform==='android') expect(text).toContain('--track internal')
  }
})

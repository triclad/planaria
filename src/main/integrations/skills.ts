import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import type { SkillEntry } from '../domain/setup'

const kits: Record<string, [string, string]> = {
  'release-review': ['Software development', 'Inspect the current Git branch, changes and relevant test commands. Run non-destructive checks. Report regressions with file locations, unresolved risks and rollback steps. Stop before publishing.'],
  'infra-preflight': ['Infrastructure', 'Identify the intended environment, region and service account. Use read-only identity checks and compare with the requested target. Stop on ambiguity. Outline the deployment plan, costs and rollback. Do not create, change or delete infrastructure.'],
  'cohort-review': ['Data analysis', 'Define cohort entry, time zone, date range and retention denominator. Check duplicate events and incomplete periods. Use aggregate counts. Compare cohorts, report uncertainty and verify the calculation against a small sample.'],
  'growth-experiment': ['Growth operations', 'Identify audience, channel, baseline conversion and guardrail metrics. Draft one testable hypothesis, allocation and stopping criteria. Check attribution windows. Require owner review before publishing or spending.'],
}
const slug = /^[a-z0-9][a-z0-9_-]{0,80}$/i
const usable = (path: string) => path.split('/').every(p => /^[a-zA-Z0-9_][a-zA-Z0-9 _.-]*$/.test(p) &&
  !/^(node_modules|__pycache__|credentials|secrets?)$|\.(pem|key|env|p12|pfx)$/i.test(p))
type Bundle = Map<string, { content: Buffer; executable?: boolean }>
interface Item extends SkillEntry { load: () => Promise<Bundle> }
const limit = 8 * 1024 * 1024

function localBundle(root: string) {
  const bundle: Bundle = new Map()
  let total = 0
  function visit(path: string) {
    for (const e of readdirSync(join(root,path), { withFileTypes:true })) {
      const relative = join(path,e.name)
      if (e.isSymbolicLink() || !usable(relative)) continue
      if (e.isDirectory()) visit(relative)
      else if (e.isFile()) {
        const file = join(root,relative)
        total += lstatSync(file).size
        if (total > limit || bundle.size >= 200) throw new Error('Skill exceeds 8 MB or 200 files')
        bundle.set(relative, { content: readFileSync(file), executable: !!(lstatSync(file).mode & 0o100) })
      }
    }
  }
  visit('')
  return bundle
}

async function download(url: string, max: number) {
  const response = await fetch(url, { redirect:'error', signal:AbortSignal.timeout(20000) })
  if (!response.ok || !response.body) throw new Error('Public GitHub request failed (' + response.status + ')')
  const parts: Uint8Array[] = []
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    max -= value.length
    if (max < 0) { await reader.cancel(); throw new Error('Skill download too large') }
    parts.push(value)
  }
  return Buffer.concat(parts)
}

export class SkillCatalog {
  private items = new Map<string, Item>()
  constructor(private readonly home: string, private readonly sourceHome = homedir()) {}
  private roots(name: string) {
    return [join(this.home, '.agents', 'skills', name), join(this.home, '.claude', 'skills', name)]
  }
  private register(item: Omit<Item,'id'>): SkillEntry {
    const id = randomUUID()
    if (this.items.size >= 1500) this.items.delete(this.items.keys().next().value!)
    this.items.set(id,{...item,id})
    return { id, name:item.name, source:item.source, installed:this.roots(item.name).every(p => existsSync(join(p, 'SKILL.md'))) }
  }
  local(): SkillEntry[] {
    const result: SkillEntry[] = []
    const visit = (dir: string, depth: number, source: string) => {
      if (depth > 3 || result.length >= 500) return
      try {
        const name = basename(dir)
        if (depth && slug.test(name) && lstatSync(dir).isDirectory() &&
            existsSync(join(dir, 'SKILL.md')) && lstatSync(join(dir,'SKILL.md')).isFile()) {
          result.push(this.register({ name, source, load:async () => localBundle(dir) }))
          return
        }
        for (const e of readdirSync(dir,{ withFileTypes:true })) {
          if (e.isDirectory() && (!e.name.startsWith('.') || e.name === '.system')) visit(join(dir,e.name),depth+1,source)
        }
      } catch { /* Optional or inaccessible skill directory. */ }
    }
    for (const source of ['.agents','.codex','.claude']) visit(join(this.sourceHome,source,'skills'),0,source)
    return result
  }
  industry(): SkillEntry[] {
    return Object.entries(kits).map(([name,[source,body]]) => this.register({name,source,load:async () =>
      new Map([['SKILL.md',{content: Buffer.from('---\nname: ' + name + '\ndescription: ' + source + ' workflow for ' + name + '\n---\n' + body + '\n')} ]])}))
  }
  async cloud(repo: string): Promise<SkillEntry[]> {
    if (typeof repo !== 'string' || !/^[\w-]+\/[\w-][\w.-]*$/.test(repo) || repo.length > 140) throw new Error('Enter a public owner/repository')
    const tree = JSON.parse((await download('https://api.github.com/repos/' + repo + '/git/trees/HEAD?recursive=1',limit)).toString())
    if (!/^[a-f0-9]{40}$/.test(tree.sha) || !Array.isArray(tree.tree) || tree.truncated) throw new Error('Incomplete repository tree')
    type Blob = { path:string; mode:string; size:number }
    const files: Blob[] = tree.tree.filter((f: Blob) => ['100644','100755'].includes(f.mode))
    return files.filter(f => f.path.endsWith('/SKILL.md') && slug.test(basename(dirname(f.path)))).slice(0,500).map(f => {
      const dir = dirname(f.path)
      return this.register({ name:basename(dir), source:repo + ' · ' + tree.sha.slice(0,8), load:async () => {
        const entries = files.filter(entry => entry.path.startsWith(dir + '/') && usable(entry.path.slice(dir.length+1)))
        if (entries.length > 200 || entries.reduce((n,f) => n + f.size,0) > limit) throw new Error('Skill exceeds 8 MB or 200 files')
        const bundle: Bundle = new Map()
        for (const entry of entries) {
          const url = 'https://raw.githubusercontent.com/' + repo + '/' + tree.sha + '/' + entry.path.split('/').map(encodeURIComponent).join('/')
          bundle.set(entry.path.slice(dir.length+1),{content: await download(url, entry.size), executable: entry.mode==='100755'})
        }
        return bundle
      }})
    })
  }
  async install(id: string) {
    const item = this.items.get(id)
    if (!item) throw new Error('Refresh the skill list first')
    const files = await item.load()
    if (!files.get('SKILL.md')?.content.length) throw new Error('Missing SKILL.md')
    const destinations = this.roots(item.name)
    for (const dir of destinations) {
      for (const folder of [dirname(dirname(dir)), dirname(dir)]) {
        if (existsSync(folder) && lstatSync(folder).isSymbolicLink()) throw new Error('Unexpected skill path')
        mkdirSync(folder,{recursive:true,mode:0o700})
        if (realpathSync(folder) !== join(realpathSync(this.home),relative(this.home,folder))) throw new Error('Unexpected skill path')
      }
      if (existsSync(dir)) throw new Error('A skill with this name already exists. Existing files were kept.')
    }
    for (const dir of destinations) {
      const stage = join(dirname(dir), '.install-' + randomUUID())
      for (const [relative,{ content, executable }] of files) {
        if (!usable(relative)) throw new Error('Invalid file in skill')
        const dest = join(stage,relative)
        mkdirSync(dirname(dest),{recursive:true,mode:0o700})
        writeFileSync(dest, content, {mode:executable ? 0o700 : 0o600,flag:'wx'})
      }
      renameSync(stage,dir)
    }
  }
}

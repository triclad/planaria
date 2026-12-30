import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import type { SkillEntry } from '../domain/setup'
import { skillHead, type InstalledSkill } from '../domain/extensions'
import { analyticsSkills, skillUse } from '../domain/analytics-skills'

const kits: Record<string, [string, string]> = {
  ...analyticsSkills,
  'product-research-review': ['Product development', 'Use only the research provided or explicitly approved by the owner. Separate observed user behavior from hypotheses and missing evidence. Identify one counterexample and the smallest testable product change. Define a measurable acceptance check. Do not publish, contact users or start paid research.'],
  'release-review': ['Software development', 'Inspect the current Git branch, changes and relevant test commands. Run non-destructive checks. Report regressions with file locations, unresolved risks and rollback steps. Stop before publishing.'],
  'infra-preflight': ['Infrastructure', 'Identify the intended environment, region and service account. Use read-only identity checks and compare with the requested target. Stop on ambiguity. Outline the deployment plan, costs and rollback. Do not create, change or delete infrastructure.'],
  'cohort-review': ['Data analysis', 'Define cohort entry, time zone, date range and retention denominator. Check duplicate events and incomplete periods. Use aggregate counts. Compare cohorts, report uncertainty and verify the calculation against a small sample.'],
  'growth-experiment': ['Growth operations', 'Identify audience, channel, baseline conversion and guardrail metrics. Draft one testable hypothesis, allocation and stopping criteria. Check attribution windows. Require owner review before publishing or spending.'],
}
/** When the assistant should use each of these. The page shows the same words. */
const uses: Record<string, string> = {
  ...skillUse,
  'product-research-review': 'Turn a research report into a scoped product change, a counterexample and an acceptance check.',
  'release-review': 'Check a Git branch, its changes and its tests before a release. Use before publishing or merging.',
  'infra-preflight': 'Check environment, region, account and cost before a deployment. Use before anything changes in the cloud. It changes nothing itself.',
  'cohort-review': 'Check a cohort or retention analysis for wrong definitions, duplicates and unfinished periods. Use when comparing groups of users.',
  'growth-experiment': 'Plan one growth test with an audience, a baseline and stopping criteria. Use before trying a new channel or message.'
}
const slug = /^[a-z0-9][a-z0-9_-]{0,80}$/i
const usable = (path: string) => path.split('/').every(p => /^[a-zA-Z0-9_][a-zA-Z0-9 _.-]*$/.test(p) &&
  !/^(node_modules|__pycache__|credentials|secrets?)$|\.(pem|key|env|p12|pfx)$/i.test(p))
export type Bundle = Map<string, { content: Buffer; executable?: boolean }>
/** Where an installed skill came from. `version` is Git's own name for the content of its folder. */
export interface Origin { repo: string; dir: string; version: string }
interface Item extends SkillEntry { load: () => Promise<Bundle>; origin?: Origin }
export interface GitFile { path: string; mode: string; size: number }
export interface Tree { sha: string; files: GitFile[]; folders: Map<string, string> }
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

function headOf(dir: string) {
  try { const file = join(dir, 'SKILL.md'); return lstatSync(file).size > 512 * 1024 ? {} : skillHead(readFileSync(file, 'utf8')) } catch { return {} }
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

export async function publicTree(repo: string): Promise<Tree> {
  if (typeof repo !== 'string' || !/^[\w-]+\/[\w-][\w.-]*$/.test(repo) || repo.length > 140) throw new Error('Enter a public owner/repository')
  const tree = JSON.parse((await download('https://api.github.com/repos/' + repo + '/git/trees/HEAD?recursive=1', limit)).toString())
  if (!/^[a-f0-9]{40}$/.test(tree.sha) || !Array.isArray(tree.tree) || tree.truncated) throw new Error('Incomplete repository tree')
  const all: (GitFile & { type?: string; sha?: string })[] = tree.tree
  return { sha: tree.sha, files: all.filter(f => ['100644', '100755'].includes(f.mode)), folders: new Map(all.filter(f => f.type === 'tree' && f.sha).map(f => [f.path, f.sha!])) }
}
export const publicFile = (repo: string, sha: string, path: string, max: number) =>
  download('https://raw.githubusercontent.com/' + repo + '/' + sha + '/' + path.split('/').map(encodeURIComponent).join('/'), max)

export class SkillCatalog {
  private items = new Map<string, Item>()
  constructor(private readonly home: string, private readonly sourceHome = homedir(), private readonly origins: () => Record<string, Origin> = () => ({})) {}
  private roots(name: string) {
    return [join(this.home, '.agents', 'skills', name), join(this.home, '.claude', 'skills', name)]
  }
  private register(item: Omit<Item,'id'>): SkillEntry {
    const id = randomUUID()
    if (this.items.size >= 1500) this.items.delete(this.items.keys().next().value!)
    this.items.set(id,{...item,id})
    const installed = this.roots(item.name).every(p => existsSync(join(p, 'SKILL.md'))), before = this.origins()[item.name]
    return { id, name:item.name, source:item.source, ...(item.description ? { description: item.description } : {}), installed,
      ...(installed && item.origin?.version && before?.repo === item.origin.repo && before.dir === item.origin.dir && before.version !== item.origin.version ? { update: true } : {}) }
  }
  local(): SkillEntry[] {
    const result: SkillEntry[] = []
    const visit = (dir: string, depth: number, source: string) => {
      if (depth > 3 || result.length >= 500) return
      try {
        const name = basename(dir)
        if (depth && slug.test(name) && lstatSync(dir).isDirectory() &&
            existsSync(join(dir, 'SKILL.md')) && lstatSync(join(dir,'SKILL.md')).isFile()) {
          result.push(this.register({ name, source, ...headOf(dir), load:async () => localBundle(dir) }))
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
    return Object.entries(kits).map(([name,[source,body]]) => this.register({name,source,description:uses[name],load:async () =>
      new Map([['SKILL.md',{content: Buffer.from('---\nname: ' + name + '\ndescription: ' + uses[name] + '\n---\n' + body + '\n')} ]])}))
  }
  async cloud(repo: string): Promise<SkillEntry[]> {
    return this.fromTree(repo, await publicTree(repo))
  }
  /** `heads` are the SKILL.md files that were already read, by folder. */
  fromTree(repo: string, tree: Tree, heads = new Map<string, string>()): SkillEntry[] {
    const { files } = tree
    return files.filter(f => f.path.endsWith('/SKILL.md') && slug.test(basename(dirname(f.path)))).slice(0,500).map(f => {
      const dir = dirname(f.path)
      return this.register({ name:basename(dir), source:repo + ' · ' + tree.sha.slice(0,8), ...skillHead(heads.get(dir) ?? ''), origin: { repo, dir, version: tree.folders.get(dir) ?? '' }, load:async () => {
        const entries = files.filter(entry => entry.path.startsWith(dir + '/') && usable(entry.path.slice(dir.length+1)))
        if (entries.length > 200 || entries.reduce((n,f) => n + f.size,0) > limit) throw new Error('Skill exceeds 8 MB or 200 files')
        const bundle: Bundle = new Map()
        for (const entry of entries) {
          bundle.set(entry.path.slice(dir.length+1),{content: await publicFile(repo, tree.sha, entry.path, entry.size), executable: entry.mode==='100755'})
        }
        return bundle
      }})
    })
  }
  /** The files as they would be installed, so the owner can look before saying yes. */
  async open(id: string): Promise<{ name: string; source: string; origin?: Origin; files: Bundle }> {
    const item = this.items.get(id)
    if (!item) throw new Error('Refresh the skill list first')
    const files = await item.load()
    if (!files.get('SKILL.md')?.content.length) throw new Error('Missing SKILL.md')
    return { name: item.name, source: item.source, ...(item.origin ? { origin: item.origin } : {}), files }
  }
  installed(): InstalledSkill[] {
    const found = new Map<string, InstalledSkill>(), origins = this.origins()
    for (const [agent, folder] of [['claude', '.claude'], ['codex', '.agents']] as const) {
      const root = join(this.home, folder, 'skills')
      let names: string[] = []
      try { names = readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory() && slug.test(e.name)).map(e => e.name) } catch { /* None yet. */ }
      for (const name of names) {
        if (!existsSync(join(root, name, 'SKILL.md'))) continue
        const row = found.get(name)
        if (row) row.agents.push(agent)
        else found.set(name, { name, ...headOf(join(root, name)), agents: [agent], ...(origins[name] ? { repo: origins[name].repo } : Object.hasOwn(kits, name) ? { builtIn: true } : {}) })
      }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
  /** Hands the skill's folders to `trash`. Nothing is deleted for good here. */
  async remove(name: string, trash: (path: string) => Promise<void>) {
    if (!this.installed().some(row => row.name === name)) throw new Error('This skill is not installed.')
    for (const dir of this.roots(name)) if (existsSync(dir)) await trash(dir)
  }
  /** With `trash`, an earlier version makes room once the new files are complete. */
  async install(id: string, trash?: (path: string) => Promise<void>, loaded?: Bundle) {
    const item = this.items.get(id)
    if (!item) throw new Error('Refresh the skill list first')
    const files = loaded ?? await item.load()
    if (!files.get('SKILL.md')?.content.length) throw new Error('Missing SKILL.md')
    const destinations = this.roots(item.name)
    for (const dir of destinations) {
      for (const folder of [dirname(dirname(dir)), dirname(dir)]) {
        if (existsSync(folder) && lstatSync(folder).isSymbolicLink()) throw new Error('Unexpected skill path')
        mkdirSync(folder,{recursive:true,mode:0o700})
        if (realpathSync(folder) !== join(realpathSync(this.home),relative(this.home,folder))) throw new Error('Unexpected skill path')
      }
      if (existsSync(dir) && !trash) throw new Error('A skill with this name already exists. Existing files were kept.')
    }
    for (const dir of destinations) {
      const stage = join(dirname(dir), '.install-' + randomUUID())
      for (const [relative,{ content, executable }] of files) {
        if (!usable(relative)) throw new Error('Invalid file in skill')
        const dest = join(stage,relative)
        mkdirSync(dirname(dest),{recursive:true,mode:0o700})
        writeFileSync(dest, content, {mode:executable ? 0o700 : 0o600,flag:'wx'})
      }
      if (existsSync(dir)) await trash!(dir)
      renameSync(stage,dir)
    }
  }
}

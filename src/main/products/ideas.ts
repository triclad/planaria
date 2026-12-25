import type { Language } from '../domain/language'
import { nativeText } from '../domain/locales/native'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { templates, type BootstrapInput, type BootstrapResult } from '../domain/bootstrap'
import { decisions, ideaReport, type Idea, type IdeaDraft, type IdeaRef } from '../domain/ideas'
import { isBrowserAgent, type BrowserAgent } from '../domain/model'
import { boundedFile, digest } from '../release/manifest'
import { checkSecrets } from './bootstrap'
import { prepareResearch, readResearch } from './idea-research'

interface Host {
  language?(): Language
  approve(message: string, detail: string): Promise<boolean>
  research?(agent: BrowserAgent, job: ReturnType<typeof prepareResearch>): string
  running(session: string): boolean
  create(input: BootstrapInput): Promise<BootstrapResult>
}
interface Row extends Omit<Idea, 'study'> {
  study?: Omit<NonNullable<Idea['study']>, 'stale' | 'running'> & { job: string; hash: string }
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
function clean(value: unknown, limit = 1000) {
  if (typeof value !== 'string' || value.length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    throw new Error('Use plain text within the field limits.')
  checkSecrets(value)
  return value.trim()
}
export function parseIdea(value: IdeaDraft): IdeaDraft {
  const title = clean(value?.title, 120)
  if (!title || /[\r\n]/.test(title)) throw new Error('Give this idea a short title.')
  const { template, decision } = value
  if (!templates.some(t => t.id === template) || typeof decision !== 'string' || !Object.hasOwn(decisions, decision))
    throw new Error('Choose an available starter and decision.')
  return {
    title, audience: clean(value.audience), problem: clean(value.problem), solution: clean(value.solution),
    alternatives: clean(value.alternatives), business: clean(value.business ?? ''), validation: clean(value.validation),
    evidence: clean(value.evidence, 4000), template, decision
  }
}

function studyDraft(draft: IdeaDraft, evidence: boolean) {
  return { ...draft, evidence: evidence ? draft.evidence : '' }
}

export class IdeaBook {
  private dir: string
  private launching = new Set<string>()
  constructor(private root: string, private host: Host) {
    this.dir = join(root, 'ideas')
  }

  private path(id: string) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('Choose a saved idea.')
    if (!lstatSync(this.dir).isDirectory()) throw new Error('Check the ideas folder in this profile.')
    return join(this.dir, id + '.json')
  }

  private read(id: string): Row {
    try {
      const raw: Row = JSON.parse(boundedFile(this.path(id), 65536))
      if (raw.id !== id || !Number.isSafeInteger(raw.revision) || !Number.isSafeInteger(raw.updatedAt)) throw new Error()
      const row: Row = { id, revision: raw.revision, draft: parseIdea(raw.draft), updatedAt: raw.updatedAt }
      if (raw.study) {
        const { agent, at, job, hash, session, evidence } = raw.study
        if (!isBrowserAgent(agent) || !Number.isSafeInteger(at) || typeof evidence !== 'boolean' ||
          !uuid.test(job) || !uuid.test(session) || !/^[a-f0-9]{64}$/.test(hash)) throw new Error()
        row.study = { agent, at, job, hash, session, evidence }
      }
      if (raw.product) {
        const { id, name, addedAt } = raw.product
        row.product = { id: clean(id, 80), name: clean(name, 100), addedAt: clean(addedAt, 64) }
      }
      return row
    } catch { throw new Error('Cannot read the idea in this profile. Check the local idea file.') }
  }

  private current(ref: IdeaRef) {
    const row = this.read(ref?.id)
    if (row.revision !== ref.revision || this.launching.has(row.id))
      throw new Error('This idea changed or is being launched. Reopen it before continuing.')
    return row
  }

  private view({ study, ...idea }: Row): Idea {
    if (!study) return idea
    const { job, hash, ...info } = study
    return {
      ...idea,
      study: {
        ...info, running: this.host.running(info.session),
        stale: hash !== digest(JSON.stringify(studyDraft(idea.draft, info.evidence)))
      }
    }
  }

  private write(row: Row) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const path = this.path(row.id)
    const temp = join(this.dir, randomUUID() + '.tmp')
    const updated = { ...row, revision: row.revision + 1, updatedAt: Date.now() }
    writeFileSync(temp, JSON.stringify(updated), { flag: 'wx', mode: 0o600 })
    renameSync(temp, path)
    return this.view(updated)
  }

  list(): Idea[] {
    if (!existsSync(this.dir)) return []
    if (!lstatSync(this.dir).isDirectory()) throw new Error('Check the local ideas folder.')
    return readdirSync(this.dir).filter(f => f.endsWith('.json') && uuid.test(f.slice(0, -5)))
      .map(f => this.view(this.read(f.slice(0,-5)))).sort((a,b) => b.updatedAt - a.updatedAt)
  }

  save(input: IdeaDraft, ref?: IdeaRef) {
    const draft = parseIdea(input)
    const row = ref === undefined ? { id: randomUUID(), revision: 0, updatedAt: 0 } : this.current(ref)
    return this.write({ ...row, draft })
  }

  async research(ref: IdeaRef, agent: BrowserAgent, evidence: boolean) {
    if (!isBrowserAgent(agent) || typeof evidence !== 'boolean' || !this.host.research)
      throw new Error('Select Codex or Claude Code in a named profile.')
    const row = this.current(ref)
    if (row.study && this.host.running(row.study.session)) throw new Error('Finish the current research session first.')
    const draft = studyDraft(row.draft, evidence)
    const language = this.host.language?.()
    const t = nativeText(language)
    if (!await this.host.approve(t('Start public research with {agent}?', { agent }), [
      row.draft.title, t('The model provider may receive your idea, audience, commercial notes and test plan.'),
      evidence ? t('Include evidence and source links.') : t('Exclude evidence and source links.'),
      t('Public web searches may reveal the topic. Model usage may incur charges. Review tool requests in the terminal.'),
      row.study && t('This will select a new report. Export the previous report first if you need a copy.')
    ].filter(Boolean).join('\n'))) return
    this.current(ref)
    const job = prepareResearch(this.root, draft, language)
    const hash = digest(JSON.stringify(draft))
    const session = this.host.research(agent, job)
    this.write({ ...row, study: { agent, at: Date.now(), session, hash, evidence, job: job.job } })
    return session
  }

  readStudy(ref: IdeaRef) {
    const { study } = this.current(ref)
    if (!study) throw new Error('No research session for this idea.')
    if (this.host.running(study.session)) throw new Error('Finish the research session before reading its report.')
    return readResearch(this.root, study.job)
  }

  report(ref: IdeaRef, include: boolean) {
    if (typeof include !== 'boolean') throw new Error('Choose report contents.')
    return ideaReport(this.view(this.current(ref)), include ? this.readStudy(ref) : undefined, this.host.language?.())
  }

  async create(ref: IdeaRef, input: BootstrapInput) {
    const row = this.current(ref)
    if (row.product) throw new Error('This idea already has a product.')
    this.launching.add(row.id)
    try {
      const result = await this.host.create(input)
      const { id, name, addedAt } = result.product
      try {
        this.write({ ...row, product: { id, name, addedAt }, draft: { ...row.draft, decision: 'build', template: input.template } })
      } catch {
        result.warning = [result.warning, 'Product created. Its link to the idea could not be saved.'].filter(Boolean).join(' ')
      }
      return result
    } finally { this.launching.delete(row.id) }
  }
}

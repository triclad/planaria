import type { Creative, MakeJob, MakeModel, MakeOption, MakeRequest, OptionValue } from '../domain/growth'
import { dataUrl, sniff } from './media'
import { amount, find, idIn, isRow, lost, rows, text, Told, Unsure, type Call } from './tools'

// Pictures and videos come from Floniks, through its MCP server. The price in credits is read for the exact request
// before the owner is asked; a task that was paid for is remembered, so that its files are never paid for twice.
type Kind = Creative['kind']
const taskType = (kind: Kind, reference: boolean) => (reference ? 'image' : 'text') + '_to_' + kind
const maxBytes = 200 * 1024 * 1024
const isValue = (value: unknown): value is OptionValue => typeof value === 'string' && value.length <= 100 || typeof value === 'number' && Number.isFinite(value) || typeof value === 'boolean'

export async function models(call: Call, kind: Kind, reference: boolean): Promise<MakeModel[]> {
  const type = taskType(kind, reference), answer = await call('list_model_aliases', { type, limit: 50 })
  return rows(answer, r => r.type === type && typeof r.id === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(r.id)).map(r => {
    const credits = amount(r.default_credit_cost) ?? amount(r.credit_cost)
    return { id: r.id as string, name: text(r.name, 80) || (r.id as string), about: text(r.description, 200), ...(credits !== undefined ? { credits } : {}) }
  })
}

/** The choices of one model. Only options with a fixed list are shown; for everything else the model's own default counts. */
export async function options(call: Call, model: string): Promise<MakeOption[]> {
  const answer = await call('get_model_params', { modelId: model }), found = find(answer, r => Array.isArray(r.basic))
  return (found ? found.basic as unknown[] : []).filter(isRow).flatMap(row => {
    const name = text(row.name, 60), listed = Array.isArray(row.enum) ? row.enum.filter(isValue) : [], choices = listed.length ? listed : row.type === 'boolean' ? [true, false] : []
    return /^[A-Za-z0-9_.-]{1,60}$/.test(name) && choices.length > 1
      ? [{ name, about: text(row.description, 200), choices: choices.slice(0, 60), ...(isValue(row.default) && choices.includes(row.default) ? { value: row.default } : {}) }] : []
  }).slice(0, 12)
}

const order = (request: MakeRequest) => ({ modelId: request.model, modelType: taskType(request.kind, !!request.reference), prompt: request.prompt, parameters: request.options })
/** What exactly this costs. Asking is free. */
export async function quote(call: Call, request: MakeRequest): Promise<number> {
  const credits = amount(find(await call('quote_single_task', order(request)), r => amount(r.creditCost) !== undefined)?.creditCost)
  if (credits === undefined) throw new Error('Floniks named no price for this. Choose another model.')
  return credits
}
export async function balance(call: Call): Promise<number | undefined> {
  const row = find(await call('get_credit_balance', {}), r => 'subscription_credit' in r || 'onetime_purchase_credit' in r)
  const parts = [amount(row?.subscription_credit), amount(row?.onetime_purchase_credit)].filter(n => n !== undefined)
  return parts.length ? parts.reduce((a, b) => a + b, 0) : undefined
}

/** Puts a file on a public address of Floniks, where a model or a network can fetch it. */
export async function publish(call: Call, bytes: Buffer, mime: string): Promise<string> {
  const picture = mime.startsWith('image/')
  if (picture && bytes.length > 10 * 1024 * 1024) throw new Error('This picture is larger than 10 MB. Choose a smaller one.')
  const answer = await call(picture ? 'upload_image' : 'upload_video', { dataUrl: dataUrl(bytes, mime) })
  const row = find(answer, r => Object.values(r).some(isAddress)), url = row && Object.values(row).find(isAddress)
  if (typeof url !== 'string') throw new Error('Floniks gave no address for the file. Nothing was sent.')
  return url
}
const isAddress = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 2000 || !value.startsWith('https://')) return false
  try { const url = new URL(value); return !url.username && !url.password } catch { return false }
}

/** Starts the paid task. From here on its files are fetched by its number. */
export async function start(call: Call, request: MakeRequest, credits: number, now: number, reference?: string): Promise<MakeJob> {
  const answer = await call('single_task', { ...order(request), ...(reference ? { imageUrls: [reference] } : {}) }), task = idIn(answer, 'taskId', 'task_id', 'id')
  if (!task) throw lost('Floniks')
  const charged = amount(find(answer, r => amount(r.creditCost) !== undefined)?.creditCost)
  return { task, kind: request.kind, model: request.model, prompt: request.prompt, credits: charged ?? credits, at: now }
}

export class TaskFailed extends Told {}
/** Waits for a task and brings its files to this computer. */
export async function collect(call: Call, job: MakeJob, web: { fetch: typeof fetch; wait(ms: number): Promise<void> }): Promise<{ bytes: Buffer; mime: string }[]> {
  let answer: unknown, done = false, misses = 0
  for (let tries = 0; !done && tries < 40; tries++) {
    try { answer = await call('get_task', { id: job.task, wait_seconds: 50 }); misses = 0 } catch (error) {
      if (!(error instanceof Unsure) || ++misses > 3) throw error
      await web.wait(5000)
      continue
    }
    const row = find(answer, r => r.status !== undefined && ('terminal' in r || 'progress' in r)), status = Number(row?.status)
    if (status >= 5000 && status < 6000) throw new TaskFailed('Floniks could not make this and gives the credits back. {reason}', { reason: text(row?.error_message, 300) })
    done = row?.terminal === true || status === 2000
    if (!done) await web.wait(2000)
  }
  if (!done) throw new Error('Floniks is still working on it. Fetch it later; that costs nothing.')
  const urls = new Set<string>()
  const walk = (value: unknown, depth = 0) => {
    if (depth > 8) return
    if (Array.isArray(value)) for (const item of value) { if (isAddress(item)) urls.add(item); else walk(item, depth + 1) }
    else if (isRow(value)) {
      if (isAddress(value.url)) urls.add(value.url)
      for (const item of Object.values(value)) walk(item, depth + 1)
    }
  }
  walk(find(answer, r => Array.isArray(r.outputs))?.outputs)
  const files: { bytes: Buffer; mime: string }[] = []
  for (const url of [...urls].slice(0, 12)) {
    const response = await web.fetch(url, { signal: AbortSignal.timeout(600_000) }).catch(() => undefined)
    if (!response?.ok || response.url && !isAddress(response.url) || Number(response.headers.get('content-length')) > maxBytes) continue
    const bytes = Buffer.from(await response.arrayBuffer().catch(() => new ArrayBuffer(0))), mime = sniff(bytes)
    // A video may come with its cover picture. Only what was ordered is kept.
    if (mime?.startsWith(job.kind + '/') && bytes.length <= maxBytes) files.push({ bytes, mime })
  }
  if (!files.length) throw new Error('The files could not be fetched from Floniks. Fetch them again; that costs nothing.')
  return files
}

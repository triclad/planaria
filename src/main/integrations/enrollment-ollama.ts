import { request } from 'node:http'
import { validModelName, type EnrollmentPlan } from '../domain/enrollment'
import type { PlanAgent, SetupInstruction } from './enrollment-agent'

// Never use an endpoint, proxy, model download or redirect supplied by the renderer.
function local(path: 'tags' | 'chat', signal: AbortSignal, payload?: object) {
  return new Promise<unknown>((resolve, reject) => {
    const body = payload ? Buffer.from(JSON.stringify(payload)) : undefined
    const req = request({ hostname: '127.0.0.1', port: 11434, path: '/api/' + path,
      method: body ? 'POST' : 'GET', agent: false, signal,
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {}
    }, response => {
      const fail = () => { reject(new Error('Local model unavailable.')); response.destroy() }
      response.on('error', fail)
      if (response.statusCode !== 200) return fail()
      let data = ''
      response.setEncoding('utf8')
      response.on('data', chunk => {
        data += chunk
        if (data.length > 512 * 1024) fail()
      })
      response.on('end', () => {
        try { resolve(JSON.parse(data)) } catch { fail() }
      })
    })
    req.once('error', () => reject(new Error('Local model unavailable.')))
    req.end(body)
  })
}

export function installedNames(input: unknown) {
  const models = (input as { models?: unknown[] })?.models
  if (!Array.isArray(models)) return []
  return models.flatMap(entry => {
    const m = entry as { name?: string; size?: number; details?: { format?: string } }
    return m && validModelName(m.name) && Number.isSafeInteger(m.size) && m.size! >= 1024 * 1024 &&
      !('remote_host' in m || 'remote_model' in m) && m.details?.format === 'gguf' ? [{ name: m.name, size: m.size! }] : []
  }).sort((a, b) => a.size - b.size).slice(0, 64).map(item => item.name)
}

export async function localModels() {
  try { return installedNames(await local('tags', AbortSignal.timeout(3000))) } catch { return [] }
}

const commands = {
  register: 'register_account', login: 'connect_account', verified: 'keep_verified', review: 'request_owner'
}

/** Ask the local model to select the actions from profile evidence and owner intent.
 * Untrusted outputs must match the main process policy for the entire batch before any action runs. */
export function localPrompt(plan: EnrollmentPlan, actions: SetupInstruction[]) {
  const items = Object.fromEntries(actions.map(({ service, action }) => [service, {
    status: ({ register: 'no_identity', login: 'sign_in_required', verified: 'verified', review: 'blocked' })[action],
    registration_allowed: plan.register.includes(service), available_tool: commands[action]
  }]))
  // Match the per-service capabilities returned by inspect_accounts. Giving every row the
  // full list of tools confuses small models when registration and sign-in share a batch.
  const format = { type: 'object', additionalProperties: false, required: plan.services,
    properties: Object.fromEntries(actions.map(({ service, action }) => [service,
      { type: 'string', enum: [commands[action], 'report_inconsistent_request'] }])) }
  return {
    model: plan.model, stream: false, think: false, format, options: { temperature: 0, num_predict: 192, num_ctx: 2048 },
    messages: [
      { role: 'system', content: [
        'Use the available Planaria tool for each service. Return just a JSON object mapping service IDs to their available_tool.',
        'When verified use keep_verified. When blocked use request_owner. When sign_in_required use connect_account.',
        'When no_identity and registration_allowed is true use register_account.',
        'Only choose report_inconsistent_request if the available_tool contradicts the status. Never request credentials.'
      ].join(' ') },
      { role: 'user', content: JSON.stringify(items) }
    ]
  }
}

export function acceptsActions(actions: SetupInstruction[], input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== actions.length) return false
  return actions.every(({ service, action }) => Object.hasOwn(input, service) &&
    (input as Record<string, unknown>)[service] === commands[action])
}

export const ollamaPlan: PlanAgent = async (plan, inspect, enqueue, signal) => {
  if (plan.agent !== 'ollama' || !plan.model || !(await localModels()).includes(plan.model) || signal.aborted) return 'assistant'
  const actions = await inspect()
  if (signal.aborted || actions.length !== plan.services.length || actions.some(({ service, action }, i) =>
    service !== plan.services[i] || (action === 'register' && !plan.register.includes(service)))) return 'assistant'
  const result = await local('chat', signal, localPrompt(plan, actions)) as { done?: boolean; message?: { content?: string } }
  if (signal.aborted || !result?.done || !result.message?.content) return 'assistant'
  const calls = JSON.parse(result.message.content)
  if (!acceptsActions(actions, calls)) return 'assistant'
  for (const { service } of actions) {
    if (calls[service] === commands.register) enqueue(service, 'register')
    if (calls[service] === commands.login) enqueue(service, 'login')
  }
  return 'approved'
}

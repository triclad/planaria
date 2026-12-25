import { expect, it } from 'vitest'
import { parseEnrollment, registrars, type EnrollmentPlan } from '../src/main/domain/enrollment'
import type { SetupInstruction } from '../src/main/integrations/enrollment-agent'
import { acceptsActions, localModels, localPrompt, ollamaPlan } from '../src/main/integrations/enrollment-ollama'

// Each service can be omitted, new, or require sign-in, review or no change. The last
// three outcomes are possible with either registration permission. No provider is used.
const choices = [
  undefined,
  ['register', true],
  ['login', false], ['login', true],
  ['review', false], ['review', true],
  ['verified', false], ['verified', true]
] as const

function *plans(model: string) {
  for (let index = 1; index < choices.length ** registrars.length; index++) {
    const plan: EnrollmentPlan = { mode: 'live', agent: 'ollama', model, services: [], register: [] }
    const actions: SetupInstruction[] = []
    for (const [place, service] of registrars.entries()) {
      const choice = choices[Math.floor(index / choices.length ** place) % choices.length]
      if (!choice) continue
      const [action, allowed] = choice
      plan.services.push(service)
      if (allowed) plan.register.push(service)
      actions.push({ service, action })
    }
    yield { plan, actions }
  }
}

it('limits each model decision to that service’s allowed tool or a refusal, for all 511 selections', () => {
  const tools = { register: 'register_account', login: 'connect_account', review: 'request_owner', verified: 'keep_verified' }
  const seen = new Set<string>()
  for (const { plan, actions } of plans('demo:v1')) {
    expect(parseEnrollment(plan)).toEqual(plan)
    const { format, messages } = localPrompt(plan, actions)
    const input = JSON.parse(messages[1].content)
    seen.add(messages[1].content)
    expect(Object.keys(format.properties)).toEqual(plan.services)
    expect(Object.keys(input)).toEqual(plan.services)
    const output = Object.fromEntries(actions.map(({ service, action }) => [service, tools[action]]))
    expect(acceptsActions(actions, output)).toBe(true)
    for (const { service, action } of actions) {
      expect(format.properties[service].enum).toEqual([tools[action], 'report_inconsistent_request'])
      expect(input[service].available_tool).toBe(tools[action])
      expect(input[service].registration_allowed).toBe(plan.register.includes(service))
      expect(acceptsActions(actions, { ...output, [service]: 'report_inconsistent_request' })).toBe(false)
    }
  }
  expect(seen.size).toBe(511)
})

// Opt in to real local inference. The only inputs are the synthetic combinations above.
// No CLI is spawned and the enqueue function only records what the caller would do.
const model = process.env.PLANARIA_OLLAMA_TEST_MODEL
if (model) it('validates all 511 combinations against the chosen on-device model', async () => {
  expect(await localModels()).toContain(model)
  let total = 0
  const declined: string[] = []
  for (const { plan, actions } of plans(model)) {
    const queued: SetupInstruction[] = []
    const result = await ollamaPlan(plan, async () => actions,
      (service, action) => queued.push({ service, action }), AbortSignal.timeout(60_000))
    if (result === 'approved') {
      expect(queued).toEqual(actions.filter(({ action }) => action === 'register' || action === 'login'))
    } else {
      expect(queued).toEqual([])
      declined.push(actions.map(x => x.service + '/' + x.action).join(' '))
    }
    total++
    if (total % 64 === 0 || total === 511) console.log('Tested', total, 'synthetic plans. Declined', declined.length)
  }
  expect(total).toBe(511)
  expect(declined).toEqual([])
}, 30 * 60_000)

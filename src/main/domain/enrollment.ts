import { isBrowserAgent, type BrowserAgent } from './model'
import { accountVerified, type ServiceView } from './infrastructure'

// A Google identity is one registration. Analytics and Firebase are separate grants in the checklist.
export const registrars = ['github', 'gcp', 'cloudflare'] as const
export type Registrar = typeof registrars[number]
export function isRegistrar(value: unknown): value is Registrar { return registrars.some(id => id === value) }
export type EnrollmentMode = 'practice' | 'live'
export type EnrollmentAgent = BrowserAgent | 'local' | 'ollama'

export function validModelName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 120 && !/cloud/i.test(value) &&
    /^(?:[a-z\d][a-z\d_.-]*\/){0,2}[a-z\d][a-z\d_.-]*:[a-z\d][a-z\d_.-]*$/i.test(value)
}
export interface EnrollmentPlan {
  mode: EnrollmentMode
  agent: EnrollmentAgent
  model?: string
  services: Registrar[]
  /** Registration may be offered only for these services and only when there is no profile identity. */
  register: Registrar[]
}

export function parseEnrollment(input: unknown): EnrollmentPlan | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).some(key => !['mode', 'agent', 'model', 'services', 'register'].includes(key))) return
  const { mode, agent, model, services, register } = input as EnrollmentPlan
  const list = (items: unknown): items is Registrar[] => Array.isArray(items) && items.length <= registrars.length &&
    new Set(items).size === items.length && [...items].every(isRegistrar)
  if (agent === 'ollama' ? !validModelName(model) : model !== undefined) return
  if (mode !== 'practice' && mode !== 'live' || !isBrowserAgent(agent) && agent !== 'ollama' && !(agent === 'local' && mode === 'practice') ||
    !list(services) || !services.length || !list(register) || register.some(id => !services.includes(id)) ||
    mode === 'practice' && services.length !== register.length) return
  return { mode, agent, ...(agent === 'ollama' ? { model } : {}), services: [...services], register: [...register] }
}

export type EnrollmentIssue = 'tool' | 'changed' | 'alternative' | 'offline' | 'denied' | 'timeout' | 'unverified' | 'busy'
export type Finding = { kind: 'verified'; count: number; partial: boolean; checkedAt: number } |
  { kind: 'missing' | 'login' } | { kind: 'issue'; reason: EnrollmentIssue }

/** A provider redirect, acknowledged prompt, model response or successful CLI exit is never proof. */
export function finding(row: ServiceView, now: number): Finding {
  if (accountVerified(row, now) && row.inventory)
    return { kind: 'verified', count: row.inventory.resources.length, partial: row.inventory.truncated, checkedAt: row.checkedAt! }
  if (row.seen || row.state === 'wrong-account') return { kind: 'issue', reason: 'changed' }
  if (row.signing || row.checking) return { kind: 'issue', reason: 'busy' }
  if (row.state === 'signed-out' || row.state === 'expired')
    return { kind: row.account || row.accounts.length || row.state === 'expired' ? 'login' : 'missing' }
  const reason = row.trouble
  return { kind: 'issue', reason: reason === 'tool' || reason === 'denied' || reason === 'offline' || reason === 'timeout'
    ? reason : 'unverified' }
}

export type EnrollmentStep = 'waiting' | 'checking' | 'queued' | 'registering' | 'authorizing' | 'reading' |
  'attention' | 'verified' | 'skipped'
export type EnrollmentPath = 'register' | 'login'
export interface EnrollmentRow {
  id: Registrar
  step: EnrollmentStep
  path?: EnrollmentPath
  issue?: EnrollmentIssue
  result?: Extract<Finding, { kind: 'verified' }>
  /** Only the offline practice registrar can attest to account creation. */
  created?: true
}
export type EnrollmentEvent = 'checked' | 'reused' | 'scheduled-registration' | 'scheduled-login' |
  'registered' | 'email-confirmed' | 'presented' | 'challenge' | 'redeemed' | 'read' | 'blocked' | 'skipped'
export interface EnrollmentView {
  key: string
  turn: number
  mode: EnrollmentMode
  agent: EnrollmentAgent
  phase: 'assistant' | 'running' | 'owner' | 'failed' | 'finished' | 'stopped'
  rows: EnrollmentRow[]
  history: { id: Registrar; event: EnrollmentEvent; at: number }[]
  current?: Registrar
  error?: 'assistant' | 'assistant-login' | 'expired' | 'busy'
  /** The profile's own mailbox can be opened at the messages of this service. */
  mail?: boolean
}
export const enrollmentCommands = ['stop', 'skip', 'retry', 'authorize', 'reopen', 'mail', 'device', 'locate', 'help'] as const
export type EnrollmentCommand = typeof enrollmentCommands[number]

// Google confirms a new account by phone or on its own page, so there is no message to look for.
const senders: Partial<Record<Registrar, string>> = { github: 'github.com', cloudflare: 'cloudflare.com' }
/** Gmail showing only messages of these senders. The person reads them; Planaria never does. */
export function mailSearch(senders: readonly string[], days = 1) {
  const from = senders.length > 1 ? '%28' + senders.join('+OR+') + '%29' : senders[0]
  return 'https://mail.google.com/mail/u/0/#search/from%3A' + from + '+newer_than%3A' + days + 'd'
}
export function verificationMail(service: Registrar) {
  const sender = senders[service]
  return sender && mailSearch([sender])
}

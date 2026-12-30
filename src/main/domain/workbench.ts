import { inventoryLifetimeMs, isNative, type AccountsView, type ConnectionView, type Inventory } from './accounts'
import type { Checklist, ServiceView } from './infrastructure'
import { providers, resourceIds, type ResourceId } from './resources'

export const keyServices = ['posthog', 'play', 'cloudflare'] as const
export type KeyService = typeof keyServices[number]
export type KeyStatus = Record<KeyService, boolean>
export const takesKey = (id: ResourceId): id is KeyService => keyServices.some(key => key === id)
export interface WorkbenchData extends AccountsView {
  resume?: Checklist
  keys: KeyStatus
  services: (Pick<ServiceView, 'id' | 'state' | 'account' | 'target' | 'checkedAt' | 'seen'> & { pending?: boolean })[]
}

export type Method = 'auth' | 'api' | 'mcp'
export interface ServiceRow {
  id: ResourceId
  saved?: ConnectionView
  infrastructure?: WorkbenchData['services'][number]
  hasKey: boolean
  configured: boolean
  method: Method
  /** Fresh resources in this profile only. A search can narrow this list without changing the original. */
  inventory?: Inventory
  matching?: boolean
}

function recentInventory(data: WorkbenchData, saved: ConnectionView | undefined, service: ServiceRow['infrastructure'], now: number) {
  if (!saved || saved.via !== 'native' || !isNative(saved.id) || saved.status !== 'verified' || !saved.inventory ||
    saved.checkedAt === undefined || !(now >= saved.checkedAt && now - saved.checkedAt < inventoryLifetimeMs)) return
  const checkedAt = saved.checkedAt
  const unsafe = (row: ServiceRow['infrastructure']) => row && (
    row.pending || row.seen || row.state === 'wrong-account' || (row.account && row.account !== saved.account) ||
    (['expired', 'signed-out', 'trouble'].includes(row.state) && (row.checkedAt === undefined || row.checkedAt >= checkedAt))
  )
  if (unsafe(service)) return
  if ((saved.id === 'firebase' || saved.id === 'ga4') && unsafe(data.services.find(s => s.id === 'gcp'))) return
  return saved.inventory
}

// A server or key being present is never evidence that a service accepted it.
export function serviceRows(data: WorkbenchData, now = Date.now()): ServiceRow[] {
  return resourceIds.map(id => {
    const saved = data.connections.find(c => c.id === id)
    const infrastructure = data.services.find(s => s.id === id)
    const hasKey = takesKey(id) && data.keys[id]
    const configured = !!(saved || infrastructure?.account || hasKey)
    const method = saved?.via === 'mcp' ? 'mcp' : saved || infrastructure?.account ? 'auth' :
      hasKey || (takesKey(id) && !isNative(id)) ? 'api' : 'auth'
    return { id, saved, infrastructure, hasKey, configured, method, inventory: recentInventory(data, saved, infrastructure, now) }
  })
}

/** Saved sign-ins which need the owner's attention. An unused service or a saved
 * API key on its own is neither a verified login nor a broken connection. */
export function needsAccountReview({ saved, infrastructure: service }: ServiceRow) {
  if (service?.pending || (!saved && !service?.account)) return false
  const older = saved?.status === 'expired'
  if (saved && saved.status !== 'verified' && !older) return true
  if (saved && saved.via !== 'native') return false
  return !!service && (!!service.seen || (!!saved && !!service.account && service.account !== saved.account) ||
    ['expired', 'wrong-account', 'trouble', 'signed-out'].includes(service.state) || (!older && service.state === 'unchecked'))
}

export interface Filters { query: string; group: string; method: Method | 'all' | 'resources'; configured: boolean; review?: boolean }
const searchText = (text: string) => text.normalize('NFKC').toLowerCase()
export function filterServices(data: WorkbenchData, filters: Filters, label: (group: string) => string, now = Date.now()) {
  const terms = searchText(filters.query).trim().split(/\s+/).filter(Boolean)
  return serviceRows(data, now).filter(row => {
    const { id, configured, hasKey, saved, infrastructure, inventory } = row
    const { group, name } = providers[id]
    if (filters.group && filters.group !== group) return false
    if (filters.configured && !configured) return false
    if (filters.review && !needsAccountReview(row)) return false
    if (filters.method === 'resources' && !inventory) return false
    if (filters.method === 'api' && (!takesKey(id) || (filters.configured && !hasKey))) return false
    if (filters.method === 'auth' && (filters.configured || saved) &&
      !infrastructure?.account && (!saved || saved.via === 'mcp')) return false
    if (filters.method === 'mcp' && filters.configured && saved?.via !== 'mcp') return false
    const server = data.servers.find(s => s.name === saved?.server)
    const text = searchText([id, name, group, label(group), saved?.account, saved?.server, saved?.via, server?.host,
      saved?.serviceAccount, infrastructure?.account]
      .join(' '))
    const remaining = terms.filter(term => !text.includes(term))
    if (!remaining.length) return true
    const match = (label: string, id: string) => {
      const description = searchText(label + ' ' + id)
      return remaining.every(term => description.includes(term))
    }
    const target = infrastructure?.target
    const matchesDefault = filters.method !== 'resources' && !!target && match(target.label, target.id)
    if (!inventory || filters.method === 'api' || filters.method === 'mcp') return matchesDefault
    // All resource-specific terms must describe the same item, never two unrelated repositories.
    const resources = inventory.resources.filter(item => match(item.label, item.target))
    if (!resources.length) return matchesDefault
    row.inventory = { ...inventory, resources }
    row.matching = true
    return true
  }).sort((a, b) => filters.method === 'mcp' ? Number(b.saved?.via === 'mcp') - Number(a.saved?.via === 'mcp') : 0)
}

// Each skill pairs the instructions sent to the agent with a step shown to the person.
// Fixed text only. Never interpolate a profile name, account, URL, key or MCP response.
export const connectionSkills = {
  'inspect-connection': {
    title: 'Check the saved connection',
    instruction: 'Start with connection_status. Use only the reported method and status. If the identity needs checking, have the owner compare it in Planaria.'
  },
  'verify-access': {
    title: 'Request a read-only access check',
    instruction: 'For a saved native account needing verification, ask once with request_verification. Only the owner can approve. If declined or unsuccessful, stop. Never assume access from a saved account.'
  },
  'select-account': {
    title: 'Open the account and review the result',
    instruction: 'Use open_panel for the selected service. Explain the next step in Planaria, or summarize the check. The owner chooses the identity, confirms each connection and decides whether to set a default.'
  },
  'prepare-key': {
    title: 'Open the private key form',
    instruction: 'Open the API key panel with open_panel. Ask the owner to enter or import the credential there if needed. Never ask for the value or the contents of a file.'
  },
  'choose-domain-site': {
    title: 'Open the site selector for the domain token',
    instruction: 'Open the site selector with open_panel. The owner chooses an existing Cloudflare site and manages the domain token in its launch guide. Do not ask for a token, publish a site or purchase a domain.'
  },
  'map-server': {
    title: 'Open server settings or link a service',
    instruction: 'If there are no servers or the binding is stale, open_servers. Otherwise open_panel to select the MCP method for this service. The owner checks the endpoint, authenticates and saves.'
  },
  'prepare-tab': {
    title: 'Prepare single-tab permission',
    instruction: 'Open the tab permission panel with open_panel. The owner must verify the account and pair the tab before starting a separate browser session. You have no browser access.'
  },
  'owner-handoff': {
    title: 'Pause for your confirmation',
    instruction: 'Stop here. Give one next step in everyday language and distinguish saved settings from verified access. Wait for the owner. Do not claim a change was made.'
  }
} as const
export const tasks = {
  account: { title: 'Check an account', skills: ['inspect-connection', 'verify-access', 'select-account'] },
  key: { title: 'Set up an API key', skills: ['inspect-connection', 'prepare-key', 'owner-handoff'] },
  mcp: { title: 'Connect an MCP server', skills: ['inspect-connection', 'map-server', 'owner-handoff'] },
  web: { title: 'Review access on a website', skills: ['inspect-connection', 'prepare-tab', 'owner-handoff'] }
} as const
export type TaskId = keyof typeof tasks
export interface TaskScope { id: ResourceId; task: TaskId }
export type TaskProgress = 'inspected' | 'checking' | 'verified' | 'opened' | 'blocked' | 'revoked'
export type AccountAction = 'signup' | 'login' | 'verify'
export interface PanelRequest extends TaskScope {
  session: string
  request: string
  servers: boolean
  connect?: true
  action?: AccountAction
}

export function validTask(value: unknown): value is TaskScope {
  if (!value || typeof value !== 'object') return false
  const { id, task } = value as TaskScope
  return resourceIds.includes(id) && typeof task === 'string' && Object.hasOwn(tasks, task) &&
    (task !== 'key' || takesKey(id))
}

export function taskSkills({ id, task }: TaskScope) {
  return tasks[task].skills.filter(key => key !== 'verify-access' || isNative(id))
    .map(key => key === 'prepare-key' && id === 'cloudflare' ? 'choose-domain-site' as const : key)
}

export function defaultTask({ method, id, saved }: ServiceRow, filter: Filters['method']): TaskId {
  const via = filter === 'all' ? method : filter
  if (via === 'auth' && saved?.reviewOnly) return 'web'
  return via === 'api' && takesKey(id) ? 'key' : via === 'mcp' ? 'mcp' : 'account'
}

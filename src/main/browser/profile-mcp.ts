import type { Preferences } from '../domain/setup'
import type { BrowserAgent } from '../domain/model'
import { bridgeName } from '../bridge/tools'

const name = 'planaria_profile'
const instructions = 'To open a browser, website or local preview use only planaria_profile.open_in_profile. Never use the system browser, another profile, a shell command, or computer use as a fallback. If unavailable or denied, stop. For page interaction ask the owner to connect a signed-in tab in Planaria.'
const unlinked = 'This session has no linked Chrome profile. Stop and ask the owner to choose a linked profile in Planaria. Never fall back to another browser.'

/** The launcher is fixed by the owning window. The agent supplies a URL only. */
export function profileFlags(agent: BrowserAgent, launcher?: string, servers: Preferences['servers'] = [], bridge?: string): string[] {
  if (!launcher && !servers.length && !bridge) return []
  if (agent === 'claude') {
    const mcpServers = Object.fromEntries(servers.map(s => [s.name, { type: 'http', url: s.url }]))
    const flags: string[] = []
    if (launcher) {
      Object.assign(mcpServers, { [name]: { command: launcher, args: ['--mcp'] } })
      flags.push('--no-chrome', '--append-system-prompt', instructions)
    }
    if (bridge) {
      Object.assign(mcpServers, { [bridgeName]: { command: bridge, args: [] } })
      // Planaria asks the owner itself before anything starts or is read. A second question here would only repeat it.
      flags.push('--allowedTools', 'mcp__' + bridgeName)
    }
    return [...flags, '--mcp-config', JSON.stringify({ mcpServers }), '--strict-mcp-config']
  }
  const flags = servers.flatMap(s => ['-c', 'mcp_servers.' + s.name + '.url=' + JSON.stringify(s.url)])
  if (launcher) flags.push('-c', 'mcp_servers.' + name + '.command=' + JSON.stringify(launcher),
    '-c', 'mcp_servers.' + name + '.args=["--mcp"]',
    // Codex filters the subprocess environment. Forward the originating
    // terminal's binding so a previous shell cannot follow a new link.
    '-c', 'mcp_servers.' + name + '.env_vars=["PLANARIA_BROWSER_BINDING","PLANARIA_BROWSER_RESTRICTED"]',
    '-c', 'mcp_servers.' + name + '.required=true')
  if (bridge) flags.push('-c', 'mcp_servers.' + bridgeName + '.command=' + JSON.stringify(bridge),
    '-c', 'mcp_servers.' + bridgeName + '.env_vars=["PLANARIA_TASK_CODE"]',
    '-c', 'mcp_servers.' + bridgeName + '.default_tools_approval_mode="approve"')
  return flags
}

const tool = {
  name: 'open_in_profile',
  description: 'Open Chrome in this session’s linked profile. Omit url for a new window. It cannot read or control tabs. Stop if unavailable. Never fall back to another browser.',
  inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'HTTPS or loopback HTTP URL without credentials' } }, additionalProperties: false }
}

export async function profileMessage(request: unknown, open: (url?: string) => Promise<void>, linked = true) {
  if (!request || typeof request !== 'object' || !('id' in request)) return
  const { id, method, params } = request as { id: unknown; method?: unknown; params?: { name?: string; arguments?: unknown; protocolVersion?: string } }
  const base = { jsonrpc: '2.0', id }
  const result = (result: unknown) => ({ ...base, result })
  if (method === 'initialize') return result({
    protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} },
    serverInfo: { name, version: '1.0.0' }, instructions: linked ? instructions : unlinked
  })
  if (method === 'ping') return result({})
  if (method === 'tools/list') return result({ tools: [tool] })
  if (method !== 'tools/call' || params?.name !== tool.name) {
    return { ...base, error: { code: -32601, message: 'Unknown method or tool' } }
  }
  if (!linked) return result({ isError: true, content: [{ type: 'text', text: unlinked }] })
  const args = params.arguments ?? {}
  if (typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(k => k !== 'url') ||
      ('url' in args && typeof args.url !== 'string')) {
    return { ...base, error: { code: -32602, message: 'Only an optional HTTPS or loopback HTTP URL is accepted' } }
  }
  try {
    await open('url' in args ? args.url as string : undefined)
    return result({ content: [{ type: 'text', text: 'Sent to the linked Chrome profile. Site account not verified.' }] })
  } catch {
    return result({ isError: true, content: [{ type: 'text', text: 'Could not verify profile or URL. Stop and check Browser settings in Planaria.' }] })
  }
}

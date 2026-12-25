// Hands a browser lane to an agent session. The agent gets one browser tool, pointed at the lane's port, and
// nothing else browser-shaped, so it cannot drift to another Chrome or profile. Next to it, planaria_files
// handles uploads and downloads inside the product folder; the browser tool's own upload_file is switched
// off and file:// navigation is refused, so files reach a website only through that folder guard.
//
// - Claude Code: `--mcp-config <file> --strict-mcp-config`. The file lives in Planaria's app data, not in the
//   product repository, so nothing is committed and Claude Code does not ask to trust a project .mcp.json.
//   --strict-mcp-config makes the session ignore the user's other MCP servers (including other browser tools).
// - Codex: `-c mcp_servers.<name>.command=…` / `.args=…` overrides at launch (codex-cli 0.178 marks -c as
//   deprecated but still applies it). Codex still loads the user's own mcp_servers from config.toml; there is
//   no strict switch, so the prompt names the one tool to use.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { BrowserAgent } from '../domain/model'
import { browserUrl, type BrowserLane } from './lanes'

export const BROWSER_SERVER = 'planaria_browser'
export const FILES_SERVER = 'planaria_files'
export const DEVTOOLS_MCP = 'chrome-devtools-mcp@1.16.0'
/** Browser-tool tools a lane session must not have: uploads go through planaria_files instead. */
export const BLOCKED_BROWSER_TOOLS = ['upload_file']

export interface McpServerSpec {
  command: string
  args: string[]
  env?: Record<string, string>
}

export function mcpServer(lane: BrowserLane, platform: NodeJS.Platform = process.platform): McpServerSpec {
  const args = ['-y', DEVTOOLS_MCP, '--browserUrl', browserUrl(lane), '--usageStatistics=false', '--no-performance-crux', '--fileNavigations=false']
  // On Windows npx is npx.cmd, which a process can only start through cmd.exe.
  return platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', ...args] } : { command: 'npx', args }
}

/** How to start planaria_files: Planaria's own binary as Node in the app, `node` in tests. */
export interface FilesServerLauncher {
  command: string
  script: string
  env?: Record<string, string>
}

export function filesServer(launcher: FilesServerLauncher, lane: BrowserLane, filesRoot: string): McpServerSpec {
  return {
    command: launcher.command,
    args: [launcher.script, '--browser-url', browserUrl(lane), '--files-root', filesRoot, '--product', lane.productId],
    ...(launcher.env ? { env: launcher.env } : {})
  }
}

export function writeClaudeMcpConfig(file: string, lane: BrowserLane, files?: McpServerSpec): string {
  mkdirSync(dirname(file), { recursive: true })
  const servers: Record<string, McpServerSpec> = { [BROWSER_SERVER]: mcpServer(lane), ...(files ? { [FILES_SERVER]: files } : {}) }
  writeFileSync(file, JSON.stringify({ mcpServers: servers }, null, 2) + '\n', { mode: 0o600 })
  return file
}

/** TOML string literal (basic string, escaped). */
function toml(value: string): string {
  return JSON.stringify(value) // JSON string escapes are valid TOML basic-string escapes for this input
}

function codexServer(name: string, server: McpServerSpec): string[] {
  const flags = ['-c', `mcp_servers.${name}.command=${toml(server.command)}`, '-c', `mcp_servers.${name}.args=[${server.args.map(toml).join(',')}]`]
  if (server.env) flags.push('-c', `mcp_servers.${name}.env={${Object.entries(server.env).map(([k, v]) => `${k}=${toml(v)}`).join(',')}}`)
  return flags
}

/** Flags that bind an agent to the lane; they go before the `--` and the prompt. */
export function laneFlags(agent: BrowserAgent, lane: BrowserLane, claudeConfigFile: string, files?: McpServerSpec): string[] {
  if (agent === 'claude') {
    return ['--mcp-config', claudeConfigFile, '--strict-mcp-config', '--disallowedTools', BLOCKED_BROWSER_TOOLS.map((t) => `mcp__${BROWSER_SERVER}__${t}`).join(',')]
  }
  return [
    ...codexServer(BROWSER_SERVER, mcpServer(lane)),
    '-c', `mcp_servers.${BROWSER_SERVER}.disabled_tools=[${BLOCKED_BROWSER_TOOLS.map(toml).join(',')}]`,
    ...(files ? codexServer(FILES_SERVER, files) : [])
  ]
}

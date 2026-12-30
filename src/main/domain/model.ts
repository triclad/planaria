import type { TemplateId } from './bootstrap'

// Planaria's core vocabulary for step 1: a product is a git repository you ship; a workspace is one task's own
// worktree of that repository; a session is an agent (or a shell) running in a workspace.

export const AGENT_KINDS = ['claude', 'codex', 'gemini', 'opencode'] as const
export type AgentKind = typeof AGENT_KINDS[number]
export type BrowserAgent = 'claude' | 'codex'
export function isBrowserAgent(agent: unknown): agent is BrowserAgent {
  return agent === 'claude' || agent === 'codex'
}
export const AGENT_LABELS: Record<AgentKind, string> = {
  claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', opencode: 'OpenCode'
}

export interface Product {
  id: string // slug, unique
  name: string
  repoPath: string // the user's own checkout
  addedAt: string
  /** How it looks in the list, and whether its parts are unfolded there. */
  icon?: string
  color?: string
  open?: boolean
}

export interface Workspace {
  /** Present only on the original worktree of a product created from a starter. */
  starter?: TemplateId
  id: string
  productId: string
  name: string // also the worktree folder name
  branch: string
  path: string
  baseRef: string
  createdAt: string
}

export type SessionMode = 'terminal' // 'chat' arrives in step 3

/** The browser lane a session is bound to: one Chrome (own data folder) at this port, and its expected account. */
export interface SessionLane {
  productId: string
  port: number
  expectedAccount?: string
}

export type SessionStatus = 'running' | 'waiting' | 'stopping' | 'stopped' | 'ended' | 'failed'

export interface TerminalSnapshot {
  text: string
  sequence: number
  truncated: boolean
}

export interface SessionInfo {
  panel?: import('./terminal').PanelTerminal
  connectionTask?: import('./workbench').TaskScope
  /** Profile setup actions have their own UI. Plain workbench tasks remain terminals. */
  connectionAction?: import('./workbench').AccountAction
  assistantNeedsLogin?: true
  /** A manual Claude in Chrome session. Never implied by other browser tasks. */
  chromeCheck?: import('./claude-browser').ChromeCheck
  connectionProgress?: import('./workbench').TaskProgress
  ideaResearch?: boolean
  program?: string
  /** The address a local preview printed. */
  preview?: string
  resourceReview?: string
  /** The one MCP server a market research session may use. */
  marketResearch?: string
  profileId?: string
  /** This assistant signed in again after the session started. The session may still use the previous account. */
  signInChanged?: true
  id: string
  /** The assistant's own name for this conversation, when it is known. */
  conversation?: string
  workspaceId: string
  agent: AgentKind | 'shell'
  mode: SessionMode
  startedAt: string
  status: SessionStatus
  endedAt?: string
  exitCode?: number
  signal?: number
  account?: { account: string; matches: boolean }
  sharedOrigin?: string
  liveTab?: boolean
  lane?: SessionLane
}

/** A product's browser lane as stored. The data folder follows from the product id; the port is Chrome's. */
export interface LaneRecord {
  productId: string
  expectedAccount?: string
}

const SLUG = /[^a-z0-9]+/g

export function slugify(text: string): string {
  const slug = text.toLowerCase().replace(SLUG, '-').replace(/^-+|-+$/g, '').slice(0, 48)
  return slug || 'task'
}

/** One persistent account context. The optional Chrome fields describe an explicitly chosen local profile. */
export interface SessionProfile {
  id: string
  name: string
  directory?: string
  email?: string
}

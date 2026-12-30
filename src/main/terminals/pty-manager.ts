// Terminal sessions: the TUI way to run an agent. Each session is a login shell in a workspace, so the agent
// sees the user's own PATH, login and settings; Planaria only types the command line.
import { stripVTControlCharacters } from 'node:util'
import { previewAddress } from '../browser/site-url'
import { profileFlags } from '../browser/profile-mcp'
import { isBrowserAgent } from '../domain/model'
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import type { TerminalRequest } from '../domain/terminal'
import type { IPty } from 'node-pty'
import { AGENTS, launchArgv, shellQuote } from '../agents/catalog'
import { agentProgram, defaultShell, posixShell } from './shells'
import { agentEnvironment } from '../agents/environment'
import type { ProfileRuntime } from './profile-env'
import { sessionBridge } from './setup'
import { interactiveToolEnvironment, localToolEnvironment, textLocale, withGit } from '../integrations/tool-folders'
import { TerminalOutput } from './output'
import type { AgentKind, SessionInfo, SessionLane, TerminalSnapshot } from '../domain/model'

export interface PtyFactory {
  spawn(file: string, args: string[], options: { cwd: string; cols: number; rows: number; env: NodeJS.ProcessEnv; name: string }): IPty
}

export interface SessionEvents {
  data(sessionId: string, chunk: string, sequence: number): void
  changed(sessions: SessionInfo[]): void
}

export interface StartOptions {
  panel?: TerminalRequest & { assistantLogin?: import('../domain/model').BrowserAgent; install?: import('../domain/updates').ToolId }
  programEnvironment?: NodeJS.ProcessEnv
  /** Only a direct, main-process approved Claude in Chrome launch may set this. */
  officialChrome?: true
  connectionTask?: SessionInfo['connectionTask']
  connectionAction?: SessionInfo['connectionAction']
  ideaResearch?: boolean
  /** For a product resource review, supply only this approved Profile setup endpoint. */
  resourceServer?: { name: string; url: string }
  /** For market research, supply only this Profile MCP server and let the agent read the brief and write its result. */
  marketServer?: { name: string; url: string }
  /** Main-process only. Never accept an executable from session IPC. */
  program?: { file: string; args: string[]; label: string; onExit(code: number | null): void; pendingCode?: number }
  /** Agent flags placed before the prompt separator, e.g. the browser lane's MCP config. */
  flags?: string[]
  env?: Record<string, string>
  sharedOrigin?: string
  liveTab?: boolean
  lane?: SessionLane
  /** Runs once when the session ends (releases the browser lane). */
  onEnd?: () => void
  /** Revoke live access before signalling the process. */
  onStop?: () => void
  /** Sees the session's output too (the account check reads the agent's report from it). */
  onData?: (chunk: string) => void
}

export function sessionCommand(agent: AgentKind | 'shell', prompt?: string, flags: string[] = []): string | null {
  if (agent === 'shell') return null
  if (!Object.hasOwn(AGENTS, agent)) throw new Error(`unknown agent ${agent}`)
  return launchArgv(agent, prompt, flags).map(shellQuote).join(' ')
}

export class PtyManager {
  private readonly sessions = new Map<string, { pty?: IPty; onStop?: () => void; info: SessionInfo; output: TerminalOutput; cwd: string }>()
  private readonly finished: string[] = []

  constructor(
    private readonly factory: PtyFactory,
    private readonly events: SessionEvents,
    private readonly shell: string = defaultShell(),
    readonly runtime?: ProfileRuntime
  ) {}

  panelEnvironment(): NodeJS.ProcessEnv {
    return agentEnvironment(this.runtime?.env ?? localToolEnvironment())
  }

  /** The owner's own MCP servers and the bridge go along into a session with the official extension. Strict mode stays off,
   * because the extension's own tools must load too. */
  chromeFlags(): string[] {
    const { prefs } = this.runtime!
    return profileFlags('claude', undefined, prefs.servers, sessionBridge(this.runtime!), prefs.programs).filter(flag => flag !== '--strict-mcp-config')
  }

  start(workspaceId: string, cwd: string, agent: AgentKind | 'shell', prompt?: string, cols = 100, rows = 30, options: StartOptions = {}, id: string = randomUUID()): SessionInfo {
    // A signed-in tab or dedicated lane has its own narrower MCP configuration.
    const launcher = this.runtime?.browserLauncher
    const browserFlags = options.officialChrome ? [] : options.ideaResearch
      ? agent === 'claude'
        ? ['--no-chrome', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', 'Read,Write,WebSearch,WebFetch']
        : ['--sandbox', 'workspace-write', '--search']
      : options.marketServer && isBrowserAgent(agent)
      ? [...profileFlags(agent, undefined, [options.marketServer]),
          ...(agent === 'claude' ? ['--no-chrome', '--tools', 'Read,Write'] : ['--sandbox', 'workspace-write'])]
      : options.resourceServer && isBrowserAgent(agent)
      ? [...profileFlags(agent, undefined, [options.resourceServer]),
          ...(agent === 'claude' ? ['--no-chrome', '--tools', ''] : ['--sandbox', 'read-only'])]
      : this.runtime && isBrowserAgent(agent) && !options.sharedOrigin && !options.lane && !options.connectionTask
      // Windows has no POSIX browser launcher. Ordinary sessions still need an
      // explicit opt-out until the owner requests and verifies official Chrome.
      ? [...(agent === 'claude' && !launcher ? ['--no-chrome'] : []),
          ...profileFlags(agent, launcher, this.runtime.prefs.servers, sessionBridge(this.runtime), this.runtime.prefs.programs)]
      : agent === 'claude' && (options.sharedOrigin || options.lane || options.connectionTask) ? ['--no-chrome'] : []
    // With a name of its own, a Claude Code session can be found again and shown as a conversation.
    const resumed = options.flags?.includes('--resume') || options.flags?.[0] === 'resume'
    const named = agent === 'claude' && !resumed && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
    const flags = [...browserFlags, ...(options.flags ?? []), ...(named ? ['--session-id', id] : [])]
    const conversation = resumed ? options.flags?.[1] : named ? id : undefined
    const command = sessionCommand(agent, prompt, flags)
    // `-l` loads the user's login profile; `exec` hands the terminal to the agent, and the shell's own exit ends it.
    const shell = agent === 'shell' && this.runtime ? this.runtime.env.SHELL! : this.shell
    const base = this.runtime?.env ?? { ...withGit(), ...textLocale(process.env) }
    // The built-in terminal and AI sessions in a profile must agree on the same tools.
    // Explicit program launches (including sign-in helpers) keep their original environment.
    const env = options.programEnvironment ?? (options.panel ? this.panelEnvironment()
      : !options.program && posixShell(shell) && (this.runtime || command) ? agentEnvironment(base) : base)
    let direct: { file: string; args: string[] } | undefined
    if (!options.program && !posixShell(shell)) {
      if (agent === 'shell') direct = { file: shell, args: ['-NoLogo'] }
      else {
        // Each argument stays separate, so quotes and line breaks in a brief arrive unchanged.
        const found = agentProgram(agent, env)
        if (!found) throw new Error('Choose an available agent.')
        direct = { file: found.file, args: [...found.args, ...launchArgv(agent, prompt, flags).slice(1)] }
      }
    }
    const args = direct?.args ?? (command ? ['-l', '-c', `exec ${command}`] : ['-l'])
    const program = options.program
    const pty = this.factory.spawn(program?.file ?? direct?.file ?? shell, program?.args ?? args, {
      cwd,
      cols,
      rows,
      name: 'xterm-256color',
      env: {
        ...(!program && agent === 'shell' && posixShell(shell) ? interactiveToolEnvironment(env) : env),
        TERM: 'xterm-256color', PLANARIA_WORKSPACE_ID: workspaceId, ...options.env,
        ...(this.runtime && (options.officialChrome || options.sharedOrigin || options.lane || options.resourceServer || options.marketServer || options.ideaResearch || options.connectionTask) ? { PLANARIA_BROWSER_RESTRICTED: '1' } : {})
      }
    })
    const info: SessionInfo = {
      ...(this.runtime ? { profileId: this.runtime.profile.id } : {}),
      id, workspaceId, agent, mode: 'terminal', status: 'running', startedAt: new Date().toISOString(),
      ...(conversation ? { conversation } : {}),
      ...(options.panel ? { panel: { ...options.panel, directory: cwd, shell: basename(shell) } } : {}),
      ...(program ? { program: program.label } : {}),
      ...(options.officialChrome ? { chromeCheck: 'waiting' as const } : {}),
      ...(options.connectionTask ? { connectionTask: options.connectionTask } : {}),
      ...(options.connectionAction ? { connectionAction: options.connectionAction } : {}),
      ...(options.ideaResearch ? { ideaResearch: true } : {}),
      ...(options.resourceServer ? { resourceReview: options.resourceServer.name } : {}),
      ...(options.marketServer ? { marketResearch: options.marketServer.name } : {}),
      ...(options.sharedOrigin ? { sharedOrigin: options.sharedOrigin, liveTab: options.liveTab } : {}),
      ...(options.lane ? { lane: options.lane } : {})
    }
    const output = new TerminalOutput()
    this.sessions.set(id, { pty, info, output, onStop: options.onStop, cwd })
    let printed = ''
    pty.onData((chunk) => {
      if (info.endedAt) return
      this.events.data(id, chunk, output.append(chunk))
      if (program && !info.panel && !info.chromeCheck && !info.preview) {
        printed = (printed + chunk).slice(-400)
        info.preview = previewAddress(printed)
        if (info.preview) this.changed()
      }
      const hint = output.inputHint(chunk)
      if (hint && hint !== info.status && info.status !== 'stopping') {
        info.status = hint
        this.changed()
      }
      options.onData?.(chunk)
    })
    pty.onExit(({ exitCode, signal }) => {
      if (info.endedAt) return
      info.status = info.status === 'stopping' ? 'stopped' : (exitCode && exitCode !== program?.pendingCode) || signal ? 'failed' : 'ended'
      if (info.connectionTask?.task === 'account' && isBrowserAgent(info.agent) && info.status === 'failed' &&
          info.connectionProgress !== 'opened' && info.connectionProgress !== 'verified') {
        // A split ANSI message is common. Only a boolean goes into session metadata, never the CLI output.
        const tail = stripVTControlCharacters(output.snapshot().text.slice(-4096))
        if (/\b(?:not (?:logged|signed) in|please run (?:\/login|codex login|claude auth login)|authentication required|please sign in (?:again|to codex))\b/i.test(tail))
          info.assistantNeedsLogin = true
      }
      if (info.chromeCheck === 'waiting') info.chromeCheck = 'interrupted'
      info.endedAt = new Date().toISOString()
      const signedIn = !exitCode && !signal && info.panel?.assistantLogin
      if (signedIn) for (const other of this.sessions.values())
        if (other.info.agent === signedIn && !other.info.endedAt) other.info.signInChanged = true
      info.exitCode = exitCode
      info.signal = signal
      this.sessions.set(id, { info, output, cwd })
      this.finished.push(id)
      if (this.finished.length > 20) this.sessions.delete(this.finished.shift()!)
      try {
        program?.onExit(info.status === 'stopped' || signal ? null : exitCode)
        options.onEnd?.()
      } finally {
        this.changed()
      }
    })
    this.changed()
    return info
  }

  private changed(): void {
    this.events.changed(this.list())
  }

  reportConnection(id: string, progress: NonNullable<SessionInfo['connectionProgress']>): void {
    const session = this.sessions.get(id)
    if (!session?.pty || !session.info.connectionTask || session.info.connectionProgress === progress) return
    session.info.connectionProgress = progress
    this.changed()
  }

  reportChromeCheck(id: string, result: Exclude<SessionInfo['chromeCheck'], 'waiting' | undefined>): void {
    const session = this.sessions.get(id)
    if (!session?.pty || session.info.chromeCheck !== 'waiting' || session.info.status === 'stopping') return
    session.info.chromeCheck = result
    this.changed()
    // The user approved a connection check only. Never continue on the wrong browser.
    if (result !== 'matched') {
      try { this.kill(id) } catch {
        // An already exited PTY can race the final browser response.
        if (!session.info.endedAt) {
          try { session.pty.kill('SIGKILL') } catch { /* Await the PTY's exit event. */ }
        }
      }
    }
  }

  reportAccount(id: string, account: string, matches: boolean): void {
    const session = this.sessions.get(id)
    if (!session?.pty) return
    session.info.account = { account, matches }
    this.changed()
  }

  snapshot(id: string): TerminalSnapshot {
    const session = this.sessions.get(id)
    if (!session) throw new Error('Session is no longer available')
    return session.output.snapshot()
  }

  write(id: string, data: string): void {
    const session = this.sessions.get(id)
    if (!session?.pty || session.info.status === 'stopping' || session.info.panel?.check) return
    session.pty.write(data)
    session.output.clearHint()
    if (session.info.status === 'waiting') {
      session.info.status = 'running'
      this.changed()
    }
  }

  resize(id: string, cols: number, rows: number): void {
    if (!Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) ||
        cols < 1 || rows < 1 || cols > 65535 || rows > 65535) return
    const session = this.sessions.get(id)
    if (!session?.pty || session.info.status === 'stopping') return
    try {
      session.pty.resize(cols, rows)
    } catch (error) {
      // A short command can close its device before node-pty delivers onExit.
      // Ignore only a stale resize. onExit still owns the output and exit status.
      if (error instanceof Error && (/^ioctl\(2\) failed, (EBADF|ENOTTY|EIO)$/.test(error.message) ||
          error.message === 'Cannot resize a pty that has already exited')) return
      throw error
    }
  }

  kill(id: string): void {
    const session = this.sessions.get(id)
    if (!session?.pty || session.info.status === 'stopping') return
    const previous = session.info.status
    session.info.status = 'stopping'
    try {
      session.onStop?.()
      session.pty.kill()
    } catch (error) {
      session.info.status = previous
      throw error
    }
    this.changed()
  }

  dismiss(id: string): void {
    if (this.sessions.get(id)?.pty) throw new Error('Stop the session before closing it')
    if (!this.sessions.delete(id)) return
    this.finished.splice(this.finished.indexOf(id), 1)
    this.changed()
  }

  list(): SessionInfo[] {
    return [...this.sessions.values()].map((s) => s.info)
  }

  /** Where a session started. Its own shell can be somewhere else by now. */
  directory(id: string): string | undefined {
    return this.sessions.get(id)?.cwd
  }

  /** Only ask the PTY when quitting. Do not send foreground names or command lines to the UI. */
  panelCommands(): number {
    if (process.platform === 'win32') return 0 // ConPTY only reports the terminal's name.
    let count = 0
    for (const { info, pty } of this.sessions.values()) {
      if (!pty || !info.panel || info.program) continue
      try {
        const foreground = basename(pty.process).replace(/^-/, '')
        if (foreground && foreground !== info.panel.shell) count++
      } catch { /* the shell can exit during the query */ }
    }
    return count
  }

  killAll(): void {
    for (const id of this.sessions.keys()) this.kill(id)
  }
}

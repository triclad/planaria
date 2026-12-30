import { randomUUID } from 'node:crypto'
import { canUseChrome, type BrowserIdentity, type ClaudeExtension } from '../domain/claude-browser'
import type { Language } from '../domain/language'
import type { ProfileRegistry } from '../settings/profiles'
import type { PtyManager } from '../terminals/pty-manager'
import type { ProfileRuntime } from '../terminals/profile-env'
import { agentProgram } from '../terminals/shells'
import { inspectClaude } from './claude-account'
import { inspectClaudeExtension } from './claude-extension'
import { startChromeCheck } from './claude-check'
import { chromeInstructions } from './profile-mcp'

interface Host {
  runtime: ProfileRuntime
  registry: ProfileRegistry
  terminals: PtyManager
  language(): Language
  verify(): Promise<void>
  /** With `restart`, a session in progress is closed and goes on with Chrome. */
  confirm(restart: boolean): Promise<boolean>
  directory?(workspace: string): string
  open(url: string): Promise<void>
  read?: typeof inspectClaude
  extension?: (directory: string) => Promise<ClaudeExtension>
  check?: typeof startChromeCheck
}

const recheck = 'Claude sign-in or Chrome changed. Check this profile again.'
const busy = 'Finish the Claude sign-in or window check first.'

/** Desktops outlive their renderers. A review belongs to the caller which saw it.
 * A running instance keeps its own challenge even if the user changes profiles. */
export class ClaudeBrowser {
  private reviewed?: { token: string; identity: string; version: string }
  private generation = 0
  private starting = false
  private pending?: Awaited<ReturnType<typeof startChromeCheck>>

  constructor(private host: Host) {}

  get busy() { return this.starting }
  private get active() { return this.host.terminals.list().some(s => !s.endedAt && (s.chromeCheck || s.panel?.assistantLogin === 'claude')) }

  detach() {
    this.generation++
    this.reviewed = undefined
    this.pending?.close()
  }

  private async extension() {
    const directory = this.host.runtime.profile.directory
    if (!directory) throw new Error(recheck)
    await this.host.verify()
    return (this.host.extension ?? inspectClaudeExtension)(directory)
  }

  private async requireExtension(version: string) {
    const current = await this.extension()
    if (current.state !== 'installed' || current.version !== version)
      throw new Error('The Claude extension changed or is unavailable in this Chrome profile. Check again.')
  }

  async inspect(): Promise<BrowserIdentity> {
    const { runtime, terminals, registry } = this.host
    const id = runtime.profile.id
    if (this.busy) throw new Error(busy)
    const generation = ++this.generation
    this.reviewed = undefined
    const [auth, extension] = await Promise.all([
      (this.host.read ?? inspectClaude)(runtime, terminals.panelEnvironment()),
      runtime.profile.directory ? this.extension().catch(() => undefined) : undefined
    ])
    if (generation !== this.generation) throw new Error(recheck)
    const expected = registry.claudeIdentity(id)
    const review = auth.identity && extension?.state === 'installed'
      ? { token: randomUUID(), identity: auth.identity, version: extension.version } : undefined
    this.reviewed = review
    return { chrome: extension ? 'linked' : runtime.profile.directory ? 'unavailable' : 'unlinked',
      extension: extension ?? { state: 'unknown' },
      paired: registry.paired(id), claude: auth.status, review: review?.token,
      binding: !expected ? 'none' : !auth.identity ? 'unconfirmed' : expected === auth.identity ? 'matched' : 'different' }
  }

  private async validate(token: unknown) {
    const { runtime, terminals } = this.host
    const seen = this.reviewed
    if (!seen || token !== seen.token || !runtime.profile.directory) throw new Error(recheck)
    const env = terminals.panelEnvironment()
    const auth = await (this.host.read ?? inspectClaude)(runtime, env)
    // Status can take seconds. Check the installation last, immediately before
    // allowing a review, asking to spend usage or spawning the browser CLI.
    await this.requireExtension(seen.version)
    if (!auth.identity || auth.identity !== seen.identity || this.reviewed !== seen) throw new Error(recheck)
    return { identity: auth.identity, env, version: seen.version }
  }

  /** The vendor connects the extension only to a CLI with the same account and organization. A page opened by that
   * extension in the linked Chrome is therefore the proof that this profile's accounts belong together, and only
   * that proof saves the match. Replacing a saved match has to be asked for.
   * With `from`, the same conversation goes on in its own worktree. */
  async launch(token: unknown, replace?: unknown, from?: { id: string; recorded: boolean }) {
    const { runtime, registry, terminals } = this.host
    if (this.busy || this.active) throw new Error(busy)
    const previous = from && terminals.list().find(s => s.id === from.id)
    if (from && (!previous || !canUseChrome(previous))) throw new Error('This session cannot use Chrome.')
    const directory = previous && previous.workspaceId !== 'profile' ? this.host.directory!(previous.workspaceId) : runtime.directory
    this.starting = true
    const generation = this.generation
    const saved = registry.claudeIdentity(runtime.profile.id)
    const pinned = () => {
      if (!this.reviewed || generation !== this.generation || this.active ||
          registry.claudeIdentity(runtime.profile.id) !== saved ||
          saved && saved !== this.reviewed.identity && replace !== true) throw new Error(recheck)
    }
    try {
      pinned()
      const { version } = await this.validate(token)
      pinned()
      // Opening a usage-bearing session must be a separate owner action.
      if (!await this.host.confirm(!!previous && !previous.endedAt)) return
      pinned()
      await this.requireExtension(version)
      pinned()
      this.pending = await (this.host.check ?? startChromeCheck)(this.host.language())
      pinned()
      const check = this.pending
      await this.host.open(check.setupUrl)
      if (!await check.opened) throw new Error('Chrome did not confirm this window. Open the linked Chrome and try again.')
      // The CLI may have been switched from another shell while Chrome started.
      const { env, identity } = await this.validate(token)
      pinned()
      const program = agentProgram('claude', env)
      if (!program) throw new Error('Choose an available agent.')
      if (previous && !previous.endedAt) {
        // Two programs must not write to one conversation.
        terminals.kill(previous.id)
        for (let i = 0; i < 100 && !previous.endedAt; i++) await new Promise(done => setTimeout(done, 100))
        if (!previous.endedAt) throw new Error('The session did not stop. Stop it, then try again.')
        pinned()
      }
      const id = randomUUID(), resume = from?.recorded && previous?.conversation ? ['--resume', previous.conversation] : undefined
      const url = check.begin()
      const prompt = [
        'Use ONLY the official Claude in Chrome tools. Open a NEW tab at ' + url + ' and report its heading.',
        'This is a local window check. Do not use the shell, another browser, HTTP clients, or any other tool.',
        'Do not read other pages, enter data or change anything. If unavailable, stop and ask me to check /chrome.',
        resume ? 'Then tell me that Chrome is ready and wait for my next request.' : 'Wait for my next request.'
      ].join(' ')
      const session = terminals.start(previous?.workspaceId ?? 'profile', directory, 'claude', undefined, 100, 30, {
        programEnvironment: env, officialChrome: true,
        flags: resume,
        program: { file: program.file, args: [...program.args, ...terminals.chromeFlags(), ...(resume ?? ['--session-id', id]), '--append-system-prompt', chromeInstructions, '--chrome', '--', prompt],
          label: 'Claude in Chrome', onExit() {} },
        onEnd: check.close, onStop: check.close
      }, id)
      this.pending = undefined
      this.reviewed = undefined
      // Another terminal can switch accounts during the one-time extension
      // prompt. Recheck the initiating desktop, even after an avatar switch.
      void check.result.then(async outcome => {
        if (outcome !== 'matched') return terminals.reportChromeCheck(session.id, outcome)
        let same = false
        try {
          const current = await (this.host.read ?? inspectClaude)(runtime, env)
          await this.requireExtension(version)
          same = current.identity === identity && registry.claudeIdentity(runtime.profile.id) === saved
          if (same && saved !== identity) registry.rememberClaude(runtime.profile, identity)
        } catch { same = false /* An unavailable identity cannot confirm the window. */ }
        terminals.reportChromeCheck(session.id, same ? 'matched' : 'changed')
      })
      return session
    } finally {
      this.pending?.close()
      this.pending = undefined
      this.starting = false
    }
  }
}

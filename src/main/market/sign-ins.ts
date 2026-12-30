import type { McpAuth } from './mcp-client'
import { canonicalResource, refresh, revoke, signIn, SignInNeeded, type OAuthDeps, type OAuthTokens } from './oauth'

// The owner's sign-ins to MCP servers. Tokens are kept, encrypted by the system keychain, under the server's name, and
// used only for the exact address they were issued for: if the server's address in Profile setup changes, the old
// tokens are not sent there. Refreshes for one server run one at a time, so parallel calls do not race each other.

export interface TokenVault {
  get(key: string): string | undefined
  set(key: string, value: string): void
  remove(key: string): void
}

export type SignInState = 'signed-in' | 'expired' | 'signed-out'
interface Stored extends OAuthTokens { expired?: boolean }
interface Server {
  name: string
  url: string
  /** Ask only for these permissions instead of everything the server offers. */
  scope?: string
}
interface Waiting { controller: AbortController; url?: string }

const renewEarlyMs = 60_000

export class McpSignIns {
  private renewing = new Map<string, Promise<OAuthTokens>>()
  private waiting = new Map<string, Waiting>()
  constructor(private vault: TokenVault, private deps: OAuthDeps) {}

  private load(server: Server): Stored | undefined {
    const raw = this.vault.get(server.name)
    if (!raw) return
    try {
      const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Stored
      return typeof value.accessToken === 'string' && value.resource === canonicalResource(server.url) ? value : undefined
    } catch { return }
  }
  private save(server: Server, value: Stored) {
    this.vault.set(server.name, Buffer.from(JSON.stringify(value)).toString('base64url'))
  }

  status(server: Server): SignInState {
    const value = this.load(server)
    if (!value) return 'signed-out'
    if (value.expired) return 'expired'
    const now = this.deps.now?.() ?? Date.now()
    return value.expiresAt !== undefined && value.expiresAt <= now && !value.refreshToken ? 'expired' : 'signed-in'
  }

  /**
   * Sign in in the owner's browser. While it waits, the owner can open the sign-in page again (a closed tab is not the
   * end) or cancel; only one sign-in per server waits at a time.
   */
  async signIn(server: Server): Promise<SignInState> {
    if (this.waiting.has(server.name)) throw new Error('A sign-in to this server is already waiting in the browser.')
    const controller = new AbortController()
    const wait: Waiting = { controller }
    this.waiting.set(server.name, wait)
    try {
      this.save(server, await signIn(server.url, { ...this.deps, ...(server.scope ? { scope: server.scope } : {}), signal: controller.signal, open: async url => { wait.url = url; await this.deps.open(url) } }))
      return 'signed-in'
    } finally { this.waiting.delete(server.name) }
  }

  /** Open the waiting sign-in page again. False when no sign-in is waiting for this server. */
  async reopen(server: Server) {
    const url = this.waiting.get(server.name)?.url
    if (!url) return false
    await this.deps.open(url)
    return true
  }

  /** Stop waiting for the owner to sign in. */
  cancel(server: Server) {
    const wait = this.waiting.get(server.name)
    wait?.controller.abort()
    return !!wait
  }

  async signOut(server: Server) {
    const value = this.load(server)
    this.vault.remove(server.name)
    if (value) await revoke(value, this.deps)
  }

  private renew(server: Server, current: Stored): Promise<OAuthTokens> {
    let running = this.renewing.get(server.name)
    if (!running) {
      running = refresh(current, this.deps).then(next => { this.save(server, next); return next }, error => {
        if (error instanceof SignInNeeded) this.save(server, { ...current, expired: true })
        throw error
      }).finally(() => this.renewing.delete(server.name))
      this.renewing.set(server.name, running)
    }
    return running
  }

  /** How the spend guard signs requests to this server. Throws SignInNeeded when the owner has to sign in. */
  auth(server: Server): McpAuth {
    return {
      headers: async () => {
        const value = this.load(server)
        if (!value) throw new SignInNeeded(false)
        if (value.expired) throw new SignInNeeded(true)
        const now = this.deps.now?.() ?? Date.now()
        const fresh = value.expiresAt !== undefined && value.expiresAt - renewEarlyMs <= now ? await this.renew(server, value) : value
        return { authorization: 'Bearer ' + fresh.accessToken }
      },
      unauthorized: async () => {
        const value = this.load(server)
        if (!value || value.expired) return false
        try { await this.renew(server, value); return true } catch { return false }
      },
      rejected: async () => {
        const value = this.load(server)
        if (value && !value.expired) this.save(server, { ...value, expired: true })
      }
    }
  }
}

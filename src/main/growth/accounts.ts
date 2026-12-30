import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { networkNames, networks, type NetworkId, type SocialAccount } from '../domain/growth'
import { callback } from '../market/oauth'
import type { TokenVault } from '../market/sign-ins'
import { blueskyServer, whoami, type Secret, type Web } from './networks'
import { newKey, Relay, SignedOut } from './signin'
import { isRow, text, Told, type Row } from './tools'

export interface AccountsHost extends Web { vault: TokenVault; open(url: string): Promise<void>; changed(): void }

const day = 86400_000
const cancelled = 'Cancelled. Nothing was connected.'

/** The social accounts of one profile. Names are kept in a file; what signs them in stays in the system keychain. */
export class SocialAccounts {
  private waiting?: { network: NetworkId; controller: AbortController; url?: string }
  private renewing = new Map<string, Promise<Secret>>()
  private relay: Relay
  constructor(private root: string, private host: AccountsHost) { this.relay = new Relay(host) }

  private get path() { return join(this.root, 'growth', 'accounts.json') }
  list(): SocialAccount[] {
    if (!existsSync(this.path)) return []
    let value: unknown
    try { value = JSON.parse(readFileSync(this.path, 'utf8')) } catch { value = undefined }
    if (!Array.isArray(value)) throw new Error('The list of social accounts cannot be read. Check accounts.json in the profile growth folder.')
    return value.filter((a): a is SocialAccount => isRow(a) && /^[a-f0-9]{16}$/.test(text(a.id)) && networks.includes(a.network as NetworkId) && typeof a.name === 'string' && typeof a.remote === 'string')
  }
  private save(accounts: SocialAccount[]) {
    const dir = join(this.root, 'growth'), temp = join(dir, randomUUID() + '.tmp')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(temp, JSON.stringify(accounts), { mode: 0o600, flag: 'wx' })
    renameSync(temp, this.path)
    this.host.changed()
  }
  private read(id: string): Secret | undefined {
    try { const value: unknown = JSON.parse(Buffer.from(this.host.vault.get('social-' + id) ?? '', 'base64url').toString('utf8')); return isRow(value) && typeof value.access === 'string' ? value as unknown as Secret : undefined } catch { return }
  }
  private keep(id: string, secret: Secret) { this.host.vault.set('social-' + id, Buffer.from(JSON.stringify(secret)).toString('base64url')) }

  get connecting() { return this.waiting?.network }
  async reopen() { const url = this.waiting?.url; if (url) await this.host.open(url); return !!url }
  cancel() { this.waiting?.controller.abort(); return !!this.waiting }

  /** The networks that can be connected now. */
  open() { return this.relay.open() }

  /** Signs in on the network's own page and learns whose account it is. Connecting the same account again replaces its sign-in. */
  async connect(network: unknown): Promise<SocialAccount> {
    const id = networks.find(n => n === network)
    if (!id) throw new Error('Choose a network from the list.')
    const secret = await this.agree(id), who = await whoami(id, this.host, secret), accounts = this.list()
    const account: SocialAccount = { id: accounts.find(a => a.network === id && a.remote === who.remote)?.id ?? randomBytes(8).toString('hex'), network: id, ...who, at: this.host.now() }
    this.keep(account.id, secret)
    this.save([...accounts.filter(a => a.id !== account.id), account])
    return account
  }

  private async agree(network: NetworkId): Promise<Secret> {
    if (this.waiting) throw new Error('Finish or cancel the sign-in that is waiting in Chrome first.')
    const controller = new AbortController(), wait: { network: NetworkId; controller: AbortController; url?: string } = { network, controller }
    this.waiting = wait
    this.host.changed()
    try {
      const loop = await callback({ open: this.host.open, signal: controller.signal })
      try {
        const key = network === 'bluesky' ? newKey() : undefined, { url, ...started } = await this.relay.start(network, Number(new URL(loop.redirect).port), key)
        if (controller.signal.aborted) throw new Error(cancelled)
        wait.url = url
        await this.host.open(url)
        const params = await loop.result
        if (params.get('state') !== started.state) throw new Error('The sign-in answer did not match this sign-in. Start it again.')
        const code = params.get('code')
        if (!code) throw new Error(cancelled)
        const body = await this.relay.finish(network, started, code, key), secret = this.usable(network, body, key && { key })
        return key ? { ...secret, did: text(body.sub), server: await blueskyServer(this.host, body.sub) } : secret
      } finally { loop.close() }
    } finally { this.waiting = undefined; this.host.changed() }
  }
  private usable(network: NetworkId, body: Row, before: Partial<Secret> = {}): Secret {
    if (typeof body.access_token !== 'string' || !body.access_token) throw new SignedOut('Connect {service} again.', { service: networkNames[network] })
    const life = Number(body.expires_in), refresh = text(body.refresh_token, 2000) || before.refresh
    return { ...before, access: body.access_token, ...(refresh ? { refresh } : {}), expires: life > 0 ? this.host.now() + life * 1000 : undefined, renewed: this.host.now() }
  }

  /** The sign-in of an account, renewed when it is about to end. */
  async secret(account: SocialAccount): Promise<Secret> {
    const current = this.read(account.id), again = () => new SignedOut('Connect {service} again.', { service: networkNames[account.network] })
    if (!current) { this.expire(account.id); throw again() }
    const now = this.host.now(), dashboard = account.network === 'threads'
    // A Threads sign-in lives 60 days and can be renewed once it is a day old. One for Instagram ends when the owner removes it.
    if (dashboard ? now - (current.renewed ?? 0) < 7 * day : !current.expires || current.expires - 60_000 > now) return current
    let running = this.renewing.get(account.id)
    if (!running) {
      running = (dashboard ? this.renewDashboard(account, current) : current.refresh
        ? this.relay.renew(account.network, current.refresh, current.key).then(body => this.usable(account.network, body, current))
        : Promise.reject(again())).then(next => { this.keep(account.id, next); return next }).catch(error => { if (error instanceof SignedOut) this.expire(account.id); throw error }).finally(() => this.renewing.delete(account.id))
      this.renewing.set(account.id, running)
    }
    return running
  }
  private async renewDashboard(account: SocialAccount, current: Secret): Promise<Secret> {
    const response = await this.host.fetch('https://graph.threads.com/refresh_access_token?' + new URLSearchParams({ grant_type: 'th_refresh_token', access_token: current.access }), { redirect: 'error', signal: AbortSignal.timeout(30_000) }).catch(() => undefined)
    const body: unknown = response?.ok ? await response.json().catch(() => undefined) : undefined
    // The old token may still work. If it does not, the network says so and the account is shown as signed out.
    return isRow(body) && typeof body.access_token === 'string' ? this.usable(account.network, body, current) : current
  }

  expire(id: string) { const accounts = this.list(); if (accounts.some(a => a.id === id && !a.expired)) this.save(accounts.map(a => a.id === id ? { ...a, expired: true } : a)) }
  remove(id: string) { this.host.vault.remove('social-' + id); this.save(this.list().filter(a => a.id !== id)) }
}

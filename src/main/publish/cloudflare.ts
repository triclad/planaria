import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { siteName, StepStop, type StopCode } from '../domain/publish'
import type { RunCommand } from './commands'
import { wranglerArgs } from './tool'

export interface CloudflareAccount { id: string; name: string }
export interface CloudflareOptions { tool: string; cwd: string; node: string; env: NodeJS.ProcessEnv; run: RunCommand; log(text: string): void; signal?: AbortSignal }

/** Turn wrangler's answer into one of the guide's plain-language stops. */
export function publishProblem(output: string): StopCode {
  if (/verify your email|email .{0,40}(?:not|be) verified/i.test(output)) return 'email'
  if (/not authenticated|authentication error|\[code: 10000\]|wrangler login|necessary to set a CLOUDFLARE_API_TOKEN|failed to refresh/i.test(output)) return 'signin'
  if (/fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|socket hang up|certificate|network/i.test(output)) return 'offline'
  return 'publish'
}

// Account inventory does not require permission to change websites.
type Access = 'accounts' | 'pages'
const scopes = (access: Access) => ['--scopes', 'account:read', 'user:read', ...(access === 'pages' ? ['pages:write'] : [])]

/** The JSON in wrangler's output. Warnings such as “▲ [WARNING] Proxy environment variables detected” can stand around it. */
export function answerIn(output: string, open: string, close: string): unknown {
  const end = output.lastIndexOf(close) + 1
  for (let at = output.indexOf(open); at >= 0 && at < end; at = output.indexOf(open, at + 1))
    try { return JSON.parse(output.slice(at, end)) } catch { /* that bracket belongs to a message */ }
}

export interface DevicePrompt { url: string; code: string }
/** The page and code wrangler prints for a sign-in on another device. Only a page of Cloudflare's own counts. */
export function devicePrompt(output: string): DevicePrompt | undefined {
  const [, page, code] = /please visit:\s+(https:\/\/\S+)\s+and enter the code:\s+([A-Za-z0-9-]{4,20})\s/.exec(output) ?? []
  if (!page || !code || !URL.canParse(page)) return
  const { hostname, port, username } = new URL(page)
  return /(?:^|\.)cloudflare\.com$/.test(hostname) && !port && !username ? { url: page, code } : undefined
}

export class Cloudflare {
  constructor(private options: CloudflareOptions) {}

  private call(args: string[], account?: string, extra: { timeout?: number; env?: Record<string, string>; quiet?: boolean; onOutput?(text: string): void } = {}) {
    const { env, node, run, cwd, tool, log, signal } = this.options
    const own = { ...env }
    // Only the sign-in the owner made for this window counts, never a token inherited from another program.
    for (const key of Object.keys(own)) if (/^(?:CLOUDFLARE|CF|WRANGLER)_/i.test(key)) delete own[key]
    return run(node, wranglerArgs(tool, args), {
      cwd, signal, timeout: extra.timeout ?? 90_000, onOutput: extra.onOutput, log: extra.quiet ? undefined : log,
      env: { ...own, ELECTRON_RUN_AS_NODE: '1', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1', ...(account ? { CLOUDFLARE_ACCOUNT_ID: account } : {}), ...extra.env }
    })
  }

  /** Accounts this sign-in can use; undefined when signed out. */
  async accounts(): Promise<CloudflareAccount[] | undefined> {
    const who = await this.whoami()
    // Only the explicit publishing flow asks for Pages access. Older CLI replies can omit permissions.
    return who?.needsPages ? undefined : who?.accounts
  }

  /** Who is signed in, and the accounts that sign-in can use; undefined when signed out. */
  async whoami(): Promise<{ email?: string; accounts: CloudflareAccount[]; needsPages?: true } | undefined> {
    const { output } = await this.call(['whoami', '--json'], undefined, { quiet: true })
    try {
      const answer = answerIn(output, '{', '}') as { loggedIn?: boolean; email?: unknown; accounts: CloudflareAccount[]; tokenPermissions?: unknown }
      if (!answer.loggedIn) return
      const rows: CloudflareAccount[] = answer.accounts.filter((a: CloudflareAccount) => /^[a-f0-9]{32}$/.test(a.id) && typeof a.name === 'string')
      return { ...(typeof answer.email === 'string' && /^[^\s@]+@[^\s@]+$/.test(answer.email) ? { email: answer.email.toLowerCase() } : {}),
        ...(Array.isArray(answer.tokenPermissions) && !answer.tokenPermissions.includes('pages:write') ? { needsPages: true as const } : {}),
        accounts: rows.map(({ id, name }) => ({ id, name: name.slice(0, 120) })) }
    } catch {
      this.options.log(output.slice(-600))
      if (publishProblem(output) === 'offline') throw new StepStop('offline', { service: 'Cloudflare' })
      return
    }
  }

  /** Wrangler's own browser sign-in. It ends when the owner presses Allow, or after two minutes. */
  async signIn(open: (url: string) => Promise<void>, access: Access = 'pages'): Promise<boolean> {
    let opened = false
    const { code } = await this.call(['login', '--browser=false', ...scopes(access)], undefined, {
      timeout: 300_000, quiet: true,
      onOutput: text => {
        const link = /https:\/\/dash\.cloudflare\.com\/oauth2\/auth\?[^\s]+(?=\s)/.exec(text)?.[0]
        if (link && !opened) { opened = true; void open(link).catch(() => {}) }
      }
    })
    return code === 0
  }

  /**
   * The same sign-in for a browser on another computer or phone, which cannot send its answer back to this one: the
   * owner opens Cloudflare's page there and enters a short code. The code is shown once and never written to the log.
   */
  async signInElsewhere(show: (prompt: DevicePrompt) => void, access: Access = 'pages'): Promise<boolean> {
    let shown = false
    const { code, output } = await this.call(['login', '--device', '--browser=false', ...scopes(access)], undefined, {
      timeout: 360_000, quiet: true,
      onOutput: text => {
        const prompt = shown ? undefined : devicePrompt(text)
        if (prompt) { shown = true; show(prompt) }
      }
    })
    if (code && !shown) this.failure(output)
    return code === 0
  }

  private failure(output: string): never {
    const code = publishProblem(output)
    throw new StepStop(code, code === 'offline' ? { service: 'Cloudflare' } : undefined)
  }

  /** Address of an existing Pages project, or undefined when the account has none with this name. */
  async address(account: string, site: string): Promise<string | undefined> {
    const { code, output } = await this.call(['pages', 'project', 'list', '--json'], account)
    if (code) this.failure(output)
    const rows = answerIn(output, '[', ']') as Record<string, string>[] | undefined
    if (!Array.isArray(rows)) return this.failure(output)
    const row = rows.find(r => r['Project Name'] === site)
    if (!row) return
    const host = String(row['Project Domains']).split(',').map(v => v.trim()).find(v => /^[a-z0-9-]+\.pages\.dev$/.test(v))
    if (!host) throw new StepStop('publish')
    return 'https://' + host
  }

  async create(account: string, site: string) {
    if (!siteName.test(site)) throw new StepStop('publish')
    const { code, output } = await this.call(['pages', 'project', 'create', site, '--production-branch', 'main'], account)
    if (code) this.failure(output)
  }

  async deploy(account: string, site: string, folder: string, commit: string) {
    const answer = join(this.options.cwd, 'deploy-' + randomUUID() + '.json')
    try {
      const { code, output } = await this.call(['pages', 'deploy', folder, '--project-name', site, '--branch', 'main', '--commit-hash', commit, '--commit-message', 'Published with Planaria', '--commit-dirty=true'],
        account, { timeout: 600_000, env: { WRANGLER_OUTPUT_FILE_PATH: answer } })
      if (code) this.failure(output)
      const rows = readFileSync(answer, 'utf8').trim().split('\n').map(line => JSON.parse(line))
      if (!rows.some(row => row.type === 'pages-deploy' && row.pages_project === site)) throw new StepStop('publish')
    } finally { rmSync(answer, { force: true }) }
  }
}

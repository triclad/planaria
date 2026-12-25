import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { LedgerView } from '../domain/spend'
import { McpCallError, McpHttpClient, type McpAuth } from './mcp-client'
import { SignInNeeded } from './oauth'
import { pricingFor, uncappedPricing } from './pricing'
import { startSpendProxy, type SpendProxy } from './spend-proxy'

// One spend guard per research job. Its ledger is kept in memory while the guard runs and written after every change
// to <profile>/market-research/ledgers/<job>.json, outside the agent's job folder, so a restart keeps the figures.

const jobId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export interface GuardRequest {
  job: string
  server: { name: string; url: string }
  capUsd: number
  estimates: boolean
  uncapped: boolean
}

export class ResearchGuards {
  private running = new Map<string, SpendProxy>()
  private views = new Map<string, LedgerView>()
  private dir: string
  /** `auth` says how to sign requests to a server: a saved API key, or the owner's sign-in. */
  constructor(root: string, private auth: (server: { name: string; url: string }) => McpAuth) { this.dir = join(root, 'market-research', 'ledgers') }

  /** Whether a cap can be held on this server. */
  capped(server: { url: string }) { return pricingFor(server.url).capped }

  /** Check, before the owner is asked to approve anything, that the server answers and accepts the sign-in or key. */
  async check(server: { name: string; url: string }) { await (await this.open(server)).close() }

  private async open(server: { name: string; url: string }) {
    const auth = this.auth(server)
    const upstream = new McpHttpClient(server.url, auth)
    try { await upstream.request('tools/list'); return upstream }
    catch (error) {
      await upstream.close()
      if (!(error instanceof McpCallError && error.auth)) throw new Error('Cannot reach the MCP server. Check its address in Profile setup and your connection.')
      // Ask the sign-in itself why: after a refused token it is marked expired, and a missing one says so.
      try { await auth.headers() } catch (reason) { if (reason instanceof SignInNeeded) throw reason }
      throw new Error('The MCP server refused the saved API key. Check the key in Directions.')
    }
  }

  async start(request: GuardRequest): Promise<SpendProxy> {
    if (!jobId.test(request.job)) throw new Error('Invalid research directory.')
    // Reach the server once before the agent starts, so a missing or expired sign-in shows here and not mid-research.
    const upstream = await this.open(request.server)
    const pricing = request.uncapped ? uncappedPricing : pricingFor(request.server.url)
    const proxy = await startSpendProxy({
      upstream, pricing, capUsd: request.capUsd, estimates: request.estimates,
      onChange: view => this.save(request.job, view)
    })
    this.running.set(request.job, proxy)
    this.save(request.job, proxy.ledger.view())
    return proxy
  }

  /** The agent session ended: close the guard so nothing can reach the server through it any more. */
  async stop(job: string) {
    const proxy = this.running.get(job)
    if (!proxy) return
    this.running.delete(job)
    this.save(job, proxy.ledger.view())
    await proxy.close()
  }

  async stopAll() { await Promise.all([...this.running.keys()].map(job => this.stop(job))) }

  ledger(job: string): LedgerView | undefined {
    if (!jobId.test(job)) return
    const live = this.views.get(job)
    if (live) return live
    const path = join(this.dir, job + '.json')
    try {
      if (!lstatSync(path).isFile()) return
      const view = JSON.parse(readFileSync(path, 'utf8')) as LedgerView
      return Number.isSafeInteger(view.capMicros) && Number.isSafeInteger(view.committedMicros) && Array.isArray(view.entries) ? view : undefined
    } catch { return }
  }

  private save(job: string, view: LedgerView) {
    this.views.set(job, view)
    try {
      if (existsSync(this.dir) && !lstatSync(this.dir).isDirectory()) return
      mkdirSync(this.dir, { recursive: true, mode: 0o700 })
      const temp = join(this.dir, randomUUID() + '.tmp')
      writeFileSync(temp, JSON.stringify(view), { flag: 'wx', mode: 0o600 })
      renameSync(temp, join(this.dir, job + '.json'))
    } catch { /* The in-memory ledger still holds the cap; only the copy for after a restart is missing. */ }
  }
}

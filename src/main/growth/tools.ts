import { McpCallError, McpHttpClient, type McpAuth, type McpClient } from '../market/mcp-client'
import type { GrowthService } from '../domain/growth'

/** Floniks and the ad platforms are reached through their own MCP servers, with a sign-in the owner gives on their page. */
export const services: Record<GrowthService, { name: string; url: string; title: string; scope: string }> = {
  floniks: { name: 'planaria-floniks', url: 'https://floniks.com/api/v1/mcp', title: 'Floniks', scope: 'mcp.pixify' },
  meta: { name: 'planaria-meta-ads', url: 'https://mcp.facebook.com/ads', title: 'Meta Ads', scope: 'ads_management ads_read business_management pages_show_list pages_manage_ads ads_mcp_management' },
  tiktok: { name: 'planaria-tiktok-ads', url: 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-flat', title: 'TikTok Ads', scope: 'mcp:tt4b' }
}

export type Row = Record<string, unknown>
export const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
/** An error with details that are filled in after it is translated. */
export class Told extends Error { constructor(message: string, readonly params: Record<string, string | number> = {}) { super(message) } }
/** The answer was lost: it may have worked. Never called a failure and never tried again by itself. */
export class Unsure extends Told {}
export const lost = (service: string) => new Unsure('No clear answer came back. Check {service} before you try again.', { service })

/** One call of one tool. A refusal is told in the service's own words; a lost answer is never called a failure. */
export class ToolBox {
  private client: McpClient
  constructor(private service: GrowthService, auth: McpAuth, client?: McpClient) {
    this.client = client ?? new McpHttpClient(services[service].url, auth, 180_000)
  }
  async call(tool: string, args: Row): Promise<unknown> {
    const { title } = services[this.service]
    let result: unknown
    try { result = await this.client.request('tools/call', { name: tool, arguments: args }) } catch (error) {
      if (error instanceof McpCallError && error.auth) throw new Told('Sign in to {service} again.', { service: title })
      if (error instanceof McpCallError && error.code === undefined) throw lost(title)
      throw new Told('{service} said: {reason}', { service: title, reason: (error as Error).message.slice(0, 400) })
    }
    const { content, structuredContent, isError } = (isRow(result) ? result : {}) as { content?: unknown; structuredContent?: unknown; isError?: unknown }
    const texts = (Array.isArray(content) ? content : []).filter(part => isRow(part) && part.type === 'text').map(part => String((part as Row).text))
    const value = isRow(structuredContent) ? unwrap(structuredContent) : texts.map(read).find(found => found !== undefined)
    const said = isRow(value) ? value.error_message ?? value.error : undefined
    // TikTok answers a refusal with a code and a message instead of an error.
    if (this.service === 'tiktok' && isRow(value) && typeof value.code === 'number' && value.code !== 0 && typeof value.message === 'string') throw new Told('{service} said: {reason}', { service: title, reason: value.message.slice(0, 400) })
    if (isError || isRow(value) && (value.success === false || this.service === 'meta' && typeof value.error_message === 'string' && value.error_message))
      throw new Told('{service} said: {reason}', { service: title, reason: String(typeof said === 'string' && said ? said : texts.join(' ') || 'the request was refused').slice(0, 400) })
    if (value === undefined) throw lost(title)
    return value
  }
  close() { return this.client.close() }
}
function read(text: string): unknown {
  try { const value = JSON.parse(text) as unknown; return isRow(value) || Array.isArray(value) ? unwrap(value) : undefined } catch { return undefined }
}
/** Some answers carry their JSON as text under "result". */
function unwrap(value: unknown): unknown {
  if (!isRow(value) || !('result' in value)) return value
  const { result } = value
  if (typeof result === 'string') return read(result) ?? value
  return isRow(result) || Array.isArray(result) ? result : value
}
/** The first list anywhere in an answer that holds objects of this kind. */
export function rows(value: unknown, test: (row: Row) => boolean, depth = 0): Row[] {
  if (depth > 6) return []
  if (Array.isArray(value)) { const hits = value.filter(isRow).filter(test); return hits.length ? hits : value.map(item => rows(item, test, depth + 1)).find(r => r.length) ?? [] }
  return isRow(value) ? Object.values(value).map(item => rows(item, test, depth + 1)).find(r => r.length) ?? [] : []
}
export const text = (value: unknown, max = 200) => typeof value === 'string' ? value.slice(0, max) : ''
export const amount = (value: unknown): number | undefined => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN
  return Number.isFinite(n) ? n : undefined
}
export type Call = (tool: string, args: Row) => Promise<unknown>
/** The first object anywhere in an answer that passes. */
export function find(value: unknown, test: (row: Row) => boolean, depth = 0): Row | undefined {
  if (depth > 6) return
  if (Array.isArray(value)) { for (const item of value) { const hit = find(item, test, depth + 1); if (hit) return hit } return }
  if (!isRow(value)) return
  if (test(value)) return value
  for (const item of Object.values(value)) { const hit = find(item, test, depth + 1); if (hit) return hit }
}
export const idIn = (value: unknown, ...names: string[]): string | undefined => {
  for (const name of names) {
    const row = find(value, r => (typeof r[name] === 'string' || typeof r[name] === 'number') && /^[A-Za-z0-9_-]{1,64}$/.test(String(r[name])))
    if (row) return String(row[name])
  }
}

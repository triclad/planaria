import type { QuoteKind } from '../domain/spend'
import type { McpClient } from './mcp-client'

// How the spend guard learns what a call costs. Each server needs an adapter that knows which of its tools are free,
// which charge, and how to get a quote. A server without one cannot have its cap guaranteed.

export interface PricedCall { id: string; tool: string; kind: QuoteKind; amount: number }
export type Route = 'free' | 'paid' | 'blocked'

export interface Pricing {
  id: string
  label: string
  /** True when the adapter can hold a cap for every paid call it lets through. */
  capped: boolean
  route(tool: string): Route
  /** Quote the calls inside the paid tool call `tool`, without running them. */
  quote(client: McpClient, args: Record<string, unknown>, tool: string): Promise<PricedCall[] | { error: string }>
  /** What the provider says it charged, per call id, when its answer reports it. */
  charged(result: unknown): Map<string, number>
}

/** The JSON a tool returned: structured content if present, else the first text block parsed as JSON. */
export function toolJson(result: unknown): Record<string, unknown> | undefined {
  const r = result as { structuredContent?: unknown; content?: { type?: string; text?: string }[] } | undefined
  if (r?.structuredContent && typeof r.structuredContent === 'object') return r.structuredContent as Record<string, unknown>
  const text = r?.content?.find(c => c.type === 'text')?.text
  if (!text) return
  try { const value = JSON.parse(text); return value && typeof value === 'object' ? value : undefined } catch { return }
}

const int = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined

/**
 * AIsa (aisa.one): search, schema, quote and account tools are free; batch_use runs paid calls. The guard quotes the
 * same calls with the matching quote tool first. A quote counts as capped only when AIsa says exact or upper_bound and
 * that it may not exceed the estimate. AIsa's connector names the tools search, batch_quote and so on; its docs for
 * tools.aisa.one/mcp name them AISA_SEARCH_TOOL, AISA_BATCH_QUOTE and so on. Both are accepted.
 */
const aisaFree = ['search', 'batch_get_schema', 'batch_quote', 'account', 'AISA_SEARCH_TOOL', 'AISA_BATCH_GET_SCHEMA', 'AISA_BATCH_QUOTE', 'AISA_ACCOUNT']
const aisaQuoteFor: Record<string, string> = { batch_use: 'batch_quote', AISA_BATCH_USE: 'AISA_BATCH_QUOTE' }
export const aisaPricing: Pricing = {
  id: 'aisa', label: 'AIsa', capped: true,
  route: tool => aisaFree.includes(tool) ? 'free' : Object.hasOwn(aisaQuoteFor, tool) ? 'paid' : 'blocked',
  async quote(client, args, tool) {
    const calls = args.calls
    if (!Array.isArray(calls) || !calls.length || calls.length > 20) return { error: 'batch_use needs 1 to 20 calls.' }
    const ids = calls.map(c => (c as { call_id?: unknown })?.call_id)
    if (!ids.every(id => typeof id === 'string' && id) || new Set(ids).size !== ids.length) return { error: 'Each call needs its own call_id.' }
    const result = await client.request('tools/call', { name: aisaQuoteFor[tool] ?? 'batch_quote', arguments: {
      calls, ...(typeof args.session_id === 'string' ? { session_id: args.session_id } : {}),
      ...(typeof args.search_id === 'string' ? { search_id: args.search_id } : {}) } })
    const body = toolJson(result)
    const rows = Array.isArray(body?.results) ? body!.results as Record<string, unknown>[] : []
    const priced: PricedCall[] = []
    for (const call of calls as { call_id: string; tool?: unknown }[]) {
      const row = rows.find(r => r?.call_id === call.call_id)
      const data = row?.data as Record<string, unknown> | undefined
      if (!row || row.successful !== true || !data) return { error: 'AIsa could not quote ' + call.call_id + '.' }
      const max = int(data.max_cost_micros_usd), estimate = int(data.estimated_cost_micros_usd)
      // AIsa quotes a fixed price as 'exact' (checked with a free quote on Dec 22) and a ceiling as 'upper_bound'.
      const capped = (data.estimate_kind === 'upper_bound' || data.estimate_kind === 'exact') && data.may_exceed_estimate === false
        && max !== undefined && data.currency === 'USD'
      priced.push(capped
        ? { id: call.call_id, tool: String(call.tool), kind: 'capped', amount: max! }
        : estimate !== undefined && data.currency === 'USD'
          ? { id: call.call_id, tool: String(call.tool), kind: 'estimate', amount: estimate }
          : { id: call.call_id, tool: String(call.tool), kind: 'unknown', amount: 0 })
    }
    return priced
  },
  // AIsa's batch_use answer format is not confirmed. These are the fields a charge could plausibly be reported in;
  // when none is present the reservation (the quote's maximum) counts as spent.
  charged(result) {
    const out = new Map<string, number>()
    const body = toolJson(result)
    for (const row of Array.isArray(body?.results) ? body!.results as Record<string, unknown>[] : []) {
      const data = (row?.data ?? {}) as Record<string, unknown>
      const billing = (row?.billing ?? data.billing ?? {}) as Record<string, unknown>
      const value = [row?.charged_micros_usd, row?.cost_micros_usd, billing.charged_micros_usd, billing.cost_micros_usd, data.charged_micros_usd]
        .map(int).find(v => v !== undefined)
      if (typeof row?.call_id === 'string' && value !== undefined) out.set(row.call_id, value)
    }
    return out
  }
}

/** Any other server: Planaria cannot tell which calls charge, so no call is let through unless the owner allows it. */
export const unknownPricing: Pricing = {
  id: 'none', label: 'Unknown', capped: false,
  route: () => 'blocked',
  quote: async () => ({ error: 'This server has no price quotes.' }),
  charged: () => new Map()
}

/** An owner who accepts that the cap cannot be guaranteed lets every call through; calls are still logged. */
export const uncappedPricing: Pricing = { ...unknownPricing, id: 'uncapped', route: () => 'free' }

/** Pick an adapter from the server's address. Only exact hosts the adapter was written for match. */
export function pricingFor(url: string): Pricing {
  let host = ''
  try { host = new URL(url).hostname.toLowerCase() } catch { return unknownPricing }
  return host === 'aisa.one' || host.endsWith('.aisa.one') ? aisaPricing : unknownPricing
}

// A spending ledger for one research run. Amounts are integer micro-USD, so sums are exact. The ledger is the program's
// limit, not the agent's: a paid call runs only after its maximum price is reserved, and the reservation is refused when
// it would take the total past the cap. A call that fails or times out keeps its reservation as spent, because the
// provider may still have charged it, until someone checks the provider's account.

export const micros = (usd: number) => Math.round(usd * 1e6)
export const usd = (m: number) => m / 1e6

/** Why the guard turned a call away. Fixed sentences, so the panel can translate them and count them by reason. */
export const refusals = {
  cap: 'This call would take the research past its spending cap.',
  estimate: 'This quote is only an estimate with no guaranteed maximum.',
  unpriced: 'This call has no price quote, so the cap cannot be guaranteed.',
  noPrice: 'The quote had no usable price.',
  overcharged: 'The provider charged more than its quote. Paid calls stop until you check the account.',
  batch: 'Not run: another call in the same batch was refused.',
  blocked: 'Planaria does not let research use this tool.',
  noQuote: 'Planaria could not get a price quote.',
  signIn: 'The sign-in to the server is missing or has expired.'
} as const

/** Refused calls grouped by reason, most frequent first. */
export function refusalCounts(view: Pick<LedgerView, 'entries'>) {
  const counts = new Map<string, number>()
  for (const e of view.entries) if (e.state === 'refused') counts.set(e.reason ?? refusals.blocked, (counts.get(e.reason ?? refusals.blocked) ?? 0) + 1)
  return [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count)
}

export type QuoteKind = 'capped' | 'estimate' | 'free' | 'unknown'

export interface LedgerEntry {
  id: string
  tool: string
  kind: QuoteKind
  /** What was held before the call ran: the quote's guaranteed maximum, or the estimate when estimates are allowed. */
  reservedMicros: number
  /** What the provider reported charging, when its response says. */
  chargedMicros?: number
  state: 'reserved' | 'charged' | 'unverified' | 'refused'
  reason?: string
  at: number
}

export interface LedgerView {
  capMicros: number
  /** Charged, plus reserved calls still running, plus unverified failures. */
  committedMicros: number
  chargedMicros: number
  unverifiedMicros: number
  /** Set when a provider charged more than its quote; every later paid call is refused. */
  frozen?: string
  entries: LedgerEntry[]
}

export class SpendLedger {
  private entries: LedgerEntry[] = []
  private frozen?: string
  constructor(readonly capMicros: number, private now: () => number = Date.now) {
    if (!Number.isSafeInteger(capMicros) || capMicros <= 0) throw new Error('The spending cap must be above zero.')
  }

  private committed() {
    return this.entries.reduce((sum, e) =>
      sum + (e.state === 'charged' ? Math.max(e.chargedMicros ?? 0, 0) : e.state === 'refused' ? 0 : e.reservedMicros), 0)
  }

  /**
   * Hold `amount` for a call before it runs. Returns the entry, or a refusal entry with the reason. Synchronous, so two
   * calls that arrive together cannot both pass a check that only one of them fits.
   */
  reserve(id: string, tool: string, kind: QuoteKind, amount: number, options: { estimates?: boolean } = {}): LedgerEntry {
    const refuse = (reason: string) => this.add({ id, tool, kind, reservedMicros: amount, state: 'refused', reason })
    if (!Number.isSafeInteger(amount) || amount < 0) return refuse(refusals.noPrice)
    if (this.frozen) return refuse(this.frozen)
    if (kind === 'unknown') return refuse(refusals.unpriced)
    if (kind === 'estimate' && !options.estimates) return refuse(refusals.estimate)
    if (this.committed() + amount > this.capMicros) return refuse(refusals.cap)
    return this.add({ id, tool, kind, reservedMicros: amount, state: 'reserved' })
  }

  /** Record a call the guard turned away before any price was held (a blocked tool, no quote). */
  refuse(id: string, tool: string, reason: string) {
    return this.add({ id, tool, kind: 'unknown', reservedMicros: 0, state: 'refused', reason })
  }

  /** The call finished. `charged` is what the provider reported, if it did; otherwise the reservation counts as spent. */
  settle(id: string, charged?: number) {
    const entry = this.entries.find(e => e.id === id && e.state === 'reserved')
    if (!entry) return
    const amount = charged !== undefined && Number.isSafeInteger(charged) && charged >= 0 ? charged : entry.reservedMicros
    entry.state = 'charged'
    entry.chargedMicros = amount
    if (amount > entry.reservedMicros)
      this.frozen = refusals.overcharged
  }

  /** Undo a reservation for a call that never ran (another call in its batch was refused, or the server refused the sign-in). */
  release(id: string, reason: string = refusals.batch) {
    const entry = this.entries.find(e => e.id === id && e.state === 'reserved')
    if (!entry) return
    entry.state = 'refused'
    entry.reason = reason
  }

  /** The call failed or timed out. Keep the reservation as spent until the provider's account is checked. */
  fail(id: string, reason: string) {
    const entry = this.entries.find(e => e.id === id && e.state === 'reserved')
    if (!entry) return
    entry.state = 'unverified'
    entry.reason = reason
  }

  private add(entry: Omit<LedgerEntry, 'at'>) {
    const row = { ...entry, at: this.now() }
    this.entries.push(row)
    return row
  }

  view(): LedgerView {
    const sum = (state: LedgerEntry['state']) => this.entries.filter(e => e.state === state)
      .reduce((s, e) => s + (state === 'charged' ? e.chargedMicros ?? 0 : e.reservedMicros), 0)
    return {
      capMicros: this.capMicros, committedMicros: this.committed(), chargedMicros: sum('charged'), unverifiedMicros: sum('unverified'),
      ...(this.frozen ? { frozen: this.frozen } : {}), entries: this.entries.map(e => ({ ...e }))
    }
  }
}

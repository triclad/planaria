import { randomUUID } from 'node:crypto'
import type { Finding, Registrar } from '../domain/enrollment'

/**
 * Local rehearsal, allocated once per run. It has no profile, file, CLI, HTTP or receipt interface.
 * Keep the mailbox and short-lived grants here, out of IPC and the model's tools.
 */
export class PracticeRegistrar {
  private records = new Map<Registrar, { name: string; confirmed: boolean; resources: string[] }>()
  private inbox = new Map<Registrar, string>()
  private challenges = new Map<Registrar, string>()
  private grants = new Map<string, Registrar>()
  private sessions = new Map<Registrar, string>()

  inspect(id: Registrar): Finding {
    const row = this.records.get(id)
    if (!row) return { kind: 'missing' }
    if (!row.confirmed || this.sessions.get(id) !== row.name) return { kind: 'login' }
    return { kind: 'verified', count: row.resources.length, partial: false, checkedAt: Date.now() }
  }
  register(id: Registrar) {
    if (this.records.has(id)) throw new Error('Already registered.')
    const label = 'sample-' + randomUUID().slice(0, 8)
    const name = id === 'github' ? label : label + '@example.invalid'
    // An empty inventory is a valid result for a new identity.
    this.records.set(id, { name, confirmed: false, resources: id === 'cloudflare' ? [label] : [] })
    const challenge = randomUUID()
    this.challenges.set(id, challenge)
    this.inbox.set(id, challenge)
  }
  receive(id: Registrar) { return this.inbox.get(id) }
  confirm(id: Registrar, message: string | undefined) {
    const row = this.records.get(id)
    if (!message || !row || row.confirmed || message !== this.challenges.get(id)) throw new Error('Invalid verification.')
    this.challenges.delete(id)
    this.inbox.delete(id)
    row.confirmed = true
  }
  authorize(id: Registrar) {
    if (!this.records.get(id)?.confirmed) throw new Error('Verify the test account first.')
    const grant = randomUUID()
    this.grants.set(grant, id)
    return grant
  }
  redeem(id: Registrar, grant: string) {
    const row = this.records.get(id)
    if (!row?.confirmed || this.grants.get(grant) !== id) throw new Error('Invalid grant.')
    this.grants.delete(grant)
    this.sessions.set(id, row.name)
  }
  close() {
    this.records.clear()
    this.inbox.clear()
    this.challenges.clear()
    this.grants.clear()
    this.sessions.clear()
  }
}

import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { inventoryLifetimeMs } from '../domain/accounts'
import { trialResults, validTrial, type TrialReceipt, type TrialRequest, type TrialView } from '../domain/account-trial'
import { connectionOrder, isService, parseChecklist, services, type ServiceId } from '../domain/infrastructure'
import { boundedFile } from '../release/manifest'
import type { InfrastructureCenter } from './infrastructure'

export function readTrial(root: string, explicitData: string, nonce: string, version: string, appPath: string, instrumented: boolean,
  archive = { lstatSync, readFileSync }) {
  if (!explicitData || basename(root) !== 'app-data' || realpathSync(root) !== realpathSync(explicitData) ||
    lstatSync(root).isSymbolicLink()) throw new Error('A separate account test directory is required.')
  const file = join(root, 'trial-request.json')
  if (!lstatSync(file).isFile()) throw new Error('Missing test request.')
  const request: unknown = JSON.parse(boundedFile(file, 2048))
  if (!validTrial(request) || nonce !== request.nonce || request.version !== version || request.startedAt > Date.now() ||
      request.kind === 'assisted' && instrumented) throw new Error('This test does not match the running app.')
  if (request.kind === 'assisted' && (!archive.lstatSync(appPath).isFile() ||
    createHash('sha256').update(archive.readFileSync(appPath)).digest('hex') !== request.appSha256))
    throw new Error('This app does not match the candidate.')
  return request
}

export class AccountTrial {
  private recording = false
  private recorded = false
  constructor(readonly request: TrialRequest, private root: string,
    private center: Pick<InfrastructureCenter, 'busy' | 'connectionPlan' | 'pausedPlan' | 'savePlan'>,
    private approve: (summary: string) => Promise<boolean>, private now = Date.now) {}

  service(id: unknown) {
    if (!isService(id) || !this.request.services.includes(id)) throw new Error('Service outside this test.')
    return id
  }
  private selected(ids: ServiceId[]) {
    return connectionOrder(ids).join() === this.request.services.join()
  }
  savePlan(input: unknown) {
    const draft = parseChecklist(input)
    if (input !== null && (!draft || draft.page === 'pick' || !this.selected(draft.selected)))
      throw new Error('Invalid test selection.')
    this.center.savePlan(input)
  }
  rows() { return this.center.connectionPlan().filter(row => this.request.services.includes(row.id)) }
  view(): TrialView {
    const { kind, version, services } = this.request
    const draft = this.center.pausedPlan()
    const resume = draft && draft.page !== 'pick' && this.selected(draft.selected) ? draft : undefined
    return { kind, version, services, resume, recorded: this.recorded }
  }

  private snapshot() {
    if (this.center.busy) return
    const rows = this.rows()
    const results = trialResults(this.request, rows, this.now(), inventoryLifetimeMs)
    if (!results) return
    const summary = rows.map(row => [services[row.id].name, row.account, row.serviceAccount, row.quotaProject].filter(Boolean).join(' · ')).join('\n')
    // The owner must still be looking at the same verification when the native question returns.
    const checks = rows.map(row => row.checkedAt)
    return { results, summary, checks }
  }

  async submit() {
    if (this.recording || this.recorded) return false
    const before = this.snapshot()
    if (!before) return false
    this.recording = true
    try {
      if (!await this.approve(before.summary)) return false
      const after = this.snapshot()
      if (!after || JSON.stringify(after) !== JSON.stringify(before)) return false
      const receipt: TrialReceipt = { ...this.request, completedAt: this.now(), results: after.results }
      const file = join(this.root, 'trial-' + this.request.nonce + '.json')
      writeFileSync(file + '.tmp', JSON.stringify(receipt) + '\n', { mode: 0o600, flag: 'wx' })
      renameSync(file + '.tmp', file)
      this.recorded = true
      return true
    } finally { this.recording = false }
  }
}

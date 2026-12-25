import { randomUUID } from 'node:crypto'
import { inventoryLifetimeMs } from '../domain/accounts'
import { linkChromeFirst } from '../domain/account-browser'
import { enrollmentCommands, parseEnrollment, type EnrollmentCommand, type EnrollmentEvent, type EnrollmentPlan, type EnrollmentRow,
  type EnrollmentView, type Finding, type Registrar } from '../domain/enrollment'
import type { InfrastructureCenter } from './infrastructure'
import type { PlanAgent, SetupAction, SetupInstruction } from './enrollment-agent'
import { PracticeRegistrar } from './enrollment-lab'

type Center = Pick<InfrastructureCenter, 'enrollmentStamp' | 'enrollmentBusy' | 'enrollmentCheck' | 'enrollmentLogin' |
  'enrollmentResult' | 'reopenEnrollment' | 'locate' | 'openPage'>
export interface EnrollmentHost {
  center: Center
  approve(plan: EnrollmentPlan): Promise<boolean>
  plan: PlanAgent
  /** Whether this profile has a Chrome of its own. Registration and sign-in open nowhere else. */
  linked(): boolean
  /** Opens the provider's own registration page in the linked Chrome. */
  signup(id: Registrar): Promise<void>
  /** Only for a profile with a linked Chrome that is signed in to Google. */
  mail?: { available(id: Registrar): boolean; open(id: Registrar): Promise<void> }
  changed(view: EnrollmentView): void
}

type Decision = 'skip' | 'authorize' | 'retry' | 'device'
interface Run {
  plan: EnrollmentPlan
  view: EnrollmentView
  stamp: Map<Registrar, string>
  lab?: PracticeRegistrar
  stop: AbortController
  timeout?: NodeJS.Timeout
  answer?: (decision: Decision) => void
  login?: AbortController
  auxiliary?: boolean
  device?: boolean
}

/** One approval and at most one outstanding provider challenge per named profile. There is no
 * resume capability on disk. Restarting inspects durable, verified profile connections afresh. */
export class Enrollment {
  private current?: Run
  constructor(private host: EnrollmentHost) {}
  get busy() { return !!this.current }
  get live() { return this.current?.plan.mode === 'live' }
  private active(run: Run) { return run === this.current && !run.stop.signal.aborted }
  private record(run: Run, id: Registrar, event: EnrollmentEvent) {
    if (!this.active(run)) return
    run.view.history.push({ id, event, at: Date.now() })
    if (run.view.history.length > 100) run.view.history.shift()
  }
  private publish(run: Run, phase: EnrollmentView['phase'], row?: EnrollmentRow) {
    if (!this.active(run)) return
    const view = run.view
    view.turn++
    view.phase = phase
    view.current = row?.id
    view.mail = !run.lab && row?.step === 'registering' && !!this.host.mail?.available(row.id)
    this.host.changed(structuredClone(view))
  }
  private finish(run: Run, phase: 'stopped' | 'finished' | 'failed', error?: EnrollmentView['error']) {
    if (!this.active(run)) return
    run.view.error = error
    this.publish(run, phase)
    this.current = undefined
    clearTimeout(run.timeout)
    run.stop.abort()
    run.answer?.('skip')
    run.lab?.close()
  }
  close() {
    if (this.current) this.finish(this.current, 'stopped')
  }
  private matches(run: Run, id: Registrar) {
    return !!run.lab || run.stamp.get(id) === this.host.center.enrollmentStamp(id)
  }
  async start(input: unknown) {
    const plan = parseEnrollment(input)
    if (!plan || this.busy || plan.mode === 'live' && this.host.center.enrollmentBusy) throw new Error('Cannot start account setup.')
    if (plan.mode === 'live' && !this.host.linked()) throw new Error(linkChromeFirst)
    const run: Run = {
      plan, stop: new AbortController(), stamp: new Map(),
      view: { key: randomUUID(), turn: 0, agent: plan.agent, mode: plan.mode, phase: 'assistant', history: [],
        rows: plan.services.map(id => ({ id, step: 'waiting' })) }
    }
    if (plan.mode === 'practice') run.lab = new PracticeRegistrar()
    else for (const id of plan.services) run.stamp.set(id, this.host.center.enrollmentStamp(id))
    this.current = run
    try {
      if ((plan.agent !== 'local' && !await this.host.approve(plan)) || !this.active(run)) {
        if (this.active(run)) { this.current = undefined; run.stop.abort(); run.lab?.close() }
        return false
      }
      if (!run.lab && (this.host.center.enrollmentBusy || !plan.services.every(id => this.matches(run, id)))) {
        this.finish(run, 'failed', 'busy')
        return true
      }
      run.timeout = setTimeout(() => this.finish(run, 'failed', 'expired'), 30 * 60_000)
      run.timeout.unref()
      this.publish(run, 'assistant')
      void this.execute(run).catch(() => this.finish(run, 'failed', 'assistant'))
      return true
    } catch {
      this.finish(run, 'failed', 'busy')
      return true
    }
  }

  private async check(run: Run, row: EnrollmentRow): Promise<Finding> {
    if (!this.active(run) || !this.matches(run, row.id)) return { kind: 'issue', reason: 'changed' }
    if (run.lab) return run.lab.inspect(row.id)
    const result = await this.host.center.enrollmentCheck(row.id, run.stop.signal)
    if (this.active(run) && result.kind === 'verified') run.stamp.set(row.id, this.host.center.enrollmentStamp(row.id))
    return result
  }

  private classify(run: Run, row: EnrollmentRow, result: Finding): SetupInstruction {
    row.issue = undefined
    row.result = undefined
    this.record(run, row.id, result.kind === 'verified' ? row.step === 'authorizing' || row.step === 'reading' ? 'read' : 'reused' :
      result.kind === 'issue' ? 'blocked' : 'checked')
    if (result.kind === 'verified') {
      row.step = 'verified'
      row.result = result
      return { service: row.id, action: 'verified' }
    }
    if (result.kind === 'issue') {
      row.step = 'attention'
      row.issue = result.reason
      return { service: row.id, action: 'review' }
    }
    const action = result.kind === 'missing' && run.plan.register.includes(row.id) ? 'register' : 'login'
    row.step = 'waiting'
    row.path = action
    return { service: row.id, action }
  }

  private async execute(run: Run) {
    const { view, plan, stop } = run
    const inspect = async () => {
      const actions: SetupInstruction[] = []
      for (const row of view.rows) {
        if (!this.active(run)) throw new Error('Expired.')
        row.step = 'checking'
        this.publish(run, 'assistant', row)
        const result = await this.check(run, row)
        actions.push(this.classify(run, row, result))
        this.publish(run, 'assistant')
      }
      return actions
    }
    const enqueue: SetupAction = (id, path) => {
      const row = view.rows.find(item => item.id === id)
      if (!this.active(run) || !row || row.path !== path || row.step !== 'waiting') throw new Error('Invalid request.')
      row.step = 'queued'
      this.record(run, id, path === 'register' ? 'scheduled-registration' : 'scheduled-login')
      this.publish(run, 'assistant')
    }
    if (plan.agent === 'local' && run.lab) {
      for (const { service, action } of await inspect()) if (action === 'register' || action === 'login') enqueue(service, action)
    } else {
      const timer = setTimeout(() => this.finish(run, 'failed', 'assistant'), 150_000)
      try {
        const result = await this.host.plan(plan, inspect, enqueue, stop.signal)
        if (result !== 'approved') return this.finish(run, 'failed', result)
      } finally { clearTimeout(timer) }
    }
    if (!this.active(run)) return
    if (view.rows.some(row => !['queued', 'attention', 'verified'].includes(row.step))) return this.finish(run, 'failed', 'assistant')
    // Complete ready steps before prompting for failed checks or missing tools.
    const ordered = [...view.rows].sort((a, b) => Number(!!a.issue) - Number(!!b.issue))
    for (const row of ordered) {
      if (!this.active(run)) return
      if (row.step !== 'verified') await this.process(run, row)
    }
    // A long human handoff can outlive the first identity check. Never carry stale green badges forward.
    if (!run.lab) for (const row of view.rows) {
      if (!this.active(run)) return
      if (row.step !== 'verified') continue
      const observed = this.matches(run, row.id) ? this.host.center.enrollmentResult(row.id) : undefined
      if (!observed || observed.kind !== 'verified' || Date.now() - observed.checkedAt >= inventoryLifetimeMs) {
        row.step = 'checking'
        this.publish(run, 'running', row)
        const result = await this.check(run, row)
        if (result.kind === 'verified') this.classify(run, row, result)
        else { row.step = 'attention'; row.result = undefined; row.issue = result.kind === 'issue' ? result.reason : 'unverified' }
      }
    }
    this.finish(run, 'finished')
  }

  private waitForOwner(run: Run, row: EnrollmentRow): Promise<Decision> {
    if (!this.active(run)) return Promise.resolve('skip')
    return new Promise(resolve => {
      run.answer = decision => {
        run.answer = undefined
        resolve(decision)
      }
      if (row.step === 'registering') this.record(run, row.id, 'presented')
      this.publish(run, 'owner', row)
      if (row.step === 'registering') void this.present(run, row)
    })
  }
  private async present(run: Run, row: EnrollmentRow) {
    const { turn } = run.view
    const current = () => this.active(run) && turn === run.view.turn && !!run.answer
    row.issue = undefined
    // The page is in the owner's own Chrome, so Planaria cannot see when it is finished. The owner continues.
    try { await this.host.signup(row.id) } catch {
      if (current()) { row.issue = 'offline'; this.publish(run, 'owner', row) }
    }
  }

  private async process(run: Run, row: EnrollmentRow) {
    let attempted = false
    let device = false
    const { id } = row
    while (this.active(run)) {
      if (!this.matches(run, id)) { row.issue = 'changed'; row.step = 'attention' }
      if (row.issue) {
        row.step = 'attention'
        const decision = await this.waitForOwner(run, row)
        if (!this.active(run)) return
        if (decision === 'skip') { row.step = 'skipped'; return }
        if (decision === 'device' || decision === 'authorize') {
          row.issue = undefined
          row.path = 'login'
          device = decision === 'device'
        } else {
          row.step = 'checking'
          this.publish(run, 'running', row)
          const result = await this.check(run, row)
          if (!this.active(run)) return
          this.classify(run, row, result)
          if (result.kind === 'verified') return
          if (result.kind === 'issue') continue
          // A retry after a completed or interrupted sign-in never submits a second registration.
          if (attempted) row.path = 'login'
        }
      }
      if (row.path === 'register' && !attempted) {
        row.step = 'registering'
        if (run.lab) {
          this.publish(run, 'running', row)
          run.lab.register(id)
          this.record(run, id, 'registered')
          run.lab.confirm(id, run.lab.receive(id))
          this.record(run, id, 'email-confirmed')
          row.created = true
        } else {
          const decision = await this.waitForOwner(run, row)
          if (!this.active(run)) return
          if (decision === 'skip') { row.step = 'skipped'; return }
          if (decision !== 'authorize') continue
        }
      }
      if (!this.active(run)) return
      if (!this.matches(run, id)) { row.issue = 'changed'; continue }
      attempted = true
      row.issue = undefined
      row.step = 'authorizing'
      this.record(run, id, 'challenge')
      let result: Finding
      if (run.lab) {
        this.publish(run, 'running', row)
        run.lab.redeem(id, run.lab.authorize(id))
        this.record(run, id, 'redeemed')
        row.step = 'reading'
        this.publish(run, 'running', row)
        result = run.lab.inspect(id)
      } else {
        const login = run.login = new AbortController()
        this.publish(run, 'owner', row)
        try {
          result = await this.host.center.enrollmentLogin(id, device, AbortSignal.any([run.stop.signal, login.signal]))
        } catch { result = { kind: 'issue', reason: 'unverified' } }
        finally { run.login = undefined }
        if (!this.active(run)) return
        if (login.signal.aborted) {
          if (run.device) { device = true; run.device = false; continue }
          row.step = 'skipped'
          return
        }
        if (result.kind === 'verified') run.stamp.set(id, this.host.center.enrollmentStamp(id))
      }
      if (result.kind === 'verified') {
        this.classify(run, row, result)
        this.publish(run, 'running', row)
        return
      }
      this.record(run, id, 'blocked')
      row.issue = result.kind === 'issue' ? result.reason : 'unverified'
    }
  }

  /** A stale button from a previous service cannot confirm or dismiss the next one. */
  async act(key: unknown, turn: unknown, command: EnrollmentCommand) {
    const run = this.current
    if (!run || run.view.key !== key || !enrollmentCommands.includes(command)) return false
    if (command === 'stop') { this.close(); return true }
    if (run.lab || turn !== run.view.turn || run.view.phase !== 'owner' || run.auxiliary) return false
    const row = run.view.rows.find(item => item.id === run.view.current)
    if (!row) return false
    if (command === 'skip') {
      this.record(run, row.id, 'skipped')
      if (run.login) run.login.abort()
      else run.answer?.('skip')
      return true
    }
    const registration = row.step === 'registering' && !!run.answer
    const blocked = row.step === 'attention' && !!run.answer
    const login = row.step === 'authorizing' && !!run.login
    if (command === 'device' && row.id === 'cloudflare' && login && !run.login?.signal.aborted) {
      run.device = true
      run.login!.abort()
      return true
    }
    const canLogin = blocked && ['denied', 'unverified', 'timeout'].includes(row.issue ?? '')
    if (command === 'authorize' && (registration || canLogin) ||
        command === 'retry' && blocked || command === 'device' && canLogin && row.id === 'cloudflare') {
      run.answer?.(command)
      return true
    }
    run.auxiliary = true
    try {
      if (registration && command === 'reopen') {
        this.publish(run, 'owner', row)
        await this.present(run, row)
      } else if (registration && command === 'mail' && this.host.mail?.available(row.id)) {
        // Opening the mailbox proves nothing. The registration keeps waiting.
        await this.host.mail.open(row.id)
      } else if (login && command === 'reopen') await this.host.center.reopenEnrollment(row.id)
      else if (blocked && row.issue === 'tool' && row.id !== 'cloudflare' && command === 'help')
        await this.host.center.openPage(row.id === 'github' ? 'githubTool' : 'gcpTool')
      else if (blocked && row.issue === 'tool' && row.id !== 'cloudflare' && command === 'locate') {
        await this.host.center.locate(row.id)
        if (this.active(run) && run.view.turn === turn) run.answer?.('retry')
      } else return false
      return true
    } catch {
      return false
    } finally { run.auxiliary = false }
  }
}

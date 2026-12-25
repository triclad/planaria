// A small Google Cloud and GitHub that answer the official tools' commands in their own form and remember what was made.
// Everything is fictional. The commands' names and flags were compared with the help of gcloud 570 and gh 2.89.
import type { Result, RunCommand } from '../../src/main/publish/commands'

const ok = (output = ''): Result => ({ code: 0, output })
const no = (output: string): Result => ({ code: 1, output })
const flag = (args: string[], name: string) => args.find(v => v.startsWith('--' + name + '='))?.slice(name.length + 3)

export class Cloud {
  account = 'mina@example.invalid'
  terms = true
  billing?: { id: string; name: string } = { id: '01ABCD-234567-89EF01', name: 'Kite card' }
  /** Further ways to pay. */
  more: { id: string; name: string }[] = []
  projects = new Map<string, { billed: boolean; roles: Set<string>; apis: Set<string> }>()
  robots = new Map<string, Set<string>>()
  scopes = 'gist, read:org, repo, workflow'
  login = 'mina-kite'
  repos = new Map<string, { private: boolean; push: boolean; actions: boolean }>()
  paidBy?: string
  /** Every command that changes something online. */
  changes: string[] = []
  /** How often Google still says no before new permissions are known. */
  slow = 0
  project(id: string, billed = false) { this.projects.set(id, { billed, roles: new Set(), apis: new Set() }); return this }

  readonly run: RunCommand = async (file, args) => /gh(?:\.exe)?$/i.test(file) ? this.gh(args) : this.gcloud(args)

  private gcloud(all: string[]): Result {
    const args = all.filter(v => !v.startsWith('--'))
    const line = args.join(' ')
    const as = flag(all, 'impersonate-service-account')
    if (!as && flag(all, 'account') !== undefined && flag(all, 'account') !== this.account) return no('ERROR: (gcloud) Your current active account does not have any valid credentials')
    if (line === 'billing accounts list') return ok([this.billing, ...this.more].filter(v => !!v).map(v => v.id + '\t' + v.name).join('\n'))
    if (line.startsWith('billing projects describe')) return ok(this.projects.get(args[3])?.billed ? 'True' : 'False')
    if (line.startsWith('billing projects link')) { this.changes.push(all.join(' ')); this.projects.get(args[3])!.billed = true; this.paidBy = flag(all, 'billing-account'); return ok() }
    if (line.startsWith('projects create')) {
      if (!this.terms) return no('ERROR: (gcloud.projects.create) FAILED_PRECONDITION: Callers must accept Terms of Service\ntype: TOS_NOT_ACCEPTED')
      if (this.projects.has(args[2])) return no('ERROR: Requested entity already exists')
      this.changes.push(all.join(' ')); this.project(args[2]); return ok()
    }
    if (line.startsWith('projects describe')) {
      const project = this.projects.get(args[2])
      if (!project) return no('ERROR: does not have permission to access projects instance (or it may not exist)')
      if (as && !(project.roles.has(as + ' roles/owner') || project.roles.has(as + ' roles/serviceusage.serviceUsageConsumer'))) return no('PERMISSION_DENIED')
      if (as && this.slow-- > 0) return no('ERROR: PERMISSION_DENIED: Failed to impersonate. getAccessToken')
      return ok(args[2])
    }
    if (line.startsWith('projects get-iam-policy')) {
      const who = flag(all, 'filter')!.replace('bindings.members=serviceAccount:', '')
      return ok([...this.projects.get(args[2])?.roles ?? []].filter(v => v.startsWith(who + ' ')).map(v => v.split(' ')[1]).join('\n'))
    }
    if (line.startsWith('projects add-iam-policy-binding')) {
      const who = flag(all, 'member')!.replace('serviceAccount:', '')
      if (!this.robots.has(who)) return no('INVALID_ARGUMENT: Service account ' + who + ' does not exist.')
      this.changes.push(all.join(' ')); this.projects.get(args[2])!.roles.add(who + ' ' + flag(all, 'role')); return ok()
    }
    if (line.startsWith('services enable')) { this.changes.push(all.join(' ')); for (const api of args.slice(2)) this.projects.get(flag(all, 'project')!)!.apis.add(api); return ok() }
    if (line.startsWith('iam service-accounts describe')) return this.robots.has(args[3]) ? ok(args[3]) : no('NOT_FOUND: Unknown service account')
    if (line.startsWith('iam service-accounts create')) { this.changes.push(all.join(' ')); this.robots.set(args[3] + '@' + flag(all, 'project') + '.iam.gserviceaccount.com', new Set()); return ok() }
    if (line.startsWith('iam service-accounts add-iam-policy-binding')) { this.changes.push(all.join(' ')); this.robots.get(args[3])!.add(flag(all, 'member') + ' ' + flag(all, 'role')); return ok() }
    if (line.startsWith('iam service-accounts get-iam-policy')) {
      const who = flag(all, 'filter')!.replace('bindings.members=', '')
      return this.robots.has(args[3]) ? ok([...this.robots.get(args[3])!].filter(v => v.startsWith(who + ' ')).map(v => v.split(' ')[1]).join('\n')) : no('NOT_FOUND')
    }
    return no('unknown command: ' + all.join(' '))
  }
  private gh(args: string[]): Result {
    const line = args.join(' ')
    if (line === 'api --include user') return ok('HTTP/2.0 200 OK\nX-Oauth-Scopes: ' + this.scopes + '\n\n{"login":"' + this.login + '"}')
    const path = args[1]
    if (args.includes('POST')) {
      const owner = path === 'user/repos' ? this.login : path.split('/')[1]
      const name = args.find(v => v.startsWith('name='))!.slice(5)
      this.changes.push(line); this.repos.set(owner + '/' + name, { private: args.includes('private=true'), push: true, actions: true }); return ok('{}')
    }
    const actions = path.endsWith('/actions/permissions')
    const name = path.replace(/^repos\//, '').replace(/\/actions\/permissions$/, '')
    const repo = this.repos.get(name)
    if (!repo) return no('gh: Not Found (HTTP 404)')
    return ok(actions ? String(repo.actions) : [name, repo.private, repo.push, 0].join('\t'))
  }
}

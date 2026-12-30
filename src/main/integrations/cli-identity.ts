// The command line identities of one profile, next to those of the other profiles.
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { checkedIdentity, cliRows, type CliView, type GitIdentity } from '../domain/cli'
import { cliAccounts, configureCli, profileKeys } from '../terminals/profile-cli'
import { profileProgram } from './tool-folders'

export interface CliHost {
  root: string
  env: NodeJS.ProcessEnv
  others(): { name: string; home: string }[]
  run?(file: string, args: string[], env: NodeJS.ProcessEnv): Promise<string>
}
const execute = (file: string, args: string[], env: NodeJS.ProcessEnv) => new Promise<string>((resolve, reject) =>
  execFile(file, args, { env, cwd: env.HOME, timeout: 20_000, maxBuffer: 1024 ** 2 }, (error, stdout) => error ? reject(error) : resolve(stdout)))

export class CliIdentity {
  private run: NonNullable<CliHost['run']>
  constructor(private host: CliHost) { this.run = host.run ?? execute }

  private async setting(key: string) {
    return this.run('git', ['config', '--global', '--get', key], this.host.env).then(value => value.trim(), () => '')
  }
  async view(): Promise<CliView> {
    const home = this.host.env.HOME!
    // A key made since the last start changes how GitHub is reached.
    configureCli(this.host.root, this.host.env)
    const [name, email] = await Promise.all([this.setting('user.name'), this.setting('user.email')])
    return { rows: cliRows(cliAccounts(home), this.host.others().map(other => ({ name: other.name, accounts: cliAccounts(other.home) }))),
      ...(name && email ? { git: { name, email } } : {}), keys: profileKeys(home).length }
  }
  async save(input: unknown): Promise<CliView> {
    const { name, email } = checkedIdentity(input)
    const file = join(this.host.env.HOME!, '.gitconfig')
    await this.run('git', ['config', '--file', file, 'user.name', name], this.host.env)
    await this.run('git', ['config', '--file', file, 'user.email', email], this.host.env)
    return this.view()
  }
  /** Reads the public name of this profile's GitHub sign-in. The address is GitHub's own that hides the real one. */
  async suggest(): Promise<GitIdentity> {
    const { HOME, GH_CONFIG_DIR, PATH } = this.host.env
    const gh = profileProgram('gh', this.host.env)
    try {
      if (!gh) throw new Error()
      const user = JSON.parse(await this.run(gh, ['api', 'user', '--hostname', 'github.com', '--jq', '{id,login,name}'],
        { HOME, GH_CONFIG_DIR, PATH, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false' }))
      if (!Number.isSafeInteger(user.id) || !/^[\w-]{1,64}$/.test(user.login)) throw new Error()
      return checkedIdentity({ name: typeof user.name === 'string' && user.name.trim() ? user.name : user.login,
        email: user.id + '+' + user.login + '@users.noreply.github.com' })
    } catch { throw new Error('Sign in to GitHub in this profile first.') }
  }
}

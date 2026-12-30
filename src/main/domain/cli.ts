// Which account each command line tool of one profile uses. Every profile has its own set of tool folders.
export const cliIds = ['github', 'gcp', 'claude'] as const
export type CliId = typeof cliIds[number]
export const cliNames: Record<CliId, string> = { github: 'GitHub CLI', gcp: 'Google Cloud CLI', claude: 'Claude Code' }

/** `shared` names the other profiles whose tool is signed in to the same account. That can be intended. */
export interface CliRow { id: CliId; account?: string; shared: string[] }
export interface GitIdentity { name: string; email: string }
export interface CliView {
  rows: CliRow[]
  git?: GitIdentity
  /** Keys in this profile's own .ssh folder. The owner's personal keys are never offered. */
  keys: number
}
export type CliAccounts = Partial<Record<CliId, string>>

export function cliRows(own: CliAccounts, others: readonly { name: string; accounts: CliAccounts }[]): CliRow[] {
  return cliIds.map(id => {
    const account = own[id]
    return { id, ...(account ? { account } : {}),
      shared: account ? others.filter(other => other.accounts[id]?.toLowerCase() === account.toLowerCase()).map(other => other.name) : [] }
  })
}

export function checkedIdentity(input: unknown): GitIdentity {
  const { name, email } = (input ?? {}) as Partial<GitIdentity>
  const plain = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max && !/[\p{Cc}<>]/u.test(value)
  if (!plain(name, 100) || !name.trim() || !plain(email, 254) || !/^[^\s@]+@[^\s@]+$/.test(email.trim())) throw new Error('Enter a name and an email address for commits.')
  return { name: name.trim(), email: email.trim() }
}

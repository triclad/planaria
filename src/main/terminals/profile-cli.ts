// Git and SSH do not follow a private HOME by themselves. OpenSSH looks up the owner's real home folder and would offer
// the owner's personal keys, and Git guesses a commit author from the computer. Both are tied to the profile here.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { shellQuote } from '../agents/catalog'
import type { CliAccounts } from '../domain/cli'

const kinds = ['id_ed25519', 'id_ecdsa', 'id_rsa', 'id_ed25519_sk', 'id_ecdsa_sk']
const quoted = (path: string) => '"' + path.replaceAll('\\', '/') + '"'

export function profileKeys(home: string): string[] {
  try { return readdirSync(join(home, '.ssh')).filter(name => kinds.includes(name)) } catch { return [] }
}

/** Rewritten on each start and after a change. What the owner adds to .gitconfig and .ssh/config in the profile stays. */
export function configureCli(root: string, env: NodeJS.ProcessEnv, programs = '/usr/bin') {
  const home = env.HOME!
  const managed = join(home, '.config', 'planaria'), ssh = join(home, '.ssh')
  for (const dir of [managed, ssh]) mkdirSync(dir, { recursive: true, mode: 0o700 })

  const gitFile = join(managed, 'gitconfig'), own = join(home, '.gitconfig')
  writeFileSync(gitFile, ['# Written by Planaria. Put your own settings in ~/.gitconfig of this profile.',
    // Refuse to commit instead of inventing an author.
    '[user]', '\tuseConfigOnly = true',
    // The empty line drops helpers of the computer for this address, so only this profile's GitHub sign-in answers.
    '[credential "https://github.com"]', '\thelper =', '\thelper = !gh auth git-credential',
    // Without an SSH key of its own, a profile reaches GitHub with its GitHub CLI sign-in.
    ...(profileKeys(home).length ? [] : ['[url "https://github.com/"]', '\tinsteadOf = git@github.com:', '\tinsteadOf = ssh://git@github.com/']),
    ''].join('\n'), { mode: 0o600 })
  const include = '[include]\n\tpath = ' + quoted(gitFile) + '\n'
  if (!existsSync(own)) writeFileSync(own, include, { mode: 0o600, flag: 'wx' })
  else if (lstatSync(own).isFile()) {
    const text = readFileSync(own, 'utf8')
    // First, so that anything the owner writes wins.
    if (!text.includes(include)) writeFileSync(own, include + text, { mode: 0o600 })
  }

  if (process.platform === 'win32' || !existsSync(join(programs, 'ssh'))) return
  const sshFile = join(managed, 'ssh_config')
  writeFileSync(sshFile, ['# Written by Planaria. Put your own hosts in ~/.ssh/config of this profile.',
    'Include ' + quoted(join(ssh, 'config')), 'Host *',
    // Naming the files replaces the built-in list, which points at the owner's personal keys.
    ...kinds.map(kind => '  IdentityFile ' + quoted(join(ssh, kind))),
    '  UserKnownHostsFile ' + quoted(join(ssh, 'known_hosts')), ''].join('\n'), { mode: 0o600 })
  for (const name of ['ssh', 'scp', 'sftp']) {
    if (existsSync(join(programs, name))) writeFileSync(join(root, 'bin', name),
      '#!/bin/sh\nexec ' + [join(programs, name), '-F', sshFile].map(shellQuote).join(' ') + ' "$@"\n', { mode: 0o700 })
  }
  // ssh-keygen would suggest the owner's personal folder too. A file that is named by the caller is used as it is.
  if (existsSync(join(programs, 'ssh-keygen'))) writeFileSync(join(root, 'bin', 'ssh-keygen'), ['#!/bin/sh', 'file=id_ed25519',
    'for word in "$@"; do', '  case "$word" in',
    '    -f*|-Y|-s|-A|-M|-Q|-G|-T|-D|-K) exec ' + shellQuote(join(programs, 'ssh-keygen')) + ' "$@" ;;',
    '    rsa|ecdsa) [ "$file" = known_hosts ] || file="id_$word" ;;', '    ecdsa-sk) file=id_ecdsa_sk ;;', '    ed25519-sk) file=id_ed25519_sk ;;',
    '    -R|-F|-H) file=known_hosts ;;', '  esac', 'done',
    'exec ' + shellQuote(join(programs, 'ssh-keygen')) + ' -f ' + shellQuote(ssh) + '/"$file" "$@"', ''].join('\n'), { mode: 0o700 })
  // Git started by a program with another PATH still uses this profile.
  env.GIT_SSH = join(root, 'bin', 'ssh')
}

const read = (path: string) => {
  try { return lstatSync(path).size <= 4 * 1024 ** 2 ? readFileSync(path, 'utf8') : '' } catch { return '' }
}
/** Account names only, from the tools' own settings. No token is returned and no tool is started. */
export function cliAccounts(home: string): CliAccounts {
  const cloud = join(home, '.config', 'gcloud')
  const active = read(join(cloud, 'active_config')).trim() || 'default'
  const gcp = /^[\w-]{1,64}$/.test(active) ? /^account\s*=\s*(\S{1,254})\s*$/m.exec(read(join(cloud, 'configurations', 'config_' + active)))?.[1] : undefined
  const github = /^github\.com:\s*\n(?:[ \t]+.*\n)*?[ ]{4}user: ([\w-]{1,64})\s*$/m.exec(read(join(home, '.config', 'gh', 'hosts.yml')))?.[1]
  let claude: unknown
  try { claude = JSON.parse(read(join(home, '.claude', '.claude.json'))).oauthAccount?.emailAddress } catch { /* not signed in */ }
  return { ...(github ? { github } : {}), ...(gcp ? { gcp } : {}), ...(typeof claude === 'string' && claude.length <= 254 ? { claude } : {}) }
}

import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { profileFlags } from '../browser/profile-mcp'
import { checkedCommand } from '../domain/extensions'
import { shellQuote } from '../agents/catalog'
import { shells, terminals, type Preferences, type ShellName, type ToolInfo } from '../domain/setup'
import type { ProfileRuntime } from './profile-env'
import { windowsPowerShell } from './shells'

const windows = process.platform === 'win32'
const findProgram = (name: string) => windows ? (name === 'powershell' && existsSync(windowsPowerShell()) ? windowsPowerShell() : undefined) :
  ['/opt/homebrew/bin', '/usr/local/bin', '/bin', '/usr/bin'].map(dir => join(dir, name)).find(existsSync)
const apps = {
  Ghostty: '/Applications/Ghostty.app',
  iTerm2: '/Applications/iTerm.app'
}
const integrations = ['starship', 'fzf', 'zoxide']
const zshPlugins = ['zsh-autosuggestions', 'zsh-syntax-highlighting']
function pluginPath(name: string) {
  return [join(homedir(), '.oh-my-zsh/custom/plugins'), '/opt/homebrew/share', '/usr/local/share']
    .map(root => join(root, name, name + '.zsh')).find(existsSync)
}

export function checkedPreferences(value: Preferences): Preferences {
  if (!shells.includes(value?.shell) || !findProgram(value.shell) || !terminals.includes(value.terminal) ||
      (value.terminal !== 'Built-in' && !existsSync(apps[value.terminal])) ||
      typeof value.plugins !== 'boolean' || (value.bridge !== undefined && typeof value.bridge !== 'boolean') || !Array.isArray(value.servers) || value.servers.length > 16) {
    throw new Error('Choose an available terminal and shell')
  }
  const names = new Set<string>()
  const servers = value.servers.map(({name, url}) => {
    const target = typeof url === 'string' && URL.parse(url)
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(name) || name.startsWith('planaria') ||
        names.has(name) || !target || target.protocol !== 'https:' || target.username || target.password ||
        target.search || target.hash || url.length > 512) {
      throw new Error('Use a unique lowercase server name and an HTTPS endpoint without credentials, query or fragment.')
    }
    names.add(name)
    return { name, url: target.href }
  })
  if (value.programs !== undefined && (!Array.isArray(value.programs) || value.programs.length > 16)) throw new Error('Choose an available terminal and shell')
  const programs = (value.programs ?? []).map(({ name, command }) => {
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(name) || name.startsWith('planaria') || names.has(name)) throw new Error('Use a unique lowercase server name.')
    names.add(name)
    return { name, command: checkedCommand(command) }
  })
  return { terminal: value.terminal, shell: value.shell, plugins: value.plugins, servers, ...(programs.length ? { programs } : {}), ...(value.bridge ? { bridge: true } : {}) }
}

export function loadPreferences(root: string): Preferences {
  try {
    return checkedPreferences(JSON.parse(readFileSync(join(root, 'setup.json'), 'utf8')))
  } catch {
    return { terminal: 'Built-in', shell: windows ? 'powershell' : findProgram('zsh') ? 'zsh' : 'bash', plugins: true, servers: [] }
  }
}

/** Started by other tools, so it is a plain program with an absolute path. Windows has no such launcher yet. */
export const bridgeLauncher = (runtime: Pick<ProfileRuntime, 'root'>) => windows ? undefined : join(runtime.root, 'bin', 'planaria-mcp')
/** What a session started by Planaria itself gets. */
export const sessionBridge = (runtime: ProfileRuntime) => runtime.prefs.bridge ? bridgeLauncher(runtime) : undefined

export function writeBridgeLauncher(path: string, script: string, socket: string) {
  // A clean environment: only the task code of the calling session goes along.
  writeFileSync(path, '#!/bin/sh\nexec /usr/bin/env -i ELECTRON_RUN_AS_NODE=1 PLANARIA_TASK_CODE="$PLANARIA_TASK_CODE" ' +
    [process.execPath, script, socket].map(shellQuote).join(' ') + '\n', { mode: 0o700 })
}

export function toolInfo(runtime: ProfileRuntime): ToolInfo {
  return {
    prefs: runtime.prefs, shells: shells.filter(s => findProgram(s)),
    terminals: terminals.filter(t => t === 'Built-in' || existsSync(apps[t])),
    plugins: [...integrations.filter(findProgram), ...zshPlugins.filter(pluginPath)],
    ...(windows ? {} : { bridge: bridgeLauncher(runtime) })
  }
}

// macOS path_helper moves /usr/bin ahead of the profile bin in login shells, including a
// non-interactive shell started by a coding agent. Restore priority before any plugin checks.
// On Apple silicon it also puts /usr/local/bin, which can hold programs for Intel Macs that do not run, ahead of Homebrew.
const olderPath = [
  'if [ -n "$PLANARIA_BIN" ]; then',
  '  case "$PATH" in "$PLANARIA_BIN":*) ;; *) export PATH="$PLANARIA_BIN:$PATH" ;; esac',
  'fi', ''
].join('\n')
const restorePath = [
  'if [ -n "$PLANARIA_BIN" ]; then',
  '  [ -x /opt/homebrew/bin/brew ] && case "$PATH" in /opt/homebrew/bin:*|"$PLANARIA_BIN":/opt/homebrew/bin:*) ;; *) export PATH="/opt/homebrew/bin:$PATH" ;; esac',
  '  case "$PATH" in "$PLANARIA_BIN":*) ;; *) export PATH="$PLANARIA_BIN:$PATH" ;; esac',
  'fi', ''
].join('\n')

const olderFish = 'set -q PLANARIA_BIN; and fish_add_path --path --move "$PLANARIA_BIN"\n'
/** Renew a startup file only while it is exactly what Planaria wrote before. */
function untouched(file: string, bodies: string[]) {
  const stat = lstatSync(file)
  return stat.isFile() && stat.size < 64 * 1024 && bodies.includes(readFileSync(file, 'utf8'))
}

// Leave user edits and system dotfiles alone.
export function configureShell(runtime: ProfileRuntime) {
  const home = runtime.env.HOME!
  runtime.env.SHELL = findProgram(runtime.prefs.shell)!
  runtime.env.PLANARIA_PLUGINS = runtime.prefs.plugins ? '1' : '0'
  // PowerShell keeps its own profile. The dotfiles and wrapper scripts below are for POSIX shells.
  if (windows) return
  // Interactive shells can launch a routed agent without overriding the vendor's login or management CLI.
  for (const agent of ['claude','codex'] as const) {
    const flags = profileFlags(agent, runtime.browserLauncher, runtime.prefs.servers, sessionBridge(runtime), runtime.prefs.programs)
    const command = [agent, ...flags].map(shellQuote).join(' ')
    writeFileSync(join(runtime.root,'bin','planaria-' + agent), '#!/bin/sh\nexec ' + command + ' "$@"\n', {mode:0o700})
  }
  if (runtime.env.PLANARIA_BIN) {
    for (const [path, body, older] of [
      ['.zprofile', restorePath, olderPath], ['.profile', restorePath, olderPath],
      ['.config/fish/conf.d/00-planaria-browser.fish', 'set -q PLANARIA_BIN; and test -x /opt/homebrew/bin/brew; and fish_add_path --path --move /opt/homebrew/bin\n' + olderFish, olderFish]
    ]) {
      const file = join(home, path)
      const exists = existsSync(file)
      if (exists && !untouched(file, [older])) continue
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      writeFileSync(file, body, { flag: exists ? 'w' : 'wx', mode: 0o600 })
    }
  }
  const paths: Record<Exclude<ShellName, 'powershell'>, string> = { bash: '.bash_profile', zsh: '.zshrc', fish: '.config/fish/conf.d/planaria.fish' }
  for (const shell of shells) {
    if (shell === 'powershell') continue
    const file = join(home, paths[shell])
    const exists = existsSync(file)
    const bash = shell === 'bash' && !!runtime.env.PLANARIA_BIN
    if (exists && !bash) continue
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const lines = shell === 'fish'
      ? ['status is-interactive; or return', 'test "$PLANARIA_PLUGINS" = 1; or return',
        'type -q starship; and starship init fish | source',
        'type -q zoxide; and zoxide init fish | source',
        'type -q fzf; and fzf --fish | source']
      : ['[[ $- == *i* ]] || return', 'HISTSIZE=10000', 'HISTFILE="$HOME/.history"',
        ...(shell === 'zsh' ? ['SAVEHIST=10000', 'setopt hist_ignore_dups hist_ignore_space append_history',
          'autoload -Uz compinit && compinit -i'] : ['shopt -s histappend checkwinsize', 'HISTCONTROL=ignoreboth']),
        '[[ $PLANARIA_PLUGINS == 1 ]] || return',
        ...integrations.map(tool => 'command -v ' + tool + ' >/dev/null && eval "$(' + tool +
          (tool === 'fzf' ? ' --' : ' init ') + shell + ')"'),
        ...(shell === 'zsh' ? zshPlugins.map(pluginPath).flatMap(path =>
          path ? ['[[ -f ' + shellQuote(path) + ' ]] && source ' + shellQuote(path)] : []) : [])]
    const body = lines.join('\n') + '\n'
    if (exists && !untouched(file, [body, olderPath + body])) continue
    writeFileSync(file, (bash ? restorePath : '') + body, { flag: exists ? 'w' : 'wx', mode: 0o600 })
  }
}

export function saveSetup(runtime: ProfileRuntime, data: Preferences): ToolInfo {
  const prefs = checkedPreferences(data)
  const file = join(runtime.root, 'setup.json')
  writeFileSync(file + '.tmp', JSON.stringify(prefs), { mode: 0o600 })
  renameSync(file + '.tmp', file)
  runtime.prefs = prefs
  configureShell(runtime)
  return toolInfo(runtime)
}

export function externalCommand(runtime: ProfileRuntime, cwd: string, marker?: string) {
  // Rebuild the same allowlisted environment. Never serialize agent session tokens or the parent environment.
  const args = ['/usr/bin/env', '-i', ...Object.entries(runtime.env).map(([k,v]) => k + '=' + v),
    'TERM=xterm-256color', runtime.env.SHELL!, '-l']
  const ready = marker ? 'printf %s "$$" > ' + shellQuote(marker) + '\n' : ''
  return '#!/bin/sh\ncd ' + shellQuote(cwd) + ' || exit 1\n' + ready + 'exec ' + args.map(shellQuote).join(' ') + '\n'
}

/** The process ID of the shell. The command file hands its own process over to it. */
export async function openExternalTerminal(runtime: ProfileRuntime, cwd: string): Promise<number> {
  const terminal = runtime.prefs.terminal
  if (terminal === 'Built-in') throw new Error('Choose an external terminal')
  const file = join(runtime.root, 'bin', 'Planaria-' + randomUUID() + '.command')
  const marker = join(runtime.env.TMPDIR!, randomUUID())
  writeFileSync(file, externalCommand(runtime, cwd, marker), { mode: 0o700, flag: 'wx' })
  const args = terminal === 'Ghostty' ? ['-na', apps.Ghostty, '--args', '-e', file] : ['-a', apps.iTerm2, file]
  await promisify(execFile)('/usr/bin/open', args, { timeout: 10000 })
  for (let i=0; i<60; i++) {
    const pid = existsSync(marker) && Number(readFileSync(marker, 'utf8'))
    if (pid) return pid
    await delay(200)
  }
  throw new Error(terminal + ' has not confirmed launch. Check for a prompt to run ' + file + ' or choose Built-in in Profile setup.')
}

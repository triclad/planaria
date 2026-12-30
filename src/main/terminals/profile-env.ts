import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { configureShell, loadPreferences } from './setup'
import type { Preferences } from '../domain/setup'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { shellQuote } from '../agents/catalog'
import type { SessionProfile } from '../domain/model'
import { configureCli } from './profile-cli'
import { useSystemShell } from '../integrations/shell-sdk'
import { textLocale, toolFolders } from '../integrations/tool-folders'

export interface ProfileRuntime {
  profile: SessionProfile
  root: string
  prefs: Preferences
  directory: string
  browserLauncher?: string
  env: NodeJS.ProcessEnv
}

/** Keep executable search paths but never inherit the parent process's auth, agent sockets or config. */
export function profileRuntime(root: string, profile: SessionProfile, parent: NodeJS.ProcessEnv = process.env): ProfileRuntime {
  const home = join(root, 'home')
  const config = join(home, '.config')
  const directory = join(home, 'work')
  const env: NodeJS.ProcessEnv = {}
  for (const k of ['LANG', 'LC_CTYPE', 'LC_ALL', 'USER', 'LOGNAME', 'SHELL', 'SYSTEMROOT', 'COMSPEC', 'PATHEXT',
    'SystemDrive', 'windir', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'CLAUDE_CODE_GIT_BASH_PATH']) {
    if (parent[k]) env[k] = parent[k]
  }
  Object.assign(env, textLocale(parent))
  useSystemShell(env, parent)
  const bin = join(root, 'bin')
  const paths = [bin, ...(parent.PATH ?? parent.Path ?? '').split(delimiter), join(homedir(), '.local', 'bin'), join(homedir(), '.opencode', 'bin'), '/opt/homebrew/bin', '/opt/homebrew/opt/node@24/bin', '/usr/local/bin', '/usr/bin', '/bin',
    ...toolFolders(homedir(), parent)]
  const dirs = {
    HOME: home, USERPROFILE: home, ZDOTDIR: home, TMPDIR: join(home, 'tmp'),
    XDG_CONFIG_HOME: config, XDG_CACHE_HOME: join(home, '.cache'), XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_STATE_HOME: join(home, '.local', 'state'), CODEX_HOME: join(home, '.codex'),
    CLAUDE_CONFIG_DIR: join(home, '.claude'), GH_CONFIG_DIR: join(config, 'gh'),
    CLOUDSDK_CONFIG: join(config, 'gcloud'), AZURE_CONFIG_DIR: join(home, '.azure'),
    DOCKER_CONFIG: join(home, '.docker'),
    // Windows programs keep settings and temporary files here instead of under HOME.
    ...(process.platform === 'win32' ? { APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
      TEMP: join(home, 'tmp'), TMP: join(home, 'tmp') } : {})
  }
  // Without its list of known commands PowerShell reads every module first, half a minute in each new profile. The list names
  // commands only, nothing about an account, so profiles share the person's own.
  if (process.platform === 'win32' && parent.LOCALAPPDATA) env.PSModuleAnalysisCachePath = join(parent.LOCALAPPDATA, 'Microsoft', 'Windows', 'PowerShell', 'ModuleAnalysisCache')
  for (const dir of [root, bin, directory, join(home, '.kube'), ...Object.values(dirs), join(home, '.aws')]) mkdirSync(dir, { recursive: true, mode: 0o700 })
  Object.assign(env, dirs, {
    PATH: [...new Set(paths.filter(isAbsolute))].join(delimiter),
    HISTFILE: join(home, '.history'), KUBECONFIG: join(home, '.kube', 'config'),
    AWS_CONFIG_FILE: join(home, '.aws', 'config'), AWS_SHARED_CREDENTIALS_FILE: join(home, '.aws', 'credentials'),
    PLANARIA_PROFILE_ID: profile.id, PLANARIA_PROFILE_NAME: profile.name,
    ...(profile.directory ? { PLANARIA_CHROME_PROFILE: profile.directory } : {})
  })
  if (process.platform === 'darwin') {
    // A versioned Homebrew Node can still run Gemini after the unversioned Node keg is removed.
    const gemini = '/opt/homebrew/bin/gemini'
    const node = '/opt/homebrew/opt/node@24/bin/node'
    if (!existsSync('/opt/homebrew/opt/node/bin/node') && existsSync(node) && existsSync(gemini) &&
        readFileSync(gemini, 'utf8').startsWith('#!/opt/homebrew/opt/node/bin/node\n')) {
      writeFileSync(join(bin, 'gemini'), '#!/bin/sh\nexec ' + node + ' ' + gemini + ' "$@"\n', { mode: 0o700 })
    }
  }
  const runtime: ProfileRuntime = { profile, root, directory, env, prefs: loadPreferences(root) }
  updateBrowserRouting(runtime, profile, parent)
  configureShell(runtime)
  configureCli(root, env)
  return runtime
}

/** Reuse the existing runtime and its private HOME when linking a named profile. */
export function updateBrowserRouting(runtime: ProfileRuntime, profile: SessionProfile, parent: NodeJS.ProcessEnv = process.env) {
  if (runtime.profile.id !== profile.id) throw new Error('Unknown profile')
  const { env, root } = runtime
  const bin = join(root, 'bin')
  if (process.platform !== 'win32') {
    // Use an executable name for BROWSER. Some CLIs split it on whitespace, including the space
    // in macOS "Application Support". MCP takes an absolute executable path as its own argument.
    const launcher = 'planaria-profile-browser'
    // External shells can outlive the window. A rewritten launcher must not route an
    // old shell into a different Chrome profile after a binding change.
    env.PLANARIA_BROWSER_BINDING = createHash('sha256')
      .update(JSON.stringify([profile.id, profile.directory, profile.email?.toLowerCase()])).digest('hex')
    const args = ['/usr/bin/env', '-i', 'ELECTRON_RUN_AS_NODE=1', 'HOME=' + homedir()]
    for (const key of ['PATH', 'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'DBUS_SESSION_BUS_ADDRESS']) {
      if (parent[key]) args.push(key + '=' + parent[key])
    }
    args.push(process.execPath, join(__dirname, 'profile-browser.js'), profile.directory ?? '', profile.email ?? '')
    // Pin the directory and account in each profile's launcher, independent of the active window
    // and of any environment inherited from the calling tool. Never invoke a shell with a URL.
    for (const command of [launcher, 'open', 'xdg-open']) {
      const mode = command === launcher ? 'browser' : 'open'
      const script = [
        '#!/bin/sh',
        'if [ "$PLANARIA_BROWSER_BINDING" != ' + shellQuote(env.PLANARIA_BROWSER_BINDING) + ' ]; then',
        '  echo "This Chrome binding changed. Reopen the profile terminal." >&2',
        '  exit 1',
        'fi',
        'if [ "$PLANARIA_BROWSER_RESTRICTED" = 1 ]; then',
        '  echo "Use the assigned browser task in Planaria." >&2',
        '  exit 1',
        'fi',
        'exec ' + [...args, mode].map(shellQuote).join(' ') + ' "$@"',
        ''
      ].join('\n')
      writeFileSync(join(bin, command), script, { mode: 0o700 })
    }
    env.PLANARIA_BIN = bin
    env.BROWSER = env.GH_BROWSER = launcher
    // Even an unlinked profile gets a responding MCP server so agents see the instruction to stop.
    runtime.browserLauncher = join(bin, launcher)
  }
  Object.assign(runtime.profile, { directory: profile.directory, email: profile.email })
  if (profile.directory) env.PLANARIA_CHROME_PROFILE = profile.directory
  else delete env.PLANARIA_CHROME_PROFILE
}

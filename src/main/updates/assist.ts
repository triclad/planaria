import { lstatSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, sep } from 'node:path'
import type { ToolId, ToolPlan, ToolVersion } from '../domain/updates'
import { agentPages } from '../domain/agent-install'
import { directCommand, findProgram } from '../publish/commands'
import { gcloudCommand } from '../integrations/tool-folders'
import { brewCask, brewFormula, packages, stableVersion } from './versions'
import { locate, managed } from './discover'

const androidDocs = 'https://developer.android.com/tools/sdkmanager'
export const guides: Partial<Record<ToolId, string>> = {
  ...agentPages, gemini: 'https://geminicli.com/docs/get-started/installation/', opencode: 'https://opencode.ai/docs/',
  gcloud: 'https://cloud.google.com/sdk/docs/install', gh: 'https://cli.github.com/',
  glab: 'https://docs.gitlab.com/cli/', firebase: 'https://firebase.google.com/docs/cli',
  wrangler: 'https://developers.cloudflare.com/workers/wrangler/install-and-update/',
  vercel: 'https://vercel.com/docs/cli', supabase: 'https://supabase.com/docs/guides/local-development/cli/getting-started',
  aws: 'https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html',
  az: 'https://learn.microsoft.com/cli/azure/install-azure-cli',
  terraform: 'https://developer.hashicorp.com/terraform/install', git: 'https://git-scm.com/downloads',
  android: androidDocs, buildTools: androidDocs, sdkmanager: androidDocs, platforms: androidDocs, ndk: androidDocs,
  xcode: 'https://developer.apple.com/xcode/', flutter: 'https://docs.flutter.dev/install',
  dart: 'https://dart.dev/get-dart', java: 'https://adoptium.net/temurin/releases/',
  python: 'https://www.python.org/downloads/', node: 'https://nodejs.org/en/download',
  npm: 'https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/', pnpm: 'https://pnpm.io/installation'
}

export interface Operation {
  file: string
  args: string[]
  command: string
  scope: ToolPlan['scope']
  fingerprint: string
}

function identity(file: string) {
  const target = realpathSync(file)
  const stat = lstatSync(target)
  if (!stat.isFile()) throw new Error('Tool is unavailable.')
  return [file, target, stat.dev, stat.ino, stat.size, stat.mtimeMs]
}

/** Build argv from known programs and validated numeric versions only. No shell / remote install scripts. */
export function operation(row: ToolVersion, env: NodeJS.ProcessEnv): Operation | undefined {
  const { id, state, latest } = row
  if (managed[id] || state !== 'available' && state !== 'missing') return
  if (latest && stableVersion(latest) !== latest) return
  const found = locate(id, env)
  if (state === 'missing' && (found.file || found.installed) ||
      state === 'available' && (!found.file && !found.installed || row.source !== found.source)) return
  const make = (name: string, file: string | undefined, args: string[], scope: ToolPlan['scope'] = 'system') => {
    if (!file) return
    const exe = name === 'gcloud' ? gcloudCommand(env) : directCommand(file, env)
    if (!exe || exe.file === 'gcloud') return
    const files = new Set([exe.file, file, ...exe.args.filter(isAbsolute)])
    if (found.file) files.add(found.file)
    const fingerprint = JSON.stringify([[...files].map(identity), exe.args, args])
    const display = (arg: string) => {
      // Keep personal home paths out of the preview. The actual invocation never uses a shell.
      if (process.platform !== 'win32' && env.HOME) {
        const prefix = /^(--(?:prefix|sdk_root)=)(.*)$/.exec(arg)
        if (prefix && (prefix[2] === env.HOME || prefix[2].startsWith(env.HOME + sep))) {
          const suffix = prefix[2].slice(env.HOME.length)
          if (/^[\w./@ -]*$/.test(suffix)) return prefix[1] + '"$HOME' + suffix + '"'
        }
      }
      return /^[\w./:@=-]+$/.test(arg) ? arg : JSON.stringify(arg)
    }
    const command = [name, ...args.map(display)].join(' ')
    return { file: exe.file, args: [...exe.args, ...args], command, scope, fingerprint }
  }

  const brew = findProgram('brew', env)
  if (state === 'available' && found.source === 'native') {
    if (id === 'claude') return make(id, found.file, ['update'], 'user')
    if (id === 'opencode') return make(id, found.file, ['upgrade'], 'user')
    if (id === 'gcloud') return make(id, found.file, ['components', 'update'])
  }
  if (found.sdk && process.platform !== 'win32') {
    const tool = findProgram('sdkmanager', { PATH: join(found.sdk, 'cmdline-tools', 'latest', 'bin') })
    if (tool) {
      const name = id === 'android' ? 'platform-tools' : id === 'sdkmanager' ? 'cmdline-tools;latest' :
        !latest ? undefined : id === 'platforms' ? 'platforms;android-' + latest : id === 'buildTools' ? 'build-tools;' + latest : 'ndk;' + latest
      if (name) return make('sdkmanager', tool, ['--sdk_root=' + found.sdk, '--install', name], 'sdk')
    }
  }
  const cask = brewCask[id]
  const formula = brewFormula[id]
  if (brew && (cask || formula) && (found.source === 'Homebrew' || state === 'missing') &&
      (!cask || process.platform === 'darwin')) {
    // Preserve versioned Homebrew taps and pinned channels. A new default formula may install a second copy.
    if (found.file && found.source === 'Homebrew') {
      const path = realpathSync(found.file)
      const prefix = dirname(dirname(brew))
      if (!path.startsWith(join(prefix, cask ? 'Caskroom' : 'Cellar', (cask ?? formula)!) + sep)) return
    }
    return make('brew', brew, [state === 'missing' ? 'install' : 'upgrade', ...(cask ? ['--cask', cask] : [formula!])])
  }
  const pkg = packages[id]
  if (pkg && id !== 'supabase' && (found.source === 'npm' || state === 'missing') && id !== 'npm') {
    // An nvm installation may have a different global prefix from the GUI's first npm.
    // Never put an upgrade into a different Node installation or into project node_modules.
    const bin = found.file ? dirname(found.file) : undefined
    const npm = findProgram('npm', bin ? { PATH: bin } : env)
    const prefix: string[] = []
    if (bin && found.file) {
      const root = process.platform === 'win32' ? bin : dirname(bin)
      const modules = join(root, process.platform === 'win32' ? '' : 'lib', 'node_modules', pkg)
      if (!realpathSync(found.file).startsWith(modules + sep)) return
      prefix.push('--prefix=' + root)
    }
    return make('npm', npm, ['install', '--global', ...prefix, '--registry=https://registry.npmjs.org/', pkg + '@' + (latest ?? 'latest')])
  }
}

/** A system tool may be shared across profiles. Never give its installer a product directory or service tokens. */
export function installerEnvironment(system: NodeJS.ProcessEnv) {
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['HOME', 'USERPROFILE', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'SHELL', 'TMPDIR', 'TEMP', 'TMP',
    'SystemRoot', 'SYSTEMROOT', 'SystemDrive', 'ProgramFiles', 'ProgramData', 'ProgramFiles(x86)', 'APPDATA', 'LOCALAPPDATA',
    'PATH', 'Path', 'PATHEXT', 'COMSPEC', 'JAVA_HOME', 'ANDROID_SDK_ROOT', 'ANDROID_HOME', 'HOMEBREW_PREFIX', 'NVM_BIN']) {
    if (system[key]) env[key] = system[key]
  }
  env.HOME ??= homedir()
  return env
}

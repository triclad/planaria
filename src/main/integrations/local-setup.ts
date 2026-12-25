import { lstatSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { serviceIds, type ServiceId } from '../domain/infrastructure'
import { findProgram, runCommand, type RunCommand } from '../publish/commands'
import { wranglerReady } from '../publish/tool'
import type { ProfileRuntime } from '../terminals/profile-env'
import { gcloudCommand, hasTool, localToolEnvironment, profileProgram, resolveTool } from './tool-folders'

export interface LocalSetup {
  git: boolean
  gcloudFromShell?: true
  services: Record<ServiceId, {
    installed: boolean
    /** Config files are hints, never evidence of a working login. No filenames leave main. */
    profileConfig: boolean
    systemConfig: boolean
  }>
}

const file = (...paths: (string | undefined)[]) => paths.some(path => {
  if (!path || !isAbsolute(path)) return false
  try {
    const info = lstatSync(path)
    return info.isFile() && info.size > 0
  } catch { return false }
})

function locations(env: NodeJS.ProcessEnv) {
  const home = env.HOME || env.USERPROFILE
  const config = env.XDG_CONFIG_HOME || env.APPDATA || (home && join(home, '.config'))
  const cloud = env.CLOUDSDK_CONFIG || (config && join(config, 'gcloud'))
  const gh = env.GH_CONFIG_DIR || (config && join(config, 'gh'))
  return { home, config, cloud, gh }
}

function configured(env: NodeJS.ProcessEnv): Record<ServiceId, boolean> {
  const { home, config, cloud, gh } = locations(env)
  const google = file(cloud && join(cloud, 'credentials.db'), cloud && join(cloud, 'configurations', 'config_default'))
  return {
    gcp: google,
    github: file(gh && join(gh, 'hosts.yml')),
    cloudflare: file(home && join(home, '.wrangler', 'config', 'default.toml'),
      home && join(home, 'Library', 'Preferences', '.wrangler', 'config', 'default.toml'),
      config && join(config, '.wrangler', 'config', 'default.toml')),
    firebase: google || file(config && join(config, 'configstore', 'firebase-tools.json')),
    ga4: file(cloud && join(cloud, 'application_default_credentials.json'))
  }
}

export type LocalIdentity = 'gcp' | 'github'

/** Called only after confirmation. Request just the active public name from the installed CLI.
 * Keep the original isolated environment and use only the selected tool's system config directory.
 * Never persist the output or treat this as a verified profile connection. */
export async function localIdentity(id: LocalIdentity, runtime: Pick<ProfileRuntime, 'root' | 'env'>,
  system: NodeJS.ProcessEnv = process.env, run: RunCommand = runCommand): Promise<string | undefined> {
  if (id !== 'github' && id !== 'gcp') return
  const hint = localSetup(runtime, system).services[id]
  if (!hint.installed || !hint.systemConfig) return
  const { cloud, gh } = locations(system)
  const config = id === 'github' ? gh : cloud
  if (!config || !isAbsolute(config)) return
  const { env } = runtime
  const command = id === 'github' ? { file: profileProgram('gh', env), args: [] } : gcloudCommand(env)
  if (!command.file || !isAbsolute(command.file)) return
  const args = id === 'github'
    ? ['auth','status','--active','--hostname','github.com','--json','hosts','--jq','.hosts["github.com"][] | select(.active) | .login']
    : [...command.args, 'auth','list','--filter=status:ACTIVE','--format=value(account)','--quiet']
  const isolated = { ...env, ...(id === 'github' ?
    { GH_CONFIG_DIR: config, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_HOST: 'github.com', GH_TELEMETRY: 'false' } :
    { CLOUDSDK_CONFIG: config, CLOUDSDK_CORE_DISABLE_PROMPTS: '1', CLOUDSDK_CORE_DISABLE_USAGE_REPORTING: 'true',
      CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true', CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK: 'true' }) } as NodeJS.ProcessEnv
  for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_DEBUG',
    'GOOGLE_APPLICATION_CREDENTIALS', 'CLOUDSDK_AUTH_ACCESS_TOKEN', 'CLOUDSDK_AUTH_ACCESS_TOKEN_FILE',
    'CLOUDSDK_CORE_ACCOUNT', 'CLOUDSDK_CORE_PROJECT']) delete isolated[key]
  const result = await run(command.file, args, { cwd: env.HOME!, env: isolated, timeout: 15_000 }).catch(() => undefined)
  if (!result || result.code !== 0) return
  const name = result.output.trim().toLowerCase()
  if (id === 'github') return /^[a-z0-9][a-z0-9-]{0,38}$/.test(name) ? name : undefined
  if (name.length <= 254 && /^[a-z0-9_+.'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(name) && !name.endsWith('.gserviceaccount.com')) return name
}

/** Safe to run on every visit. No provider, CLI execution, shell execution, login, keychain, credential contents or product access. */
export function localSetup(runtime?: Pick<ProfileRuntime, 'root' | 'env'>, system: NodeJS.ProcessEnv = process.env): LocalSetup {
  const env = runtime?.env ?? localToolEnvironment(system)
  const sdk = resolveTool('gcloud', env)
  const google = !!sdk
  const installed: Record<ServiceId, boolean> = {
    gcp: google, github: hasTool('gh', env), firebase: google, ga4: google,
    cloudflare: !!runtime && wranglerReady(join(runtime.root, 'publish', 'tools', 'wrangler'))
  }
  const local = configured(system.PLANARIA_PROFILE_ID ? {} : system)
  const profile = runtime && configured(runtime.env)
  return {
    git: !!findProgram('git', env),
    ...(sdk?.source === 'shell' ? { gcloudFromShell: true } : {}),
    services: Object.fromEntries(serviceIds.map(id => [id, { installed: installed[id],
      profileConfig: !!profile?.[id], systemConfig: local[id] }])) as LocalSetup['services']
  }
}

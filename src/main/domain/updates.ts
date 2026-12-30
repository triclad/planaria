/** The UI can ask for a known tool by ID. Executable paths and remote data stay in main. */
export const toolNames = {
  claude: 'Claude Code', codex: 'Codex CLI', gemini: 'Gemini CLI', opencode: 'OpenCode',
  gcloud: 'Google Cloud CLI (SDK)', gh: 'GitHub CLI', glab: 'GitLab CLI', firebase: 'Firebase CLI', wrangler: 'Cloudflare Wrangler',
  aws: 'AWS CLI', az: 'Azure CLI', vercel: 'Vercel CLI', supabase: 'Supabase CLI', terraform: 'Terraform',
  android: 'Android SDK Platform-Tools', sdkmanager: 'Android SDK Command-line Tools',
  buildTools: 'Android SDK Build-Tools', platforms: 'Android SDK Platform', ndk: 'Android NDK',
  xcode: 'Xcode · iOS / macOS SDK', flutter: 'Flutter SDK', dart: 'Dart SDK',
  java: 'Java JDK', node: 'Node.js', npm: 'npm', pnpm: 'pnpm', git: 'Git', python: 'Python',
  managedWrangler: 'Wrangler · Planaria', managedTerraform: 'Terraform · Planaria', gradle: 'Gradle · Planaria'
} as const
export type ToolId = keyof typeof toolNames
export const isTool = (id: unknown): id is ToolId => typeof id === 'string' && Object.hasOwn(toolNames, id)
export const toolGroups = {
  'AI coding tools': ['claude', 'codex', 'gemini', 'opencode'],
  'Cloud services': ['gcloud', 'gh', 'glab', 'firebase', 'wrangler', 'aws', 'az', 'vercel', 'supabase', 'terraform'],
  'SDKs': ['android', 'sdkmanager', 'buildTools', 'platforms', 'ndk', 'xcode', 'flutter', 'dart', 'java'],
  'Developer tools': ['git', 'node', 'npm', 'pnpm', 'python'],
  'Managed by Planaria': ['managedWrangler', 'managedTerraform', 'gradle']
} as const satisfies Record<string, readonly ToolId[]>
export type ToolState = 'unknown' | 'incompatible' | 'missing' | 'available' | 'current' | 'offline' | 'managed'
export interface ToolVersion {
  id: ToolId
  state: ToolState
  installed?: string
  versionHint?: 'manual' | 'unreadable' | 'direct'
  latest?: string
  source?: 'npm' | 'Homebrew' | 'SDK Manager' | 'native' | 'system' | 'Flutter' | 'Corepack'
  action?: 'install' | 'upgrade'
}
export interface ToolPlan {
  id: ToolId
  command: string
  scope: 'system' | 'user' | 'sdk'
  token: string
}
export type AppStage = 'idle' | 'checking' | 'current' | 'paused' | 'unsupported' | 'available' |
  'downloading' | 'ready' | 'installing' | 'failed' | 'manual'
export interface AppUpdate {
  stage: AppStage
  version: string
  latest?: string
  percent?: number
  size?: number
  /** When Planaria restarts by itself. The owner sees it coming and can put it off. */
  restartAt?: number
  /** Ready, but running work goes first. */
  waiting?: true
  error?: 'check' | 'download' | 'install' | 'busy' | 'signature' | 'changed'
}
export interface UpdateSnapshot {
  app: AppUpdate
  automatic: boolean
  checked?: number
  scanning: boolean
  toolError?: boolean
  tools: ToolVersion[]
  running?: ToolId
  last?: { id: ToolId; ok: boolean }
}

const releaseNumber = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})(?:-(?:preview|alpha|beta|rc)\.(0|[1-9]\d{0,6}))?$/
export function isReleaseVersion(value: unknown): value is string {
  return typeof value === 'string' && releaseNumber.test(value)
}

/** Compare numeric SDK releases and Planaria's ordered pre-release tracks. */
export function newer(version: string, installed: string) {
  const parts = (value: string) => {
    const [release, tag] = value.split('-')
    const [track, revision] = tag?.split('.') ?? []
    return [...release.split('.').map(Number), ...Array(Math.max(0, 4 - release.split('.').length)).fill(0),
      tag ? ['alpha', 'preview', 'beta', 'rc'].indexOf(track) : 4, Number(revision ?? 0)]
  }
  const left = parts(version), right = parts(installed)
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] > right[i]
  return false
}

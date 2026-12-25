import { newer, type ToolId, type ToolVersion } from '../domain/updates'
import { publicText } from './feed'

export const packages: Partial<Record<ToolId, string>> = {
  claude: '@anthropic-ai/claude-code', codex: '@openai/codex', gemini: '@google/gemini-cli', opencode: 'opencode-ai',
  firebase: 'firebase-tools', wrangler: 'wrangler', npm: 'npm', pnpm: 'pnpm', vercel: 'vercel', supabase: 'supabase'
}
export const brewFormula: Partial<Record<ToolId, string>> = {
  gh: 'gh', glab: 'glab', git: 'git', node: 'node', pnpm: 'pnpm', python: 'python', gemini: 'gemini-cli',
  opencode: 'opencode', aws: 'awscli', firebase: 'firebase-cli'
}
export const brewCask: Partial<Record<ToolId, string>> = {
  claude: 'claude-code', codex: 'codex', gcloud: 'gcloud-cli', az: 'azure-cli', flutter: 'flutter'
}
const androidPrefix: Partial<Record<ToolId, string>> = {
  android: 'platform-tools', sdkmanager: 'cmdline-tools;latest', platforms: 'platforms;android-', buildTools: 'build-tools;', ndk: 'ndk;'
}
export const stableVersion = (value: unknown) => {
  if (typeof value !== 'string') return
  return /^v?(\d{1,8}(?:\.\d{1,8}){0,3})$/.exec(value.trim())?.[1]
}

export function maximum(versions: (string | undefined)[]) {
  let best: string | undefined
  for (const item of versions) if (item && (!best || newer(item, best))) best = item
  return best
}

export function androidRelease(xml: string, id: ToolId) {
  const name = androidPrefix[id]
  if (!name) return
  const versions: string[] = []
  for (const match of xml.matchAll(/<remotePackage\b([^>]+)>([\s\S]*?)<\/remotePackage>/g)) {
    const path = /\bpath="([^"]+)"/.exec(match[1])?.[1]
    if (!path?.startsWith(name) || /obsolete="true"/.test(match[1]) ||
      /<channelRef ref="channel-[1-9]/.test(match[2]) || /<preview>/.test(match[2])) continue
    const suffix = path.slice(name.length)
    if (name.endsWith(';') || name.endsWith('-')) {
      const version = stableVersion(suffix)
      if (version) versions.push(version)
    } else if (!suffix) {
      const revision = /<revision>([\s\S]*?)<\/revision>/.exec(match[2])?.[1]
      if (!revision) continue
      const fields = ['major', 'minor', 'micro'].map(key => new RegExp('<' + key + '>(\\d+)</' + key + '>').exec(revision)?.[1])
      const version = stableVersion(fields.filter(Boolean).join('.'))
      if (version) versions.push(version)
    }
  }
  return maximum(versions)
}

/** One read per public catalog per scan. Never query a local project's dependency names. */
export function registry(get: typeof fetch, signal: AbortSignal, platform = process.platform, arch = process.arch) {
  const pending = new Map<string, Promise<string>>()
  const read = (url: string, limit = 1_000_000) => {
    if (!pending.has(url)) pending.set(url, publicText(get, url, AbortSignal.any([signal, AbortSignal.timeout(9000)]), limit))
    return pending.get(url)!
  }
  const json = async (url: string, limit?: number) => JSON.parse(await read(url, limit))
  const github = async (name: string) => stableVersion((await json('https://api.github.com/repos/' + name + '/releases/latest')).tag_name)
  return async (tool: Pick<ToolVersion, 'id' | 'installed' | 'source'>): Promise<string | undefined> => {
    const { id, installed, source } = tool
    const cask = brewCask[id]
    if (source === 'Homebrew' && cask) return stableVersion((await json('https://formulae.brew.sh/api/cask/' + cask + '.json')).version)
    if (id === 'python') {
      const entries: { name: string; pre_release: boolean }[] = await json('https://www.python.org/api/v2/downloads/release/?is_published=true&pre_release=false', 4_000_000)
      return maximum(entries.filter(item => !item.pre_release).map(item => stableVersion(item.name.replace(/^Python /, ''))))
    }
    if ((source === 'Homebrew' && brewFormula[id]) || id === 'git' || id === 'glab')
      return stableVersion((await json('https://formulae.brew.sh/api/formula/' + brewFormula[id] + '.json')).versions?.stable)
    const pkg = packages[id]
    if (pkg) return stableVersion((await json('https://registry.npmjs.org/' + pkg.replace('/', '%2F') + '/latest')).version)
    if (androidPrefix[id]) return androidRelease(await read('https://dl.google.com/android/repository/repository2-3.xml', 10_000_000), id)
    switch (id) {
      case 'gh': return github('cli/cli')
      case 'aws': return stableVersion((await json('https://formulae.brew.sh/api/formula/awscli.json')).versions?.stable)
      case 'az': return stableVersion((await json('https://pypi.org/pypi/azure-cli/json', 4_000_000)).info?.version)
      case 'terraform': return github('hashicorp/terraform')
      case 'gcloud': return stableVersion((await json('https://dl.google.com/dl/cloudsdk/channels/rapid/components-2.json', 4_000_000)).version)
      case 'node': {
        const releases: { version: string; lts: unknown }[] = await json('https://nodejs.org/dist/index.json', 3_000_000)
        return maximum(releases.filter(r => r.lts).map(r => stableVersion(r.version)))
      }
      case 'xcode': return stableVersion((await json('https://itunes.apple.com/lookup?id=497799835&country=us')).results?.[0]?.version)
      case 'flutter': {
        const os = platform === 'darwin' ? 'macos' : platform === 'win32' ? 'windows' : 'linux'
        const data = await json('https://storage.googleapis.com/flutter_infra_release/releases/releases_' + os + '.json', 3_000_000)
        return stableVersion(data.releases.find((row: { hash: string }) => row.hash === data.current_release?.stable)?.version)
      }
      case 'dart': return stableVersion((await json('https://storage.googleapis.com/dart-archive/channels/stable/release/latest/VERSION')).version)
      case 'java': {
        const major = installed?.split('.')[0]
        if (!major || !/^\d{1,2}$/.test(major)) return
        const os = platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : 'linux'
        const cpu = arch === 'arm64' ? 'aarch64' : 'x64'
        const data = await json('https://api.adoptium.net/v3/assets/latest/' + major + '/hotspot?architecture=' + cpu + '&image_type=jdk&os=' + os)
        return stableVersion(data[0]?.version?.semver?.split('+')[0])
      }
    }
  }
}

import type { GrowthService, NetworkId } from '../../main/domain/growth'
import type { ResourceId } from '../../main/domain/resources'
import type { ToolId } from '../../main/domain/updates'
import { Icon, type IconName } from './Icon'
import './service-icon.css'

// Original symbols on a common 24-unit grid. Aliases deliberately share a mark
// between a service and its CLI. A color never represents account verification.
const icons = {
  gcp: ['cloud', 'blue'], firebase: ['firebase', 'amber'], ga4: ['analytics', 'amber'],
  github: ['github', 'neutral'], gitlab: ['gitlab', 'orange'], aws: ['aws', 'amber'],
  cloudflare: ['flare', 'orange'], vercel: ['vercel', 'neutral'], apple: ['apple', 'blue'],
  posthog: ['posthog', 'orange'], appsflyer: ['appsflyer', 'green'], metaAds: ['metaAds', 'blue'],
  floniks: ['floniks', 'purple'], meta: ['metaAds', 'blue'], tiktok: ['tiktokAds', 'neutral'],
  x: ['x', 'neutral'], bluesky: ['bluesky', 'blue'], linkedin: ['linkedin', 'blue'], youtube: ['youtube', 'red'], threads: ['threads', 'neutral'], instagram: ['instagram', 'orange'],
  metaDeveloper: ['metaDeveloper', 'blue'], play: ['play', 'green'],
  claude: ['claude', 'orange'], codex: ['codex', 'teal'], gemini: ['gemini', 'purple'], opencode: ['opencode', 'neutral'],
  gcloud: ['cloud', 'blue'], gh: ['github', 'neutral'], glab: ['gitlab', 'orange'], wrangler: ['flare', 'orange'],
  az: ['azure', 'blue'], supabase: ['supabase', 'green'], terraform: ['terraform', 'purple'],
  android: ['android', 'green'], sdkmanager: ['setup', 'green'], buildTools: ['resources', 'green'],
  platforms: ['layers', 'green'], ndk: ['code', 'green'], xcode: ['xcode', 'blue'],
  flutter: ['flutter', 'blue'], dart: ['dart', 'teal'], java: ['java', 'orange'],
  git: ['git', 'orange'], node: ['node', 'green'], python: ['python', 'blue'], npm: ['npm', 'red'], pnpm: ['pnpm', 'amber'],
  managedWrangler: ['flare', 'orange'], managedTerraform: ['terraform', 'purple'], gradle: ['resources', 'teal']
} satisfies Record<ResourceId | ToolId | GrowthService | NetworkId, [IconName, string]>

export function ServiceIcon({ id, size = 24 }: { id: ResourceId | ToolId | GrowthService | NetworkId; size?: number }) {
  const [glyph, tone] = icons[id]
  return <span aria-hidden="true" className="service-icon" data-service-icon={id} data-tone={tone}
    style={{ width: size, height: size }}>
    <Icon name={glyph} size={Math.round(size * .74)}/>
  </span>
}

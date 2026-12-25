import type { NativeIdentity } from './accounts'
import type { Ga4Binding } from './ga4'
import type { ManifestView } from './release'

const project = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/
const numeric = /^[1-9]\d{0,19}$/
const appId = /^[\w-]+(?:\.[\w-]+)+$/

// The catalogue describes resources and supported ways to use them. Auth is a separate concern.
export const providers = {
  gcp: {
    group: 'Cloud & infrastructure', name: 'Google Cloud', label: 'Project ID', example: 'paper-harbor', pattern: project,
    auth: 'IAM · service account impersonation', native: 'Launchkit · Terraform', console: 'https://console.cloud.google.com/'
  },
  firebase: {
    group: 'Cloud & infrastructure', name: 'Firebase', label: 'Project ID', example: 'paper-harbor', pattern: project,
    auth: 'Google Cloud IAM', native: 'Launchkit · Terraform', console: 'https://console.firebase.google.com/'
  },
  aws: {
    group: 'Cloud & infrastructure', name: 'AWS', label: 'Account ID', example: '12 digits', pattern: /^\d{12}$/,
    auth: 'IAM Identity Center · role', console: 'https://console.aws.amazon.com/'
  },
  github: {
    group: 'Source & CI', name: 'GitHub', label: 'Repository', example: 'team/repository', pattern: /^[\da-z][\w-]{0,38}\/[\w][\w.-]{0,99}$/i,
    auth: 'GitHub CLI login · GitHub App', native: 'GitHub CLI · Actions', console: 'https://github.com/'
  },
  gitlab: {
    group: 'Source & CI', name: 'GitLab', label: 'Project path on GitLab.com', example: 'group/project', pattern: /^(?:[\w][\w.-]*\/)+[\w][\w.-]*$/,
    auth: 'GitLab OAuth · project access', console: 'https://gitlab.com/'
  },
  cloudflare: {
    group: 'Hosting & edge', name: 'Cloudflare', label: 'Account ID', example: '32 hexadecimal characters', pattern: /^[a-f0-9]{32}$/i,
    auth: 'OAuth · scoped API token', native: 'Cloudflare Wrangler', console: 'https://dash.cloudflare.com/'
  },
  vercel: {
    group: 'Hosting & edge', name: 'Vercel', label: 'Team / project slugs', example: 'team/project', pattern: /^[\w-]+\/[\w.-]+$/,
    auth: 'OAuth · team membership', console: 'https://vercel.com/'
  },
  ga4: {
    group: 'Analytics & attribution', name: 'Google Analytics 4', label: 'Property ID', example: 'Numeric property ID', pattern: numeric,
    auth: 'Google OAuth · optional service account', native: 'GA4 Data API', console: 'https://analytics.google.com/'
  },
  posthog: {
    group: 'Analytics & attribution', name: 'PostHog', label: 'Project ID', example: 'Numeric project ID', pattern: numeric,
    auth: 'OAuth · personal API key', console: 'https://app.posthog.com/'
  },
  appsflyer: {
    group: 'Analytics & attribution', name: 'AppsFlyer', label: 'App ID', example: 'id123456789 or org.example.app', pattern: /^(?:id[1-9]\d{0,19}|[\w-]+(?:\.[\w-]+)+)$/,
    auth: 'Report access · use the reporting MCP for data, not the SDK server', console: 'https://hq1.appsflyer.com/'
  },
  metaAds: {
    group: 'Advertising & platforms', name: 'Meta Ads', label: 'Ad account ID', example: 'Numeric ID without act_', pattern: numeric,
    auth: 'Business permissions · ads_read for reporting', console: 'https://adsmanager.facebook.com/'
  },
  metaDeveloper: {
    group: 'Advertising & platforms', name: 'Meta Developer', label: 'App ID', example: 'Numeric app ID', pattern: numeric,
    auth: 'App roles · permissions and review', console: 'https://developers.facebook.com/apps/'
  },
  apple: {
    group: 'App stores', name: 'App Store Connect', label: 'Bundle ID', example: 'org.example.app', pattern: appId,
    auth: 'Developer team · App Store Connect roles', console: 'https://appstoreconnect.apple.com/'
  },
  play: {
    group: 'App stores', name: 'Google Play', label: 'Package name', example: 'org.example.app', pattern: appId,
    auth: 'Play Console permissions · Google OAuth', console: 'https://play.google.com/console/'
  }
} as const

export type ResourceId = keyof typeof providers
export const resourceIds = Object.keys(providers) as ResourceId[]
export type ResourceTargets = Partial<Record<ResourceId, string>>
export type ResourceIdentities = Partial<Record<ResourceId, NativeIdentity>>
export type Binding = {
  id: ResourceId
  target: string
  via: 'browser' | 'mcp' | 'native'
  server?: string
  identity?: NativeIdentity
  google?: Omit<Ga4Binding, 'propertyId'>
}
export interface ResourcesView {
  lastGa4Read?: number
  bindings: Binding[]
  servers: { name: string; host: string }[]
  stale: ResourceId[]
}

export function manifestTarget(id: ResourceId, m?: ManifestView) {
  if (id === 'github' || id === 'gitlab') return m?.repo
  if (id === 'gcp' || id === 'firebase') return m?.project
  if (id === 'ga4') return m?.property?.replace(/^properties\//, '')
  if (id === 'apple') return m?.ios
  if (id === 'play') return m?.android
}

export function conflict(id: ResourceId, target: string | undefined, m?: ManifestView) {
  const value = manifestTarget(id, m)
  if (value && target && value !== target)
    return providers[id].name + ' · ' + value + ' in launch.yaml differs from ' + target + ' in Resources.'
}

// Launchkit can infer, adopt or create a property when none is set. A saved
// property must be selected explicitly before running its Google integration.
export function googleConflict(targets: ResourceTargets, m?: ManifestView, identities?: ResourceIdentities) {
  return conflict('gcp', targets.gcp, m) ?? conflict('firebase', targets.firebase, m) ??
    ([identities?.gcp, identities?.firebase].some(identity => identity?.serviceAccount && identity.serviceAccount !== m?.agent)
      ? 'Set google.agent to the service account bound in Resources.' : undefined) ??
    (targets.ga4 && !m?.property ? 'Set google.ga4.property in launch.yaml to the property bound in Resources before using Launchkit with Google.' :
      conflict('ga4', targets.ga4, m))
}

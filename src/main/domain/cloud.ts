import type { ReleaseAction } from './release'

/** These are selections, never executable steps. Only the main process builds a plan. */
export interface CloudChoices {
  source: 'none' | 'github' | 'github-create' | 'gitlab'
  google: 'none' | 'existing' | 'provision'
  hosting: 'none' | 'cloudflare' | 'vercel'
  analytics: boolean
  mobile: 'none' | 'ios' | 'android' | 'both'
  ci: boolean
  push: boolean
  deploy: boolean
}

export interface CloudStep {
  id: string
  title: string
  detail: string
  action: ReleaseAction | 'tab'
  url?: string
  blocker?: string
}

export const defaultChoices: CloudChoices = {
  source: 'none', google: 'none', hosting: 'none', analytics: false, mobile: 'none',
  ci: false, push: false, deploy: false
}

export const presets: { id: string; title: string; description: string; choices: CloudChoices }[] = [
  {
    id: 'local', title: 'Local only', description: 'Check this checkout offline.',
    choices: { ...defaultChoices }
  },
  {
    id: 'cloudflare', title: 'Cloudflare Pages', description: 'Existing GitHub repo, Pages and GA4.',
    choices: { ...defaultChoices, source: 'github', hosting: 'cloudflare', analytics: true }
  },
  {
    id: 'vercel', title: 'Vercel', description: 'Existing GitHub repo, Vercel and GA4.',
    choices: { ...defaultChoices, source: 'github', hosting: 'vercel', analytics: true }
  },
  {
    id: 'mobile', title: 'Mobile', description: 'GitHub, existing Firebase, analytics, iOS and Android.',
    choices: { ...defaultChoices, source: 'github', google: 'existing', analytics: true, mobile: 'both', ci: true }
  }
]

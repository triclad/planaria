import type { AgentKind, Product, SessionInfo, Workspace } from './model'

export const templates = [
  {
    id: 'landing', title: 'Landing page', description: 'A campaign site with a call to action.',
    example: 'Create a bilingual landing page for a weekend drawing class. Show the schedule, three student projects and a registration call to action.',
    event: 'cta_click'
  },
  {
    id: 'webapp', title: 'Web app', description: 'An interactive workspace with local data.',
    example: 'Build a small project tracker for a design studio with due dates, status filters and a weekly overview. Keep the data on this device.',
    event: 'item_created'
  },
  {
    id: 'api', title: 'JSON API', description: 'A Node.js service with health checks.',
    example: 'Build a reading list API with endpoints to add books, mark them as read and filter by genre. Include validation and tests.',
    event: 'request_completed'
  },
  {
    id: 'mobile', title: 'Mobile PWA', description: 'An installable, mobile-first web app.',
    example: 'Build a phone-friendly daily journal with mood tags, a seven-day summary and offline entries. Keep entries private to this device.',
    event: 'entry_saved'
  }
] as const
export type TemplateId = typeof templates[number]['id']
export interface BootstrapInput {
  name: string
  slug: string
  prompt: string
  template: TemplateId
  agent?: AgentKind
  repo?: string
  domain?: string
  project?: string
  /** Numeric GA4 property ID, usually filled in from the infrastructure profile. */
  property?: string
  /** false: do not take over the accounts and defaults of the infrastructure profile. */
  infrastructure?: boolean
}
export interface BootstrapResult {
  product: Product
  workspace: Workspace
  session?: SessionInfo
  warning?: string
}

// Keep the display name in its original language. The filesystem and Launchkit use a short ASCII identifier.
export function suggestSlug(name: string): string {
  const text = name.trim().normalize('NFKD').toLowerCase()
  const ascii = text.replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (!ascii) {
    const suffix = Array.from(text).slice(0, 5).map(c => c.codePointAt(0)!.toString(36)).join('')
    return suffix ? 'product-' + suffix.slice(0, 22) : 'new-product'
  }
  const slug = /^[a-z]/.test(ascii) ? ascii : 'app-' + ascii
  return slug.length < 3 ? slug + '-app' : slug.slice(0, 30).replace(/-+$/, '')
}

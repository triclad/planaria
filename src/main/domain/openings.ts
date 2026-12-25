// Opening an account at any service of the catalogue. The person signs up on the provider's own page. Planaria knows
// which page that is, what to have ready, where the confirmation email will be and what comes afterwards.
// It never fills in a form, accepts terms or pays, and a finished signup is not proof of an account.
import { isRegistrar, mailSearch } from './enrollment'
import { googleService, isService, pages } from './infrastructure'
import type { ConnectionView } from './accounts'
import { resourceIds, type ResourceId } from './resources'

export interface Opening {
  /** Official signup pages. More than one only when the choice cannot be changed later, such as a data region. */
  pages: readonly { url: string; label?: string }[]
  cost: string
  paid?: true
  prepare: readonly string[]
  /** Domains that write to a new customer. */
  senders?: readonly string[]
  /** The provider may look at the application for days before the account can be used. */
  review?: true
}

export const openings: Record<ResourceId, Opening> = {
  github: {
    pages: [{ url: pages.githubNew }], cost: 'Free to start', senders: ['github.com'],
    prepare: ['Sign up yourself. GitHub does not accept accounts registered by automated means, and allows one free account per person.']
  },
  gcp: {
    pages: [{ url: pages.googleSignup }], cost: 'Free to start',
    prepare: ['One Google account covers Google Cloud, Firebase, Analytics and Google Play. Create another only if you want to keep them apart.']
  },
  cloudflare: {
    pages: [{ url: pages.cloudflareNew }], cost: 'Free to start', senders: ['cloudflare.com'],
    prepare: ['Sign up yourself. Cloudflare does not accept accounts created by scripts or on behalf of someone else.']
  },
  firebase: {
    pages: [{ url: pages.firebaseHome }], cost: 'Free to start',
    prepare: ['Uses your Google account. Accept the Firebase terms and create the first project on Google’s page.']
  },
  ga4: {
    pages: [{ url: pages.ga4New }], cost: 'Free to start',
    prepare: ['Uses your Google account. Choose an account name, a property name, the time zone and the currency, then accept the terms.']
  },
  aws: {
    pages: [{ url: 'https://portal.aws.amazon.com/billing/signup' }], cost: 'Needs a payment method. Usage can be billed.', paid: true,
    senders: ['amazon.com', 'signin.aws', 'awsapps.com'],
    prepare: ['A phone that can receive calls and text messages, and a payment method.', 'The email you sign up with becomes the root user. Use one you will keep.']
  },
  gitlab: {
    pages: [{ url: 'https://gitlab.com/users/sign_up' }], cost: 'Free to start', senders: ['gitlab.com'],
    prepare: ['GitLab confirms the email. Depending on its risk check it may also ask for a mobile number or a card, which it says it does not charge.']
  },
  vercel: {
    pages: [{ url: 'https://vercel.com/signup' }], cost: 'Free for personal use. Commercial use needs a paid plan.', senders: ['vercel.com'],
    prepare: ['Sign up with an email or a Git account. One Hobby team can hold only one login per Git service.']
  },
  posthog: {
    pages: [{ url: 'https://us.posthog.com/signup', label: 'United States' }, { url: 'https://eu.posthog.com/signup', label: 'European Union' }],
    cost: 'Free to start', senders: ['posthog.com'],
    prepare: ['Choose where the data is stored before you sign up. The two regions are separate, and an account stays in its region.']
  },
  appsflyer: {
    pages: [{ url: 'https://www.appsflyer.com/start/' }], cost: 'Free to start. Paid use depends on the plan.', senders: ['appsflyer.com'],
    prepare: ['Company details and your role. AppsFlyer then sends a link to confirm the email.']
  },
  metaAds: {
    pages: [{ url: 'https://business.facebook.com/' }], cost: 'The account is free. Ads are billed.', senders: ['facebookmail.com', 'meta.com'],
    prepare: ['Your own Facebook account. Create a business portfolio, then add an ad account under Settings, Accounts.',
      'The time zone and the currency of the ad account.']
  },
  metaDeveloper: {
    pages: [{ url: 'https://developers.facebook.com/async/registration' }], cost: 'Free to start', senders: ['facebookmail.com', 'meta.com'],
    prepare: ['Your own Facebook account, and a phone and an email that Meta can confirm. You accept the platform terms there.']
  },
  apple: {
    pages: [{ url: 'https://developer.apple.com/programs/enroll/' }], cost: 'US$99 a year', paid: true, review: true, senders: ['apple.com'],
    prepare: ['An Apple Account with two-factor authentication, and your legal name.', 'A company also needs a D-U-N-S Number and must be a legal entity.']
  },
  play: {
    pages: [{ url: 'https://play.google.com/console/signup' }], cost: 'US$25 once', paid: true, review: true, senders: ['google.com'],
    prepare: ['Uses your Google account. You must be 18 or older and complete the identity check.',
      'Choose a personal or an organization account first. The fee is not refunded when the details prove wrong, and prepaid cards are not accepted.']
  }
}

/**
 * assisted: the guided plan registers, signs in and checks it with the provider's own tool.
 * google:   it belongs to the Google account and is checked with Google's tool afterwards.
 * manual:   nothing here can check it. The owner says which account it is, and it stays unverified.
 */
export type OpeningKind = 'assisted' | 'google' | 'manual'
export function openingKind(id: ResourceId): OpeningKind {
  return isRegistrar(id) ? 'assisted' : isService(id) && googleService(id) ? 'google' : 'manual'
}
export function isResource(value: unknown): value is ResourceId { return resourceIds.some(id => id === value) }

export function openingMail(id: ResourceId) {
  const { senders, review } = openings[id]
  return senders && mailSearch(senders, review ? 14 : 1)
}

/** What the owner has told us. Never an account name, a page address or an answer from a page. */
export interface OpeningMark { step: 'opened' | 'review'; at: number }
export type OpeningMarks = Partial<Record<ResourceId, OpeningMark>>
export type OpeningState = 'none' | 'opened' | 'review' | 'linked' | 'verified'
export interface OpeningRow { id: ResourceId; state: OpeningState; at?: number; account?: string }
export interface OpeningsView {
  rows: OpeningRow[]
  /** The profile has a Chrome of its own to open pages and mail in. */
  linked: boolean
  email?: string
}

export function parseMarks(input: unknown): OpeningMarks {
  const marks: OpeningMarks = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return marks
  for (const id of resourceIds) {
    const row = (input as OpeningMarks)[id]
    if (row && (row.step === 'opened' || row.step === 'review' && openings[id].review) && Number.isSafeInteger(row.at) && row.at > 0)
      marks[id] = { step: row.step, at: row.at }
  }
  return marks
}

export function openingRows(marks: OpeningMarks, connections: readonly ConnectionView[]): OpeningRow[] {
  return resourceIds.map(id => {
    const connection = connections.find(row => row.id === id)
    if (connection) return { id, state: connection.status === 'verified' ? 'verified' : 'linked', account: connection.account }
    const mark = marks[id]
    return mark ? { id, state: mark.step, at: mark.at } : { id, state: 'none' }
  })
}

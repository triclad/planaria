// Creatives, social posts and ad tests of one product. Everything that costs money or that others can see is a request
// here first: it is checked, listed to the owner in full and only then sent.
export const growthPages = ['creatives', 'social', 'ads'] as const
export type GrowthPage = typeof growthPages[number]
/** Services with an official MCP server: Floniks makes pictures and videos, Meta and TikTok run ads. */
export type GrowthService = 'floniks' | AdPlatform
export type SignedIn = 'signed-in' | 'expired' | 'signed-out'

export interface Creative {
  id: string
  kind: 'image' | 'video'
  mime: string
  name: string
  bytes: number
  at: number
  /** 'made' by AI here, or 'added' from a file of the owner. Networks are told about the first kind. */
  origin: 'made' | 'added'
  prompt?: string
  model?: string
  /** Floniks credits of the task this file came from. */
  credits?: number
}

export const mediaTypes: Record<string, { mime: string; kind: Creative['kind'] }> = {
  png: { mime: 'image/png', kind: 'image' }, jpg: { mime: 'image/jpeg', kind: 'image' }, jpeg: { mime: 'image/jpeg', kind: 'image' }, webp: { mime: 'image/webp', kind: 'image' },
  mp4: { mime: 'video/mp4', kind: 'video' }, mov: { mime: 'video/quicktime', kind: 'video' }
}
export const extensionOf = (mime: string) => mime === 'image/jpeg' ? 'jpg' : Object.keys(mediaTypes).find(key => mediaTypes[key].mime === mime)
export const mediaLimit = 100 * 1024 * 1024

export interface MakeModel { id: string; name: string; about: string; credits?: number }
export type OptionValue = string | number | boolean
export interface MakeOption { name: string; about: string; choices: OptionValue[]; value?: OptionValue }
export interface MakeRequest { kind: Creative['kind']; model: string; prompt: string; options: Record<string, OptionValue>; reference?: string }
/** A task that Floniks was paid for and whose files are not here yet. It can be fetched again without paying again. */
export interface MakeJob { task: string; kind: Creative['kind']; model: string; prompt: string; credits: number; at: number }

export const networks = ['x', 'bluesky', 'linkedin', 'youtube', 'threads', 'instagram'] as const
export type NetworkId = typeof networks[number]
export const networkNames: Record<NetworkId, string> = { x: 'X', bluesky: 'Bluesky', linkedin: 'LinkedIn', youtube: 'YouTube', threads: 'Threads', instagram: 'Instagram' }
export const networkPages: Record<NetworkId, string> = { x: 'https://x.com/', bluesky: 'https://bsky.app/', linkedin: 'https://www.linkedin.com/feed/', youtube: 'https://studio.youtube.com/', threads: 'https://www.threads.com/', instagram: 'https://www.instagram.com/' }
/** What to know before connecting. */
export const networkNotes: Record<NetworkId, string> = {
  x: 'X charges Planaria’s developer account for each post: about $0.015, or $0.20 with a link.',
  bluesky: 'Posting is free.',
  linkedin: 'Posts go to your personal profile. You sign in again after about 60 days.',
  youtube: 'Takes videos only. The account needs a channel.',
  threads: 'A picture or video also needs Floniks to be signed in.',
  instagram: 'Needs a professional account and Floniks. Each post needs a picture or a video.'
}

/** An account the owner connected in this profile. What signs it in stays in the system keychain, never here. */
export interface SocialAccount { id: string; network: NetworkId; name: string; remote: string; at: number; expired?: boolean }
/** 'missed' was due while Planaria was closed. 'unknown' may be public: its answer was lost. */
export type PostStatus = 'scheduled' | 'sending' | 'sent' | 'error' | 'missed' | 'unknown'
export interface SocialPost {
  id: string
  account: string
  accountName: string
  network: NetworkId
  text: string
  creative?: string
  due: number
  at: number
  status: PostStatus
  error?: string
  url?: string
  /** Proves that exactly this was approved. A post that was edited in the file afterwards is not sent. */
  seal?: string
}
export type PostWhen = { mode: 'now' } | { mode: 'at'; at: number }
export interface PostRequest { accounts: string[]; text: string; creative?: string; when: PostWhen }

export const adPlatforms = ['meta', 'tiktok'] as const
export type AdPlatform = typeof adPlatforms[number]
export const adPlatformNames: Record<AdPlatform, string> = { meta: 'Meta Ads', tiktok: 'TikTok Ads' }
export interface AdAccount { id: string; name: string; currency: string; offset: number; ready: boolean; why?: string }
/** Who the ad speaks as: a Facebook page, or a TikTok account that is authorized for one ad account. */
export interface AdPage { id: string; name: string; account?: string; type?: string; center?: string }
export interface AdPlace { account: AdAccount; page: AdPage }
export interface AdResults { at: number; spent?: number; impressions?: number; clicks?: number; status?: string }
export interface AdRequest {
  platform: AdPlatform
  name: string
  link: string
  text: string
  /** Meta only. TikTok shows no headline. */
  headline: string
  creative: string
  countries: string[]
  /** The most the whole test may spend, in the account's currency. */
  budget: number
  days: number
  /** Decided before the test, per link click, in the account's currency. Above it Planaria advises to pause; the owner does it. */
  stop: number
}
export interface AdTest extends AdRequest {
  id: string
  at: number
  account: string
  currency: string
  offset: number
  /** What exists at the platform so far. A step that failed goes on from here instead of making things twice. */
  made: { image?: string; video?: string; creative?: string; campaign?: string; adSet?: string; ad?: string; draft?: boolean }
  state: 'unfinished' | 'paused' | 'started'
  ends?: number
  results?: AdResults
}

/** A post that is not finished. Nothing sends it: the owner opens it and posts it. */
export interface PostDraft { id: string; at: number; text: string; accounts: string[]; creative?: string }
export interface PostIdea { why: string; text: string; picture: string }
export interface GrowthState {
  creatives: Creative[]
  jobs?: MakeJob[]
  posts: SocialPost[]
  drafts?: PostDraft[]
  tests: AdTest[]
  /** Suggested posts, until the owner asks for others. */
  ideas?: PostIdea[]
  /** The connected accounts that belong to this product. */
  social?: string[]
  ads?: Partial<Record<AdPlatform, AdPlace>>
}
export const emptyGrowth: GrowthState = { creatives: [], posts: [], tests: [] }
export interface GrowthView extends GrowthState { signIns: Record<GrowthService, SignedIn>; accounts: SocialAccount[]; busy?: string }

const fail = (message: string): never => { throw new Error(message) }
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const line = (value: unknown, max: number, message: string) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value.trim())) return fail(message)
  return value.trim()
}
const passage = (value: unknown, max: number, message: string) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) return fail(message)
  return value.trim()
}
const oneOf = <T,>(list: readonly T[], value: unknown): T => list.includes(value as T) ? value as T : fail('Choose one of the listed options.')
const optionalId = (value: unknown) => value === undefined || value === '' ? undefined : typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value) ? value : fail('Choose a creative from the list.')

export function parseMake(input: unknown): MakeRequest {
  if (!record(input) || !record(input.options) || Object.keys(input.options).length > 30) return fail('Choose one of the listed options.')
  const prompt = passage(input.prompt, 4000, 'Describe what to make, in up to 4,000 characters.'), reference = optionalId(input.reference)
  if (typeof input.model !== 'string' || !/^[A-Za-z0-9_.:-]{1,120}$/.test(input.model)) return fail('Choose a model from the list.')
  for (const [name, value] of Object.entries(input.options)) if (!/^[A-Za-z0-9_.-]{1,60}$/.test(name) || !['string', 'number', 'boolean'].includes(typeof value)) return fail('Choose one of the listed options.')
  return { kind: oneOf(['image', 'video'] as const, input.kind), model: input.model, prompt, options: input.options as Record<string, OptionValue>, ...(reference ? { reference } : {}) }
}
/** Only what the model lists goes out: a value it does not know would be priced wrongly. */
export function checkOptions(options: Record<string, OptionValue>, listed: MakeOption[]) {
  for (const [name, value] of Object.entries(options)) if (!listed.find(o => o.name === name)?.choices.includes(value)) return fail('Choose one of the listed options.')
  return options
}

/** The most characters a network takes. X depends on the plan of the account, so it only gets a hint. */
export const textLimits: Partial<Record<NetworkId, number>> = { bluesky: 300, linkedin: 3000, youtube: 5000, threads: 500, instagram: 2200 }
const segments = new Intl.Segmenter()
/** X counts a link as 23 and Chinese, Japanese, Korean and emoji characters as two. Without Premium it takes 280. */
export const lengthOnX = (text: string) => [...segments.segment(text.replace(/https?:\/\/\S+/g, 'x'.repeat(23)))]
  .reduce((sum, { segment }) => { const code = segment.codePointAt(0)!; return sum + (code <= 0x10ff || code >= 0x2000 && code <= 0x200d || code >= 0x2010 && code <= 0x201f || code >= 0x2032 && code <= 0x2037 ? 1 : 2) }, 0)
export const hasLink = (text: string) => /https?:\/\/\S/.test(text)

export interface PostProblem { text: string; params: Record<string, string | number> }
/** Why this account cannot take this post, before anything is sent. */
export function postProblem(account: Pick<SocialAccount, 'network' | 'expired'>, text: string, creative?: Pick<Creative, 'kind'>): PostProblem | undefined {
  const { network } = account, params = { service: networkNames[network] }
  if (account.expired) return { text: 'Connect {service} again.', params }
  if (network === 'instagram' && !creative) return { text: '{service} needs a picture or a video.', params }
  if (network === 'youtube' && creative?.kind !== 'video') return { text: '{service} needs a video.', params }
  if (network === 'youtube' && /[<>]/.test(text)) return { text: '{service} does not take < or >.', params }
  const limit = textLimits[network]
  if (limit && [...segments.segment(text)].length > limit) return { text: '{service} takes {limit} characters at most.', params: { ...params, limit } }
}

export function parsePost(input: unknown, now: number): PostRequest {
  if (!record(input) || !Array.isArray(input.accounts) || !input.accounts.length || input.accounts.length > 12 || new Set(input.accounts).size !== input.accounts.length ||
    !input.accounts.every(id => typeof id === 'string' && /^[a-f0-9]{16}$/.test(id))) return fail('Choose at least one account.')
  const text = passage(input.text, 10000, 'Write the post first.'), creative = optionalId(input.creative), when = input.when
  if (!record(when)) return fail('Choose when to post.')
  const parsed: PostWhen = when.mode === 'now' ? { mode: 'now' }
    : when.mode === 'at' && typeof when.at === 'number' && when.at > now + 60_000 && when.at < now + 366 * 86400_000 ? { mode: 'at', at: when.at }
      : fail('Choose a time in the future.')
  return { accounts: input.accounts as string[], text, when: parsed, ...(creative ? { creative } : {}) }
}
export function parseDraft(input: unknown): Pick<PostDraft, 'text' | 'accounts' | 'creative'> {
  if (!record(input) || !Array.isArray(input.accounts) || input.accounts.length > 12 || !input.accounts.every(id => typeof id === 'string' && /^[a-f0-9]{16}$/.test(id))) return fail('Choose the accounts of this product from the list.')
  const text = passage(input.text, 10000, 'Write the post first.'), creative = optionalId(input.creative)
  return { text, accounts: [...new Set(input.accounts as string[])], ...(creative ? { creative } : {}) }
}
/** A post that is later than this is not sent by itself any more: the moment it was approved for has passed. */
export const lateAfter = 15 * 60_000

export const maxTestDays = 30
export function parseAd(input: unknown): AdRequest {
  if (!record(input)) return fail('Fill in the ad first.')
  let link: URL
  try { link = new URL(String(input.link)) } catch { return fail('Use the https address of the product page.') }
  if (link.protocol !== 'https:' || link.username || link.password || link.href.length > 1000) return fail('Use the https address of the product page.')
  const money = (value: unknown, max: number, message: string) => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max ? Math.round(value * 100) / 100 || fail(message) : fail(message)
  if (!Array.isArray(input.countries) || !input.countries.length || input.countries.length > 20 || !input.countries.every(code => typeof code === 'string' && /^[A-Z]{2}$/.test(code)))
    return fail('Enter countries as two-letter codes, such as SG or US.')
  const platform = oneOf(adPlatforms, input.platform), text = passage(input.text, 2000, 'Write the text of the ad.')
  if (platform === 'tiktok' && ([...text].length > 100 || /\p{Extended_Pictographic}/u.test(text))) return fail('TikTok takes 100 characters at most in an ad, without emoji.')
  return {
    platform, name: line(input.name, 100, 'Give the test a name.'), link: link.href,
    text, headline: platform === 'tiktok' ? '' : line(input.headline, 100, 'Write a headline of up to 100 characters.'),
    creative: optionalId(input.creative) ?? fail('Choose a creative from the list.'), countries: [...new Set(input.countries as string[])],
    budget: money(input.budget, 1e9, 'Enter the most this test may spend.'),
    days: Number.isInteger(input.days) && (input.days as number) >= 1 && (input.days as number) <= maxTestDays ? input.days as number : fail('Choose 1 to 30 days.'),
    stop: money(input.stop, 1e6, 'Enter your stop line, the cost per click.')
  }
}
/** Meta counts in the smallest unit of a currency: cents for USD, whole yen for JPY. */
export const minorUnits = (amount: number, offset: number) => Math.round(amount * offset)
export const adTag = (name: string, id: string) => (name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'test') + '-' + id.slice(0, 6)

export const testRunning = (test: AdTest, now: number) => test.state === 'started' && (!test.ends || test.ends > now)
export type Verdict = 'waiting' | 'go' | 'stop'
/** The owner's own number decides. Without enough clicks nothing is decided, whatever the price looks like. */
export function testVerdict(test: AdTest, now: number): { verdict: Verdict; perClick?: number } {
  const { spent, clicks } = test.results ?? {}
  const perClick = spent !== undefined && clicks ? spent / clicks : undefined
  if (perClick === undefined) return { verdict: spent !== undefined && clicks === 0 && spent > test.stop * 10 ? 'stop' : 'waiting' }
  if (clicks! < 30 && testRunning(test, now)) return { verdict: 'waiting', perClick }
  return { verdict: perClick > test.stop ? 'stop' : 'go', perClick }
}

/** What the product list says about each page. Counted from what Planaria last saw. */
export interface GrowthStatus {
  creatives: number
  social: { linked: boolean; signedIn: boolean; scheduled: number; failed: number }
  ads: { linked: boolean; signedIn: boolean; running: number; paused: number }
}
export function growthStatus(view: GrowthView, now: number): GrowthStatus {
  const accounts = view.accounts.filter(a => view.social?.includes(a.id)), places = adPlatforms.filter(p => view.ads?.[p])
  return {
    creatives: view.creatives.length,
    social: { linked: accounts.length > 0, signedIn: accounts.every(a => !a.expired), scheduled: view.posts.filter(p => p.status === 'scheduled').length, failed: view.posts.filter(p => p.status === 'error' || p.status === 'missed').length },
    ads: { linked: places.length > 0, signedIn: places.every(p => view.signIns[p] === 'signed-in'), running: view.tests.filter(test => testRunning(test, now)).length, paused: view.tests.filter(test => test.state === 'paused').length }
  }
}

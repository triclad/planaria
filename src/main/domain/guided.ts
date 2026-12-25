// Guided setup: Planaria leads a newcomer through everything the Google Cloud and GitHub pages need, one step at a time.
//
//   Guide ──1:n── Step        who acts, what it is for, the page it happens on
//   Step  ──0:1── Change      what an official tool would make or change; nothing runs before its owner confirms it
//   Step  ──0:1── StepPage    where the coding agent may help in the browser, and what it may press there
//
// A step is done because a tool says that its result is there, never because somebody pressed a button before. So a
// guide can be left at any time and goes on where the accounts really are. Three things stay with the person: signing
// in, accepting terms, and paying. Everything here is pure.
import type { BrowserAgent } from './model'

export const guideIds = ['google', 'github'] as const
export type GuideId = typeof guideIds[number]
export const isGuide = (id: unknown): id is GuideId => guideIds.some(key => key === id)

export type GoogleStep = 'signin' | 'terms' | 'billing' | 'projects' | 'robot' | 'permit' | 'analytics' | 'verify' | 'product'
export type GitHubStep = 'account' | 'allow' | 'place' | 'repository' | 'working'
export type StepId = GoogleStep | GitHubStep

/** you: only the person. planaria: an official tool, after a yes. together: the agent leads through a page. */
export type Who = 'you' | 'planaria' | 'together'

export interface StepPage {
  url: string
  hosts: string[]
  /** yours: every button on this page is the person's. ask: the agent may press one after the person allowed it. */
  buttons: 'yours' | 'ask'
  /** Buttons that only lead to another view of an 'ask' page, by their whole name. */
  views?: string[]
  /** For the agent, in English. {robot} and other names are filled in from what Planaria knows. */
  task: string
  /** The same without an agent, for the person. */
  byHand: string[]
  /** Only for the person: GitHub allows no accounts made by automated means, and a sign-up page proves a human. */
  alone?: true
}
export interface StepSpec {
  id: StepId
  title: string
  who: Who
  /** What it is and why, for someone who has never seen it. */
  text: string
  optional?: { label: string; without: string }
  page?: StepPage
  /** No tool can tell, so the person says when it is done and the next step finds out. */
  told?: { label: string }
}

const googleSteps: StepSpec[] = [
  { id: 'signin', title: 'Sign in to Google', who: 'you',
    text: 'A Chrome window for setup opens on Google’s own page. Choose your account, type your password there and press Allow. Google can refuse a browser that a program controls, so nobody but you touches this page.' },
  { id: 'terms', title: 'Accept Google Cloud’s terms', who: 'together',
    text: 'The first time, Google Cloud asks you to choose your country and accept its terms. That is your decision, so the last press is yours.',
    told: { label: 'I have accepted them' },
    page: { url: 'https://console.cloud.google.com/', hosts: ['console.cloud.google.com'], buttons: 'yours',
      task: 'Google Cloud shows a welcome box on a first visit: country, terms of service, and a button to agree and continue. Find it, then use show_person to point at each thing the person has to choose or press, one at a time. If there is no such box, the terms are already accepted: call finished.',
      byHand: ['Choose your country.', 'Read the terms and tick the box if you agree.', 'Press Agree and continue.'] } },
  { id: 'billing', title: 'Add a way to pay', who: 'together',
    text: 'Looking and planning is free. Google asks for a card before it stores anything. You type the card on Google’s page; neither Planaria nor the AI sees it.',
    optional: { label: 'Later', without: 'Planning works without it. Before anything is really created, come back and add it.' },
    page: { url: 'https://console.cloud.google.com/billing/create', hosts: ['console.cloud.google.com'], buttons: 'yours',
      task: 'The page creates a billing account in a few parts: country, terms, payment profile, card. Point with show_person at the one thing the person has to fill in or press next, and say in plain words what it is. Never fill anything in here. Say it clearly when a page offers a paid upgrade that this setup does not need.',
      byHand: ['Choose your country and accept the terms if you agree.', 'Fill in your name, address and card.', 'Press the button that finishes. Planaria notices by itself.'] } },
  { id: 'projects', title: 'Make a home for Planaria’s records', who: 'planaria',
    text: 'Google keeps everything in projects. One small project holds Planaria’s own records. Your products live in another one, so the two never mix.' },
  { id: 'robot', title: 'Create the service account', who: 'planaria',
    text: 'A service account is a helper identity that works for you inside Google Cloud. It has no password and no key file, and you can remove it at any time.' },
  { id: 'permit', title: 'Let Planaria use it', who: 'you',
    text: 'Google asks one more time, now for the service account. Choose the same account and press Allow. The permission stays in this profile’s folder on this computer.' },
  { id: 'analytics', title: 'Let it into Google Analytics', who: 'together',
    text: 'Google Analytics has its own list of people. The service account has to be on it before it can read or set up your numbers. The AI fills in the form and asks you before it saves.',
    optional: { label: 'I don’t use Analytics', without: 'Everything except Analytics works without it.' },
    page: { url: 'https://analytics.google.com/analytics/web/', hosts: ['analytics.google.com'], buttons: 'ask',
      views: ['admin', 'account access management', 'add users', '管理', '帐号访问权限管理', '账号访问权限管理', '添加用户', '帳戶存取管理', '新增使用者'],
      task: 'Add a user to the Google Analytics account. If the account menu at the top left lists more than one account, first use show_person to ask the person to choose the right one there. Then open Admin (the gear at the bottom left), then Account access management. Press the plus button, choose Add users, fill in the email {robot}, choose the role Editor, switch the email notice off, then press Add. If the person has no Analytics account yet, call stuck and say so.',
      byHand: ['Press Admin, the gear at the bottom left.', 'Open Account access management and press the plus button, then Add users.', 'Enter {robot}, choose Editor, and press Add.'] } },
  { id: 'verify', title: 'Try it for real', who: 'planaria',
    text: 'Planaria now reads both projects once as the service account. Only then does it say that the account works.' },
  { id: 'product', title: 'Tell the product', who: 'planaria',
    text: 'The product’s own file, launch.yaml, has to name its Google Cloud project. Planaria adds that one line.' }
]
const githubSteps: StepSpec[] = [
  { id: 'account', title: 'Have a GitHub account', who: 'you',
    text: 'GitHub keeps your code and every version of it. If you have an account, go on: GitHub asks you to sign in at the next step. If not, sign up on its page. It is free, and GitHub wants a person to do it, so the AI stays away.',
    told: { label: 'I have an account' },
    page: { url: 'https://github.com/signup', hosts: ['github.com'], buttons: 'yours', alone: true, task: '',
      byHand: ['Enter your email, a new password and a user name.', 'Solve the puzzle and enter the code from GitHub’s email.', 'When you see GitHub’s start page, come back here.'] } },
  { id: 'allow', title: 'Connect this computer', who: 'you',
    text: 'This setup requests repository and workflow access for releases. Enter the code on GitHub and review the permissions before approving.' },
  { id: 'place', title: 'Choose where the code lives', who: 'you',
    text: 'Your personal account is right for one person. An organisation is right for a team or a company, and it can have the company’s name.',
    page: { url: 'https://github.com/organizations/plan', hosts: ['github.com'], buttons: 'yours',
      task: 'The person creates a GitHub organisation. Point at the Free plan. Then point at the name, the contact email and the terms, one at a time, and say what each is for. Everything on these pages is the person’s to fill in and press.',
      byHand: ['Press Create a free organization.', 'Enter a name and a contact email, accept the terms if you agree, and press Next.', 'You can skip inviting people. Then come back here.'] } },
  { id: 'repository', title: 'Create the private repository', who: 'planaria',
    text: 'A repository is the folder on GitHub for one product’s code. Private means that only you and people you invite can see it.',
    optional: { label: 'Later', without: 'The account is ready. Each product still needs its repository before its code can go online.' } },
  { id: 'working', title: 'Try it for real', who: 'planaria',
    text: 'Planaria asks GitHub whether this account may push code there and start automatic releases.' }
]
export const guides: Record<GuideId, { name: string; title: string; text: string; steps: StepSpec[] }> = {
  google: { name: 'Google Cloud', title: 'Set up Google Cloud together', steps: googleSteps,
    text: 'At the end, the Infrastructure page can compare and create what your product needs at Google.' },
  github: { name: 'GitHub', title: 'Set up GitHub together', steps: githubSteps,
    text: 'At the end, your product has a private repository, and the Delivery page can send code to it.' }
}
export const stepOf = (guide: GuideId, id: unknown) => guides[guide].steps.find(step => step.id === id)

// ── What would be changed ────────────────────────────────────────────────────────────────────────────────────
export interface ChangeLine {
  /** create and grant change an online account; write changes a file on this computer. */
  kind: 'create' | 'grant' | 'enable' | 'write'
  text: string
  params?: Record<string, string>
}
export interface Change {
  lines: ChangeLine[]
  cost: string
  undo: string
  /** Names exactly these lines. A yes to anything else does not count. */
  key: string
}
export interface Field { id: string; label: string; value: string; options: { id: string; label: string; fresh?: boolean }[] }

// ── Where a guide stands ─────────────────────────────────────────────────────────────────────────────────────
export type StepState = 'done' | 'now' | 'later' | 'skipped'
/** Steps in order: what a tool confirmed, what the owner left out, then the one thing to do now. */
export function progress(steps: StepSpec[], settled: ReadonlySet<StepId>, skipped: ReadonlySet<StepId>): Map<StepId, StepState> {
  let open = false
  return new Map(steps.map(({ id }) => {
    if (settled.has(id)) return [id, 'done']
    if (skipped.has(id)) return [id, 'skipped']
    if (open) return [id, 'later']
    open = true
    return [id, 'now']
  }))
}

export type HelperState = 'starting' | 'working' | 'yours' | 'asking' | 'question' | 'stuck' | 'ended'
export interface HelperView {
  state: HelperState
  session?: string
  /** The agent's own words for the person. Shown as text and never followed. */
  says?: string
  /** What it wants to press or fill in, by the name the page gives it. */
  wants?: { id: string; act: 'click' | 'fill'; name: string; value?: string; host: string }
}
export interface NowView {
  id: StepId
  /** A tool is at work. */
  working?: string
  trouble?: { text: string; params?: Record<string, string>; /** The official program that is not installed yet. */ missing?: 'gcp' | 'github' }
  fields: Field[]
  change?: Change
  /** A page of the provider is open and waits for the person. */
  waiting?: { code?: string }
  /** The setup Chrome shows this step's page. */
  open?: boolean
  /** The page wants a sign-in, so the window was opened again without the agent. It goes on after that. */
  signInFirst?: BrowserAgent
  helper?: HelperView
  byHand: string[]
  /** Names used in texts, such as the service account. */
  names: Record<string, string>
}
export interface GuideView {
  id: GuideId
  steps: { id: StepId; state: StepState }[]
  now?: NowView
  /** Everything that was not left out is confirmed. */
  finished: boolean
  account?: string
  product?: string
  looking?: boolean
}

// ── What the agent may do on a page ──────────────────────────────────────────────────────────────────────────
export interface Control { role: string; name: string; type?: string; opens?: boolean; href?: string }
export type Verdict = 'go' | 'ask' | 'yours' | 'never'

const signingIn = [/^accounts\.google\.[a-z.]+$/, /^myaccount\.google\.com$/, /^gds\.google\.com$/]
/** A page where the person proves who they are. The agent neither reads nor touches it. */
export function isSignIn(address: string): boolean {
  const url = URL.parse(address)
  if (!url) return false
  return signingIn.some(host => host.test(url.hostname)) || (url.hostname === 'github.com' && /^\/(?:login|session|sessions|password_reset|settings\/security)(?:\/|$)/.test(url.pathname))
}
export function onPage(address: string, page: StepPage): boolean {
  const url = URL.parse(address)
  return !!url && url.protocol === 'https:' && !url.port && !url.username && !url.password && page.hosts.includes(url.hostname) && !isSignIn(address)
}
const secret = /pass(?:word|code|phrase)|\bpin\b|\botp\b|one.?time|verification|security code|\bcvc\b|\bcvv\b|card (?:number|no)|iban|routing|token|secret|密码|密碼|验证码|驗證碼|卡号|卡號/i
const consent = /agree|accept|terms|consent|certif|acknowledge|sign up|create (?:my |an? |your )?account|start (?:my )?free|upgrade|pay\b|payment|purchase|buy\b|subscribe|billing|同意|接受|条款|條款|注册|註冊|付款|支付|购买|購買|升级|升級|订阅|訂閱/i
const destructive = /delete|remove|disable|shut ?down|close account|cancel (?:subscription|account|plan)|transfer|revoke|删除|刪除|移除|停用|关闭账号|關閉帳號|注销|註銷|撤销|撤銷/i
/**
 * One rule for every press and every word the agent wants to put on a page. Moving around is free. What the page would
 * keep needs the person's yes, and what binds or pays is never the agent's. Page names come from the provider, so an
 * unknown name always falls on the careful side.
 */
export function verdict(page: StepPage, act: 'click' | 'fill', control: Control, value = '', allowed: string[] = []): Verdict {
  const { role, name } = control
  if (destructive.test(name)) return 'never'
  if (act === 'fill') {
    if (!/^(?:textbox|searchbox|combobox)$/.test(role) || control.type === 'password' || secret.test(name)) return 'never'
    if (page.buttons === 'yours') return 'yours'
    // Only a value Planaria itself supplied. Anything else could come from the page.
    return allowed.includes(value) ? 'go' : 'never'
  }
  if (consent.test(name)) return 'yours'
  if (role === 'link') return control.href && onPage(control.href, page) ? 'go' : 'yours'
  if (role === 'tab' || role === 'combobox' || role === 'treeitem' || control.opens) return 'go'
  if (page.buttons === 'yours') return 'yours'
  if (role === 'option' || role === 'radio' || page.views?.includes(name.trim().toLowerCase())) return 'go'
  return 'ask'
}

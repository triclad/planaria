// The launch guide: one button that takes a finished product to the public, for someone who has never shipped.
// A channel is where it goes. Its recipe is an ordered list of steps. Planaria does the `auto` steps. A `you` step
// is something only the owner may do (sign up, sign in, pay, submit): the guide stops there, says where to go and
// what to press, and picks up again once it can see that it is done.
import { parseAnalytics, type AnalyticsChoice } from './analytics'

export const channels = ['rehearsal', 'cloudflare', 'android'] as const
export type Channel = typeof channels[number]

export type StepId = 'save' | 'test' | 'analytics' | 'build' | 'check' | 'tool' | 'account' | 'publish' | 'verify' | 'data' |
  'appid' | 'project' | 'sdk' | 'key' | 'bundle' | 'inspect' | 'listing' | 'play-account' | 'play-app' | 'play-key' | 'upload' | 'play-try' | 'play-submit'
export interface StepSpec { id: StepId; actor: 'auto' | 'you'; title: string }

const web: StepSpec[] = [
  { id: 'save', actor: 'auto', title: 'Save this version of your work' },
  { id: 'test', actor: 'auto', title: 'Run the tests' },
  { id: 'analytics', actor: 'you', title: 'Choose how visits are counted' },
  { id: 'build', actor: 'auto', title: 'Collect the pages and files of the site' },
  { id: 'check', actor: 'auto', title: 'Open the finished site here and check every file' }
]
export const recipes: Record<Channel, StepSpec[]> = {
  rehearsal: [...web,
    { id: 'publish', actor: 'auto', title: 'Put the site up on this computer only' },
    { id: 'verify', actor: 'auto', title: 'Visit the site and compare it with this version' },
    { id: 'data', actor: 'auto', title: 'Visit once and check the consent bar and the counting tag' }
  ],
  cloudflare: [...web,
    { id: 'tool', actor: 'auto', title: 'Get the Cloudflare publishing tool ready' },
    { id: 'account', actor: 'you', title: 'Sign in to your Cloudflare account' },
    { id: 'publish', actor: 'auto', title: 'Put the site on the internet' },
    { id: 'verify', actor: 'auto', title: 'Visit the public address and compare it with this version' },
    { id: 'data', actor: 'auto', title: 'Visit once and see the visit arrive in your analytics' }
  ],
  android: [
    { id: 'appid', actor: 'you', title: 'Choose the app’s permanent ID' },
    { id: 'project', actor: 'auto', title: 'Prepare the native Android project' },
    { id: 'save', actor: 'auto', title: 'Save this version of your work' },
    { id: 'sdk', actor: 'you', title: 'Install Android Studio' },
    { id: 'key', actor: 'auto', title: 'Create your signing key and keep it safe' },
    { id: 'bundle', actor: 'auto', title: 'Build and sign the file for Google Play' },
    { id: 'inspect', actor: 'auto', title: 'Open the finished file and check it against Google’s rules' },
    { id: 'listing', actor: 'auto', title: 'Prepare the store icon, banner and texts' },
    { id: 'play-account', actor: 'you', title: 'Open a Google Play developer account' },
    { id: 'play-app', actor: 'you', title: 'Create the app and upload the first file' },
    { id: 'play-key', actor: 'you', title: 'Let Planaria send versions to Google Play' },
    { id: 'upload', actor: 'auto', title: 'Give this version to your testers' },
    { id: 'verify', actor: 'auto', title: 'Read back from Google Play what your testers get' },
    { id: 'play-try', actor: 'you', title: 'Install the test version on a phone' },
    { id: 'play-submit', actor: 'you', title: 'Fill in the declarations and submit for review' }
  ]
}

/** Public pages the guide may open. The renderer names one of these; it never sends an address. */
export const links = {
  cloudflareSignUp: 'https://dash.cloudflare.com/sign-up',
  cloudflare: 'https://dash.cloudflare.com/',
  androidStudio: 'https://developer.android.com/studio',
  playSignUp: 'https://play.google.com/console/signup',
  play: 'https://play.google.com/console/',
  playApi: 'https://console.cloud.google.com/apis/library/androidpublisher.googleapis.com',
  playKeys: 'https://console.cloud.google.com/iam-admin/serviceaccounts',
  ga4: 'https://analytics.google.com/analytics/web/',
  firebaseAnalytics: 'https://console.firebase.google.com/project/_/settings/integrations/analytics',
  ga4Realtime: 'https://analytics.google.com/analytics/web/#/realtime',
  gtm: 'https://tagmanager.google.com/',
  posthogUs: 'https://us.posthog.com/settings/project',
  posthogEu: 'https://eu.posthog.com/settings/project',
  posthogActivityUs: 'https://us.posthog.com/activity/explore',
  posthogActivityEu: 'https://eu.posthog.com/activity/explore'
} as const
export type LinkId = keyof typeof links

/** What a stop offers besides Continue. `signin` starts the provider's own sign-in; `agent` hands a fixed repair
 * task to the local coding agent; `reveal` shows the finished files; `play-key` offers the ways to reach Google Play. */
export type HelpAction = 'signin' | 'agent' | 'reveal' | 'log' | 'play-key'
export interface Help {
  kind: 'you' | 'problem'
  title: string
  /** Plain steps, in order. Each may use the stop's parameters. */
  steps: string[]
  open?: LinkId
  openLabel?: string
  actions?: HelpAction[]
  /** Planaria can see when this is done and continues by itself. Otherwise the owner says so. */
  detects?: boolean
  /** The owner's own word finishes the step, because no tool here can see it. */
  confirm?: boolean
}
const help = <T extends Record<string, Help>>(catalogue: T) => catalogue
export const helps = help({
  // Only the owner can do these.
  signin: { kind: 'you', title: 'Sign in to Cloudflare, the free service that will host your site', detects: true, open: 'cloudflareSignUp', openLabel: 'I have no account yet: sign up',
    actions: ['signin'], steps: ['No account yet? Sign up first with your email and a password, then open the email Cloudflare sends you and confirm. It is free and asks for no card.',
      'Press Sign in. The linked Chrome opens a Cloudflare page. Check the account, then press Allow.', 'Come back here. Planaria continues by itself.'] },
  'other-account': { kind: 'you', title: 'This product belongs in the Cloudflare account {name}', actions: ['signin'], steps: ['Another Cloudflare account is signed in now, so nothing was published.',
    'Sign in again with the account that has {name}, then continue.', 'To use another account for this product, change it in the infrastructure profile first.'] },
  'choose-account': { kind: 'you', title: 'Choose which Cloudflare account gets this site', steps: ['Your sign-in can use more than one account. Pick one below, then continue.'] },
  approval: { kind: 'you', title: 'Nothing was published, because you did not approve it', steps: ['Press Continue when you are ready to put the site online.'] },
  appid: { kind: 'you', title: 'Choose the app’s permanent ID', steps: ['Google Play identifies the app by this ID. It can never be changed after the first upload.',
    'The suggestion below is fine if you have no preference. You do not need to own a website with that name.'] },
  sdk: { kind: 'you', title: 'Install Android Studio, the free tool that builds Android apps', detects: true, open: 'androidStudio', openLabel: 'Open the download page',
    steps: ['Download and install Android Studio. It is about 1 GB.', 'Open it once, choose Standard and accept Google’s licence terms so that it downloads the Android SDK.',
      'Come back here. Planaria notices when it is ready.'] },
  'play-account': { kind: 'you', title: 'Open a Google Play developer account', confirm: true, open: 'playSignUp', openLabel: 'Open the sign-up page',
    steps: ['Sign in with the Google account that should own the app. Choose Yourself or An organization.', 'Pay Google’s one-time registration fee of US$25 and finish the identity check. Google can take a few days.',
      'New personal accounts must run a closed test with at least 12 people for 14 days in a row before Google allows a public release. The internal test needs none of that.', 'Press I have done this once Play Console opens.'] },
  'play-app': { kind: 'you', title: 'Create the app in Play Console and upload the first file', confirm: true, open: 'play', openLabel: 'Open Play Console', actions: ['reveal'],
    steps: ['Google only takes the first file of an app from you. Later versions can go through Planaria.',
      'Press Create app. Use the name {name}, choose App and Free, and accept the declarations yourself.', 'Go to Testing, Internal testing. Under Testers, make a list with your own Google email address.',
      'Press Create new release and let Google manage the app signing key. Drag {file} from the folder into the page.', 'Press Next, then the button that starts the internal test. Then press I have done this.'] },
  'play-key': { kind: 'you', title: 'Let Planaria send versions to Google Play', open: 'playKeys', openLabel: 'Open Google Cloud', actions: ['play-key'],
    steps: ['With a key of its own, Planaria uploads each new version and reads back what your testers get. The key only works in the apps you allow.',
      'In Google Cloud, make a project if you have none, turn on the Google Play Android Developer API, and create a service account. It is free. Give it no role there.',
      'Open the service account, choose Keys, Add key, JSON. A file is downloaded.', 'In Play Console, open Users and permissions and invite the service account’s email address. For this app only, tick View app information and Release apps to testing tracks. That does not let it publish to everyone.',
      'Come back and choose the file. Planaria keeps the key in the system keychain; then delete the downloaded file.', 'You can also keep uploading by hand. Planaria then cannot check what your testers get.'] },
  'play-hand': { kind: 'you', title: 'Upload version {version} in Play Console', confirm: true, open: 'play', openLabel: 'Open Play Console', actions: ['reveal'],
    steps: ['Go to Testing, Internal testing, Create new release.', 'Drag {file} from the folder into the page. Press Next, then the button that starts the internal test.', 'Press I have done this.'] },
  'play-approval': { kind: 'you', title: 'Nothing was sent to Google Play, because you did not approve it', steps: ['Press Continue when your testers may get this version.'] },
  'play-draft': { kind: 'you', title: 'Version {version} waits in Play Console for your last press', open: 'play', openLabel: 'Open Play Console',
    steps: ['Google keeps versions from Planaria as a draft until the app’s setup in Play Console is finished.', 'Go to Testing, Internal testing. Open the draft, press Next, then the button that starts the internal test.', 'Come back and press Continue. Planaria then reads it back from Google.'] },
  'play-try': { kind: 'you', title: 'Install the test version on an Android phone', confirm: true, open: 'play', openLabel: 'Open Play Console',
    steps: ['In Play Console, open Testing, Internal testing, Testers and copy the link.', 'Open the link on an Android phone that uses a tester’s Google account. Accept the invitation and install the app. The first time, the link can take a few hours to work.',
      'Open the app and use it once, then press I have done this.'] },
  'play-submit': { kind: 'you', title: 'Fill in the store page and submit it for review', confirm: true, open: 'play', openLabel: 'Open Play Console', actions: ['reveal'],
    steps: ['Open Store presence, Main store listing. Copy the texts from listing.txt and upload the icon and the banner from the same folder.', 'Add at least two screenshots from your own phone.',
      'Open Policy, App content and answer each question truthfully. Planaria does not answer them for you.', 'Send the release for review, then press I have done this.'] },
  analytics: { kind: 'you', title: 'Choose how visits to your site are counted', steps: ['Pick Google Analytics, Google Tag Manager or PostHog above and paste the ID it shows you, or choose not to count visits.',
    'Planaria adds a small bar that asks each visitor first. Nothing is sent before they press Accept.', 'Press Continue.'] },
  'see-data': { kind: 'you', title: 'Check that the test visit arrived in {service}', confirm: true, open: 'ga4Realtime', openLabel: 'Open the live view',
    steps: ['Planaria visited the site once and the visit was sent. Planaria cannot read {service} itself, so please look.', 'Open the live view and look for the event {event} in the last few minutes.',
      'Press I have done this when you see it. If it does not appear within 5 minutes, check the ID and try again.'] },
  // Something went wrong. Each says what, in plain words, and what to do.
  secret: { kind: 'problem', title: 'A password or key seems to be in {file}', actions: ['agent'], steps: ['Nothing was saved or published.', 'Take it out of the file, or let the AI do it. Then try again. If that key was ever shared, replace it at the service it belongs to.'] },
  git: { kind: 'problem', title: 'This version could not be saved', actions: ['log'], steps: ['Close other programs that use the project folder, then try again.'] },
  tests: { kind: 'problem', title: 'A test failed, so the site was not published', actions: ['agent', 'log'], steps: ['Something in the product does not work as expected.', 'Let the AI find and repair it. Then try again.'] },
  'tests-setup': { kind: 'problem', title: 'This project has tests, but they cannot start here', actions: ['log'], steps: ['Planaria runs {command}, the test command of this project.', 'Missing: {needs}. Install it, then try again.'] },
  start: { kind: 'problem', title: 'The product did not start', actions: ['agent', 'log'], steps: ['Planaria starts the product to collect its pages, and it stopped early.', 'Let the AI repair it. Then try again.'] },
  'no-site': { kind: 'problem', title: 'Planaria found no website in this project', actions: ['agent'], steps: ['A site needs a server.mjs file or an index.html page at the top of the project.', 'Let the AI prepare it. Then try again.'] },
  service: { kind: 'problem', title: 'This product is a background service, not a website', steps: ['This channel can only host pages. Create a Landing page, Web app or Mobile PWA for the public part.'] },
  broken: { kind: 'problem', title: 'The site links to files that do not exist', actions: ['agent'], steps: ['Missing: {files}', 'Let the AI repair the links. Then try again.'] },
  local: { kind: 'problem', title: 'The site still points to your own computer', actions: ['agent'], steps: ['{file} contains an address such as localhost. Visitors cannot reach it.', 'Let the AI repair it. Then try again.'] },
  size: { kind: 'problem', title: 'The site is too large for the free hosting', actions: ['agent'], steps: ['One file may have up to 25 MB, and the whole site up to 1,000 files.', 'Too large: {file}'] },
  tool: { kind: 'problem', title: 'The publishing tool could not be downloaded', actions: ['log'], steps: ['Check the internet connection, then try again. Nothing was published.'] },
  offline: { kind: 'problem', title: 'There was no connection to {service}', actions: ['log'], steps: ['Check the internet connection, VPN or proxy, then try again.', 'If the site was already being sent, trying again is safe.'] },
  'name-taken': { kind: 'problem', title: 'Your account already has a site called {name}', steps: ['Planaria did not touch it. Choose a different address name below, then try again.'] },
  email: { kind: 'you', title: 'Cloudflare wants you to confirm your email address first', open: 'cloudflare', openLabel: 'Open Cloudflare', steps: ['Open the email from Cloudflare and press the link in it.', 'Come back here and press Continue.'] },
  publish: { kind: 'problem', title: 'Cloudflare did not accept the site', actions: ['log'], steps: ['The version that was online before is still there.', 'Try again. If it fails twice, open the details and give them to the AI.'] },
  unseen: { kind: 'problem', title: 'The site was sent, but the public address does not show it yet', steps: ['A new address can take a few minutes to work.', 'Try again to check once more. If an older version worked, you can go back to it below.'] },
  different: { kind: 'problem', title: 'The public address shows something different from this version', steps: ['{file} differs from the version that was sent.', 'Try again to send it once more, or go back to the version before.'] },
  'no-keychain': { kind: 'problem', title: 'This computer has no safe place for passwords', steps: ['Planaria keeps the password of your signing key in the system’s keychain and found none.', 'On Linux, set up GNOME Keyring or KWallet, sign in again, then retry.'] },
  'key-lost': { kind: 'problem', title: 'The signing key and its password no longer match', steps: ['Planaria did not replace the key, because Google Play only accepts updates signed with the same one.', 'Restore the keys folder from your backup, then try again.',
    'No backup? The owner of the Play account can ask Google for a new upload key in Play Console, under App signing. People who have the app keep getting updates.'], actions: ['reveal'] },
  gradle: { kind: 'problem', title: 'The Android app could not be built', actions: ['agent', 'log'], steps: ['The first build downloads several hundred MB. Check the connection and free disk space.', 'If it still fails, let the AI read the details and repair the project.'] },
  bundle: { kind: 'problem', title: 'The finished file is not signed with your key', actions: ['agent', 'log'], steps: ['Google Play would refuse it, so Planaria stopped here.', 'Let the AI repair android/app/build.gradle.kts. Then try again.'] },
  'aab-id': { kind: 'problem', title: 'The finished file is a different app', actions: ['agent'], steps: ['The file says {found}, but this app is {id}. Google Play would treat it as another app.', 'Let the AI repair android/app/build.gradle.kts. Then try again.'] },
  'aab-debug': { kind: 'problem', title: 'The finished file is a test build', actions: ['agent'], steps: ['It can be opened with developer tools, and Google Play refuses such files.', 'Let the AI repair android/app/build.gradle.kts. Then try again.'] },
  'aab-target': { kind: 'problem', title: 'The app is built for an Android version that Google Play no longer accepts', actions: ['agent'], steps: ['It targets level {found}. Google Play asks for level {needed} or higher.', 'Let the AI raise it and check the app. Then try again.'] },
  'aab-pages': { kind: 'problem', title: 'A library in the app does not run on newer phones', actions: ['agent'], steps: ['{file} is not built for phones with 16 KB memory pages, and Google Play refuses the app because of it.', 'Let the AI update that library. Then try again.'] },
  'play-denied': { kind: 'problem', title: 'Google Play did not let Planaria in', open: 'play', openLabel: 'Open Play Console', actions: ['play-key', 'log'],
    steps: ['In Play Console, open Users and permissions. {email} must be there. For this app it needs View app information and Release apps to testing tracks.', 'After an invitation Google can take a day or two. Then try again.', 'If the key was deleted in Google Cloud, choose a new key file.'] },
  'play-gcloud': { kind: 'problem', title: 'gcloud could not sign in as the service account', actions: ['play-key', 'log'],
    steps: ['In a terminal of this profile, run gcloud auth login with your Google account.', 'Your account needs the role Service Account Token Creator on {email}, and the project needs the IAM Service Account Credentials API.', 'Then try again, or choose a key file instead.'] },
  'play-api': { kind: 'problem', title: 'The Google Play API is not turned on yet', open: 'playApi', openLabel: 'Open the API page', actions: ['log'], steps: ['Open the API page, choose the project of the service account and press Enable.', 'Wait a few minutes, then try again.'] },
  'play-missing': { kind: 'problem', title: 'Google Play does not know the app {id} yet', open: 'play', openLabel: 'Open Play Console', actions: ['reveal', 'log'],
    steps: ['The first file of an app must be uploaded in Play Console: Testing, Internal testing, Create new release.', 'If you did that, check that the app there has exactly this ID. Then try again.'] },
  'play-version': { kind: 'problem', title: 'Google Play already has a file with this version number', steps: ['Nothing was replaced. Press Try again: Planaria asks Google for the highest number and builds with the next one.'] },
  'play-signature': { kind: 'problem', title: 'Google Play expects a file signed with another key', open: 'play', openLabel: 'Open Play Console', actions: ['log'],
    steps: ['The app was first uploaded with a different upload key.', 'Restore the keys folder from the computer that made the first version, or ask Google for a new upload key in Play Console, under App signing.'] },
  'play-review': { kind: 'problem', title: 'Google is reviewing earlier changes of this app', open: 'play', openLabel: 'Open Play Console', steps: ['Sending now would withdraw them from the review, so Planaria sent nothing.', 'Wait until the review is finished, then try again.'] },
  'play-refused': { kind: 'problem', title: 'Google Play did not accept this version', open: 'play', openLabel: 'Open Play Console', actions: ['log'], steps: ['Your testers still have the version they had before.', 'Open the details to read Google’s reason. Play Console often shows what is missing.'] },
  'play-unseen': { kind: 'problem', title: 'Your testers do not get version {version} yet', open: 'play', openLabel: 'Open Play Console', actions: ['log'], steps: ['Google Play has not put it on the internal test, or a newer version is there.', 'Look at Testing, Internal testing in Play Console, then try again.'] },
  'play-different': { kind: 'problem', title: 'Version {version} on Google Play is a different file', open: 'play', openLabel: 'Open Play Console', steps: ['It is not the file Planaria built on this computer.', 'Publish again to send this work under a new number.'] },
  'double-tag': { kind: 'problem', title: 'Your site already loads {id}, so visits would be counted twice', actions: ['agent'],
    steps: ['Keep only one way of loading the counting service.', 'Either choose {id} above, or let the AI remove the tag that is already in the site. Then try again.'] },
  'no-banner': { kind: 'problem', title: 'The consent bar did not appear on the site', actions: ['log'], steps: ['Without it, the counting tag cannot ask visitors first, so it stays off.', 'Publish again. If it still does not appear, open the details and give them to the AI.'] },
  'before-consent': { kind: 'problem', title: 'The site sent data to {detail} before the visitor accepted', actions: ['agent'],
    steps: ['Something in the site loads a counting service on its own. Visitors must be asked first.', 'Let the AI remove it so that only Planaria’s loader remains. Then try again.'] },
  'no-tag': { kind: 'problem', title: 'After Accept, the counting tag did not load', actions: ['log'], steps: ['Check the ID above. A blocker in this computer’s network can also stop it.', 'Try again.'] },
  'double-count': { kind: 'problem', title: 'One visit was counted {detail} times', actions: ['agent'],
    steps: ['The site loads Google Analytics in more than one way, for example directly and again through Tag Manager.', 'Remove one of them: in Tag Manager, or let the AI remove the one in the site. Then try again.'] },
  'not-sent': { kind: 'problem', title: 'The counting tag loaded but sent no visit', actions: ['log'], steps: ['Check that the ID belongs to this site’s data stream, and in Tag Manager that a Google Analytics tag fires on every page.', 'Try again.'] },
  'no-data': { kind: 'problem', title: 'The test visit was sent but has not arrived in {service} yet', steps: ['Planaria looked for about 10 minutes. A new project can take longer: press Try again to send another test visit and look again.', 'If it still does not arrive, check that the ID belongs to the property Planaria reads.'] },
  interrupted: { kind: 'problem', title: 'Planaria was closed during this step', steps: ['Press Try again to go on from here. Finished steps are kept.'] },
  stopped: { kind: 'problem', title: 'You stopped the launch', steps: ['Press Try again to go on from here. Finished steps are kept.'] },
  unexpected: { kind: 'problem', title: 'This step did not finish', actions: ['log'], steps: ['Try again. If it fails twice, open the details and give them to the AI.'] }
} satisfies Record<string, Help>)
export type StopCode = keyof typeof helps

export type StepState = 'waiting' | 'running' | 'done' | 'you' | 'failed'
type Params = Record<string, string | number>
export interface Note { text: string; params?: Params }
export interface StepRecord { state: StepState; at?: number; note?: Note }
export interface Stop { step: StepId; code: StopCode; params?: Params }

/** Thrown by a step that cannot go on. Anything else thrown becomes `unexpected`; its text stays in the log. */
export class StepStop extends Error {
  constructor(readonly code: StopCode, readonly params?: Params) { super(code) }
}

export interface PublishRun {
  id: string
  channel: Channel
  /** Fingerprint of the work this run belongs to; other work starts again from the first step. */
  source?: string
  commit?: string
  steps: Partial<Record<StepId, StepRecord>>
  stop?: Stop
}
export interface Release {
  id: string
  at: number
  channel: Channel
  commit: string
  url?: string
  files: number
  /** Android: the version number Google Play knows this release by. */
  version?: number
  state: 'live' | 'replaced'
  /** Set when this entry put an earlier version back. */
  restores?: string
}
/** A product whose website is up, for the product list and its home page. */
export interface OnlineProduct {
  product: string
  url: string
  at: number
  /** The short name of the version that visitors see. */
  version: string
  /** Changes in the main copy that visitors do not see yet. Absent when git cannot tell. */
  ahead?: number
}
/** The owner's answers. Kept per product and checked again whenever they are used. */
export interface PublishChoices {
  /** Address name: https://<site>.pages.dev */
  site?: string
  /** Ask search engines to stay away, for a test site. */
  hidden?: boolean
  cloudflare?: string
  appId?: string
  /** Who sends versions to Google Play: Planaria with a key file, Planaria with this profile's gcloud, or the owner. */
  play?: 'key' | 'gcloud' | 'hand'
  /** The service account used through gcloud. */
  playAccount?: string
  /** How visits are counted on the site. Shared by the rehearsal and the website. */
  analytics?: AnalyticsChoice
}
export interface PublishView {
  channel: Channel
  steps: (StepSpec & StepRecord)[]
  stop?: Stop
  running: boolean
  releases: Release[]
  /** Address of the version that is up now. */
  url?: string
  choices: PublishChoices
  suggested: { site: string; appId: string }
  accounts?: { id: string; name: string }[]
  /** From the infrastructure profile: the Cloudflare account and the GA4 property this product is bound to. */
  bound?: { id: string; name: string }
  counting?: { measurementId: string; propertyId: string; label: string }
  /** The Firebase project in which Planaria can make a measurement ID for this site. */
  counter?: string
  /** The provider's sign-in page is open in the owner's browser. */
  signing?: boolean
  /** A sign-in on another device waits: open this page there and enter the code. */
  device?: { url: string; code: string }
  /** What the last test visit showed. */
  measured?: Measured
  /** A PostHog personal key is saved, so Planaria can look for the test visit itself. */
  posthogKey?: boolean
  /** The service account whose key is saved for Google Play, and whether this window has a gcloud sign-in to use instead. */
  playKey?: string
  gcloud?: boolean
  /** Folder with the finished Android files. */
  files?: string
  name: string
}

/** The state of visit counting on a site, for the journey. */
export interface Measured { state: 'off' | 'rehearsed' | 'sent' | 'arrived' | 'confirmed'; at: number; provider?: string }

export const siteName = /^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])$/
// Each part starts with a letter. Reserved Java words would break the generated package.
const reserved = /\.(?:abstract|as|break|case|catch|class|const|continue|default|do|else|enum|false|final|for|fun|if|import|in|int|interface|is|long|native|new|null|object|package|private|public|return|static|super|switch|this|throw|true|try|val|var|void|when|while)(?=\.)/
export const appIdPattern = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){1,5}$/
export function validAppId(id: unknown): id is string {
  return typeof id === 'string' && id.length <= 100 && appIdPattern.test(id) && !reserved.test('.' + id + '.') && !/^(?:com\.example|android|com\.android|com\.google)\b/.test(id)
}
export function suggestions(slug: string) {
  // A name without Latin letters gets a coded slug. Nobody wants that as an address, so keep only a short part.
  const coded = /^product-([a-z0-9]{8,})$/.exec(slug)
  const site = coded ? 'my-product-' + coded[1].slice(0, 5) : slug
  const word = site.replace(/[^a-z0-9]/g, '')
  return { site, appId: 'app.' + (/^[a-z]/.test(word) ? word : 'x' + word) + '.mobile' }
}
export function parseChoices(input: unknown, previous: PublishChoices): PublishChoices {
  const value = input as PublishChoices | null
  const fail = () => { throw new Error('Check the address name or app ID.') }
  if (!value || typeof value !== 'object') fail()
  const { site, hidden, cloudflare, appId, play, playAccount } = value!
  let analytics: AnalyticsChoice | undefined
  if (value!.analytics !== undefined) { try { analytics = parseAnalytics(value!.analytics) } catch { throw new Error('Check the analytics IDs.') } }
  if (site !== undefined && (typeof site !== 'string' || !siteName.test(site))) fail()
  if (hidden !== undefined && typeof hidden !== 'boolean') fail()
  if (cloudflare !== undefined && (typeof cloudflare !== 'string' || !/^[a-f0-9]{32}$/.test(cloudflare))) fail()
  if (appId !== undefined && !validAppId(appId)) fail()
  if (play !== undefined && !['key', 'gcloud', 'hand'].includes(play)) fail()
  if (playAccount !== undefined && (typeof playAccount !== 'string' || !/^[a-z0-9-]{1,63}@[a-z0-9-]{1,63}\.iam\.gserviceaccount\.com$/.test(playAccount))) throw new Error('Check the service account’s email address.')
  return { ...previous, ...Object.fromEntries(Object.entries({ site, hidden, cloudflare, appId, play, playAccount, analytics }).filter(([, v]) => v !== undefined)) }
}

export const newRun = (id: string, channel: Channel): PublishRun => ({ id, channel, steps: {} })

/** Steps in order with their records. The first step that is not done is where a run goes on. */
export function progress(run: PublishRun): (StepSpec & StepRecord)[] {
  return recipes[run.channel].map(step => ({ ...step, ...(run.steps[step.id] ?? { state: 'waiting' as const }) }))
}
export const nextStep = (run: PublishRun) => progress(run).find(step => step.state !== 'done')

/** Work changed since the run: everything that depends on it runs again. The owner's own steps stay done. */
export function restart(run: PublishRun, id: string): PublishRun {
  const kept = recipes[run.channel].filter(s => s.actor === 'you' && s.id !== 'play-submit' && s.id !== 'play-try' && run.steps[s.id]?.state === 'done')
  return { ...newRun(id, run.channel), steps: Object.fromEntries(kept.map(s => [s.id, run.steps[s.id]])) }
}

import { tabAction, type TabResult } from './tab'
import type { TabCommand } from '../main/browser/tab-commands'
import { resolveLanguage, translate, type Parameters } from '../main/domain/language'
import { extensionMessages } from '../main/domain/locales/extension'

interface Preview { origin: string; selection: string }
interface Job { id: number; action: TabCommand }
declare const chrome: {
  identity: { getProfileUserInfo(details: { accountStatus: 'ANY' }): Promise<{ email: string }> }
  storage: { local: {
    get(key: string): Promise<Record<string, string>>
    set(data: Record<string, string>): Promise<void>
  } }
  tabs: {
    get(id: number): Promise<{ url?: string }>
    query(options: { url: string }): Promise<{ url?: string }[]>
  }
  scripting: {
    executeScript<T, A extends unknown[]>(options: {
      target: { tabId: number }; func: (...args: A) => T; args: A
    }): Promise<{ result: T }[]>
  }
}

function readSelection(): Preview {
  const range = window.getSelection()
  const editable = 'input, textarea, [contenteditable], [role="textbox"]'
  const blocked = document.activeElement?.closest(editable) ||
    range?.anchorNode?.parentElement?.closest(editable) || range?.focusNode?.parentElement?.closest(editable)
  return { origin: location.origin, selection: blocked ? '' : range?.toString().trim() ?? '' }
}

const tabId = Number(location.hash.slice(1))
const code = document.querySelector('input')!
const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!
const check = button('check')
const share = button('share')
const panel = document.querySelector('section')!
const message = document.querySelector('#message')!
const review = document.querySelector<HTMLElement>('#review')!
const connected = document.querySelector<HTMLElement>('#connected')!
const lang = resolveLanguage('system', navigator.languages)
const t = (key: string, params?: Parameters) => translate(lang, extensionMessages, key, params)
document.documentElement.lang = lang
document.title = t('Planaria · Connect tab')
document.querySelector('#heading')!.textContent = document.title
document.querySelector('#code-label')!.textContent = t('Paste the code from your Planaria window')
check.textContent = t('Check task and preview')
document.querySelector('#review-warning')!.textContent =
  t('Check the target in the original tab. Decline any submission, purchase, deletion, account change or other sensitive action.')
button('allow').textContent = t('Allow once')
button('deny').textContent = t('Decline')
button('stop').textContent = t('Disconnect tab')

// Only fixed tool errors are localized. Keep page content, user text and the wire protocol untouched.
function displayError(text: string) {
  switch (text) {
    case 'User declined the action': return t('User declined the action')
    case 'Site changed': return t('Site changed')
    case 'Invalid text': return t('Invalid text')
    case 'Control unavailable or changed. Request a new snapshot.': return t('Control unavailable or changed. Request a new snapshot.')
    default: return text
  }
}
let preview: Preview | undefined
let live = false
let accessReview = false
let controller = ''
let waiting: Job | undefined
let release: (() => void) | undefined
let endpoint = ''
let site = ''
let profile: { id: string; name: string; directory?: string; email?: string } | undefined
let installation: string | undefined
let checkingProfile = false

async function profileMarker() {
  if (!checkingProfile) return
  const prefix = endpoint + '/planaria-profile/'
  const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1/planaria-profile/*' })
  const marker = tabs.find(t => t.url?.startsWith(prefix))?.url?.slice(prefix.length)
  if (!marker || !/^[a-f0-9]{32}$/.test(marker)) throw new Error('missing profile check')
  return marker
}

// Only a non-secret local installation ID leaves Chrome. Compare the primary email inside the extension.
async function checkProfile() {
  if (profile?.email) {
    const user = await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' })
    if (!user.email || user.email.toLowerCase() !== profile.email.toLowerCase()) throw new Error('profile mismatch')
  }
}

async function installationId() {
  return navigator.locks.request('planaria-installation', async () => {
    const saved = await chrome.storage.local.get('installation')
    if (saved.installation) return saved.installation
    const id = crypto.randomUUID()
    await chrome.storage.local.set({ installation: id })
    return id
  })
}

async function originOfTab() {
  await checkProfile()
  const { url } = await chrome.tabs.get(tabId)
  if (!url?.startsWith('https://')) throw new Error()
  return new URL(url).origin
}

async function post(route: string, data: object = {}) {
  const parts = /^(\d{1,5})\.([\w-]{32})$/.exec(code.value.trim())
  if (!controller && (!parts || +parts[1] < 1024 || +parts[1] > 65535)) throw new Error()
  if (!controller) endpoint = 'http://127.0.0.1:' + parts![1]
  const response = await fetch(endpoint + '/' + route, {
    method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { Authorization: 'Bearer ' + (controller || parts![2]), 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, origin: site,
      ...(profile && (route === 'connect' || route === 'share') ? { profileId: profile.id, installation, marker: await profileMarker() } : {})
    }), keepalive: route === 'disconnect'
  })
  if (!response.ok) throw new Error()
  return response.json()
}

function disconnect() {
  if (controller) void post('disconnect').catch(() => {})
  controller = ''
  waiting = undefined
  release?.()
  connected.hidden = true
  message.textContent = t('Disconnected. Start a new task to reconnect.')
}

async function execute(action: TabCommand, approved: boolean): Promise<TabResult> {
  if (await originOfTab() !== site || !controller) throw new Error()
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId }, func: tabAction, args: [site, action, approved, accessReview]
  })
  return result
}

async function finish(job: Job, decision: 'allow' | 'deny' | 'inspect') {
  // Claim immediately before dispatch, so a cancelled or timed-out operation fails closed.
  await post('claim', { id: job.id })
  const result = decision === 'deny' ? { text: 'User declined the action', isError: true } :
    await execute(job.action, decision === 'allow')
  await post('result', { id: job.id, text: result.text, isError: !!result.isError })
  message.textContent = result.isError ? displayError(result.text) : t('Last tool · {name}', { name: job.action.name })
}

async function poll() {
  if (!controller) return
  try {
    if (await originOfTab() !== site || !controller) throw new Error()
    const job: Job = await post('poll')
    if (!controller) return
    if (waiting && waiting.id !== job.id) {
      waiting = undefined
      review.hidden = true
      message.textContent = t('Previous action expired or was cancelled.')
    }
    if (job.action) {
      const action = job.action
      if (action.name === 'click' || action.name === 'fill') {
        const result = await execute(action, false)
        if (!result.approval) {
          await post('claim', { id: job.id })
          await post('result', { id: job.id, text: result.text, isError: true })
          message.textContent = displayError(result.text)
        } else {
          waiting = job
          document.querySelector('#request')!.textContent = action.name === 'click'
            ? t('Click · {label}', { label: result.text }) : t('Fill · {label}', { label: result.text }) + '\n\n' + action.text
          review.hidden = false
          message.textContent = t('Review this action within 45 seconds.')
        }
      } else if (action.name === 'snapshot' || action.name === 'scroll') {
        await finish(job, 'inspect')
      } else throw new Error()
    }
    if (controller) setTimeout(poll, 800)
  } catch { disconnect() }
}

function decide(allow: boolean) {
  if (!waiting) return
  const job = waiting
  waiting = undefined
  review.hidden = true
  void finish(job, allow ? 'allow' : 'deny').catch(disconnect)
}
button('allow').onclick = () => decide(true)
button('deny').onclick = () => decide(false)
button('stop').onclick = disconnect
window.addEventListener('pagehide', disconnect)

check.onclick = async () => {
  check.disabled = code.disabled = true
  panel.hidden = true
  message.textContent = ''
  try {
    profile = undefined
    site = await originOfTab()
    const target = await post('check')
    if (target.origin !== site) throw new Error()
    profile = target.profile
    checkingProfile = target.checkingProfile === true
    await checkProfile()
    await profileMarker()
    live = target.live === true
    accessReview = target.review === true
    if (live) {
      preview = { origin: site, selection: '' }
      document.querySelector('#limits')!.textContent = accessReview
        ? t('Access review for up to 15 minutes. AI can read headings and control labels and scroll. Approve each click here. Text entry is disabled. Page data may reach your AI provider.')
        : t('The agent can read visible headings and control labels and scroll for 15 minutes. Clicks and text entry need your approval here. Page data may reach your AI provider.')
      share.textContent = t('I verified the account · Connect this tab')
    } else {
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: readSelection, args: [] })
      if (result.origin !== site || !result.selection || result.selection.length > 12000) {
        message.textContent = t('Select 1–12,000 characters outside a form on the requested site.')
        return
      }
      preview = result
      document.querySelector('#limits')!.textContent = t('Check the signed-in account. Only share text that may go to your AI provider. Never share credentials or private keys.')
      share.textContent = t('I verified the account · Share this text')
    }
    document.querySelector('#target')!.textContent = (profile
      ? t('Pair this Chrome with {profile}', { profile: profile.name }) + (profile.directory ? ' (' + profile.directory + ')' : '') + ' · '
      : '') + target.productId + ' · ' + site + ' · ' + t('Verify {account}', { account: target.account })
    document.querySelector('pre')!.textContent = preview.selection || t('Live tab access')
    panel.hidden = false
  } catch (e) {
    message.textContent = e instanceof Error && e.message === 'profile mismatch'
      ? t('Chrome account mismatch. Open the linked Chrome profile.')
      : e instanceof Error && e.message === 'missing profile check'
      ? t('Wrong Chrome profile or missing verification page. Keep the Planaria verification tab open in this profile.')
      : t('Check the HTTPS site and code. Only use a code from your own Planaria app.')
  } finally {
    check.disabled = code.disabled = false
  }
}

code.oninput = () => { panel.hidden = true; preview = undefined }
share.onclick = async () => {
  if (!preview) return
  check.disabled = share.disabled = code.disabled = true
  try {
    if (await originOfTab() !== site) throw new Error()
    if (profile) installation = await installationId()
    if (live) {
      await navigator.locks.request('planaria-tab-' + tabId, { ifAvailable: true }, async (lock) => {
        if (!lock) throw new Error()
        controller = (await post('connect')).controller
        if (!controller) throw new Error()
        connected.hidden = false
        panel.hidden = true
        code.value = ''
        document.querySelector('#binding')!.textContent = document.querySelector('#target')!.textContent
        message.textContent = t('Connected. Keep this window open and start the task in Planaria.')
        void poll()
        await new Promise<void>((resolve) => { release = resolve })
      })
    } else {
      await post('share', preview)
      panel.hidden = true
      code.value = ''
      document.querySelector('pre')!.textContent = ''
      preview = undefined
      message.textContent = t('Shared once. Return to Planaria to start the task.')
    }
  } catch {
    message.textContent = t('Check the paired Chrome profile and code, or disconnect the previous task in this tab.')
    check.disabled = share.disabled = code.disabled = false
  }
}

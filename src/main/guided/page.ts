// What the agent sees of a setup page, and its three ways to touch it. It reads the page's accessibility tree, the same
// names a screen reader speaks, so it needs no knowledge of a provider's HTML. The rules in domain/guided.ts are asked
// here, right before each act and with what is on the page at that moment.
import { connectCdp, type Cdp } from '../browser/cdp'
import { isSignIn, onPage, verdict, type Control, type StepPage, type Verdict } from '../domain/guided'

const controls = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'textbox', 'searchbox', 'combobox', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'tab', 'treeitem', 'spinbutton', 'slider'])
interface AXNode { nodeId?: string; parentId?: string; ignored?: boolean; role?: { value: string }; name?: { value: string }; properties?: { name: string; value: { value?: unknown } }[]; backendDOMNodeId?: number }
interface Seen { node: number; control: Control }
export interface Look { address: string; title: string; text: string[]; controls: { ref: string; role: string; name: string; state?: string }[]; signIn?: boolean; outside?: boolean }
export interface Act { ref: string; act: 'click' | 'fill'; value?: string }
/** Fields whose content is the person's. Chromium lists what was typed as plain text below them. */
const typed = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton'])
/** Long numbers are cards, phones or accounts. None of them helps to find a button. */
const numbers = /\d(?:[ -]?\d){7,}/g
const clean = (value: unknown, max: number) => String(value ?? '').replace(/[\p{C}\s]+/gu, ' ').replace(numbers, '(number)').trim().slice(0, max)
/** Where a page is, without what may identify a session. */
const place = (address: string) => { const url = URL.parse(address); return url ? url.origin + url.pathname : '' }

/** How Planaria's own note on the page begins. The agent wrote it, so it need not read it again. */
const hint = 'Planaria · '
const mark = `function (text) {
  const id = 'planaria-guide'
  document.getElementById(id)?.remove()
  document.querySelectorAll('[data-planaria-guide]').forEach(el => { el.style.outline = ''; el.style.outlineOffset = ''; el.removeAttribute('data-planaria-guide') })
  if (!text) return
  const el = this.nodeType === 1 && this !== document.documentElement && this !== document.body ? this : null
  if (el) { el.scrollIntoView({ block: 'center' }); el.style.outline = '4px solid #e5484d'; el.style.outlineOffset = '3px'; el.setAttribute('data-planaria-guide', '') }
  const box = document.createElement('div')
  box.id = id
  box.setAttribute('role', 'status')
  Object.assign(box.style, { position: 'fixed', left: '50%', bottom: '20px', transform: 'translateX(-50%)', maxWidth: '620px', zIndex: '2147483647', padding: '12px 18px', borderRadius: '10px', background: '#1d1d1f', color: '#fff', font: '500 15px/1.5 system-ui, sans-serif', boxShadow: '0 6px 28px rgba(0,0,0,.35)', pointerEvents: 'none' })
  box.textContent = '${hint}' + text
  document.body.append(box)
}`

export class SetupPage {
  private cdp?: Cdp
  private session?: string
  private target?: string
  private seen = new Map<string, Seen>()
  private count = 0
  constructor(private readonly endpoint: string, private readonly page: StepPage, private readonly allowed: string[] = [], private readonly connect = connectCdp) {}

  private send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}) {
    if (!this.cdp || !this.session) throw new Error('The setup window is closed.')
    return this.cdp.send<T>(method, params, this.session)
  }
  /** The tab with this step's page. A provider may open another one, for example for a sign-in. */
  private async attach() {
    this.cdp ??= await this.connect(this.endpoint)
    const { targetInfos } = await this.cdp.send<{ targetInfos: { targetId: string; type: string; url: string }[] }>('Target.getTargets')
    const tabs = targetInfos.filter(t => t.type === 'page' && !t.url.startsWith('devtools:'))
    const tab = tabs.find(t => isSignIn(t.url)) ?? tabs.find(t => t.targetId === this.target && onPage(t.url, this.page)) ?? tabs.find(t => onPage(t.url, this.page)) ?? tabs.find(t => t.targetId === this.target) ?? tabs[0]
    if (!tab) throw new Error('The setup window is closed.')
    if (tab.targetId !== this.target || !this.session) {
      this.session = (await this.cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: tab.targetId, flatten: true })).sessionId
      this.target = tab.targetId
      this.seen.clear()
      await this.send('Accessibility.enable')
    }
    return tab.url
  }
  async open(address = this.page.url) {
    if (!onPage(address, this.page)) throw new Error('This page does not belong to the step.')
    await this.attach()
    this.seen.clear()
    await this.send('Page.navigate', { url: address })
  }
  async address() { return place(await this.attach()) }

  private describe(node: AXNode): Control {
    const property = (name: string) => node.properties?.find(row => row.name === name)?.value.value
    const url = property('url')
    return { role: node.role?.value ?? '', name: clean(node.name?.value, 160),
      ...(typeof url === 'string' ? { href: url } : {}), ...(property('expanded') !== undefined || property('hasPopup') ? { opens: true } : {}) }
  }
  async look(): Promise<Look> {
    const url = await this.attach()
    const base = { address: place(url), title: '', text: [], controls: [] }
    // Where the person proves who they are, there is nothing to read.
    if (isSignIn(url)) return { ...base, signIn: true }
    if (!onPage(url, this.page)) return { ...base, outside: true }
    const { nodes } = await this.send<{ nodes: AXNode[] }>('Accessibility.getFullAXTree')
    this.seen.clear()
    const text: string[] = [], rows: Look['controls'] = []
    let title = '', length = 0
    const byId = new Map(nodes.map(node => [node.nodeId, node]))
    const inField = (node: AXNode) => { for (let up = byId.get(node.parentId); up; up = byId.get(up.parentId)) if (typed.has(up.role?.value ?? '')) return true; return false }
    for (const node of nodes) {
      const role = node.role?.value ?? ''
      const name = clean(node.name?.value, 240)
      if (role === 'RootWebArea') title ||= name
      if (node.ignored || !name && !controls.has(role)) continue
      if (!controls.has(role) && inField(node)) continue
      if (controls.has(role) && node.backendDOMNodeId && rows.length < 220) {
        const property = (key: string) => node.properties?.find(row => row.name === key)?.value.value
        if (property('disabled') === true && !name) continue
        const ref = 'c' + ++this.count
        this.seen.set(ref, { node: node.backendDOMNodeId, control: this.describe(node) })
        const state = [property('disabled') === true && 'disabled', (property('checked') === true || property('checked') === 'true') && 'checked', property('selected') === true && 'selected', property('expanded') === true && 'open', property('required') === true && 'required'].filter(Boolean).join(', ')
        rows.push({ ref, role, name: clean(name, 160) || '(no name)', ...(state ? { state } : {}) })
      } else if (name.startsWith(hint)) continue
      else if ((role === 'heading' || role === 'StaticText' || role === 'alert') && length < 5000 && text.at(-1) !== name) {
        text.push((role === 'heading' ? '# ' : '') + name)
        length += name.length
      }
    }
    return { ...base, title, text, controls: rows }
  }

  private async resolve(ref: string) {
    const seen = this.seen.get(ref)
    if (!seen) throw new Error('This control is no longer there. Look again.')
    const { nodes } = await this.send<{ nodes: AXNode[] }>('Accessibility.getPartialAXTree', { backendNodeId: seen.node, fetchRelatives: false }).catch(() => ({ nodes: [] as AXNode[] }))
    const now = nodes[0] && this.describe(nodes[0])
    if (!now || now.role !== seen.control.role || now.name !== seen.control.name || now.href !== seen.control.href) throw new Error('The page has changed. Look again.')
    const { object } = await this.send<{ object: { objectId: string } }>('DOM.resolveNode', { backendNodeId: seen.node })
    const { result } = await this.send<{ result: { value?: string } }>('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function () { return this.type ?? "" }', returnByValue: true })
    return { node: seen.node, object: object.objectId, control: { ...now, type: String(result.value ?? '') } }
  }
  /** May the agent do this now, and what is it called on the page? */
  async judge({ ref, act, value }: Act): Promise<{ verdict: Verdict; control: Control; host: string }> {
    const url = await this.attach()
    if (isSignIn(url)) return { verdict: 'yours', control: { role: '', name: '' }, host: '' }
    if (!onPage(url, this.page)) return { verdict: 'never', control: { role: '', name: '' }, host: '' }
    const { control } = await this.resolve(ref)
    return { verdict: verdict(this.page, act, control, value, this.allowed), control, host: new URL(url).hostname }
  }
  async perform({ ref, act, value }: Act) {
    const { node, object } = await this.resolve(ref)
    await this.send('DOM.scrollIntoViewIfNeeded', { backendNodeId: node }).catch(() => {})
    if (act === 'fill') {
      await this.send('DOM.focus', { backendNodeId: node })
      await this.send('Runtime.callFunctionOn', { objectId: object, functionDeclaration: 'function () { this.select?.() }' })
      await this.send('Input.insertText', { text: value ?? '' })
      return
    }
    const { model } = await this.send<{ model: { content: number[] } }>('DOM.getBoxModel', { backendNodeId: node })
    const [x1, y1, , , x2, y2] = model.content
    const at = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, ...at, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 })
  }
  /** Circle a control and say on the page what the person does with it. Never on a sign-in page. */
  async show(text: string, ref?: string) {
    const url = await this.attach()
    if (!onPage(url, this.page)) return
    const objectId = ref ? (await this.resolve(ref)).object
      : (await this.send<{ result: { objectId: string } }>('Runtime.evaluate', { expression: 'document.body' })).result.objectId
    await this.send('Runtime.callFunctionOn', { objectId, functionDeclaration: mark, arguments: [{ value: clean(text, 300) }] })
    await this.send('Page.bringToFront').catch(() => {})
  }
  close() { this.cdp?.close(); this.cdp = this.session = undefined }
}

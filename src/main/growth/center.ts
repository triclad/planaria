import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import {
  adPlatformNames, adPlatforms, checkOptions, emptyGrowth, extensionOf, growthStatus, hasLink, lateAfter, lengthOnX, mediaLimit, mediaTypes, networkNames, parseAd, parseDraft, parseMake, parsePost, postProblem,
  type AdAccount, type AdPage, type AdPlatform, type AdTest, type Creative, type GrowthService, type GrowthState, type GrowthStatus, type GrowthView, type MakeJob, type MakeModel, type MakeOption,
  type SocialAccount, type SocialPost
} from '../domain/growth'
import { translate, type Language, type Parameters } from '../domain/language'
import { growthMessages } from '../domain/locales/growth'
import type { Product } from '../domain/model'
import type { McpSignIns, TokenVault } from '../market/sign-ins'
import { digest } from '../release/manifest'
import { SocialAccounts } from './accounts'
import { desks } from './ads'
import * as floniks from './floniks'
import { looksLike, sniff } from './media'
import { publishPost } from './networks'
import { SignedOut } from './signin'
import { ideaPrompt, pageText, readIdeas } from './writer'
import { isRow, services, Told, ToolBox, Unsure, type Call } from './tools'

export interface GrowthHost {
  language(): Language
  product(id: string): Product | undefined
  products(): string[]
  approve(title: string, detail: string, accept?: string): Promise<boolean>
  changed(): void
  signIns: Pick<McpSignIns, 'status' | 'signIn' | 'reopen' | 'cancel' | 'signOut' | 'auth'>
  vault: TokenVault
  /** Opens a page in the Chrome that is linked to this profile. */
  open(url: string): Promise<void>
  /** Stops with a plain message when the profile has no linked Chrome to sign in with. */
  signInReady(): void
  fetch: typeof fetch
  /** Makes a picture fit: at most this many bytes, as a JPEG if asked for. */
  picture(bytes: Buffer, max: number, jpeg: boolean): Buffer | undefined
  /** The public address of the product, if it is online. */
  address?(product: string): string | undefined
  /** Asks the profile's own coding assistant one question. */
  write?(prompt: string): Promise<string>
  tools?(service: GrowthService): Pick<ToolBox, 'call' | 'close'>
  wait?(ms: number): Promise<void>
  now?(): number
}
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const sealName = 'growth-seal'
const unreadable = 'The saved creatives and tests cannot be read. Check the product’s file in the profile growth folder.'

/**
 * Creatives, posts and ad tests, kept per product in the profile's folder. Nothing here is reachable for a coding agent:
 * making something that is paid, posting and starting an ad are asked of the owner each time, in full, before they are sent.
 */
export class GrowthCenter {
  private readonly working = new Map<string, string>()
  private readonly sending = new Set<string>()
  private ticking = false
  private readonly social: SocialAccounts
  private readonly web
  constructor(private root: string, private host: GrowthHost) {
    this.web = { fetch: host.fetch, wait: host.wait ?? pause, now: () => this.now() }
    this.social = new SocialAccounts(root, { ...this.web, vault: host.vault, open: url => host.open(url), changed: () => host.changed() })
  }

  private t(key: string, params?: Parameters) { return translate(this.host.language(), growthMessages, key, params) }
  private now() { return this.host.now?.() ?? Date.now() }
  private product(id: string) {
    const product = this.host.product(id)
    if (!product) throw new Error('Unknown product in this profile')
    return product
  }
  // The same rule as for dashboards: a product added again under an old name starts empty.
  private folder(id: string) { const p = this.product(id); return join(this.root, 'growth', digest(JSON.stringify([p.id, p.repoPath, p.addedAt]))) }
  private state(id: string): GrowthState {
    const path = join(this.folder(id), 'growth.json')
    if (!existsSync(path)) return structuredClone(emptyGrowth)
    let value: unknown
    try { value = JSON.parse(readFileSync(path, 'utf8')) } catch { throw new Error(unreadable) }
    if (!isRow(value) || !Array.isArray(value.creatives) || !Array.isArray(value.posts) || !Array.isArray(value.tests)) throw new Error(unreadable)
    return value as unknown as GrowthState
  }
  private change(id: string, edit: (state: GrowthState) => void) {
    const state = this.state(id), dir = this.folder(id)
    edit(state)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const temp = join(dir, randomUUID() + '.tmp')
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
    renameSync(temp, join(dir, 'growth.json'))
    this.host.changed()
  }

  view(id: string): GrowthView {
    const busy = this.working.get(id), of = (service: GrowthService) => this.host.signIns.status(services[service])
    return { ...this.state(id), accounts: this.social.list(), signIns: { floniks: of('floniks'), meta: of('meta'), tiktok: of('tiktok') }, ...(busy ? { busy } : {}) }
  }
  status(id: string): GrowthStatus { return growthStatus(this.view(id), this.now()) }

  /** Fills in the details of an error in the owner's language. A lost answer stays recognizable. */
  private said(error: unknown): Error {
    if (!(error instanceof Told)) return error as Error
    const message = this.t(error.message, error.params)
    return error instanceof Unsure ? new Unsure(message) : new Error(message)
  }
  private async plainly<T>(work: () => Promise<T>): Promise<T> { try { return await work() } catch (error) { throw this.said(error) } }
  /** One paid or public action per product at a time, so that a second click cannot send the same thing twice. */
  private async once<T>(id: string, name: string, work: () => Promise<T>): Promise<T> {
    if (this.working.has(id)) throw new Error('Wait until the current step is done.')
    this.working.set(id, name)
    this.host.changed()
    try { return await this.plainly(work) } finally { this.working.delete(id); this.host.changed() }
  }
  private async ask(title: string, params: Parameters, lines: (string | undefined | false)[], accept: string) {
    if (!await this.host.approve(this.t(title, params), lines.filter(line => typeof line === 'string').join('\n'), this.t(accept))) throw new Error('Cancelled. Nothing was sent.')
  }

  // Sign-ins to Floniks and the ad platforms

  async signIn(service: GrowthService) {
    this.host.signInReady()
    try { return await this.host.signIns.signIn(services[service]) } finally { this.host.changed() }
  }
  reopen(service: GrowthService) { return this.host.signIns.reopen(services[service]) }
  cancel(service: GrowthService) { return this.host.signIns.cancel(services[service]) }
  async signOut(service: GrowthService) { await this.host.signIns.signOut(services[service]); this.host.changed(); return this.host.signIns.status(services[service]) }

  private async using<T>(service: GrowthService, work: (call: Call) => Promise<T>): Promise<T> {
    const box = this.host.tools?.(service) ?? new ToolBox(service, this.host.signIns.auth(services[service]))
    // Meta asks for one random value per conversation. It says nothing about the owner or the product.
    const talk = service === 'meta' ? { client_conversation_id: randomBytes(15).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 20) } : {}
    try { return await work((tool, args) => box.call(tool, { ...args, ...talk })) } finally { await box.close().catch(() => undefined) }
  }

  // Creatives

  mediaPath(id: string, creative: string) {
    const item = this.state(id).creatives.find(c => c.id === creative)
    if (!item) throw new Error('Choose a creative from the list.')
    return { item, path: join(this.folder(id), 'media', item.id + '.' + extensionOf(item.mime)) }
  }
  private keep(id: string, item: Omit<Creative, 'id' | 'at' | 'bytes'>, write: (path: string) => void): Creative {
    const key = randomUUID(), dir = join(this.folder(id), 'media'), path = join(dir, key + '.' + extensionOf(item.mime))
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    write(path)
    const creative = { ...item, id: key, at: this.now(), bytes: statSync(path).size }
    this.change(id, state => { state.creatives.unshift(creative) })
    return creative
  }

  models(id: string, kind: unknown, reference: unknown): Promise<MakeModel[]> {
    this.product(id)
    return this.plainly(() => this.using('floniks', call => floniks.models(call, kind === 'video' ? 'video' : 'image', reference === true)))
  }
  options(id: string, model: unknown): Promise<MakeOption[]> {
    this.product(id)
    if (typeof model !== 'string' || !/^[A-Za-z0-9_.:-]{1,120}$/.test(model)) throw new Error('Choose a model from the list.')
    return this.plainly(() => this.using('floniks', call => floniks.options(call, model)))
  }

  async make(id: string, input: unknown): Promise<GrowthView> {
    const product = this.product(id), request = parseMake(input), reference = request.reference ? this.mediaPath(id, request.reference) : undefined
    if (reference && reference.item.kind !== 'image') throw new Error('Choose a picture as the starting point.')
    return this.once(id, 'make', async () => this.using('floniks', async call => {
      checkOptions(request.options, await floniks.options(call, request.model))
      const credits = await floniks.quote(call, request), left = await floniks.balance(call).catch(() => undefined)
      await this.ask(request.kind === 'image' ? 'Make a picture with Floniks for {credits} credits?' : 'Make a video with Floniks for {credits} credits?', { credits }, [
        product.name + ' · ' + request.model, Object.entries(request.options).map(([name, value]) => name + ': ' + value).join(', ') || undefined,
        left !== undefined && this.t('You have {credits} credits. Floniks gives them back when it makes nothing.', { credits: left }),
        reference && this.t('The picture “{name}” is put on a public address at Floniks as the starting point.', { name: reference.item.name }),
        '', request.prompt
      ], 'Make it')
      const source = reference && await floniks.publish(call, readFileSync(reference.path), reference.item.mime)
      const job = await floniks.start(call, request, credits, this.now(), source)
      // It is paid from here on. Closing Planaria or losing the connection must not lose the files.
      this.change(id, state => { state.jobs = [job, ...state.jobs ?? []] })
      return this.fetched(id, job, call)
    }))
  }
  /** Brings the files of a task that was paid for earlier. */
  collect(id: string, task: string): Promise<GrowthView> {
    const job = this.state(id).jobs?.find(j => j.task === task)
    if (!job) throw new Error('Choose a creative from the list.')
    return this.once(id, 'make', () => this.using('floniks', call => this.fetched(id, job, call)))
  }
  private async fetched(id: string, job: MakeJob, call: Call) {
    const done = () => this.change(id, state => { state.jobs = state.jobs?.filter(j => j.task !== job.task) })
    let files
    try { files = await floniks.collect(call, job, this.web) } catch (error) { if (error instanceof floniks.TaskFailed) done(); throw error }
    for (const { bytes, mime } of files)
      this.keep(id, { kind: job.kind, mime, origin: 'made', name: job.prompt.split('\n')[0].slice(0, 60), prompt: job.prompt, model: job.model, credits: job.credits }, path => writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' }))
    done()
    return this.view(id)
  }

  /** Copies a picture or video of the owner. The original stays where it is. */
  add(id: string, file: string): GrowthView {
    const type = mediaTypes[extname(file).slice(1).toLowerCase()]
    if (!type) throw new Error('Choose a PNG, JPEG, WebP, MP4 or MOV file.')
    if (statSync(file).size > mediaLimit) throw new Error('Choose a file of up to 100 MB.')
    if (!looksLike(readFileSync(file).subarray(0, 16), type.mime)) throw new Error('This file is not what its name says. Export it again.')
    this.keep(id, { ...type, origin: 'added', name: basename(file).slice(0, 120) }, path => copyFileSync(file, path))
    return this.view(id)
  }

  async remove(id: string, creative: string): Promise<GrowthView> {
    const { item, path } = this.mediaPath(id, creative), state = this.state(id)
    if (state.posts.some(p => p.creative === creative && (p.status === 'scheduled' || p.status === 'sending'))) throw new Error('A scheduled post uses this file. Take the post back first.')
    if (state.tests.some(test => test.creative === creative && test.state === 'unfinished')) throw new Error('An ad test that is not finished uses this file.')
    await this.ask('Delete “{name}”?', { name: item.name }, [this.t('The file is deleted from this computer and cannot be brought back. Posts and ads that already use it keep their copy.')], 'Delete')
    rmSync(path, { force: true })
    this.change(id, state => { state.creatives = state.creatives.filter(c => c.id !== creative); for (const draft of state.drafts ?? []) if (draft.creative === creative) delete draft.creative })
    return this.view(id)
  }

  // Social accounts

  /** Connects an account to this profile and gives it to this product. */
  async connect(id: string, network: unknown): Promise<GrowthView> {
    this.product(id)
    this.host.signInReady()
    const account = await this.plainly(() => this.social.connect(network))
    this.change(id, state => { state.social = [...new Set([...state.social ?? [], account.id])] })
    return this.view(id)
  }
  networks() { return this.social.open() }
  connecting() { return this.social.connecting ?? null }
  reopenConnect() { return this.social.reopen() }
  cancelConnect() { return this.social.cancel() }
  async disconnect(id: string, account: string): Promise<GrowthView> {
    this.product(id)
    const found = this.social.list().find(a => a.id === account)
    if (!found) throw new Error('Choose the accounts from the list.')
    if (this.host.products().some(p => this.state(p).posts.some(post => post.account === account && post.status === 'scheduled'))) throw new Error('Take back the scheduled posts of this account first.')
    await this.ask('Disconnect {name}?', { name: networkNames[found.network] + ' · ' + found.name }, [this.t('Its sign-in is deleted from this computer, for every product of this profile. Posts stay public.')], 'Disconnect')
    this.social.remove(account)
    return this.view(id)
  }
  /** Which of the profile's accounts belong to this product is the owner's choice. */
  link(id: string, chosen: unknown): GrowthView {
    const accounts = this.social.list()
    if (!Array.isArray(chosen) || !chosen.every(key => accounts.some(a => a.id === key))) throw new Error('Choose the accounts from the list.')
    this.change(id, state => { state.social = [...new Set(chosen as string[])] })
    return this.view(id)
  }

  // Posts

  /** Three drafts from what the product says about itself. Nothing is posted: the owner edits one and sends it like any other. */
  async suggest(id: string, input: unknown): Promise<GrowthView> {
    const product = this.product(id), state = this.state(id), note = typeof input === 'string' ? input.trim().slice(0, 500) : '', { write } = this.host
    const networks = [...new Set(this.social.list().filter(a => state.social?.includes(a.id)).map(a => a.network))]
    if (!networks.length) throw new Error('Choose at least one account.')
    if (!write) throw new Error('Install Claude Code or Codex first. One of them writes the suggestions.')
    return this.once(id, 'write', async () => {
      const address = this.host.address?.(id)
      const page = address ? await this.host.fetch(address, { signal: AbortSignal.timeout(15_000) }).then(r => r.ok ? r.text() : '', () => '') : ''
      const readme = join(product.repoPath, 'README.md'), about = existsSync(readme) && statSync(readme).size < 200_000 ? readFileSync(readme, 'utf8').slice(0, 3000) : ''
      const source = [pageText(page), about].filter(text => text.trim()).join('\n\n')
      if (!source && !note) throw new Error('Planaria found no text about this product. Write in one sentence what the post is about.')
      const answer = await write(ideaPrompt({ name: product.name, address, source, networks, note, language: this.host.language(), earlier: state.posts.filter(p => p.status === 'sent').slice(0, 5).map(p => p.text) }))
      const ideas = readIdeas(answer, networks)
      if (!ideas.length) throw new Error('The answer could not be used. Try again.')
      this.change(id, next => { next.ideas = ideas })
      return this.view(id)
    })
  }

  /** A mark over everything that was approved, with a key that only Planaria can read. Whoever edits the file cannot make one. */
  private seal(product: string, post: SocialPost, bytes: Buffer | undefined) {
    let key = this.host.vault.get(sealName)
    if (!key) { key = randomBytes(32).toString('base64url'); this.host.vault.set(sealName, key) }
    return createHmac('sha256', key).update(JSON.stringify([product, post.id, post.account, post.text, post.due, bytes ? createHash('sha256').update(bytes).digest('hex') : ''])).digest('hex')
  }
  private sealed(product: string, post: SocialPost, bytes: Buffer | undefined) {
    const mark = Buffer.from(this.seal(product, post, bytes)), given = Buffer.from(post.seal ?? '')
    return mark.length === given.length && timingSafeEqual(mark, given)
  }
  private savePost(id: string, key: string, more: Partial<SocialPost>) { this.change(id, state => { state.posts = state.posts.map(p => p.id === key ? { ...p, ...more } : p) }) }

  async post(id: string, input: unknown): Promise<GrowthView> {
    const request = parsePost(input, this.now()), linked = this.state(id).social ?? [], all = this.social.list(), { when } = request
    const accounts = request.accounts.map(key => linked.includes(key) && all.find(a => a.id === key) || (() => { throw new Error('Choose the accounts of this product from the list.') })())
    return this.send(id, accounts, request.text, request.creative, when.mode === 'at' ? when.at : undefined)
  }
  /** Keeps a post that is not finished, or changes one that was kept. Nothing leaves this computer. */
  saveDraft(id: string, input: unknown, key?: unknown): GrowthView {
    const draft = parseDraft(input), known = this.state(id).drafts ?? []
    if (key !== undefined && !known.some(d => d.id === key)) throw new Error('This draft is gone.')
    if (key === undefined && known.length >= 200) throw new Error('Clear some drafts first.')
    if (draft.creative) this.mediaPath(id, draft.creative)
    const next = { ...draft, id: key as string ?? randomUUID(), at: this.now() }
    this.change(id, state => { state.drafts = [next, ...(state.drafts ?? []).filter(d => d.id !== next.id)] })
    return this.view(id)
  }
  removeDraft(id: string, key: unknown): GrowthView {
    this.change(id, state => { state.drafts = (state.drafts ?? []).filter(d => d.id !== key) })
    return this.view(id)
  }
  /** Sends a post that did not go out, after its own question. */
  async resend(id: string, key: string): Promise<GrowthView> {
    const post = this.state(id).posts.find(p => p.id === key), account = post && this.social.list().find(a => a.id === post.account)
    if (!post || post.status !== 'missed' && post.status !== 'error') throw new Error('Only a post that did not go out can be sent again.')
    if (!account) throw new Error('This account is no longer connected.')
    return this.send(id, [account], post.text, post.creative, undefined, key)
  }
  private send(id: string, accounts: SocialAccount[], words: string, creative: string | undefined, at: number | undefined, replaces?: string) {
    const product = this.product(id), media = creative ? this.mediaPath(id, creative) : undefined
    for (const account of accounts) {
      const problem = postProblem(account, words, media?.item)
      if (problem) throw new Error(this.t(problem.text, problem.params))
    }
    const on = (...networks: string[]) => accounts.some(a => networks.includes(a.network)), viaFloniks = !!media && on('threads', 'instagram')
    if (viaFloniks && this.host.signIns.status(services.floniks) !== 'signed-in') throw new Error('Threads and Instagram fetch files from a public address. Sign in to Floniks first, on the Creatives page.')
    return this.once(id, 'post', async () => {
      await this.ask(at === undefined ? 'Post to {count} accounts now?' : 'Schedule this post for {count} accounts?', { count: accounts.length }, [
        product.name, ...accounts.map(a => networkNames[a.network] + ' · ' + a.name),
        at === undefined ? this.t('It is public at once.') : this.t('Goes out by itself at {time}, if this profile is open in Planaria and the computer is awake.', { time: new Date(at).toLocaleString(this.host.language()) }),
        media && this.t('With “{name}”', { name: media.item.name }) + (media.item.origin === 'made' ? ' · ' + this.t('marked as made with AI where the network has a label') : ''),
        on('x') && this.t(hasLink(words) ? 'X charges Planaria’s developer account about $0.20 for a post with a link.' : 'X charges Planaria’s developer account about $0.015.'),
        on('x') && lengthOnX(words) > 280 && this.t('Longer than 280 characters: X takes it only from Premium accounts.'),
        on('youtube') && this.t('YouTube: public, and not made for children. The first line becomes the title.'),
        viaFloniks && this.t('Threads and Instagram: the file is put on a public address at Floniks, where they fetch it.'),
        '', words
      ], at === undefined ? 'Post now' : 'Schedule')
      const bytes = media && readFileSync(media.path)
      const posts = accounts.map((a): SocialPost => {
        const post: SocialPost = { id: randomUUID(), account: a.id, accountName: a.name, network: a.network, text: words, at: this.now(), due: at ?? this.now(), status: at === undefined ? 'sending' : 'scheduled', ...(creative ? { creative } : {}) }
        return { ...post, seal: this.seal(id, post, bytes) }
      })
      if (at === undefined) for (const post of posts) this.sending.add(post.id)
      this.change(id, state => { state.posts = [...posts, ...state.posts.filter(p => p.id !== replaces)] })
      if (at === undefined) {
        const problems: string[] = []
        for (const post of posts) { const why = await this.deliver(id, post); if (why) problems.push(networkNames[post.network] + ' · ' + post.accountName + ': ' + why) }
        if (problems.length) throw new Error(problems.join('\n'))
      }
      return this.view(id)
    })
  }

  /** Sends one approved post, once. Returns what went wrong. */
  private async deliver(id: string, post: SocialPost): Promise<string | undefined> {
    this.sending.add(post.id)
    try {
      // Written down before the first request: after a crash it is shown as unclear and not sent again.
      this.savePost(id, post.id, { status: 'sending' })
      const account = this.social.list().find(a => a.id === post.account)
      if (!account) throw new Error('This account is no longer connected.')
      const media = post.creative ? this.mediaPath(id, post.creative) : undefined, bytes = media && readFileSync(media.path)
      if (!this.sealed(id, post, bytes)) throw new Error('This post changed after you approved it. Nothing was sent.')
      const picture = (max: number, jpeg = false) => {
        if (bytes!.length <= max && !(jpeg && media!.item.mime !== 'image/jpeg')) return { bytes: bytes!, mime: media!.item.mime }
        const smaller = this.host.picture(bytes!, max, jpeg)
        if (!smaller) throw new Error('This picture cannot be converted. Export it as PNG or JPEG and add it again.')
        return { bytes: smaller, mime: sniff(smaller) ?? 'image/jpeg' }
      }
      const sent = await publishPost(account.network, this.web, await this.social.secret(account), account.remote, { text: post.text, ...(media ? { media: {
        kind: media.item.kind, made: media.item.origin === 'made', mime: media.item.mime, bytes: bytes!, picture,
        address: jpeg => { const file = media.item.kind === 'image' ? picture(8_000_000, jpeg) : { bytes: bytes!, mime: media.item.mime }; return this.using('floniks', call => floniks.publish(call, file.bytes, file.mime)) }
      } } : {}) })
      this.savePost(id, post.id, { status: 'sent', at: this.now(), error: undefined, ...(sent.url ? { url: sent.url } : {}) })
    } catch (error) {
      if (error instanceof SignedOut) this.social.expire(post.account)
      const why = this.t(this.said(error).message)
      this.savePost(id, post.id, { status: error instanceof Unsure ? 'unknown' : 'error', error: why })
      return why
    } finally { this.sending.delete(post.id) }
  }

  /** Sends what is due. Called again and again while Planaria is open; never sends late, twice or anything that was not approved. */
  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      for (const id of this.host.products()) {
        let posts: SocialPost[]
        try { posts = this.state(id).posts } catch { continue }
        for (const post of posts) {
          if (post.status === 'sending' && !this.sending.has(post.id)) this.savePost(id, post.id, { status: 'unknown' })
          if (post.status !== 'scheduled' || post.due > this.now()) continue
          if (this.now() - post.due > lateAfter) this.savePost(id, post.id, { status: 'missed' })
          // The owner may have taken it back while an earlier one was sent.
          else if (this.state(id).posts.some(p => p.id === post.id && p.status === 'scheduled')) await this.deliver(id, post)
        }
      }
    } finally { this.ticking = false }
  }
  /** Takes a waiting post back, or clears one that did not go out from the list. Nothing public changes. */
  unschedule(id: string, key: string): GrowthView {
    const post = this.state(id).posts.find(p => p.id === key)
    if (!post || post.status === 'sending' || post.status === 'sent') throw new Error('Only a post that is still waiting can be taken back.')
    this.change(id, state => { state.posts = state.posts.filter(p => p.id !== key) })
    return this.view(id)
  }

  // Ads

  private desk(platform: AdPlatform) { return desks[platform](this.web) }
  private platform(value: unknown): AdPlatform { const found = adPlatforms.find(p => p === value); if (!found) throw new Error('Choose one of the listed options.'); return found }
  adPlaces(id: string, input: unknown): Promise<{ accounts: AdAccount[]; pages: AdPage[] }> {
    this.product(id)
    const platform = this.platform(input)
    return this.plainly(() => this.using(platform, call => this.desk(platform).places(call)))
  }
  async linkAds(id: string, input: unknown, account: unknown, page: unknown): Promise<GrowthView> {
    const platform = this.platform(input), { accounts, pages } = await this.adPlaces(id, platform), a = accounts.find(x => x.id === account), p = pages.find(x => x.id === page && (!x.account || x.account === account))
    if (!a || !p) throw new Error('Choose the ad account and the page from the list.')
    if (!a.ready) throw new Error(a.why ?? 'This ad account is not active.')
    this.change(id, state => { state.ads = { ...state.ads, [platform]: { account: a, page: p } } })
    return this.view(id)
  }
  private test(id: string, key: string) {
    const test = this.state(id).tests.find(t => t.id === key)
    if (!test) throw new Error('Choose a test from the list.')
    return test
  }
  private saveTest(id: string, key: string, more: Partial<AdTest>) { this.change(id, state => { state.tests = state.tests.map(t => t.id === key ? { ...t, ...more } : t) }) }
  private money(test: Pick<AdTest, 'currency'>, value: number) { return test.currency + ' ' + value.toLocaleString(this.host.language(), { maximumFractionDigits: 2 }) }

  /** Makes everything switched off. Nothing is spent until startTest() is approved on its own. */
  async createTest(id: string, input: unknown): Promise<GrowthView> {
    const request = parseAd(input), place = this.state(id).ads?.[request.platform]
    if (!place) throw new Error('Choose the ad account and the page of this product first.')
    if (request.platform === 'tiktok' && this.mediaPath(id, request.creative).item.kind !== 'video') throw new Error('TikTok needs a video.')
    if (place.account.offset === 1 && !Number.isInteger(request.budget)) throw new Error('This currency has no cents. Enter a whole amount.')
    const test: AdTest = { ...request, id: randomUUID(), at: this.now(), account: place.account.id, currency: place.account.currency, offset: place.account.offset, made: {}, state: 'unfinished' }
    return this.build(id, test, true)
  }
  async finishTest(id: string, key: string): Promise<GrowthView> {
    const test = this.test(id, key)
    if (test.state !== 'unfinished') return this.view(id)
    return this.build(id, test, false)
  }
  private build(id: string, test: AdTest, fresh: boolean) {
    const product = this.product(id), place = this.state(id).ads?.[test.platform], media = this.mediaPath(id, test.creative), service = adPlatformNames[test.platform], tiktok = test.platform === 'tiktok'
    if (!place || place.account.id !== test.account) throw new Error('This test belongs to another ad account. Choose that account again first.')
    if (tiktok && !test.made.video && this.host.signIns.status(services.floniks) !== 'signed-in') throw new Error('TikTok fetches the video from a public address. Sign in to Floniks first, on the Creatives page.')
    return this.once(id, 'ad', async () => {
      await this.ask('Prepare this ad test at {service}? Nothing is spent yet.', { service }, [
        product.name + ' · ' + place.account.name + ' · ' + place.page.name, test.name, test.headline || undefined, test.link, test.countries.join(', '),
        this.t('At most {budget} over {days} days. You approve the start separately.', { budget: this.money(test, test.budget), days: test.days }),
        this.t('With “{name}”', { name: media.item.name }),
        tiktok && this.t('The video is put on a public address at Floniks, where TikTok fetches it.'),
        tiktok && this.t('TikTok fixes the last day now: starting later makes the test shorter.'),
        tiktok && media.item.origin === 'made' && this.t('Turn on TikTok’s label for AI content yourself in Ads Manager before you start.'),
        '', test.text
      ], 'Prepare')
      if (fresh) this.change(id, state => { state.tests.unshift(test) })
      let made = { ...test.made }
      const problem = await this.using(test.platform, call => this.desk(test.platform).build(call, {
        test, page: place.page, media, made: () => made, keep: more => { made = { ...made, ...more }; this.saveTest(id, test.id, { made }) }, ends: at => this.saveTest(id, test.id, { ends: at }),
        address: () => this.using('floniks', call => floniks.publish(call, readFileSync(media.path), media.item.mime))
      }))
      this.saveTest(id, test.id, { state: 'paused' })
      if (problem) throw new Told('{service} said: {reason}', { service, reason: problem })
      return this.view(id)
    })
  }

  /** The step that spends. It names the most it can cost and the day it ends. */
  async startTest(id: string, key: string): Promise<GrowthView> {
    const product = this.product(id), test = this.test(id, key), { campaign, adSet, ad } = test.made, service = adPlatformNames[test.platform]
    if (test.state !== 'paused' || !campaign || !adSet || !ad) throw new Error('Prepare the test first.')
    // A test that ran before keeps its end: starting again must not add days.
    const ends = test.ends ?? this.now() + test.days * 86400_000
    if (ends <= this.now()) throw new Error('This test is over. Make a new one.')
    return this.once(id, 'ad', async () => {
      await this.ask('Start spending up to {budget}?', { budget: this.money(test, test.budget) }, [
        product.name + ' · ' + service + ' · ' + test.name, test.link, test.countries.join(', '),
        this.t('{service} charges the payment method of the ad account. The test ends on {day}.', { service, day: new Date(ends).toLocaleString(this.host.language()) }),
        this.t('Your stop line: {stop} per click. Planaria shows when it is crossed; you press Pause.', { stop: this.money(test, test.stop) })
      ], 'Start and spend')
      const started = () => this.saveTest(id, key, { state: 'started', results: undefined })
      let live = false
      try {
        await this.using(test.platform, call => this.desk(test.platform).start(call, test, ends, () => { live = true; this.saveTest(id, key, { ends }) }))
        started()
      } catch (error) {
        // From live() on the platform may spend. It counts as started even when an answer is lost.
        if (live && error instanceof Unsure) started()
        else if (live && !test.ends) this.saveTest(id, key, { ends: undefined })
        throw error
      }
      return this.view(id)
    })
  }
  /** Stops spending. Needs no question. */
  async pauseTest(id: string, key: string): Promise<GrowthView> {
    const test = this.test(id, key)
    if (!test.made.campaign) throw new Error('Prepare the test first.')
    return this.once(id, 'ad', async () => {
      await this.using(test.platform, call => this.desk(test.platform).pause(call, test))
      this.saveTest(id, key, { state: 'paused' })
      return this.view(id)
    })
  }
  async readTest(id: string, key: string): Promise<GrowthView> {
    const test = this.test(id, key)
    if (!test.made.campaign) throw new Error('Prepare the test first.')
    return this.once(id, 'read', async () => {
      const { results, running } = await this.using(test.platform, call => this.desk(test.platform).read(call, test))
      // The platform's own state wins over what was asked for here, for example after a change in its ads manager.
      const state = running === true ? 'started' as const : running === false && test.state === 'started' ? 'paused' as const : test.state
      this.saveTest(id, key, { results: { at: this.now(), ...results }, state })
      return this.view(id)
    })
  }
}

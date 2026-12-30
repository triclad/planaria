import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkOptions, lengthOnX, minorUnits, networkNotes, networks, parseAd, parseMake, parsePost, postProblem, testVerdict, type AdTest, type NetworkId } from '../src/main/domain/growth'
import { growthMessages } from '../src/main/domain/locales/growth'
import { GrowthCenter, type GrowthHost } from '../src/main/growth/center'
import { linkMarks, publishPost, whoami, type Outgoing, type Secret } from '../src/main/growth/networks'
import { newKey } from '../src/main/growth/signin'
import { lost, ToolBox, Unsure } from '../src/main/growth/tools'
import { assistant, ideaPrompt, pageText, readIdeas } from '../src/main/growth/writer'
import { McpCallError } from '../src/main/market/mcp-client'
import { handle } from '../relay/worker.mjs'

const now = Date.parse('2026-03-02T10:00:00Z'), day = 86400_000
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]), mp4 = Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from('ftypisom'), Buffer.alloc(40)])
const json = (value: unknown, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers })
const image = { kind: 'image', model: 'paper_one', prompt: 'A paper kite over a quiet bay', options: { image_size: '1K' } }
const ad = { platform: 'meta', name: 'Kite test', link: 'https://kite.example/', text: 'Fly this weekend', headline: 'Paper kites', countries: ['SG'], budget: 200, days: 7, stop: 1.5 }
const origin = 'https://connect.planaria.dev', did = 'did:plc:papkite234567abcdefghijk', server = 'https://amanita.us-east.host.bsky.network'
const relayEnv = { ORIGIN: origin, STATE_KEY: 'relay-state-key', X_ID: 'x-app', X_SECRET: 'x-app-secret', THREADS_ID: 'th-app', THREADS_SECRET: 'th-app-secret', LINKEDIN_ID: 'li-app', LINKEDIN_SECRET: 'li-app-secret', BLUESKY_KEY: JSON.stringify({ ...newKey(), kid: 'k1' }) }
const claims = (token: string) => token.split('.').slice(0, 2).map(p => JSON.parse(Buffer.from(p, 'base64url').toString())) as Record<string, any>[]
const signed = (token: string, jwk: any) => { const [h, b, s] = token.split('.'); return verify('sha256', Buffer.from(h + '.' + b), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')) }
/** Bluesky's side: each proof must be signed, name the address and hold the number that the server gave. */
const proven = (url: string, init: RequestInit | undefined, access?: string) => {
  const token = new Headers(init?.headers).get('dpop')!, [head, body] = claims(token)
  expect([signed(token, head.jwk), head.jwk.d, body.htu, body.htm]).toEqual([true, undefined, url.split('?')[0], init?.method ?? 'GET'])
  if (access) expect([body.ath, new Headers(init?.headers).get('authorization')]).toEqual([createHash('sha256').update(access).digest('base64url'), 'DPoP ' + access])
  return body.nonce === 'n1' ? undefined : json({ error: 'use_dpop_nonce' }, access ? 401 : 400, { 'dpop-nonce': 'n1', 'www-authenticate': 'DPoP error="use_dpop_nonce"' })
}
type Answers = Record<string, (args: Record<string, unknown>) => unknown>

const floniks: Answers = {
  list_model_aliases: args => ({ items: [{ id: 'paper_one', name: 'Paper One', type: args.type, description: 'Quiet pictures', default_credit_cost: 40 }] }),
  get_model_params: () => ({ modelId: 'paper_one', parameters: { basic: [{ name: 'image_size', type: 'string', default: '1K', enum: ['1K', '2K'] }, { name: 'seed', type: 'integer' }] } }),
  quote_single_task: () => ({ creditCost: 40, isEstimate: true }), get_credit_balance: () => ({ subscription_credit: 100, onetime_purchase_credit: 23 }),
  upload_image: () => ({ url: 'https://files.floniks.example/up.jpg' }), upload_video: () => ({ url: 'https://files.floniks.example/up.mp4' }),
  single_task: () => ({ taskId: 'task-1', creditCost: 40 }),
  get_task: () => ({ status: 2000, terminal: true, progress: 100, outputs: [{ media_file_type: 'image', media_file: [{ id: '1', url: 'https://files.floniks.example/made.jpg', mimeType: 'image/jpeg' }] }] })
}
function setup(more: { answers?: Answers; approve?: boolean; signedOut?: string[]; fetch?: (url: string, init?: RequestInit) => Response | Promise<Response> | undefined; root?: string; vault?: Map<string, string> } = {}) {
  const root = more.root ?? mkdtempSync(join(tmpdir(), 'growth-')), asked: string[] = [], calls: [string, Record<string, unknown>][] = [], web: { url: string; init?: RequestInit }[] = [], vault = more.vault ?? new Map<string, string>()
  const state = { approve: more.approve ?? true, now }, answers: Answers = { ...floniks, ...more.answers }
  /** The network's page: the owner agrees, and the browser follows the way back through the relay to this computer. */
  const agree = async (address: string) => {
    const url = new URL(address), id = url.hostname === 'x.com' ? 'x' : url.hostname === 'bsky.social' ? 'bluesky' : 'threads'
    if (id === 'bluesky') expect([...url.searchParams.keys()]).toEqual(['client_id', 'request_uri'])
    const given = id === 'bluesky' ? kept.state : url.searchParams.get('state')!
    const answer = await handle(new Request(origin + '/callback/' + id + '?' + new URLSearchParams({ code: 'the-code', state: given, ...(id === 'bluesky' ? { iss: 'https://bsky.social' } : {}) })), relayEnv)
    expect(answer.status).toBe(302)
    void fetch(answer.headers.get('location')!)
  }
  const kept = { state: '' }
  const host: GrowthHost = {
    language: () => 'en', product: id => id === 'kite' ? { id, name: 'Kite', repoPath: '/x', addedAt: 'then' } as never : undefined, products: () => ['kite'],
    approve: async (title, detail) => { asked.push(title + '\n' + detail); return state.approve }, changed: () => {},
    vault: { get: k => vault.get(k), set: (k, v) => { vault.set(k, v) }, remove: k => { vault.delete(k) } }, open: async address => { await agree(address) }, picture: (bytes, max) => bytes.length <= max ? Buffer.concat([jpeg]) : undefined,
    signIns: { status: (s: { name: string }) => more.signedOut?.some(x => s.name.includes(x)) ? 'signed-out' : 'signed-in' } as never, signInReady: () => {}, now: () => state.now, wait: async () => {},
    fetch: async (input, init) => {
      const url = String(input)
      web.push({ url, init })
      if (url.startsWith(origin)) return handle(new Request(url, init), relayEnv, host.fetch)
      const own = await more.fetch?.(url, init)
      if (own) return own
      if (url.includes('files.floniks.example')) return new Response(new Uint8Array(jpeg))
      if (url.startsWith('https://bsky.social/oauth/')) {
        const again = proven(url, init), form = Object.fromEntries(new URLSearchParams(String(init?.body)))
        if (again) return again
        expect(claims(form.client_assertion)[1]).toMatchObject({ iss: form.client_id, aud: 'https://bsky.social' })
        if (url.endsWith('/par')) { kept.state = form.state; return json({ request_uri: 'urn:request:1' }, 201) }
        return json({ access_token: 'session-pass', refresh_token: 'session-again', token_type: 'DPoP', expires_in: 1800, sub: did })
      }
      if (url.startsWith('https://plc.directory/')) return json({ id: did, service: [{ id: '#atproto_pds', serviceEndpoint: server }] })
      if (url.startsWith(server)) { const again = proven(url, init, 'session-pass'); if (again) return again }
      if (url.includes('getSession')) return json({ did, handle: 'kite.example' })
      if (url.includes('uploadBlob')) return json({ blob: { $type: 'blob', ref: { $link: 'x' }, mimeType: 'image/jpeg', size: 44 } })
      if (url.includes('createRecord')) return json({ uri: 'at://did:plc:papkite234567abcdefghijk/app.bsky.feed.post/3kabc', cid: 'c' })
      return json({ completion_token: 'token' })
    },
    tools: () => ({ close: async () => {}, call: async (tool, args) => { calls.push([tool, args]); const answer = answers[tool]; if (!answer) throw new Error('No stand-in for ' + tool); return answer(args) } })
  }
  return { center: new GrowthCenter(root, host), host, asked, calls, web, state, root, vault, answers }
}
const meta: Answers = {
  ads_get_ad_accounts: () => ({ ad_accounts: [{ ad_account_id: '100', ad_account_name: 'Kite ads', account_status: 'ACTIVE', is_ads_mcp_enabled: true, has_payment_method: true, currency: 'USD', currency_offset: 100 },
    { ad_account_id: '101', ad_account_name: 'Empty', account_status: 'ACTIVE', is_ads_mcp_enabled: true, has_payment_method: false, currency: 'USD', currency_offset: 100 }] }),
  ads_get_user_pages: () => ({ pages: [{ page_id: '200', page_name: 'Kite page' }] }),
  ads_create_upload_url: () => ({ upload_url: 'https://rupload.facebook.com/x', upload_headers: { Authorization: 'OAuth short' } }),
  ads_finalize_upload: () => ({ hash: 'abc123' }), ads_create_creative: () => ({ creative_id: '300' }), ads_create_campaign: () => ({ campaign_id: '400' }),
  ads_create_ad_set: () => ({ ad_set_id: '500' }), ads_create_ad: () => ({ ad_id: '600' }), ads_update_entity: () => ({ success: true }), ads_activate_entity: () => ({ success: true })
}
async function withCreative(kit: ReturnType<typeof setup>, origin: 'made' | 'added' = 'made', video = false) {
  if (origin === 'made' && !video) return (await kit.center.make('kite', image)).creatives[0].id
  const file = join(kit.root, video ? 'kite.mp4' : 'kite.jpg'); writeFileSync(file, video ? mp4 : jpeg)
  return kit.center.add('kite', file).creatives[0].id
}
const bluesky = async (kit: ReturnType<typeof setup>) => (await kit.center.connect('kite', 'bluesky')).accounts.at(-1)!.id
const posted = (kit: ReturnType<typeof setup>) => kit.web.filter(w => w.url.includes('createRecord') && claims(new Headers(w.init?.headers).get('dpop')!)[1].nonce)

describe('rules', () => {
  it('takes only complete requests with options that the model lists', () => {
    expect(parseMake(image)).toEqual(image)
    for (const bad of [{ ...image, prompt: ' ' }, { ...image, kind: 'audio' }, { ...image, reference: '../x' }, { ...image, model: 'a b' }, { ...image, options: { x: {} } }, { ...image, options: undefined }]) expect(() => parseMake(bad)).toThrow()
    const listed = [{ name: 'image_size', about: '', choices: ['1K', '2K'] }]
    expect(checkOptions({ image_size: '2K' }, listed)).toEqual({ image_size: '2K' })
    for (const bad of [{ image_size: '9K' }, { quality: 'high' }] as Record<string, string>[]) expect(() => checkOptions(bad, listed)).toThrow()
  })
  it('knows what each network needs before sending', () => {
    const on = (network: NetworkId) => ({ network })
    expect(postProblem(on('instagram'), 'Hi')?.text).toContain('picture or a video')
    expect(postProblem(on('youtube'), 'Hi', { kind: 'image' })?.text).toContain('needs a video')
    expect(postProblem(on('bluesky'), 'x'.repeat(301))?.params.limit).toBe(300)
    expect(postProblem(on('bluesky'), '👨‍👩‍👧'.repeat(300))).toBeUndefined()
    expect(postProblem({ network: 'x', expired: true }, 'Hi')?.text).toContain('again')
    expect(postProblem(on('x'), 'Hi')).toBeUndefined()
    expect([lengthOnX('abc'), lengthOnX('放风筝'), lengthOnX('See https://kite.example/a/very/long/address/that/goes/on')]).toEqual([3, 6, 27])
  })
  it('takes a post only for a time ahead', () => {
    const accounts = ['a'.repeat(16)]
    expect(parsePost({ accounts, text: 'Hello', when: { mode: 'at', at: now + day } }, now).when).toEqual({ mode: 'at', at: now + day })
    for (const when of [{ mode: 'at', at: now - 1 }, { mode: 'queue' }, undefined]) expect(() => parsePost({ accounts, text: 'Hello', when }, now)).toThrow()
  })
  it('checks an ad, and lets only the owner’s own number decide', () => {
    const creative = '0'.repeat(8) + '-0000-0000-0000-' + '0'.repeat(12)
    expect(parseAd({ ...ad, creative })).toMatchObject({ budget: 200, stop: 1.5 })
    for (const bad of [{ link: 'http://kite.example' }, { budget: 0 }, { budget: Infinity }, { budget: '200' }, { days: 31 }, { countries: ['Singapore'] }, { countries: [] }, { stop: -1 }, { platform: 'other' }, { headline: '' }]) expect(() => parseAd({ ...ad, creative, ...bad })).toThrow()
    expect(parseAd({ ...ad, creative, platform: 'tiktok', headline: undefined }).headline).toBe('')
    for (const text of ['x'.repeat(101), 'Fly 🪁']) expect(() => parseAd({ ...ad, creative, platform: 'tiktok', text })).toThrow('TikTok')
    expect([minorUnits(19.99, 100), minorUnits(2000, 1)]).toEqual([1999, 2000])
    const test = (spent: number, clicks: number) => testVerdict({ ...ad, state: 'started', ends: now + day, results: { at: now, spent, clicks } } as AdTest, now).verdict
    expect([test(5, 10), test(90, 30), test(30, 30), test(20, 0), test(3, 0)]).toEqual(['waiting', 'stop', 'go', 'stop', 'waiting'])
  })
  it('has both translations for everything it can say', () => {
    const tokens = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
    for (const [key, pair] of Object.entries(growthMessages)) for (const value of pair) { expect(value.trim(), key).not.toBe(''); expect(tokens(value), key).toEqual(tokens(key)) }
    const read = (file: string) => readFileSync(join(__dirname, '..', 'src', file), 'utf8')
    const said = ['main/domain/growth.ts', ...readdirSync(join(__dirname, '..', 'src/main/growth')).map(f => 'main/growth/' + f)].flatMap(file => [...read(file).matchAll(/(?:new (?:Error|Told|SignedOut|TaskFailed|Unsure)|\bfail|\bask|this\.t)\((?:[^'()]*(?:\([^()]*\))?[^'()]*\? )?'([^']+)'(?: : '([^']+)')?/g)].flatMap(m => m.slice(1).filter(Boolean)))
    const shown = [...read('renderer/src/Growth.tsx').matchAll(/\bt\((?:[^'()]*\? )?'([^']+)'(?: : '([^']+)')?/g)].flatMap(m => m.slice(1).filter(Boolean))
    expect(said.length).toBeGreaterThan(80)
    for (const text of [...said, ...shown, ...Object.values(networkNotes)]) expect(growthMessages[text], text).toBeDefined()
  })
})

describe('creatives', () => {
  it('asks with the exact credits, then keeps the files with the product', async () => {
    const kit = setup(), view = await kit.center.make('kite', image)
    expect(kit.asked).toHaveLength(1)
    expect(kit.asked[0]).toMatch(/for 40 credits\?[\s\S]*123 credits/)
    expect(kit.asked[0]).toContain(image.prompt)
    expect(kit.calls.find(([tool]) => tool === 'single_task')![1]).toMatchObject({ modelId: 'paper_one', modelType: 'text_to_image', parameters: { image_size: '1K' } })
    expect(view).toMatchObject({ creatives: [{ credits: 40, origin: 'made' }], jobs: [] })
    expect(readFileSync(kit.center.mediaPath('kite', view.creatives[0].id).path)).toEqual(jpeg)
  })
  it('lists the models and choices that Floniks has', async () => {
    const { center } = setup()
    expect(await center.models('kite', 'image', false)).toEqual([{ id: 'paper_one', name: 'Paper One', about: 'Quiet pictures', credits: 40 }])
    expect(await center.options('kite', 'paper_one')).toEqual([{ name: 'image_size', about: '', choices: ['1K', '2K'], value: '1K' }])
  })
  it('pays nothing without a yes, a price or a listed choice', async () => {
    const paid = (kit: ReturnType<typeof setup>) => kit.calls.some(([tool]) => tool === 'single_task' || tool === 'upload_image')
    const no = setup({ approve: false }), free = setup({ answers: { quote_single_task: () => ({ notice: 'unknown' }) } }), odd = setup()
    await expect(no.center.make('kite', image)).rejects.toThrow('Nothing was sent')
    await expect(free.center.make('kite', image)).rejects.toThrow('named no price')
    await expect(odd.center.make('kite', { ...image, options: { image_size: '9K' } })).rejects.toThrow('listed options')
    await expect(odd.center.make('other', image)).rejects.toThrow('Unknown product')
    expect([no, free, odd].map(paid)).toEqual([false, false, false])
  })
  it('does one thing at a time, so that a second click is not paid twice', async () => {
    const kit = setup(), first = kit.center.make('kite', image)
    await expect(kit.center.make('kite', image)).rejects.toThrow('Wait until')
    await first
    expect(kit.asked).toHaveLength(1)
  })
  it('remembers a paid task and fetches its files later without paying again', async () => {
    let gone = true
    const kit = setup({ fetch: url => url.includes('made.jpg') && gone ? new Response('', { status: 503 }) : undefined })
    await expect(kit.center.make('kite', image)).rejects.toThrow('costs nothing')
    expect(kit.center.view('kite').jobs).toMatchObject([{ task: 'task-1', credits: 40 }])
    gone = false
    expect(await kit.center.collect('kite', 'task-1')).toMatchObject({ creatives: [{ prompt: image.prompt }], jobs: [] })
    expect(kit.calls.filter(([tool]) => tool === 'single_task')).toHaveLength(1)
  })
  it('forgets a task that failed, and keeps no file that is something else', async () => {
    const failed = setup({ answers: { get_task: () => ({ status: 5001, terminal: true, progress: 0, error_message: 'Too much wind' }) } })
    await expect(failed.center.make('kite', image)).rejects.toThrow('Too much wind')
    expect(failed.center.view('kite').jobs).toEqual([])
    const page = setup({ fetch: url => url.includes('made.jpg') ? new Response('<html>') : undefined })
    await expect(page.center.make('kite', image)).rejects.toThrow('could not be fetched')
    expect(page.center.view('kite').creatives).toEqual([])
  })
  it('copies an own file, refuses one with another content, and deletes only after a yes', async () => {
    const kit = setup(), id = await withCreative(kit, 'added'), path = kit.center.mediaPath('kite', id).path, wrong = join(kit.root, 'x.png')
    writeFileSync(wrong, 'text')
    expect(() => kit.center.add('kite', wrong)).toThrow('not what its name says')
    kit.state.approve = false
    await expect(kit.center.remove('kite', id)).rejects.toThrow()
    expect(existsSync(path)).toBe(true)
    kit.state.approve = true
    expect((await kit.center.remove('kite', id)).creatives).toEqual([])
    expect([existsSync(path), existsSync(join(kit.root, 'kite.jpg'))]).toEqual([false, true])
  })
})

describe('social accounts', () => {
  it('keeps what signs an account in out of files and views', async () => {
    const kit = setup(), id = await bluesky(kit), view = kit.center.view('kite')
    expect(view.accounts).toMatchObject([{ id, network: 'bluesky', name: 'kite.example', remote: did }])
    expect(view.social).toEqual([id])
    expect(JSON.stringify(view) + readFileSync(join(kit.root, 'growth', 'accounts.json'), 'utf8')).not.toMatch(/session-pass|session-again|"d"/)
    expect(await bluesky(kit)).toBe(id)
    expect((await kit.center.disconnect('kite', id)).accounts).toEqual([])
    expect([...kit.vault.keys()]).toEqual([])
  })
  it('signs in to X with Planaria’s own app, and renews only once', async () => {
    let renewed = 0
    const kit = setup({ fetch: (url, init) => {
      const form = new URLSearchParams(String(init?.body))
      if (url.endsWith('/oauth2/token')) {
        expect(new Headers(init?.headers).get('authorization')).toBe('Basic ' + btoa('x-app:x-app-secret'))
        if (form.get('grant_type') === 'refresh_token') renewed++; else expect([form.get('code'), form.get('redirect_uri'), form.get('code_verifier')!.length]).toEqual(['the-code', origin + '/callback/x', 43])
        return json({ access_token: 'pass-' + renewed, refresh_token: 'again-' + renewed, expires_in: 7200 })
      }
      if (url.endsWith('/users/me')) return json({ data: { id: '77', username: 'kite' } })
      if (url.endsWith('/2/tweets')) return json({ data: { id: '9001' } })
    } })
    expect(await kit.center.networks()).toEqual(['x', 'bluesky', 'linkedin', 'threads'])
    const { accounts: [account] } = await kit.center.connect('kite', 'x')
    expect(account).toMatchObject({ name: '@kite', remote: '77' })
    kit.state.now = now + 3 * 3600_000
    const view = await kit.center.post('kite', { accounts: [account.id], text: 'Fly https://kite.example', when: { mode: 'now' } })
    expect(renewed).toBe(1)
    expect(kit.asked.at(-1)).toContain('$0.20')
    expect(view.posts[0]).toMatchObject({ status: 'sent', url: 'https://x.com/i/status/9001' })
    expect(new Headers(kit.web.at(-1)!.init!.headers).get('authorization')).toBe('Bearer pass-1')
    expect(JSON.stringify(kit.web.filter(w => w.url.startsWith(origin)).map(w => w.init?.body))).not.toContain('kite.example')
  })
  it('says which networks are not open, and keeps an account while the relay is down', async () => {
    let down = false
    const kit = setup({ fetch: url => { if (down && url.startsWith('https://bsky.social/')) throw new Error('down') } })
    await expect(kit.center.connect('kite', 'instagram')).rejects.toThrow('Instagram is not open')
    const id = await bluesky(kit)
    down = true; kit.state.now = now + 3600_000
    await expect(kit.center.post('kite', { accounts: [id], text: 'Hi', when: { mode: 'now' } })).rejects.toThrow('cannot be reached')
    expect(kit.center.view('kite').accounts[0].expired).toBeUndefined()
  })
  it('shows an account as signed out when the network says so', async () => {
    let out = false
    const kit = setup({ fetch: url => out && url.includes('createRecord') ? json({ message: 'bad' }, 401) : undefined }), id = await bluesky(kit)
    out = true
    await expect(kit.center.post('kite', { accounts: [id], text: 'Hi', when: { mode: 'now' } })).rejects.toThrow('Connect Bluesky again')
    expect(kit.center.view('kite').accounts[0].expired).toBe(true)
    expect(kit.center.status('kite').social).toMatchObject({ signedIn: false, failed: 1 })
  })
})

describe('drafts', () => {
  it('keeps a post without an account, changes it, and never sends it', async () => {
    const kit = setup(), creative = await withCreative(kit), asked = kit.asked.length
    const [draft] = kit.center.saveDraft('kite', { accounts: [], text: 'Not yet', creative }).drafts!
    expect(draft).toMatchObject({ text: 'Not yet', accounts: [], creative })
    expect(kit.center.saveDraft('kite', { accounts: ['a'.repeat(16)], text: 'Nearly', creative }, draft.id).drafts).toMatchObject([{ id: draft.id, text: 'Nearly' }])
    for (const bad of [{ accounts: [], text: ' ' }, { accounts: ['x'], text: 'Hi' }, { accounts: [], text: 'Hi', creative: '../x' }]) expect(() => kit.center.saveDraft('kite', bad)).toThrow()
    expect(() => kit.center.saveDraft('kite', { accounts: [], text: 'Hi' }, 'gone')).toThrow('gone')
    kit.state.now += 90 * day; await kit.center.tick()
    expect([posted(kit).length, kit.asked.length]).toEqual([0, asked])
    await kit.center.remove('kite', creative)
    expect(kit.center.view('kite').drafts![0].creative).toBeUndefined()
    expect(kit.center.removeDraft('kite', draft.id).drafts).toEqual([])
  })
})

describe('social posts', () => {
  it('shows everything, then posts once', async () => {
    const kit = setup(), id = await bluesky(kit), creative = await withCreative(kit)
    const view = await kit.center.post('kite', { accounts: [id], text: 'Kites are here', creative, when: { mode: 'now' } })
    expect(kit.asked.at(-1)).toMatch(/1 accounts now[\s\S]*Bluesky · kite\.example[\s\S]*public at once[\s\S]*Kites are here/)
    expect(posted(kit)).toHaveLength(1)
    expect(view.posts).toMatchObject([{ status: 'sent', url: 'https://bsky.app/profile/did:plc:papkite234567abcdefghijk/post/3kabc' }])
  })
  it('posts nothing after a no, from another product’s account or with an unmet need', async () => {
    const kit = setup(), id = await bluesky(kit)
    await expect(kit.center.post('kite', { accounts: [id], text: 'x'.repeat(301), when: { mode: 'now' } })).rejects.toThrow('300')
    kit.state.approve = false
    await expect(kit.center.post('kite', { accounts: [id], text: 'Hi', when: { mode: 'now' } })).rejects.toThrow('Nothing was sent')
    kit.center.link('kite', [])
    await expect(kit.center.post('kite', { accounts: [id], text: 'Hi', when: { mode: 'now' } })).rejects.toThrow('of this product')
    expect(posted(kit)).toEqual([])
    expect(kit.center.view('kite').posts).toEqual([])
  })
  it('sends a scheduled post at its time, once, without asking again', async () => {
    const kit = setup(), id = await bluesky(kit), creative = await withCreative(kit, 'added'), at = now + 3600_000
    expect((await kit.center.post('kite', { accounts: [id], text: 'Later', creative, when: { mode: 'at', at } })).posts).toMatchObject([{ status: 'scheduled', due: at }])
    await expect(kit.center.remove('kite', creative)).rejects.toThrow('scheduled post')
    await expect(kit.center.disconnect('kite', id)).rejects.toThrow('scheduled posts')
    await kit.center.tick()
    expect(posted(kit)).toEqual([])
    kit.state.now = at + 5000
    const asked = kit.asked.length
    await Promise.all([kit.center.tick(), kit.center.tick()]); await kit.center.tick()
    expect(posted(kit)).toHaveLength(1)
    expect(kit.asked).toHaveLength(asked)
    expect(kit.center.view('kite').posts[0].status).toBe('sent')
  })
  it('never sends late by itself: the owner is asked again', async () => {
    const kit = setup(), id = await bluesky(kit)
    await kit.center.post('kite', { accounts: [id], text: 'Later', when: { mode: 'at', at: now + 3600_000 } })
    kit.state.now = now + 2 * 3600_000
    await kit.center.tick()
    const [post] = kit.center.view('kite').posts
    expect([post.status, posted(kit).length]).toEqual(['missed', 0])
    expect((await kit.center.resend('kite', post.id)).posts).toMatchObject([{ status: 'sent' }])
    expect(kit.asked.at(-1)).toContain('Post to 1 accounts now?')
  })
  it('does not send a post that was changed or added in the file', async () => {
    const kit = setup(), id = await bluesky(kit)
    await kit.center.post('kite', { accounts: [id], text: 'Approved', when: { mode: 'at', at: now + 3600_000 } })
    const folder = readdirSync(join(kit.root, 'growth')).find(name => name !== 'accounts.json')!, path = join(kit.root, 'growth', folder, 'growth.json')
    const state = JSON.parse(readFileSync(path, 'utf8'))
    state.posts[0].text = 'Something else'
    state.posts.push({ ...state.posts[0], id: 'made-up', text: 'Added', seal: undefined })
    writeFileSync(path, JSON.stringify(state))
    kit.state.now = now + 3600_000
    await kit.center.tick()
    expect(posted(kit)).toEqual([])
    expect(kit.center.view('kite').posts.map(p => [p.status, p.error?.includes('changed')])).toEqual([['error', true], ['error', true]])
  })
  it('shows a post with a lost answer as unclear and never sends it again', async () => {
    const kit = setup({ fetch: url => { if (url.includes('createRecord')) throw new Error('cut') } }), id = await bluesky(kit)
    await expect(kit.center.post('kite', { accounts: [id], text: 'Hi', when: { mode: 'now' } })).rejects.toThrow('No clear answer')
    const [post] = kit.center.view('kite').posts
    expect(post.status).toBe('unknown')
    await expect(kit.center.resend('kite', post.id)).rejects.toThrow('did not go out')
    await kit.center.tick()
    expect(kit.web.filter(w => w.url.includes('createRecord'))).toHaveLength(1)
  })
  it('treats a post that was being sent when Planaria stopped as unclear', async () => {
    const kit = setup(), id = await bluesky(kit)
    await kit.center.post('kite', { accounts: [id], text: 'Hi', when: { mode: 'at', at: now + 3600_000 } })
    const folder = readdirSync(join(kit.root, 'growth')).find(name => name !== 'accounts.json')!, path = join(kit.root, 'growth', folder, 'growth.json')
    writeFileSync(path, readFileSync(path, 'utf8').replace('"scheduled"', '"sending"'))
    const next = setup({ root: kit.root, vault: kit.vault }); next.state.now = now + 3600_000
    await next.center.tick()
    expect([next.center.view('kite').posts[0].status, posted(next).length]).toEqual(['unknown', 0])
  })
  it('tells the owner that a file goes to a public address, and needs Floniks for it', async () => {
    const answers = (url: string) => url.endsWith('/oauth/access_token') ? json({ access_token: 'short-pass' }) : url.includes('th_exchange_token') ? json({ access_token: 'long-pass', expires_in: 5183944 }) : url.includes('/me?') ? json({ id: '55', username: 'kite' }) : url.includes('/55/threads_publish') ? json({ id: '900' }) : url.includes('/55/threads') ? json({ id: '800' }) : url.includes('/800?') ? json({ status: 'FINISHED' }) : url.includes('/900?') ? json({ permalink: 'https://www.threads.com/@kite/post/a' }) : undefined
    const kit = setup({ fetch: answers }), creative = await withCreative(kit), id = (await kit.center.connect('kite', 'threads')).accounts[0].id
    const view = await kit.center.post('kite', { accounts: [id], text: 'Hi', creative, when: { mode: 'now' } })
    expect(kit.asked.at(-1)).toContain('public address at Floniks')
    expect(view.posts[0]).toMatchObject({ status: 'sent', url: 'https://www.threads.com/@kite/post/a' })
    const out = setup({ fetch: answers, signedOut: ['floniks'], root: kit.root, vault: kit.vault })
    await expect(out.center.post('kite', { accounts: [id], text: 'Hi', creative, when: { mode: 'now' } })).rejects.toThrow('Sign in to Floniks first')
  })
})

describe('networks', () => {
  const secret: Secret = { access: 'secret-pass' }
  const media = (kind: 'image' | 'video', made = true): NonNullable<Outgoing['media']> => ({ kind, made, mime: kind === 'video' ? 'video/mp4' : 'image/jpeg', bytes: kind === 'video' ? mp4 : jpeg, picture: () => ({ bytes: jpeg, mime: 'image/jpeg' }), address: async () => 'https://files.floniks.example/up' })
  const send = async (network: NetworkId, post: Outgoing, answer: (url: string, init?: RequestInit) => Response) => {
    const seen: { url: string; body: any; headers: Headers }[] = []
    const result = await publishPost(network, { now: () => now, wait: async () => {}, fetch: async (input, init) => {
      const raw = init?.body
      seen.push({ url: String(input), headers: new Headers(init?.headers), body: raw instanceof URLSearchParams ? Object.fromEntries(raw) : typeof raw === 'string' ? JSON.parse(raw) : raw })
      return answer(String(input), init)
    } }, secret, '55', post)
    return { result, seen }
  }
  it('uploads a video to X in parts and marks it as made with AI', async () => {
    const { result, seen } = await send('x', { text: 'Fly', media: media('video') }, url => url.endsWith('/initialize') ? json({ data: { id: '70' } }) : url.endsWith('/finalize') ? json({ data: { id: '70', processing_info: { state: 'pending' } } })
      : url.includes('STATUS') ? json({ data: { processing_info: { state: 'succeeded' } } }) : url.endsWith('/tweets') ? json({ data: { id: '71' } }, 201) : new Response(null, { status: 204 }))
    expect(seen.map(s => s.url.split('/2/')[1].split('?')[0])).toEqual(['media/upload/initialize', 'media/upload/70/append', 'media/upload/70/finalize', 'media/upload', 'tweets'])
    expect(seen.at(-1)!.body).toEqual({ text: 'Fly', media: { media_ids: ['70'] }, made_with_ai: true })
    expect(result.id).toBe('71')
  })
  it('posts to LinkedIn and sends the file to LinkedIn’s own hosts only', async () => {
    const answers = (host: string) => (url: string) => url.includes('registerUpload') ? json({ value: { asset: 'urn:li:digitalmediaAsset:A1', uploadMechanism: { x: { uploadUrl: 'https://' + host + '/mediaUpload/1' } } } }) : url.endsWith('/ugcPosts') ? json({}, 201, { 'x-restli-id': 'urn:li:share:5' }) : new Response(null, { status: 201 })
    const { result, seen } = await send('linkedin', { text: 'Fly', media: media('image') }, answers('api.linkedin.com'))
    expect(result.url).toBe('https://www.linkedin.com/feed/update/urn:li:share:5')
    expect(seen.at(-1)!.body).toMatchObject({ author: 'urn:li:person:55', specificContent: { 'com.linkedin.ugc.ShareContent': { shareMediaCategory: 'IMAGE', media: [{ status: 'READY', media: 'urn:li:digitalmediaAsset:A1' }] } } })
    await expect(send('linkedin', { text: 'Fly', media: media('image') }, answers('linkedin.com.example'))).rejects.toThrow('refused the file')
  })
  it('uploads to YouTube as public, not for children, with the AI label', async () => {
    const { result, seen } = await send('youtube', { text: 'Paper kites\nHow to fold one', media: media('video') }, url => url.includes('uploadType') ? new Response(null, { headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=1' } }) : json({ id: 'vid1' }))
    expect(seen[0].body).toMatchObject({ snippet: { title: 'Paper kites' }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false, containsSyntheticMedia: true } })
    expect(result.url).toBe('https://www.youtube.com/watch?v=vid1')
  })
  it('waits until Instagram has prepared the file', async () => {
    let looks = 0
    const { seen } = await send('instagram', { text: 'Fly', media: media('video') }, url => url.endsWith('/55/media') ? json({ id: '80' }) : url.includes('/80?') ? json({ status_code: ++looks < 3 ? 'IN_PROGRESS' : 'FINISHED' }) : url.endsWith('/media_publish') ? json({ id: '81' }) : json({ permalink: 'https://elsewhere.example/' }))
    expect(seen[0].body).toMatchObject({ media_type: 'REELS', video_url: 'https://files.floniks.example/up', is_ai_generated: 'true' })
    expect([looks, seen.at(-2)!.body.creation_id]).toEqual([3, '80'])
  })
  it('makes links on Bluesky work, counted in bytes', () => {
    const [mark] = linkMarks('风筝 https://kite.example/a。'), bytes = Buffer.from('风筝 https://kite.example/a。')
    expect(bytes.subarray(mark.index.byteStart, mark.index.byteEnd).toString()).toBe('https://kite.example/a')
  })
  it('keeps the sign-in out of errors and tells a refusal from a lost answer', async () => {
    const x = (response: () => Response) => send('x', { text: 'Fly' }, response)
    await expect(x(() => json({ detail: 'Duplicate for secret-pass' }, 403))).rejects.toMatchObject({ params: { service: 'X', reason: 'Duplicate for …' } })
    await expect(x(() => json({}, 503))).rejects.toBeInstanceOf(Unsure)
    await expect(x(() => json({ data: {} }))).rejects.toBeInstanceOf(Unsure)
  })
})

describe('ad tests', () => {
  const ready = async (answers = {}) => { const kit = setup({ answers: { ...meta, ...answers } }), creative = await withCreative(kit); await kit.center.linkAds('kite', 'meta', '100', '200'); return { ...kit, creative } }
  it('prepares without activating, then starts the campaign last after its own question', async () => {
    const kit = await ready(), { tests: [test] } = await kit.center.createTest('kite', { ...ad, creative: kit.creative })
    expect(test).toMatchObject({ state: 'paused', made: { image: 'abc123', creative: '300', campaign: '400', adSet: '500', ad: '600' } })
    expect(kit.calls.find(([tool]) => tool === 'ads_create_campaign')![1]).toMatchObject({ campaign_lifetime_budget: 20000, objective: 'OUTCOME_TRAFFIC' })
    expect(kit.calls.find(([tool]) => tool === 'ads_create_creative')![1]).toMatchObject({ self_ai_disclosure: 'OPT_IN', advantage_plus_creative_defaults: 'OFF', url_tags: expect.stringMatching(/^utm_source=meta&utm_medium=paid_social&utm_campaign=kite-test-/) })
    expect(kit.calls.some(([tool]) => tool === 'ads_activate_entity')).toBe(false)
    const started = (await kit.center.startTest('kite', test.id)).tests[0]
    expect(kit.asked.at(-1)).toMatch(/^Start spending up to USD 200\?/)
    expect(kit.calls.filter(([tool]) => tool === 'ads_activate_entity').map(([, args]) => args.entity_type)).toEqual(['ad', 'ad_set', 'campaign'])
    expect(started).toMatchObject({ state: 'started', ends: now + 7 * day })
    expect(kit.center.status('kite').ads.running).toBe(1)
    expect((await kit.center.pauseTest('kite', test.id)).tests[0].state).toBe('paused')
    // Starting again keeps the end day, and nothing starts after it.
    kit.state.now = now + 2 * day
    expect((await kit.center.startTest('kite', test.id)).tests[0].ends).toBe(now + 7 * day)
    await kit.center.pauseTest('kite', test.id); kit.state.now = now + 8 * day
    await expect(kit.center.startTest('kite', test.id)).rejects.toThrow('over')
  })
  it('spends nothing after a no', async () => {
    const kit = await ready(), { tests: [test] } = await kit.center.createTest('kite', { ...ad, creative: kit.creative })
    kit.state.approve = false
    await expect(kit.center.startTest('kite', test.id)).rejects.toThrow('Nothing was sent')
    expect(kit.calls.some(([tool]) => tool === 'ads_activate_entity' || tool === 'ads_update_entity')).toBe(false)
  })
  it('publishes a draft as one step', async () => {
    const kit = await ready({ ads_create_campaign: () => ({ campaign_id: '400', status: 'DRAFT' }) }), { tests: [test] } = await kit.center.createTest('kite', { ...ad, creative: kit.creative })
    await kit.center.startTest('kite', test.id)
    expect(kit.calls.filter(([tool]) => tool === 'ads_activate_entity').map(([, args]) => args)).toMatchObject([{ entity_id: '400', object_ids: ['400', '500', '600'], publish_as_active: true }])
  })
  it('goes on after a failure without making things twice', async () => {
    let refuse = true
    const kit = await ready({ ads_create_ad_set: () => { if (refuse) throw new Error('Meta Ads said: too small'); return { ad_set_id: '500' } } })
    await expect(kit.center.createTest('kite', { ...ad, creative: kit.creative })).rejects.toThrow('too small')
    const [test] = kit.center.view('kite').tests
    expect(test).toMatchObject({ state: 'unfinished', made: { campaign: '400' } })
    refuse = false
    expect((await kit.center.finishTest('kite', test.id)).tests[0].state).toBe('paused')
    expect(kit.calls.filter(([tool]) => tool === 'ads_create_campaign')).toHaveLength(1)
  })
  it('counts a start with a lost answer as spending, and believes what Meta reads back', async () => {
    let cut = true
    const kit = await ready({ ads_activate_entity: () => { if (cut) throw lost('Meta Ads'); return {} },
      ads_get_ad_entities: () => ({ data: [{ id: '400', effective_status: 'PAUSED', amount_spent: '12.50', impressions: 900, link_click: { value: 40 } }] }) })
    const { tests: [test] } = await kit.center.createTest('kite', { ...ad, creative: kit.creative })
    await expect(kit.center.startTest('kite', test.id)).rejects.toThrow('No clear answer')
    expect(kit.center.view('kite').tests[0].state).toBe('started')
    cut = false
    expect((await kit.center.readTest('kite', test.id)).tests[0]).toMatchObject({ state: 'paused', results: { spent: 12.5, clicks: 40, impressions: 900 } })
    // Whatever the lost start left switched off is switched on again, the campaign last.
    kit.calls.length = 0
    await kit.center.startTest('kite', test.id)
    expect(kit.calls.filter(([tool]) => tool === 'ads_activate_entity').map(([, args]) => args.entity_type)).toEqual(['ad', 'ad_set', 'campaign'])
  })
  it('refuses an account without a payment method and an upload address outside Meta', async () => {
    const kit = await ready({ ads_create_upload_url: () => ({ upload_url: 'https://facebook.com.example/x', upload_headers: {} }) })
    await expect(kit.center.linkAds('kite', 'meta', '101', '200')).rejects.toThrow('payment method')
    const before = kit.web.length
    await expect(kit.center.createTest('kite', { ...ad, creative: kit.creative })).rejects.toThrow('no place to upload')
    expect(kit.web).toHaveLength(before)
  })

  const tiktok: Answers = {
    auth_advertiser_get: () => ({ list: [{ advertiser_id: '700', advertiser_name: 'Kite' }] }), advertiser_info_get: () => ({ list: [{ advertiser_id: '700', name: 'Kite ads', currency: 'USD', status: 'STATUS_ENABLE' }] }),
    identity_get: () => ({ identity_list: [{ identity_id: 'tt-1', identity_type: 'TT_USER', display_name: 'Paper Kite' }, { identity_id: 'c-1', identity_type: 'CUSTOMIZED_USER', display_name: 'Other' }] }),
    tool_region_get: () => ({ region_info: [{ location_id: '1880251', region_code: 'SG', level: 'COUNTRY', name: 'Singapore' }] }), file_video_ad_upload: () => ([{ video_id: 'v-1' }]), file_video_suggestcover_get: () => ({ list: [{ id: 'c', url: 'https://cover.example/1.jpg' }] }),
    file_image_ad_upload: () => ({ image_id: 'i-1' }), campaign_create: () => ({ campaign_id: '710' }), adgroup_create: () => ({ adgroup_id: '720' }), ad_create: () => ({ ad_ids: ['730'] }),
    campaign_status_update: () => ({}), adgroup_status_update: () => ({}), ad_status_update: () => ({}),
    campaign_get: () => ({ list: [{ campaign_id: '710', operation_status: 'ENABLE', secondary_status: 'CAMPAIGN_STATUS_ENABLE' }] }), report_integrated_get: () => ({ list: [{ dimensions: { campaign_id: '710' }, metrics: { spend: '40.00', impressions: '900', clicks: '20' } }] })
  }
  const video = { ...ad, platform: 'tiktok', headline: '' }
  it('prepares a TikTok test switched off, with a fixed end, and starts the campaign last', async () => {
    const kit = setup({ answers: tiktok }), creative = await withCreative(kit, 'added', true)
    expect((await kit.center.adPlaces('kite', 'tiktok')).pages).toEqual([{ id: 'tt-1', name: 'Paper Kite', account: '700', type: 'TT_USER' }])
    await kit.center.linkAds('kite', 'tiktok', '700', 'tt-1')
    const { tests: [test] } = await kit.center.createTest('kite', { ...video, creative }), sent = (tool: string) => kit.calls.find(([name]) => name === tool)![1]
    expect(kit.asked.at(-1)).toContain('public address at Floniks')
    expect(test).toMatchObject({ state: 'paused', ends: now + 7 * day, made: { video: 'v-1', image: 'i-1', campaign: '710', adSet: '720', ad: '730' } })
    expect(sent('adgroup_create')).toMatchObject({ location_ids: ['1880251'], budget: 200, budget_mode: 'BUDGET_MODE_TOTAL', schedule_end_time: '2026-03-09 10:00:00', operation_status: 'DISABLE' })
    expect([sent('campaign_create').operation_status, (sent('ad_create').creatives as Record<string, unknown>[])[0].operation_status]).toEqual(['DISABLE', 'DISABLE'])
    expect(kit.calls.some(([tool]) => tool.endsWith('_status_update'))).toBe(false)
    kit.state.now = now + day
    expect((await kit.center.startTest('kite', test.id)).tests[0]).toMatchObject({ state: 'started', ends: now + 7 * day })
    expect(kit.calls.filter(([tool]) => tool.endsWith('_status_update')).map(([tool]) => tool)).toEqual(['ad_status_update', 'adgroup_status_update', 'campaign_status_update'])
    expect((await kit.center.readTest('kite', test.id)).tests[0]).toMatchObject({ state: 'started', results: { spent: 40, clicks: 20 } })
    await kit.center.pauseTest('kite', test.id)
    expect(kit.calls.at(-1)).toEqual(['campaign_status_update', { advertiser_id: '700', campaign_ids: ['710'], operation_status: 'DISABLE' }])
  })
  it('makes nothing at TikTok for a picture or a country without ads', async () => {
    const kit = setup({ answers: tiktok }), picture = await withCreative(kit, 'added'), creative = await withCreative(kit, 'added', true)
    await kit.center.linkAds('kite', 'tiktok', '700', 'tt-1')
    await expect(kit.center.createTest('kite', { ...video, creative: picture })).rejects.toThrow('needs a video')
    await expect(kit.center.createTest('kite', { ...video, creative, countries: ['ZZ'] })).rejects.toThrow('ZZ')
    expect(kit.calls.some(([tool]) => tool === 'campaign_create' || tool === 'file_video_ad_upload')).toBe(false)
  })
})

it('reads tool answers, and tells a refusal from a lost answer', async () => {
  const box = (answer: () => unknown, service: 'floniks' | 'tiktok' = 'floniks') => new ToolBox(service, {} as never, { request: async () => answer(), close: async () => {} } as never)
  const texts = (...parts: unknown[]) => ({ content: parts.map(part => ({ type: 'text', text: typeof part === 'string' ? part : JSON.stringify(part) })) })
  expect(await box(() => texts([{ id: 1 }], { rateLimit: { remaining: 5 } })).call('x', {})).toEqual([{ id: 1 }])
  expect(await box(() => texts({ result: '{"ok":true}' })).call('x', {})).toEqual({ ok: true })
  await expect(box(() => ({ ...texts('Channel is locked'), isError: true })).call('x', {})).rejects.toMatchObject({ params: { service: 'Floniks', reason: 'Channel is locked' } })
  await expect(box(() => texts({ code: 40002, message: 'No permission' }), 'tiktok').call('x', {})).rejects.toMatchObject({ params: { reason: 'No permission' } })
  await expect(box(() => texts('done')).call('x', {})).rejects.toBeInstanceOf(Unsure)
  await expect(box(() => { throw new McpCallError('Cannot reach the MCP server.') }).call('x', {})).rejects.toBeInstanceOf(Unsure)
  await expect(box(() => { throw new McpCallError('expired', 401, false, true) }).call('x', {})).rejects.toMatchObject({ message: 'Sign in to {service} again.', params: { service: 'Floniks' } })
})

describe('suggested posts', () => {
  const idea = (text: string) => ({ why: 'A detail', text, picture: 'The kite on the beach' }), said = (...texts: string[]) => 'Here you go:\n' + JSON.stringify({ ideas: texts.map(idea) })
  it('reads what a page says without its code', () => {
    expect(pageText('<head><meta name="description" content="Kites &amp; string"><style>a{}</style><script>steal()</script></head><h1>Paper  kites</h1><!-- no --><p>For the bay</p>')).toBe('Kites & string\nPaper kites\nFor the bay')
  })
  it('keeps only drafts that every chosen network takes', () => {
    expect(readIdeas(said('Short', 'x'.repeat(290), 'y'.repeat(301)), ['bluesky']).map(i => i.text.length)).toEqual([5, 290])
    expect(readIdeas(said('Short', '风'.repeat(141)), ['bluesky', 'x']).map(i => i.text)).toEqual(['Short'])
    expect(readIdeas(said('Short'), ['instagram'])).toHaveLength(1)
    for (const bad of ['', 'no', '{"ideas":3}', '{"ideas":[1,{"text":""}]}', '} {']) expect(readIdeas(bad, ['x'])).toEqual([])
  })
  it('writes from the live page and posts nothing', async () => {
    const kit = setup({ fetch: url => url === 'https://kite.example/' ? new Response('<h1>Paper kites</h1><p>Preview</p>') : undefined }), prompts: string[] = []
    await expect(kit.center.suggest('kite', '')).rejects.toThrow('at least one account')
    await bluesky(kit)
    Object.assign(kit.host, { address: () => 'https://kite.example/', write: async (prompt: string) => { prompts.push(prompt); return said('How do you store yours?') } })
    const view = await kit.center.suggest('kite', 'ask a question')
    expect(view.ideas).toEqual([idea('How do you store yours?')])
    expect([view.posts, posted(kit)]).toEqual([[], []])
    for (const part of ['Paper kites\nPreview', '<wish>ask a question</wish>', 'Bluesky: 300', 'https://kite.example/', 'draft or a preview']) expect(prompts[0]).toContain(part)
    Object.assign(kit.host, { write: async () => 'Sorry' })
    await expect(kit.center.suggest('kite', 'again')).rejects.toThrow('could not be used')
    expect(kit.center.view('kite').ideas).toHaveLength(1)
    Object.assign(kit.host, { address: () => undefined })
    await expect(kit.center.suggest('kite', '')).rejects.toThrow('found no text')
  })
  it('names no address for a product that is not online', () => {
    expect(ideaPrompt({ name: 'Kite', source: 'x', networks: ['x'], earlier: [], note: '', language: 'en' })).toContain('no public address')
  })
  it.skipIf(process.platform === 'win32')('asks the assistant without tools, and tells a missing sign-in apart', async () => {
    const home = mkdtempSync(join(tmpdir(), 'writer-')), program = (body: string) => writeFileSync(join(home, 'claude'), '#!/bin/sh\n' + body + '\n', { mode: 0o755 })
    const ask = assistant({ PATH: home + ':/usr/bin:/bin', HOME: home }, join(home, 'work'))
    program('for a in "$@"; do printf "[%s]" "$a"; done')
    const args = await ask('-hello')
    expect(args).toMatch(/\[--tools\]\[\]/)
    for (const flag of ['--restricted', '--strict-mcp-config', '--no-chrome', '--no-session-persistence']) expect(args).toContain('[' + flag + ']')
    expect(args.endsWith('[--][-hello]')).toBe(true)
    program('echo "Not logged in. Please run /login"; exit 1')
    await expect(ask('x')).rejects.toThrow('Sign in to Claude Code')
    program('exit 1')
    await expect(ask('x')).rejects.toThrow('did not answer')
  })
})

it('keeps every growth action away from the bridge that other tools use', () => {
  const dir = join(__dirname, '..', 'src', 'main', 'bridge')
  for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file), 'utf8'), file).not.toMatch(/growth/i)
})

describe('sign-in relay', () => {
  const call = (path: string, body: unknown, web?: typeof fetch) => handle(new Request(origin + path, { method: 'POST', body: JSON.stringify(body) }), relayEnv, web), challenge = createHash('sha256').update('own-secret').digest('base64url')
  const begin = async (network = 'x') => await (await call('/start', { network, challenge, port: 50123 })).json() as { url: string; state: string }
  it('sends the code to this computer only, and gives the sign-in only to the Planaria that started', async () => {
    const { url, state } = await begin(), asked: string[] = []
    expect(url).not.toContain('x-app-secret')
    const back = await handle(new Request(origin + '/callback/x?' + new URLSearchParams({ code: 'c', state })), relayEnv)
    expect(new URL(back.headers.get('location')!).origin).toBe('http://127.0.0.1:50123')
    const web = async (input: unknown) => { asked.push(String(input)); return json({ access_token: 'a', refresh_token: 'r', expires_in: 60, id_token: 'not passed on' }) }
    expect((await call('/token', { network: 'x', code: 'c', state, secret: 'someone-else' }, web as never)).status).toBe(400)
    expect(asked).toEqual([])
    expect(await (await call('/token', { network: 'x', code: 'c', state, secret: 'own-secret' }, web as never)).json()).toEqual({ access_token: 'a', refresh_token: 'r', expires_in: 60 })
  })
  it('signs in to Instagram with the saved configuration, and stays closed without it', async () => {
    const env = { ...relayEnv, INSTAGRAM_ID: 'main-app', INSTAGRAM_SECRET: 'main-secret' }, ask = (path: string, body: unknown, given: object, web?: typeof fetch) => handle(new Request(origin + path, { method: 'POST', body: JSON.stringify(body) }), given as never, web)
    expect((await ask('/start', { network: 'instagram', challenge, port: 50123 }, env)).status).toBe(404)
    const ready = { ...env, INSTAGRAM_CONFIG: '77' }, { url, state } = await (await ask('/start', { network: 'instagram', challenge, port: 50123 }, ready)).json() as { url: string; state: string }, page = new URL(url), asked: string[] = []
    expect([page.host + page.pathname, page.searchParams.get('config_id'), page.searchParams.get('scope'), page.searchParams.get('state')]).toEqual(['www.facebook.com/v27.0/dialog/oauth', '77', null, state])
    const web = async (input: unknown) => { asked.push(String(input)); return json({ access_token: 'business', token_type: 'bearer' }) }
    expect(await (await ask('/token', { network: 'instagram', code: 'c', state, secret: 'own-secret' }, ready, web as never)).json()).toEqual({ access_token: 'business' })
    expect(asked).toHaveLength(1)
    expect(new URL(asked[0]).searchParams.get('redirect_uri')).toBe(origin + '/callback/instagram')
  })
  it('takes exactly one Instagram account', async () => {
    const who = (...data: object[]) => whoami('instagram', { fetch: async () => json({ data }), wait: async () => {} } as never, { access: 'a' } as never)
    expect(await who({ id: '55', username: 'paperkite' })).toEqual({ remote: '55', name: '@paperkite' })
    for (const rows of [[], [{ id: '1', username: 'a' }, { id: '2', username: 'b' }]]) await expect(who(...rows)).rejects.toThrow('exactly one Instagram account')
  })
  it('refuses a changed state, one of another network, a strange port and a wrong issuer', async () => {
    const { state } = await begin(), other = Buffer.from(JSON.stringify({ n: 'x', c: challenge, p: 80, e: Date.now() + 1e6, r: 'r' })).toString('base64url') + '.' + state.split('.')[1]
    for (const [id, value] of [['x', other], ['linkedin', state], ['x', 'nothing']]) expect((await handle(new Request(origin + '/callback/' + id + '?code=c&state=' + value), relayEnv)).status).toBe(400)
    for (const port of [80, '50123', 70000]) expect((await call('/start', { network: 'x', challenge, port })).status).toBe(400)
    expect((await call('/start', { network: 'youtube', challenge, port: 50123 })).status).toBe(404)
    expect((await call('/start', { network: 'constructor', challenge, port: 50123 })).status).toBe(404)
  })
  it('names Bluesky’s app without its private key', async () => {
    const app = await (await handle(new Request(origin + '/bluesky/client.json'), relayEnv)).text()
    expect(JSON.parse(app)).toMatchObject({ client_id: origin + '/bluesky/client.json', dpop_bound_access_tokens: true })
    expect(app).not.toContain(JSON.parse(relayEnv.BLUESKY_KEY).d)
  })
})

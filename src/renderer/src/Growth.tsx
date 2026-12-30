import { SplitBody } from './ui/SplitBody'
import { Button, Dialog } from './ui'
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { growthMessages } from '../../main/domain/locales/growth'
import {
  adPlatformNames, adPlatforms, lengthOnX, networkNames, networkNotes, networks, postProblem, testRunning, testVerdict,
  type AdAccount, type AdPage, type AdPlatform, type AdTest, type Creative, type GrowthPage, type GrowthService, type GrowthView, type MakeModel, type MakeOption, type NetworkId, type OptionValue, type PostStatus, type PostWhen
} from '../../main/domain/growth'
import type { Product, SessionProfile } from '../../main/domain/model'
import { linkChromeFirst } from '../../main/domain/account-browser'
import { AccountBrowser } from './AccountBrowser'
import { errorText } from './ErrorText'
import { Icon } from './Icon'
import { ServiceIcon } from './ServiceIcon'
import { useLanguage, useText } from './i18n'
import { DialogControls } from './WindowControls'
import './growth.css'

const api = window.planaria.growth
const titles: Record<GrowthPage, string> = { creatives: 'Creatives', social: 'Social accounts', ads: 'Ads' }
/** What the creatives page makes: a picture, a video, or a post with words and a picture. */
const kinds = [{ id: 'image', title: 'Picture', icon: 'palette' }, { id: 'video', title: 'Video', icon: 'play' }, { id: 'post', title: 'Picture post', icon: 'chat' }] as const
type Kind = typeof kinds[number]['id']
const clean = (error: unknown) => String(error instanceof Error ? error.message : error).replace(/^(?:Error: )?(?:Error invoking remote method '[^']+': )?(?:\w*Error: )?/, '')
type Run = (work: () => Promise<GrowthView | void>, quiet?: boolean) => Promise<boolean>
type Go = (page: GrowthPage, creative?: string, kind?: Kind) => void
/** The post being written. It outlives a visit to the page for accounts. */
interface Writing { text: string; draft?: string }
interface PageProps { product: Product; view: GrowthView; busy: boolean; run: Run; chosen?: string; choose(id?: string): void }

/** Creatives with their posts, the social accounts, and ads of one product. Ads stand by themselves: they spend money. Each paid or public step is asked again in the system's own dialog. */
export function Growth({ product, profile, initial, close }: { product: Product; profile: SessionProfile; initial: GrowthPage; close(): void }) {
  const t = useText(growthMessages), lang = useLanguage()
  const [page, setPage] = useState(initial), [view, setView] = useState<GrowthView>(), [error, setError] = useState(''), [working, setWorking] = useState(false)
  const [chosen, choose] = useState<string>(), [kind, setKind] = useState<Kind>('image'), [writing, write] = useState<Writing>({ text: '' })
  useEffect(() => {
    let live = true
    const read = () => void api.view(product.id).then(next => { if (live) setView(next) }, e => { if (live) setError(clean(e)) })
    read()
    const off = api.subscribe(read)
    return () => { live = false; off() }
  }, [product.id])
  const run: Run = useCallback(async (work, quiet) => {
    if (!quiet) setWorking(true)
    setError('')
    try { const next = await work(); if (next) setView(next); return true } catch (e) { setError(clean(e)); return false } finally { if (!quiet) setWorking(false) }
  }, [])
  const props = view && { product, view, busy: working || !!view.busy, run, chosen, choose }
  const go: Go = (next, creative, as) => { if (creative) choose(creative); setError(''); if (as) setKind(as); setPage(next) }
  return <Dialog className="setup growth product-page" data-maximized="true" aria-label={t('Growth')} onDismiss={close}>
    <header><strong>{product.name}</strong><span className="path">{t(titles[page])} · {profile.name}</span>
      <DialogControls name="growth" full closeLabel={t('Close')}/></header>
    <SplitBody className={page === 'ads' ? 'setup-body single' : 'setup-body'}>
      {page !== 'ads' && <nav>{(['creatives', 'social'] as const).map(id => <Button key={id} data-growth-tab={id} aria-pressed={page === id} onClick={() => { setError(''); setPage(id) }}>{t(titles[id])}</Button>)}</nav>}
      <article key={page}>
        <h1>{t(titles[page])}</h1>
        {error === linkChromeFirst ? <AccountBrowser profile={profile}/> : error && error !== 'Sign-in was cancelled.' && <div role="alert" className="error">{errorText(lang, t(error))}</div>}
        {view?.busy === 'make' && <p role="status" className="growth-wait">{t('Floniks is working on it. A video can take some minutes. You can close this page.')}</p>}
        {props && (page === 'creatives' ? <Creatives {...props} go={go} kind={kind} setKind={setKind} writing={writing} write={write}/> : page === 'social' ? <Channels {...props} go={go}/> : <Ads {...props}/>)}
      </article>
    </SplitBody>
  </Dialog>
}

function Picture({ product, creative }: { product: string; creative: Creative }) {
  const t = useText(growthMessages), [src, setSrc] = useState(''), [failed, setFailed] = useState(false)
  const load = useCallback(() => api.media(product, creative.id).then(data => setSrc(URL.createObjectURL(new Blob([data as BlobPart], { type: creative.mime }))), () => setFailed(true)), [product, creative.id, creative.mime])
  useEffect(() => { if (creative.kind === 'image') void load() }, [creative.kind, load])
  useEffect(() => () => { if (src) URL.revokeObjectURL(src) }, [src])
  if (failed) return <div className="growth-media">{t('The file is missing')}</div>
  if (creative.kind === 'image') return <div className="growth-media">{src && <img src={src} alt={creative.name}/>}</div>
  return <div className="growth-media">{src ? <video src={src} controls autoPlay aria-label={creative.name}/> : <Button onClick={() => void load()}><Icon name="play"/>{t('Play video')}</Button>}</div>
}

const makeable = (c: Creative) => c.kind === 'image'
function Creatives(props: PageProps & { go: Go; kind: Kind; setKind(kind: Kind): void; writing: Writing; write(next: Writing): void }) {
  const { view, kind, setKind } = props, t = useText(growthMessages)
  const count = (id: Kind) => id === 'post' ? view.posts.length + (view.drafts?.length ?? 0) : view.creatives.filter(c => c.kind === id).length
  return <>
    <div className="growth-row growth-pick growth-kinds">{kinds.map(({ id, title, icon }) => <Button key={id} data-kind={id} aria-pressed={kind === id} onClick={() => setKind(id)}><Icon name={icon} size={15}/>{t(title)}{count(id) > 0 && <small>{count(id)}</small>}</Button>)}</div>
    {kind === 'post' ? <Compose {...props}/> : <Files key={kind} {...props} kind={kind}/>}
  </>
}
function Files({ product, view, busy, run, go, kind }: PageProps & { go: Go; kind: Creative['kind'] }) {
  const t = useText(growthMessages), lang = useLanguage(), ready = view.signIns.floniks === 'signed-in', files = view.creatives.filter(c => c.kind === kind)
  return <>
    <SignIn service="floniks" view={view} run={run}><MakeForm product={product} view={view} busy={busy} run={run} kind={kind}/></SignIn>
    {view.jobs?.filter(job => job.kind === kind).map(job => <div key={job.task} className="growth-card" data-job={job.task}><span>{job.prompt.slice(0, 120)}</span>
      <div className="growth-row"><small>{t('Paid with {credits} credits. The files are not here yet.', { credits: job.credits })}</small>
        <Button data-action="collect" disabled={busy || !ready} onClick={() => void run(() => api.collect(product.id, job.task))}>{t('Fetch the files')}</Button></div></div>)}
    <div className="growth-row"><Button data-action="add-file" disabled={busy} onClick={() => void run(async () => await api.add(product.id) ?? undefined)}><Icon name="add"/>{t('Add your own picture or video')}</Button></div>
    {!files.length ? <p>{t('Nothing here yet. Posts and ads take their pictures and videos from this page.')}</p> : <ul className="growth-grid">{files.map(c => <li key={c.id} data-creative={c.id}>
      <Picture product={product.id} creative={c}/>
      <b title={c.prompt ?? c.name}>{c.name}</b>
      <small>{t(c.origin === 'made' ? 'Made with AI' : 'Your file')}{c.credits !== undefined && ' · ' + t('{credits} credits', { credits: c.credits })} · {new Date(c.at).toLocaleDateString(lang)}</small>
      <div className="growth-row"><Button onClick={() => go('creatives', c.id, 'post')}>{t('Post')}</Button><Button onClick={() => go('ads', c.id)}>{t('Use in an ad')}</Button>
        <Button variant="icon" title={t('Show the file')} aria-label={t('Show the file')} onClick={() => void run(() => api.reveal(product.id, c.id))}><Icon name="folder" size={14}/></Button>
        <Button variant="icon" title={t('Delete')} aria-label={t('Delete') + ' · ' + c.name} disabled={busy} onClick={() => void run(() => api.remove(product.id, c.id))}><Icon name="trash" size={14}/></Button></div>
    </li>)}</ul>}
  </>
}

/** The models and their choices come from Floniks, so a new model needs no new version of Planaria. */
function MakeForm({ product, view, busy, run, kind }: Pick<PageProps, 'product' | 'view' | 'busy' | 'run'> & { kind: Creative['kind'] }) {
  const t = useText(growthMessages)
  const [prompt, setPrompt] = useState(''), [reference, setReference] = useState('')
  const [models, setModels] = useState<MakeModel[]>(), [model, setModel] = useState(''), [options, setOptions] = useState<MakeOption[]>(), [values, setValues] = useState<Record<string, OptionValue>>({})
  const from = !!reference
  useEffect(() => {
    let live = true
    setModels(undefined); setModel('')
    void run(async () => { const list = await api.models(product.id, kind, from); if (live) { setModels(list); setModel(list[0]?.id ?? '') } }, true)
    return () => { live = false }
  }, [product.id, kind, from, run])
  useEffect(() => {
    let live = true
    setOptions(undefined); setValues({})
    if (model) void run(async () => { const list = await api.options(product.id, model); if (live) { setOptions(list); setValues(Object.fromEntries(list.flatMap(o => o.value === undefined ? [] : [[o.name, o.value]]))) } }, true)
    return () => { live = false }
  }, [product.id, model, run])
  const send = (event: FormEvent) => { event.preventDefault(); void run(() => api.make(product.id, { kind, model, prompt, options: values, ...(reference ? { reference } : {}) })) }
  const choose = (o: MakeOption, index: string) => setValues(now => { const next = { ...now }; if (index === '') delete next[o.name]; else next[o.name] = o.choices[Number(index)]; return next })
  return <form className="growth-card" onSubmit={send}>
    <textarea name="prompt" rows={4} maxLength={4000} aria-label={t('What should it show?')} placeholder={t('What should it show? Name the product, the person, the place and any text in it.')} value={prompt} onChange={e => setPrompt(e.target.value)}/>
    <div className="growth-row">
      <label>{t('Start from')}<select value={reference} onChange={e => setReference(e.target.value)}><option value="">{t('Nothing')}</option>
        {view.creatives.filter(makeable).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>{t('Model')}<select name="model" value={model} disabled={!models} onChange={e => setModel(e.target.value)}>{!models && <option value="">{t('Loading…')}</option>}
        {models?.map(m => <option key={m.id} value={m.id}>{m.name}{m.credits !== undefined && ' · ' + t('from {credits} credits', { credits: m.credits })}</option>)}</select></label>
      {options?.map(o => <label key={o.name} title={o.about}>{o.name.replaceAll('_', ' ')}<select data-option={o.name} value={values[o.name] === undefined ? '' : String(o.choices.indexOf(values[o.name]))} onChange={e => choose(o, e.target.value)}>
        {o.value === undefined && <option value="">{t('Default')}</option>}{o.choices.map((c, i) => <option key={String(c)} value={i}>{String(c)}</option>)}</select></label>)}
    </div>
    <div className="growth-row"><Button type="submit" variant="primary" data-action="make" disabled={busy || !prompt.trim() || !options}>{t('See the price and make it…')}</Button>
      <small>{t('Floniks names the exact credits first. You confirm them, then it starts.')}</small></div>
  </form>
}

const signInText: Record<GrowthService, string> = {
  floniks: 'Floniks makes pictures and videos with many models and takes credits from your own Floniks account. Planaria asks for the price of each one before you confirm it.',
  meta: 'Meta runs ads on Facebook and Instagram. You need an ad account with a payment method and a Facebook page. Meta ends this sign-in after a while, then you sign in again.',
  tiktok: 'TikTok runs video ads. You need an ad account with a payment method and a TikTok account that may be used in its ads.'
}
const serviceTitle = (service: GrowthService) => service === 'floniks' ? 'Floniks' : adPlatformNames[service]
/** The owner signs in on the service's own page, in the Chrome of this profile. */
function SignIn({ service, view, run, children }: { service: GrowthService; view: GrowthView; run: Run; children: ReactNode }) {
  const t = useText(growthMessages), [waiting, setWaiting] = useState(false), name = serviceTitle(service), state = view.signIns[service]
  const start = () => { setWaiting(true); void run(async () => { await api.signIn(service) }, true).finally(() => setWaiting(false)) }
  if (state === 'signed-in') return <>{children}
    <div className="growth-row growth-foot"><small>{t('Signed in to {name}', { name })}</small><Button variant="ghost" onClick={() => void run(async () => { await api.signOut(service) })}>{t('Sign out')}</Button></div></>
  return <section className="growth-card" data-sign-in={service}>
    <h2><ServiceIcon id={service} size={22}/>{t(state === 'expired' ? 'Sign in to {name} again' : 'Connect {name}', { name })}</h2>
    <p>{t(signInText[service])}</p>
    {waiting ? <Waiting reopen={() => void api.reopen(service)} cancel={() => void api.cancel(service)}/>
      : <div className="growth-row"><Button variant="primary" data-action={'sign-in-' + service} onClick={start}>{t('Sign in in Chrome')}</Button></div>}
  </section>
}
function Waiting({ reopen, cancel }: { reopen(): void; cancel(): void }) {
  const t = useText(growthMessages)
  return <div className="growth-row" role="status"><span>{t('Finish in the Chrome of this profile. This page goes on by itself.')}</span>
    <Button onClick={reopen}>{t('Open the page again')}</Button><Button variant="ghost" onClick={cancel}>{t('Cancel')}</Button></div>
}

function CreativePick({ view, chosen, choose, none, kind }: Pick<PageProps, 'view' | 'chosen' | 'choose'> & { none?: boolean; kind?: Creative['kind'] }) {
  const t = useText(growthMessages)
  return <label>{t(kind === 'video' ? 'Video' : 'Picture or video')}<select name="creative" value={chosen ?? ''} onChange={e => choose(e.target.value || undefined)}><option value="">{t(none ? 'None' : 'Choose…')}</option>
    {view.creatives.filter(c => !kind || c.kind === kind).map(c => <option key={c.id} value={c.id}>{t(c.kind === 'image' ? 'Picture' : 'Video')} · {c.name}</option>)}</select></label>
}

/** Every network with its accounts: connect one, and choose whether this product uses it. Posts are written on the creatives page. */
function Channels({ product, view, busy, run, go }: PageProps & { go: Go }) {
  const t = useText(growthMessages), [open, setOpen] = useState<NetworkId[]>(), [problem, setProblem] = useState(''), [waiting, setWaiting] = useState<NetworkId>()
  const linked = view.social ?? []
  const load = () => { setProblem(''); api.networks().then(setOpen, error => setProblem(clean(error))) }
  useEffect(load, [])
  const connect = async (network: NetworkId) => {
    setWaiting(network)
    await run(() => api.connect(product.id, network), true)
    setWaiting(undefined)
  }
  return <>
    <p>{t('You agree on the network’s own page in the linked Chrome. The sign-in is kept in this computer’s keychain.')}</p>
    {problem && <div className="growth-row"><p className="growth-problem">{t(problem)}</p><Button onClick={load}>{t('Try again')}</Button></div>}
    <ul className="growth-channels" data-connect>{networks.map(id => {
      const own = view.accounts.filter(a => a.network === id), on = own.some(a => !a.expired)
      return <li key={id} data-network={id} data-on={on}>
        <div><ServiceIcon id={id} size={26}/><span><b>{networkNames[id]}</b><small>{t(networkNotes[id])}</small></span>
          {own.length > 0 && <small className={on ? 'growth-on' : 'growth-wait'}>{t(on ? 'Connected' : 'Signed out')}</small>}
          {waiting !== id && (open && !open.includes(id) ? <small>{t('Not open yet')}</small>
            : <Button variant={own.length ? 'ghost' : undefined} data-action={'connect-' + id} disabled={busy || !!waiting || !open} onClick={() => void connect(id)}>{t(own.length ? 'Connect another' : 'Connect')}</Button>)}</div>
        {waiting === id && <Waiting reopen={() => void api.reopenConnect()} cancel={() => void api.cancelConnect()}/>}
        {own.map(a => <div key={a.id} className="growth-account" data-account={a.id} data-expired={!!a.expired}>
          <label className="growth-check"><input type="checkbox" checked={linked.includes(a.id)} disabled={busy} onChange={e => void run(() => api.link(product.id, e.target.checked ? [...linked, a.id] : linked.filter(id => id !== a.id)))}/>{a.name}</label>
          <small>{t(a.expired ? 'Signed out' : linked.includes(a.id) ? 'Used by {name}' : 'Not used by {name}', { name: product.name })}</small>
          {a.expired && <Button disabled={busy} data-action={'again-' + a.network} onClick={() => void run(() => api.connect(product.id, a.network), true)}>{t('Connect again')}</Button>}
          <Button variant="ghost" disabled={busy} onClick={() => void run(() => api.disconnect(product.id, a.id))}>{t('Disconnect…')}</Button></div>)}
      </li> })}</ul>
    <small>{t('TikTok lets new apps post in private only, and Facebook pages need an app that Meta has reviewed. Both are not offered yet.')}</small>
    {linked.length > 0 && <div className="growth-row"><Button variant="primary" data-action="write-post" onClick={() => go('creatives', undefined, 'post')}><Icon name="edit" size={14}/>{t('Write a post')}</Button></div>}
  </>
}

const statusText: Record<PostStatus, string> = { scheduled: 'Scheduled', sending: 'Sending', sent: 'Posted', error: 'Failed', missed: 'Missed: Planaria was closed', unknown: 'Unclear, look at the network' }
const shelves = [{ id: 'queue', title: 'Queue' }, { id: 'drafts', title: 'Drafts' }, { id: 'sent', title: 'Posted' }] as const
/** Words and a picture or video for the accounts of this product: posted now, at a time, or kept as a draft. */
function Compose({ product, view, busy, run, chosen, choose, go, writing: { text, draft }, write }: PageProps & { go: Go; writing: Writing; write(next: Writing): void }) {
  const t = useText(growthMessages), lang = useLanguage()
  const linked = view.social ?? [], mine = view.accounts.filter(a => linked.includes(a.id))
  const [left, setLeft] = useState<string[]>([]), [mode, setMode] = useState<PostWhen['mode']>('now'), [at, setAt] = useState('')
  const [note, setNote] = useState(''), [shelf, setShelf] = useState<typeof shelves[number]['id']>('queue')
  const creative = view.creatives.find(c => c.id === chosen), targets = mine.filter(a => !left.includes(a.id)), problems = text.trim() ? targets.flatMap(a => postProblem(a, text, creative) ?? []) : []
  const long = targets.some(a => a.network === 'x') && lengthOnX(text) > 280, drafts = view.drafts ?? []
  const post = { accounts: targets.map(a => a.id), text, ...(creative ? { creative: creative.id } : {}) }
  const setText = (text: string) => write({ text, draft }), empty = () => { write({ text: '' }); choose(undefined) }
  const send = async () => {
    if (!await run(() => api.post(product.id, { ...post, when: mode === 'at' ? { mode, at: new Date(at).getTime() } : { mode } }))) return
    if (draft) await run(() => api.removeDraft(product.id, draft))
    empty(); setShelf(mode === 'at' ? 'queue' : 'sent')
  }
  const keep = async () => { if (await run(() => api.saveDraft(product.id, post, draft))) { empty(); setShelf('drafts') } }
  const rows = view.posts.filter(p => (p.status === 'sent') === (shelf === 'sent')), size = { queue: view.posts.filter(p => p.status !== 'sent').length, drafts: drafts.length, sent: view.posts.filter(p => p.status === 'sent').length }
  return <>
    <section className="growth-card growth-compose">
      {mine.length ? <div className="growth-row growth-title">{mine.map(a => <label key={a.id} className="growth-check"><input type="checkbox" data-post-to={a.network} checked={!left.includes(a.id)} onChange={e => setLeft(e.target.checked ? left.filter(id => id !== a.id) : [...left, a.id])}/><ServiceIcon id={a.network} size={18}/>{a.name}</label>)}</div>
        : <div className="growth-row"><small>{t('No account belongs to this product yet. You can write and keep a draft.')}</small><Button data-action="to-accounts" onClick={() => go('social')}>{t('Connect an account')}</Button></div>}
      <form className="growth-ideas" onSubmit={e => { e.preventDefault(); void run(() => api.suggest(product.id, note)) }}>
        <div className="growth-row"><label>{t('What is it about? (optional)')}<input name="about" maxLength={500} placeholder={t('For example: ask for feedback on the timetable, in English')} value={note} onChange={e => setNote(e.target.value)}/></label>
          <Button type="submit" data-action="suggest" disabled={busy}><Icon name="agent"/>{t(view.busy === 'write' ? 'Writing…' : view.ideas?.length ? 'Write three others' : 'Write three posts for me')}</Button></div>
        <small>{t('Your own Claude Code or Codex reads the product’s page and writes. It counts towards your subscription. Nothing is posted.')}</small>
        {!!view.ideas?.length && <ul className="growth-list">{view.ideas.map(idea => <li key={idea.text} data-idea><span><span>{idea.text}</span><small>{idea.why}</small>{idea.picture && <small>{t('Picture: {idea}', { idea: idea.picture })}</small>}</span>
          <Button data-action="use-idea" onClick={() => setText(idea.text)}>{t('Use this')}</Button></li>)}</ul>}
      </form>
      <div className="growth-paper" data-picture={!!creative}>
        <div><textarea name="post" rows={7} maxLength={10000} aria-label={t('Text of the post')} placeholder={t('Text of the post')} value={text} onChange={e => setText(e.target.value)}/>
          <small>{t('{count} characters', { count: text.length })}</small></div>
        {creative && <Picture key={creative.id} product={product.id} creative={creative}/>}
      </div>
      <div className="growth-row"><CreativePick view={view} chosen={chosen} choose={choose} none/>
        <label>{t('When')}<select name="when" value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="now">{t('Now')}</option><option value="at">{t('At a time')}</option></select></label>
        {mode === 'at' && <input type="datetime-local" name="at" aria-label={t('Time')} value={at} onChange={e => setAt(e.target.value)}/>}</div>
      {mode === 'at' && <small>{t('It goes out while this profile is open in Planaria. If it is closed at that time, you are asked again.')}</small>}
      {long && <p>{t('Longer than 280 characters: X takes it only from Premium accounts.')}</p>}
      {problems.map(p => <p key={p.text + p.params.service} className="growth-problem">{t(p.text, p.params)}</p>)}
      <div className="growth-row"><Button variant="primary" data-action="post" disabled={busy || !targets.length || !text.trim() || problems.length > 0 || mode === 'at' && !at} onClick={() => void send()}>{t(mode === 'now' ? 'Post now…' : 'Schedule…')}</Button>
        <Button data-action="save-draft" disabled={busy || !text.trim()} onClick={() => void keep()}>{t('Save as draft')}</Button>
        <small>{t('You see the full post once more before it goes out.')}</small></div>
    </section>
    <div className="growth-row growth-pick">{shelves.map(({ id, title }) => <Button key={id} data-shelf={id} aria-pressed={shelf === id} onClick={() => setShelf(id)}>{t(title)}<small>{size[id]}</small></Button>)}</div>
    {!size[shelf] && <p>{t('Nothing here yet.')}</p>}
    {shelf === 'drafts' ? drafts.length > 0 && <ul className="growth-list">{drafts.map(d => <li key={d.id} data-draft={d.id}><span><span>{d.text}</span><small>{d.accounts.flatMap(id => { const a = view.accounts.find(a => a.id === id); return a ? networkNames[a.network] : [] }).join(' · ')}</small></span>
        <small>{new Date(d.at).toLocaleString(lang)}</small>
        <Button data-action="open-draft" onClick={() => { write({ text: d.text, draft: d.id }); choose(d.creative); setLeft(mine.filter(a => d.accounts.length && !d.accounts.includes(a.id)).map(a => a.id)) }}>{t('Go on writing')}</Button>
        <Button variant="ghost" disabled={busy} data-action="clear-draft" onClick={() => { if (draft === d.id) write({ text }); void run(() => api.removeDraft(product.id, d.id)) }}>{t('Clear')}</Button></li>)}</ul>
      : rows.length > 0 && <ul className="growth-list">{rows.map(p => <li key={p.id} data-status={p.status} data-network={p.network}><ServiceIcon id={p.network} size={20}/><span><b>{networkNames[p.network]} · {p.accountName}</b><span>{p.text}</span>{p.error && <small className="growth-problem">{p.error}</small>}</span>
        <small>{t(statusText[p.status])} · {new Date(p.status === 'sent' ? p.at : p.due).toLocaleString(lang)}</small>
        {p.url && <Button onClick={() => void run(() => api.open(product.id, p.id))}>{t('Look at it')}<Icon name="external" size={13}/></Button>}
        {(p.status === 'missed' || p.status === 'error') && <Button disabled={busy} data-action="resend" onClick={() => void run(() => api.resend(product.id, p.id))}>{t('Post now…')}</Button>}
        {p.status !== 'sent' && p.status !== 'sending' && <Button variant="ghost" disabled={busy} data-action="take-back" onClick={() => void run(() => api.unschedule(product.id, p.id))}>{t(p.status === 'scheduled' ? 'Take back' : 'Clear')}</Button>}</li>)}</ul>}
  </>
}

function Ads(props: PageProps) {
  const { view } = props, [platform, setPlatform] = useState<AdPlatform>(() => adPlatforms.find(p => view.ads?.[p]) ?? 'meta')
  return <>
    <div className="growth-row growth-pick">{adPlatforms.map(id => <Button key={id} data-platform={id} aria-pressed={platform === id} onClick={() => setPlatform(id)}><ServiceIcon id={id} size={18}/>{adPlatformNames[id]}</Button>)}</div>
    <SignIn key={platform} service={platform} view={view} run={props.run}><AdForm {...props} platform={platform}/></SignIn>
    {view.tests.length > 0 && <ul className="growth-list">{view.tests.map(test => <Test key={test.id} {...props} test={test}/>)}</ul>}
  </>
}
function AdForm({ product, view, busy, run, chosen, choose, platform }: PageProps & { platform: AdPlatform }) {
  const t = useText(growthMessages), ads = view.ads?.[platform], tiktok = platform === 'tiktok', service = adPlatformNames[platform]
  const [places, setPlaces] = useState<{ accounts: AdAccount[]; pages: AdPage[] }>(), [account, setAccount] = useState(ads?.account.id ?? ''), [page, setPage] = useState(ads?.page.id ?? '')
  const [form, setForm] = useState({ name: '', link: '', text: '', headline: '', countries: '', budget: '', days: '7', stop: '' })
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value })
  const load = () => run(async () => { setPlaces(await api.adPlaces(product.id, platform)) })
  const currency = ads?.account.currency ?? '', usable = view.creatives.some(c => c.id === chosen && (!tiktok || c.kind === 'video'))
  const create = async () => { if (await run(() => api.createTest(product.id, { ...form, platform, creative: chosen, countries: form.countries.toUpperCase().split(/[\s,，、]+/).filter(Boolean), budget: Number(form.budget), days: Number(form.days), stop: Number(form.stop) }))) setForm({ ...form, name: '' }) }
  const input = (key: keyof typeof form, label: string, more: object = {}) => <label>{t(label, { currency })}<input name={key} value={form[key]} onChange={set(key)} {...more}/></label>
  const pages = places?.pages.filter(p => !p.account || p.account === account) ?? []
  return places || !ads ? <section className="growth-card"><h2>{t('Which ad account and page belong to {name}?', { name: product.name })}</h2>
    {!places ? <div className="growth-row"><Button variant="primary" data-action="ad-places" disabled={busy} onClick={() => void load()}>{t('Show my ad accounts')}</Button></div> : <>
      <div className="growth-row"><label>{t('Ad account')}<select name="account" value={account} onChange={e => { setAccount(e.target.value); if (tiktok) setPage('') }}><option value="">{t('Choose…')}</option>{places.accounts.map(a => <option key={a.id} value={a.id} disabled={!a.ready}>{a.name} · {a.currency}</option>)}</select></label>
        <label>{t(tiktok ? 'TikTok account' : 'Facebook page')}<select name="page" value={page} onChange={e => setPage(e.target.value)}><option value="">{t('Choose…')}</option>{pages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
      {places.accounts.filter(a => a.why).map(a => <p key={a.id} className="growth-problem">{a.name}: {t(a.why!)}</p>)}
      {!places.accounts.length && <p>{t('{service} shows no ad account for this sign-in.', { service })}</p>}
      {tiktok && account && !pages.length && <p>{t('No TikTok account may be used in this ad account’s ads yet. Allow one in TikTok Ads Manager.')}</p>}
      <div className="growth-row"><Button variant="primary" data-action="link-ads" disabled={busy || !account || !page} onClick={() => void run(async () => { const next = await api.linkAds(product.id, platform, account, page); setPlaces(undefined); return next })}>{t('Save')}</Button>
        <Button onClick={() => void run(() => api.open(product.id, platform))}>{t('Open Ads Manager')}<Icon name="external" size={13}/></Button></div></>}
  </section> : <form className="growth-card" onSubmit={e => { e.preventDefault(); void create() }}>
    <div className="growth-row growth-title"><h2>{t('New ad test')}</h2><small>{ads.account.name} · {ads.page.name}</small><Button variant="ghost" disabled={busy} onClick={() => void load()}>{t('Change')}</Button></div>
    <div className="growth-fields">{input('name', 'Name of the test', { maxLength: 100 })}{input('link', 'Page people land on', { type: 'url', placeholder: 'https://' })}{!tiktok && input('headline', 'Headline', { maxLength: 100 })}
      <CreativePick view={view} chosen={usable ? chosen : undefined} choose={choose} kind={tiktok ? 'video' : undefined}/>
      {input('countries', 'Countries, such as SG, US')}{input('budget', 'Most it may spend ({currency})', { inputMode: 'decimal' })}{input('days', 'Days', { type: 'number', min: 1, max: 30 })}{input('stop', 'Stop line: cost per click ({currency})', { inputMode: 'decimal' })}</div>
    <textarea name="text" rows={4} maxLength={tiktok ? 100 : 2000} aria-label={t('Text of the ad')} placeholder={t('Text of the ad')} value={form.text} onChange={set('text')}/>
    {tiktok && <small>{t('TikTok asks for about 20 US dollars per day at least, and takes videos only.')}</small>}
    <div className="growth-row"><Button type="submit" variant="primary" data-action="create-test" disabled={busy || !usable}>{t('Prepare without spending…')}</Button><small>{t('It is made switched off. Starting it is a separate step.')}</small></div>
  </form>
}

const verdictText = { waiting: 'Too few clicks to decide', go: 'Under your stop line', stop: 'Above your stop line. Pause it.' }
function Test({ product, busy, run, test }: PageProps & { test: AdTest }) {
  const t = useText(growthMessages), lang = useLanguage(), now = Date.now(), running = testRunning(test, now), over = !!test.ends && test.ends <= now
  const money = (value: number) => test.currency + ' ' + value.toLocaleString(lang, { maximumFractionDigits: 2 }), { verdict, perClick } = testVerdict(test, now), r = test.results
  return <li data-test={test.id} data-state={test.state}><span><b>{adPlatformNames[test.platform]} · {test.name}</b>
    <span>{t('Up to {budget} in {days} days', { budget: money(test.budget), days: test.days })} · {t('stop line {stop} per click', { stop: money(test.stop) })}</span>
    {r ? <span>{r.spent !== undefined && t('Spent {spent}', { spent: money(r.spent) })}{r.clicks !== undefined && ' · ' + t('{count} clicks', { count: r.clicks })}{perClick !== undefined && ' · ' + t('{cost} per click', { cost: money(perClick) })} · <b data-verdict={verdict}>{t(verdictText[verdict])}</b></span> : null}
    {r && <small>{t('From {service}, whole test, read {time}', { service: adPlatformNames[test.platform], time: new Date(r.at).toLocaleString(lang) })}</small>}</span>
    <small>{t(test.state === 'unfinished' ? 'Not finished' : over ? 'Over' : running ? 'Running' : 'Paused')}{test.ends && !over && ' · ' + t('ends {time}', { time: new Date(test.ends).toLocaleString(lang) })}</small>
    <div className="growth-row">
      {test.state === 'unfinished' && <Button disabled={busy} data-action="finish-test" onClick={() => void run(() => api.finishTest(product.id, test.id))}>{t('Go on…')}</Button>}
      {test.state === 'paused' && !over && <Button variant="primary" disabled={busy} data-action="start-test" onClick={() => void run(() => api.startTest(product.id, test.id))}>{t('Start spending…')}</Button>}
      {running && <Button variant="primary" disabled={busy} data-action="pause-test" onClick={() => void run(() => api.pauseTest(product.id, test.id))}>{t('Pause')}</Button>}
      {test.state !== 'unfinished' && <Button disabled={busy} data-action="read-test" onClick={() => void run(() => api.readTest(product.id, test.id))}>{t('Read results')}</Button>}
    </div></li>
}

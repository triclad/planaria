import { DialogControls } from './WindowControls'
import { ErrorText } from './ErrorText'
import { useEffect, useRef, useState } from 'react'
import { useLanguage, useText } from './i18n'
import { ideasMessages } from '../../main/domain/locales/ideas'
import { templates } from '../../main/domain/bootstrap'
import { blankIdea, decisions, discussionSource, ideaRef, questions, type Idea, type IdeaDraft } from '../../main/domain/ideas'
import { AGENT_LABELS, type AgentKind, type BrowserAgent, type Product, type SessionProfile } from '../../main/domain/model'
import { Discover } from './Discover'
import { Icon } from './Icon'
import './ideas.css'

interface Props {
  profile: SessionProfile | null
  agents: Record<AgentKind,boolean>
  products: Product[]
  initial?: string
  close(): void
  launch(idea: Idea): void
  activate(id: string): void
  select(id: string): void
}
const fields = [
  ['audience','Target users','Who has this problem, and who pays?'],
  ['problem','Problem & frequency','What happened last time? How often? What did it cost?'],
  ['solution','First version','What is the smallest workflow worth trying?'],
  ['alternatives','Alternatives','What do users do now? Why would they switch?'],
  ['business','Distribution & pricing','How will you reach buyers? What would you charge?'],
  ['validation','Validation test','By when? How many users? What result would make you stop?'],
  ['evidence','Evidence & sources','Add dated observations, counterexamples and source links. Remove credentials and private details.']
] as const
const errorMessage = (error: unknown) => String(error).replace(/^.*Error: /, '')
type Page = 'Discover' | 'My ideas' | 'Edit idea' | 'Research report'
function DecisionOptions() {
  const t = useText(ideasMessages)
  return Object.entries(decisions).map(([id,label]) => <option key={id} value={id}>{t(label)}</option>)
}

export function IdeaLibrary({ ideas, open }: { ideas: Idea[]; open(idea: Idea): void }) {
  const lang = useLanguage()
  const t = useText(ideasMessages)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const rows = ideas.filter(({ draft }) => (!filter || draft.decision === filter) &&
    [draft.title,draft.audience,draft.problem,draft.evidence].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <div className="idea-row">
      <input type="search" aria-label={t('Search ideas')} value={query} placeholder={t('Search title, audience or source')}
        onChange={e => setQuery(e.target.value)}/>
      <select aria-label={t('Filter by decision')} value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">{t('All decisions')}</option><DecisionOptions/>
      </select>
    </div>
    {!rows.length && <p>{ideas.length ? t('No matching ideas.') : t('Choose a hypothesis in Discover or capture a problem with New idea.')}</p>}
    {rows.map(idea => <button key={idea.id} className="idea-card" onClick={() => open(idea)}>
      <span><strong>{idea.draft.title}</strong>
        <small>{idea.draft.audience || idea.draft.problem || t('Audience to explore')}</small>
        <small>{new Date(idea.updatedAt).toLocaleDateString(lang)}{idea.study && ' · ' + (idea.study.running ? t('Research in progress') : t('Research session'))}
          {idea.product && ' · ' + idea.product.name}</small></span>
      <span className="idea-badge">{t(decisions[idea.draft.decision])}</span><Icon name="arrow" size={14}/>
    </button>)}
  </>
}

export function IdeaSummary({ idea, visit }: { idea: Idea; visit?(url: string): void }) {
  const t = useText(ideasMessages)
  const gaps = questions(idea.draft, useLanguage())
  const links = [...new Set(idea.draft.evidence.split(/\r?\n/).map(url => url.trim()).filter(discussionSource))]
  return <div className="idea-summary">
    <h2>{t('Next checks')}</h2>
    {gaps.length ? <ul>{gaps.map(gap => <li key={gap}>{gap}</li>)}</ul> :
      <p>{t('Run the experiment. Record the result and the strongest reason to stop before revisiting your decision.')}</p>}
    <small>{t('These are working hypotheses. Verify the sources and look for counterexamples.')}</small>
    {fields.map(([key, label]) => idea.draft[key] && <section key={key}><h2>{t(label)}</h2><p>{idea.draft[key]}</p>
      {key === 'evidence' && visit && links.map(url => <button className="line" key={url} title={url} onClick={() => visit(url)}>
        <Icon name="external"/><span className="path">{url}</span></button>)}
    </section>)}
  </div>
}

export function Ideas({ profile, agents, products, initial, close, launch, activate, select }: Props) {
  const lang = useLanguage()
  const t = useText(ideasMessages)
  const dialog = useRef<HTMLDialogElement>(null)
  const article = useRef<HTMLElement>(null)
  const [page, setPage] = useState<Page>('Discover')
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [selected, choose] = useState<Idea>()
  const [draft, setDraft] = useState<IdeaDraft>(blankIdea)
  const [captured, setCaptured] = useState('')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [agent, setAgent] = useState<BrowserAgent>(agents.codex ? 'codex' : 'claude')
  const [include, setInclude] = useState(false)
  const [study, setStudy] = useState('')
  const api = window.planaria.ideas
  const product = products.find(p => p.id === selected?.product?.id && p.addedAt === selected?.product?.addedAt)

  function show(next: Page) {
    setError(''); setMessage(''); setStudy(''); setInclude(false); setDirty(false); setPage(next)
    article.current?.scrollTo(0, 0)
  }
  function open(idea: Idea) {
    choose(idea); show('Research report')
  }
  function edit(idea?: Idea, seed?: Partial<IdeaDraft>) {
    choose(idea); setDraft(idea?.draft ?? { ...blankIdea, ...seed })
    setCaptured(seed?.evidence ?? '')
    show('Edit idea')
  }
  function change(fields: Partial<IdeaDraft>) {
    setDraft(d => ({ ...d, ...fields }))
    setDirty(true)
  }
  function upsert(idea: Idea) {
    setIdeas(rows => [idea, ...rows.filter(r => r.id !== idea.id)])
  }
  async function run(task: () => Promise<void>) {
    if (busy) return
    setError(''); setMessage(''); setBusy(true)
    try { await task() } catch (e) { setError(errorMessage(e)); article.current?.scrollTo(0,0) }
    finally { setBusy(false) }
  }
  useEffect(() => {
    dialog.current?.showModal()
    let current = true
    void api.list().then(rows => {
      if (!current) return
      setIdeas(rows)
      const idea = rows.find(row => row.id === initial)
      if (idea) open(idea)
    }, e => { if (current) setError(errorMessage(e)) })
    const off = window.planaria.sessions.onChanged(sessions => {
      const update = (idea: Idea) => idea.study?.running && !sessions.some(s => s.id === idea.study?.session && !s.endedAt)
        ? { ...idea, study: { ...idea.study, running: false } } : idea
      setIdeas(rows => rows.map(update))
      choose(row => row && update(row))
    })
    return () => { current = false; off() }
  }, [])
  const dismiss = () => {
    if (dirty) { setError('Save the idea or discard your edits before closing.'); article.current?.scrollTo(0,0) }
    else if (!busy) close()
  }
  const locked = busy || dirty
  const studyInfo = selected?.study

  return <dialog ref={dialog} aria-label={t('Product ideas')} className="setup ideas" onCancel={e => { e.preventDefault(); dismiss() }}>
    <header><Icon name="bulb" size={16}/><strong>{t('Product ideas')}</strong><span className="path">{profile?.name ?? t('Local')}</span>
      <DialogControls name="ideas"><button data-window="close" aria-label={t('Close ideas')} className="icon" disabled={busy} onClick={dismiss}><Icon name="close"/></button></DialogControls>
    </header>
    <div className="setup-body">
      <nav>
        <button aria-pressed={page === 'Discover'} disabled={locked} onClick={() => show('Discover')}><Icon name="search"/>{t('Discover')}</button>
        <button aria-pressed={page === 'My ideas'} disabled={locked} onClick={() => show('My ideas')}><Icon name="layers"/>{t('My ideas')} · {ideas.length}</button>
        <button aria-pressed={page === 'Edit idea' && !selected} disabled={locked} onClick={() => edit()}><Icon name="add"/>{t('New idea')}</button>
        {ideas.length > 0 && <h2>{t('Recent')}</h2>}
        {ideas.slice(0, 10).map(row => <button className="idea-recent" key={row.id} title={row.draft.title}
          disabled={locked} aria-pressed={selected?.id === row.id && (page === 'Research report' || page === 'Edit idea')} onClick={() => open(row)}>
          <span className="path">{row.draft.title}</span>
        </button>)}
      </nav>
      <article ref={article} aria-busy={busy}>
        <div className="actions">
          <h1>{t(page === 'Edit idea' && !selected ? 'New idea' : page)}</h1>
          {page === 'Research report' && selected && <button onClick={() => edit(selected)} disabled={busy}><Icon name="edit"/>{t('Edit idea')}</button>}
          {page === 'Discover' && <small>{t('Find a problem worth solving')}</small>}
        </div>
        {error && <div role="alert" className="error"><ErrorText message={error}/></div>}
        {message && <small role="status">{t(message)}</small>}
        <div hidden={page !== 'Discover'}><Discover profile={profile} capture={seed => edit(undefined, seed)}/></div>
        {page === 'My ideas' && <IdeaLibrary ideas={ideas} open={open}/>}
        {page === 'Edit idea' && <form className="idea-editor" autoComplete="off" onSubmit={e => {
          e.preventDefault()
          void run(async () => {
            const saved = await api.save(draft, selected && ideaRef(selected))
            upsert(saved); open(saved)
          })
        }}>
          {captured && ideas.length > 0 && <label>{t('Add this source to')}
            <select aria-label={t('Source destination')} disabled={dirty} value={selected?.id ?? ''} onChange={e => {
              const dest = ideas.find(row => row.id === e.target.value)
              if (!dest || !draft.evidence) return
              const evidence = [dest.draft.evidence, captured].filter(Boolean).join('\n\n')
              if (evidence.length > 4000) { setError('This source would exceed 4,000 characters. Shorten the existing notes first.'); return }
              choose(dest); setDraft({ ...dest.draft, evidence }); setDirty(true); setError('')
            }}>
              <option value="">{t('A new idea')}</option>{ideas.map(i => <option value={i.id} key={i.id}>{i.draft.title}</option>)}
            </select>
          </label>}
          <div className="idea-title">
            <label>{t('Working title')}<input required name="title" maxLength={120} value={draft.title} placeholder={t('What could you improve?')}
              onChange={e => change({ title: e.target.value })}/></label>
            <label>{t('Decision')}<select name="decision" value={draft.decision} onChange={e => change({ decision: e.target.value as IdeaDraft['decision'] })}>
              <DecisionOptions/>
            </select></label>
            <label>{t('Starter')}<select name="starter" value={draft.template} onChange={e => change({ template: e.target.value as IdeaDraft['template'] })}>
              {templates.map(item => <option key={item.id} value={item.id}>{t(item.title)}</option>)}
            </select></label>
          </div>
          <small>{t('Start with a title. Add what you know and leave open questions blank. Keep credentials out.')}</small>
          <div className="idea-fields">
            {fields.map(([key,label,hint]) => <label key={key}>{t(label)}
              <textarea name={key} rows={key === 'evidence' ? 3 : 4} maxLength={key === 'evidence' ? 4000 : 1000}
                value={draft[key] ?? ''} placeholder={t(hint)} onChange={e => change({ [key]: e.target.value })}/>
            </label>)}
          </div>
          <div className="idea-row idea-save">
            <small>{t('Private to {profile} · No repository needed', { profile: profile?.name ?? t('Local') })}</small>
            <button type="button" className="ghost" disabled={busy} onClick={() => selected ? open(selected) : show('Discover')}>
              {dirty ? t('Discard edits') : t('Cancel')}</button>
            <button type="submit" className="primary" disabled={busy || !draft.title.trim()}>{t('Save idea')}<Icon name="arrow"/></button>
          </div>
        </form>}
        {page === 'Research report' && selected && <div className="idea-report">
          <div className="idea-row"><strong>{selected.draft.title}</strong><span className="idea-badge">{t(decisions[selected.draft.decision])}</span></div>
          <div className="idea-row">
            <small>{t(templates.find(item => item.id === selected.draft.template)!.title)} · {new Date(selected.updatedAt).toLocaleDateString(lang)}</small>
            <button disabled={busy} onClick={() => run(async () => {
              if (await api.export(ideaRef(selected), !!study)) setMessage('Markdown report saved.')
            })}>{t('Export Markdown')}</button>
            {selected.product ? <button disabled={!product || busy} onClick={() => product && select(product.id)}>
              {product ? t('Open product') : t('Product removed')}</button> :
              <button className="primary" disabled={busy} onClick={() => launch(selected)}>{t('New product from idea')}<Icon name="arrow"/></button>}
          </div>
          <section className="idea-agent">
            <div className="idea-row"><h2>{t('Public research')}</h2>
              {profile && <>
                <select aria-label={t('Research agent')} value={agent} disabled={busy || studyInfo?.running}
                  onChange={e => setAgent(e.target.value as BrowserAgent)}>
                  {(['codex','claude'] as const).map(a => <option value={a} key={a} disabled={!agents[a]}>{AGENT_LABELS[a]}</option>)}
                </select>
                <button disabled={busy || !agents[agent] || studyInfo?.running} onClick={() => run(async () => {
                  const session = await api.research(ideaRef(selected), agent, include)
                  if (session) activate(session)
                  else setMessage('Research cancelled.')
                })}>{studyInfo ? t('Research again…') : t('Research with AI…')}</button>
              </>}
            </div>
            <small>{!profile ? t('Open a named profile to use Codex or Claude Code. Local ideas stay here.') :
              !agents[agent] ? t('Install a coding agent and sign in through this profile to request public research.') :
                t('Compare three product directions, alternatives and pricing. Check sources and propose a test. Sends the brief to the agent provider after approval. Usage charges may apply.')}</small>
            {profile && selected.draft.evidence && <label><input type="checkbox" checked={include} disabled={busy || studyInfo?.running}
              onChange={e => setInclude(e.target.checked)}/>{t('Include my evidence and links in the next research session')}</label>}
            {studyInfo && <>
              <div className="idea-row">
                <small>{AGENT_LABELS[studyInfo.agent]} · {new Date(studyInfo.at).toLocaleString(lang)}
                  {studyInfo.stale && ' · ' + t('Idea changed since research started')}</small>
                {studyInfo.running ? <button onClick={() => activate(studyInfo.session)}>{t('View session')}</button> :
                  <button disabled={busy} onClick={() => run(async () => setStudy(await api.read(ideaRef(selected))))}>{t('Load AI report')}</button>}
              </div>
              <small>{studyInfo.running ? t('Exit the CLI after report.md is written. Then reopen this idea to read the report.') :
                study ? t('AI findings are included in the export. Verify all dates and sources.') : t('Load the report to include it in the export.')}</small>
            </>}
          </section>
          {study && <section className="idea-findings"><h2>{t('Unverified AI research')}</h2><pre>{study}</pre></section>}
          <IdeaSummary idea={selected} visit={url => run(() => window.planaria.profiles.openLink(url))}/>
        </div>}
      </article>
    </div>
  </dialog>
}

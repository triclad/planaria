import { DialogControls } from './WindowControls'
import { ErrorText } from './ErrorText'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { templates, suggestSlug, type BootstrapInput, type BootstrapResult, type TemplateId } from '../../main/domain/bootstrap'
import { AGENT_LABELS, type AgentKind, type SessionProfile } from '../../main/domain/model'
import { useLanguage, useText } from './i18n'
import { ideasMessages } from '../../main/domain/locales/ideas'
import { infrastructureMessages } from '../../main/domain/locales/infrastructure'
import { services, type Offer } from '../../main/domain/infrastructure'
import { Icon } from './Icon'
import { ideaRef, ideaStarter, type Idea } from '../../main/domain/ideas'
import './new-product.css'

interface Props {
  idea?: Idea
  profile: SessionProfile | null
  agents: Record<AgentKind, boolean>
  close(): void
  created(result: BootstrapResult): Promise<void>
}

const symbols = {
  landing: 'M3 5h18v14H3z M3 9h18 M6 13h5 M6 16h2',
  webapp: 'M3 4h18v16H3z M9 4v16 M9 11h12',
  api: 'M8 6L2 12l6 6 M16 6l6 6-6 6 M14 3l-4 18',
  mobile: 'M7 2h10q1 0 1 1v18q0 1-1 1H7q-1 0-1-1V3q0-1 1-1 M10 19h4 M11 5h2'
}
const priority: AgentKind[] = ['codex', 'claude', 'gemini', 'opencode']
const message = (e: unknown) => String(e).replace(/^.*Error: /, '')

export function NewProduct({ profile, agents, close, created, idea }: Props) {
  const lang = useLanguage()
  const t = useText(ideasMessages)
  const dialog = useRef<HTMLDialogElement>(null)
  const brief = useRef<HTMLTextAreaElement>(null)
  const [root, setRoot] = useState('')
  // The starting brief stays in its original language. A language switch alone is not an edit.
  const [seed] = useState(() => idea && ideaStarter(idea.draft, lang))
  const [template, setTemplate] = useState<TemplateId>(seed?.template ?? templates[0].id)
  // Only an untouched example follows language and template changes. Preserve all edits.
  const [draft, setDraft] = useState<string | undefined>(seed?.prompt ?? '')
  const [name, setName] = useState<string | undefined>(seed?.name)
  const [slug, setSlug] = useState<string>()
  // A late detection result must never change a local-only submission into an agent request.
  const [agent, setChoice] = useState<AgentKind | ''>(() => idea ? '' : priority.find(a => agents[a]) ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const infra = useText(infrastructureMessages)
  const [offer, setOffer] = useState<Offer>([])
  const [inherit, setInherit] = useState(true)
  const selected = templates.find(item => item.id === template)!
  const example = t(selected.example)
  const prompt = draft ?? example
  const productName = name ?? t(selected.title)
  const folder = slug ?? suggestSlug((name ?? selected.title).trim())
  const available = priority.filter(a => agents[a])
  const separator = root.includes('\\') ? '\\' : '/'

  useEffect(() => {
    dialog.current?.showModal()
    brief.current?.focus()
    void window.planaria.products.root().then(setRoot, (e: unknown) => setError(message(e)))
  }, [])

  useEffect(() => {
    let ignore = false
    void window.planaria.infrastructure.offer(folder).then(rows => { if (!ignore) setOffer(rows) }, () => {})
    return () => { ignore = true }
  }, [folder])

  const [leaving, setLeaving] = useState(false)
  const typed = draft !== (seed?.prompt ?? '') && draft !== undefined || name !== seed?.name || slug !== undefined
  const dismiss = () => { if (busy) return; if (typed && !leaving) setLeaving(true); else close() }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !root) return
    const data = new FormData(event.currentTarget)
    const optional = (key: string) => data.get(key)?.toString().trim() || undefined
    const input: BootstrapInput = {
      name: productName.trim(), slug: folder, template, prompt: prompt.trim() || example,
      agent: agent || undefined, repo: optional('repo'), domain: optional('domain'), project: optional('project'),
      ...(offer.length && !inherit ? { infrastructure: false } : {})
    }
    setBusy(true)
    setError('')
    try {
      const result = idea ? await window.planaria.ideas.create(ideaRef(idea), input) : await window.planaria.products.bootstrap(input)
      await created(result)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="setup new-product" aria-label={t('New product')}
    onCancel={event => { event.preventDefault(); dismiss() }}>
    <form onSubmit={submit} autoComplete="off" aria-busy={busy}>
      <header>
        <strong>{t('New product')}</strong>
        <span className="path" title={profile?.name}><Icon name="layers" size={14}/>{profile?.name ?? t('Local')}</span>
        <DialogControls name="create"><button data-window="close" type="button" className="icon" disabled={busy} aria-label={t('Close new product')} onClick={dismiss}><Icon name="close"/></button></DialogControls>
      </header>
      <div className="new-product-body">
        {idea && <small>{t('From Ideas · Review the draft below. Research notes and source material stay in Ideas.')}</small>}
        <fieldset disabled={busy}>
          <legend>{t('Choose a starter')}</legend>
          <div className="starter-grid">
            {templates.map(item => <label key={item.id}>
              <input type="radio" name="template" value={item.id} checked={template === item.id} onChange={() => setTemplate(item.id)}/>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={symbols[item.id]}/></svg>
              <strong>{t(item.title)}</strong>
              <small>{t(item.description)}</small>
            </label>)}
          </div>
        </fieldset>
        <div className="brief">
          <div>
            <label htmlFor="product-brief">{t('What should it do?')}</label>
            <button type="button" className="ghost" disabled={busy || prompt.includes(example) ||
              prompt.length + example.length + 1 > 8000}
              onClick={() => {
                setDraft(prompt.trim() ? prompt.trimEnd() + '\n' + example : undefined)
                brief.current?.focus()
              }}>{prompt.trim() ? t('Append example') : t('Use example')}</button>
          </div>
          <textarea name="prompt" id="product-brief" ref={brief} disabled={busy} aria-describedby="brief-info"
            value={prompt} onChange={e => setDraft(e.target.value)} placeholder={example} rows={3} maxLength={8000}/>
          <small id="brief-info">{!prompt.trim() && t('An empty brief uses the example.') + ' '}
            {t('Saved in the worktree at')} <code>.planaria/brief.md</code> {t('(Git ignored). Keep secrets out.')}</small>
        </div>
        <fieldset disabled={busy} className="product-location">
          <label>{t('Product name')}
            <input name="name" required maxLength={100} value={productName} onFocus={e => e.target.select()}
              pattern={/^[\p{L}\p{N} _.'\(\)+&\-]+$/u.source} title={t("Use letters, numbers, spaces or _ . ' ( ) + & -")}
              onChange={e => setName(e.target.value)}/>
          </label>
          <label>{t('Folder slug')}
            <input name="slug" value={folder} required maxLength={30} spellCheck={false} pattern={/^[a-z][a-z0-9\-]{1,28}[a-z0-9]$/.source}
              title={t('Use 3–30 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit.')}
              onChange={e => setSlug(e.target.value)} />
          </label>
          <small title={root + separator + folder}><Icon name="folder" size={14}/>
            <span><bdi dir="ltr">{root || t('Locating product folder…')}</bdi></span>{root && <b>{separator}{folder}</b>}</small>
        </fieldset>
        {offer.length > 0 && <fieldset disabled={busy} className="product-accounts">
          <label><input type="checkbox" name="infrastructure" checked={inherit} onChange={e => setInherit(e.target.checked)}/>{infra('Use the accounts of this profile')}</label>
          {inherit && <ul>{offer.map(row => <li key={row.id}><b>{services[row.id].name}</b> {row.label} <small>{row.account}</small></li>)}</ul>}
          <small>{infra('Nothing is created there now. You can change a product’s accounts later in the infrastructure profile.')}</small>
        </fieldset>}
        <details onToggle={e => { if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' }) }}>
          <summary>{t('Release settings')} <small>{t('Optional')}</small></summary>
          <fieldset disabled={busy}>
            <label>{t('GitHub repository')}<input name="repo" spellCheck={false} placeholder={(inherit && offer.find(row => row.id === 'github')?.target) || 'owner/repository'}/></label>
            <label>{t('Domain')}<input name="domain" spellCheck={false} placeholder="example.test"/></label>
            <label>{t('Google Cloud project ID')}<input name="project" spellCheck={false} placeholder={t('Existing project')}/></label>
          </fieldset>
          <small>{t('Saved to')} <code>launch.yaml</code>{t('. Cloud project creation stays off.')}</small>
        </details>
      </div>
      <div className="product-actions">
        {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
        {leaving && <div className="error" role="alert">{t('What you typed is not saved yet.')} <span className="actions">
          <button type="button" onClick={() => setLeaving(false)}>{t('Keep editing')}</button>
          <button type="button" data-action="discard" onClick={close}>{t('Discard and close')}</button></span></div>}
        <div>
          <label>{t('Agent')}
            <select name="agent" value={agent} disabled={busy} onChange={e => setChoice(e.target.value as AgentKind | '')}>
              {available.map(a => <option key={a} value={a}>{AGENT_LABELS[a]}</option>)}
              <option value="">{t('Starter only')}</option>
            </select>
          </label>
          <button type="button" disabled={busy} className="ghost" onClick={dismiss}>{t('Cancel')}</button>
          <button type="submit" className="primary" disabled={busy || !root}>
            {busy ? t('Creating…') : agent ? t('Create & start {agent}', { agent: AGENT_LABELS[agent] }) : t('Create product')}<Icon name="arrow"/>
          </button>
        </div>
        <small>{t('Creates a local Git repo without publishing.')} {agent
          ? t('{agent} sends the brief to its provider. Charges may apply.', { agent: AGENT_LABELS[agent] })
          : t('You can start an agent later from the workspace.')}</small>
      </div>
    </form>
  </dialog>
}

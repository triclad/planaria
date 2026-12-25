import { DialogControls } from './WindowControls'
import { useCallback, useEffect, useRef, useState } from 'react'
import { guides, stepOf, type GuideId, type GuideView, type HelperView, type NowView, type StepSpec, type Who } from '../../main/domain/guided'
import { services } from '../../main/domain/infrastructure'
import { infrastructureMessages } from '../../main/domain/locales/infrastructure'
import { guidedMessages } from '../../main/domain/locales/guided'
import type { AgentKind, BrowserAgent } from '../../main/domain/model'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { useText } from './i18n'
import './guided.css'

const api = () => window.planaria.guided
const message = (error: unknown) => String(error).replace(/^.*Error: /, '')
const whoText: Record<Who, string> = { you: 'You do this', planaria: 'Planaria does this after your yes', together: 'The AI leads, you decide' }
const agentNames: Record<BrowserAgent, string> = { claude: 'Claude Code', codex: 'Codex' }
const marks = { create: 'New', grant: 'Permission', enable: 'Switch on', write: 'On this computer' } as const

interface HelperProps { helper: HelperView; watch?(session: string): void; answer(id: string, yes: boolean): void; stop(): void }
/** What the agent is doing in the setup window, in the order the owner cares: a question, their turn, or its work. */
export function HelperPanel({ helper, watch, answer, stop }: HelperProps) {
  const t = useText(guidedMessages)
  const { state, says, wants, session } = helper
  const line = {
    starting: 'The AI is starting. This takes a few seconds.', working: 'The AI is looking at the page and going to the right place.',
    yours: 'Now it is your turn, in the Chrome window. The place is circled in red.', asking: 'The AI asks before it goes on.',
    question: 'The AI waits for you in its own window. It may need a sign-in or a yes there.', stuck: 'The AI cannot go on alone.', ended: 'The AI has stopped. You can start it again, or go on by yourself.'
  }[state]
  return <div className="guided-helper" data-helper={state} role="status">
    <header><Icon name="agent"/><b>{t(line)}</b></header>
    {says && ['yours', 'stuck'].includes(state) && <blockquote>{says}</blockquote>}
    {wants && <div className="guided-ask">
      <p>{t(wants.act === 'click' ? 'Press “{name}” on {host}?' : 'Enter {value} into “{name}” on {host}?', { name: wants.name, host: wants.host, value: wants.value ?? '' })}</p>
      <div className="actions">
        <button className="primary" data-action="allow" onClick={() => answer(wants.id, true)}>{t('Yes, press it')}</button>
        <button data-action="refuse" onClick={() => answer(wants.id, false)}>{t('No')}</button>
      </div>
    </div>}
    <div className="actions">
      {session && watch && <button className={state === 'question' ? 'primary' : 'ghost'} data-action="watch" onClick={() => watch(session)}><Icon name="terminal"/>{t('Show the AI’s window')}</button>}
      <button className="ghost" data-action="stop" onClick={stop}><Icon name="stop"/>{t('Stop the AI')}</button>
    </div>
  </div>
}

export interface StepProps {
  guide: GuideId
  step: StepSpec
  now: NowView
  looking?: boolean
  agents: Record<AgentKind, boolean>
  act(work: () => Promise<unknown>): void
  watch?(session: string): void
  newProduct?(): void
}
/** The one step that is open: what it is, who acts, what would be made, and one main button. */
export function StepCard({ guide, step, now, looking, agents, act, watch, newProduct }: StepProps) {
  const t = useText(guidedMessages)
  const ready = (['claude', 'codex'] as const).filter(kind => agents[kind])
  const [picked, setPicked] = useState<BrowserAgent>()
  const [copied, setCopied] = useState(false)
  const agent = picked ?? now.signInFirst ?? ready[0]
  const { change, waiting, helper, trouble, names } = now
  const infrastructure = useText(infrastructureMessages)
  const missing = trouble?.missing && services[trouble.missing].tool
  const here = !missing || typeof window === 'undefined' ? undefined : window.planaria?.mac ? missing.mac : window.planaria?.linux ? missing.linux : undefined
  const still = !!now.working || !!looking
  const signIn = ['signin', 'permit', 'allow'].includes(step.id)
  const page = step.page
  const open = (kind?: BrowserAgent) => act(() => api().open(guide, step.id, kind))
  const owner = step.id === 'place'
  const done = <button className={now.open && !helper && !now.signInFirst || owner || page?.alone ? 'primary' : ''} data-action="done" disabled={still} onClick={() => act(() => api().done(guide, step.id))}>
    {t(owner ? 'Use this place' : step.told?.label ?? 'Check now')}</button>
  return <section className="guided-step" data-step={step.id} aria-busy={still || !!waiting}>
    <span className={'guided-who ' + step.who}>{t(whoText[step.who])}</span>
    <h2>{t(step.title)}</h2>
    <p>{t(step.text)}</p>
    {trouble && <div className="error" role="alert"><ErrorText message={t(trouble.text, trouble.params)}/></div>}

    {missing && <><p>{infrastructure((here ?? {}).note ?? 'Install it from its official page. Planaria notices by itself when it is there.')}</p>
      <div className="actions"><button className="primary" data-action="install" onClick={() => act(() => window.planaria.infrastructure.page(here?.page ?? missing.page!))}><Icon name="external"/>{t('Open the official page')}</button></div></>}

    {now.fields.map(field => <label key={field.id} className="guided-field">{t(field.label)}
      <select name={field.id} value={field.value} disabled={still} onChange={e => act(() => api().choose(guide, step.id, field.id, e.target.value))}>
        {!field.value && <option value="" disabled>{t('Choose one')}</option>}
        {field.options.map(option => <option key={option.id} value={option.id}>{option.fresh ? t('New: {name}', { name: option.label }) : option.label}</option>)}
      </select></label>)}

    {change && <div className="guided-change">
      <b>{t(change.lines.length ? 'If you say yes, exactly this happens:' : 'Nothing new is made. Planaria only remembers your choice.')}</b>
      <ul>{change.lines.map((line, i) => <li key={i} data-kind={line.kind}><span>{t(marks[line.kind])}</span>{t(line.text, line.params)}</li>)}</ul>
      <dl><dt>{t('Cost')}</dt><dd>{t(change.cost)}</dd><dt>{t('To undo it')}</dt><dd>{t(change.undo)}</dd></dl>
    </div>}

    {now.working && <p className="guided-working" role="status"><i/>{t(now.working)}</p>}
    {!now.working && looking && <p className="guided-working" role="status"><i/>{t('Checking what is already there…')}</p>}

    {waiting && <div className="guided-waiting">
      {waiting.code ? <>
        <p>{t('Type this code on GitHub’s page in Chrome, then press the green button.')}</p>
        <span className="infra-code"><strong>{waiting.code}</strong><button onClick={() => { void navigator.clipboard.writeText(waiting.code!); setCopied(true) }}>{t(copied ? 'Copied' : 'Copy code')}</button></span>
        <small>{t('Only use a code you see here. Never use one that somebody sent you.')}</small>
      </> : <p>{t('Go to the Chrome window that has opened. Planaria notices by itself when you are done.')}</p>}
      <div className="actions"><button data-action="reopen" onClick={() => act(() => api().reopen(guide))}><Icon name="external"/>{t('Open the page again')}</button>
        <button className="ghost" data-action="cancel" onClick={() => act(() => api().cancel(guide))}>{t('Cancel')}</button></div>
    </div>}

    {now.signInFirst && !helper && <div className="guided-waiting"><p>{t('Sign in to this Chrome window first. The AI stays out until you have.')}</p>
      <div className="actions"><button className="primary" data-action="signed-in" disabled={still} onClick={() => open(now.signInFirst)}>{t('I see the page. Let the AI go on')}</button></div></div>}
    {helper && <HelperPanel helper={helper} watch={watch} answer={(id, yes) => act(() => api().answer(guide, id, yes))} stop={() => act(() => api().cancel(guide))}/>}

    {!waiting && <div className="actions">
      {change && <button className="primary" data-action="confirm" disabled={still} onClick={() => act(() => api().confirm(guide, step.id, change.key))}>{t(change.lines.length ? 'Yes, do this' : 'Use this')}</button>}
      {signIn && <button className="primary" data-action="signin" disabled={still} onClick={() => act(() => api().signIn(guide, step.id))}><Icon name="user"/>{t(step.id === 'allow' ? 'Get the code and open GitHub' : 'Open Google’s page')}</button>}
      {page && !helper && !now.signInFirst && !page.alone && agent && !owner && <button className={now.open ? '' : 'primary'} data-action="lead" disabled={still} onClick={() => open(agent)}><Icon name="agent"/>{t(now.open ? 'Let the AI lead me' : 'Open the page, the AI leads me')}</button>}
      {owner && done}
      {page && !owner && done}
      {step.id === 'repository' && !now.fields.some(field => field.options.length) && !change && newProduct && <button className="primary" data-action="new-product" onClick={newProduct}>{t('Create a product')}</button>}
      {step.optional && <button className="ghost" data-action="later" disabled={still} onClick={() => act(() => api().leaveOut(guide, step.id))}>{t(step.optional.label)}</button>}
      {(trouble || !page && !signIn && !change) && <button data-action="again" disabled={still} onClick={() => act(() => api().start(guide))}>{t('Check again')}</button>}
    </div>}
    {page && !waiting && <details open={now.open && !helper && !now.signInFirst && !owner}>
      <summary>{t(owner ? 'Create a new organisation' : page.alone ? 'No account yet? Sign up' : 'Do it without the AI')}</summary>
      <ol>{now.byHand.map(line => <li key={line}>{t(line, names)}</li>)}</ol>
      <div className="actions">
        {owner && agent && !helper && <button data-action="lead" disabled={still} onClick={() => open(agent)}><Icon name="agent"/>{t('Open the page, the AI leads me')}</button>}
        <button data-action="alone" disabled={still} onClick={() => open()}><Icon name="external"/>{t(now.open ? 'Open the page again' : 'Open the page')}</button>
        {owner && <button data-action="refresh" disabled={still} onClick={() => act(() => api().refresh(guide))}>{t('I have made it')}</button>}
      </div>
    </details>}
    {page && !page.alone && !helper && ready.length > 1 && <label className="guided-agent">{t('Which AI leads')}
      <select value={agent} onChange={e => setPicked(e.target.value as BrowserAgent)}>{ready.map(kind => <option key={kind} value={kind}>{agentNames[kind]}</option>)}</select></label>}
    {page && !page.alone && <small>{t(ready.length ? 'The AI sees the text of this one page, and its provider ({agent}) receives it. It cannot see your password, your card or any other site.' : 'With Claude Code or Codex on this computer, the AI can lead you through this page. Without one, follow the steps above.', { agent: agent ? agentNames[agent] : '' })}</small>}
    {step.optional && <small>{t(step.optional.without)}</small>}
  </section>
}

interface Props {
  guide: GuideId
  product?: string
  agents: Record<AgentKind, boolean>
  close(): void
  watch?(session: string): void
  newProduct?(): void
}
export function Guided({ guide, product, agents, close, watch, newProduct }: Props) {
  const t = useText(guidedMessages)
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<GuideView>()
  const [error, setError] = useState('')
  const show = useCallback(async () => { try { setView(await api().view(guide)) } catch (e) { setError(message(e)) } }, [guide])
  const act = useCallback((work: () => Promise<unknown>) => {
    setError('')
    void (async () => { try { await work() } catch (e) { setError(message(e)) } await show() })()
  }, [show])
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    const stop = api().subscribe(() => void show())
    act(() => api().start(guide, product))
    return stop
  }, [guide, product, act, show])
  const spec = guides[guide]
  const step = view?.now && stepOf(guide, view.now.id)
  const done = view?.steps.filter(row => row.state === 'done').length ?? 0
  return <dialog ref={dialog} className="setup guided" aria-label={t(spec.title)} onCancel={e => { e.preventDefault(); close() }}>
    <header><Icon name="agent"/><strong>{t(spec.title)}</strong><span className="path">{[view?.account, view?.product].filter(Boolean).join(' · ')}</span>
      <DialogControls name="guide"><button data-window="close" aria-label={t('Close the guide')} className="icon" onClick={close}><Icon name="close"/></button></DialogControls></header>
    <div className="guided-body">
      <nav aria-label={t('Steps')}><ol>{view?.steps.map(row => <li key={row.id} data-state={row.state} aria-current={row.state === 'now' ? 'step' : undefined}>
        <span>{t(stepOf(guide, row.id)!.title)}</span>
        {row.state === 'skipped' && <button className="ghost" data-resume={row.id} onClick={() => act(() => api().resume(guide, row.id))}>{t('Do it now')}</button>}
      </li>)}</ol>
        {view && <small>{t('{done} of {all} done', { done, all: view.steps.length })}</small>}</nav>
      <article>
        {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
        {!view ? <p role="status">{t('Checking what is already there…')}</p> : step && view.now ?
          <StepCard key={step.id} {...{ guide, step, agents, act, watch, newProduct }} now={view.now} looking={view.looking}/> :
          <section className="guided-step" data-step="finished"><h2>{t('{name} is ready', { name: spec.name })}</h2>
            <p>{t(guide === 'google' ? 'Planaria has just read both projects as the service account, so this is tried, not guessed. The Infrastructure page can now make its first plan.' : 'GitHub has just confirmed that this account may push code and start automatic releases.')}</p>
            {view.steps.some(row => row.state === 'skipped') && <p>{t('You left something for later. It waits in the list on the left.')}</p>}
            <div className="actions"><button className="primary" data-action="finish" onClick={close}>{t('Done')}</button>
              <button data-action="again" onClick={() => act(() => api().start(guide))}>{t('Check everything again')}</button></div></section>}
        {view && !view.finished && <p className="guided-promise"><small>{t('You can close this at any time. Planaria finds its place again by looking at your account, not by remembering clicks.')}</small></p>}
      </article>
    </div>
  </dialog>
}

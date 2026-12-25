import { ErrorText } from './ErrorText'
import { useRef, useState } from 'react'
import { ideaDate, type IdeaDraft, type Signal, type SignalSource } from '../../main/domain/ideas'
import { translate, type Language } from '../../main/domain/language'
import { ideasMessages } from '../../main/domain/locales/ideas'
import type { SessionProfile } from '../../main/domain/model'
import { useLanguage, useText } from './i18n'
import { Icon } from './Icon'
import './discover.css'

interface Props {
  profile: SessionProfile | null
  capture(seed: Partial<IdeaDraft>): void
}

const sources = {
  github: { name: 'GitHub open issues', search: 'GitHub', order: 'by interactions' },
  hn: { name: 'Ask HN', search: 'Hacker News Search by Algolia', order: 'by relevance' }
} satisfies Record<SignalSource, { name: string; search: string; order: string }>

export const hypotheses = [
  {
    topic: 'deployment target', icon: 'branch',
    seed: {
      title: 'Check the release destination',
      audience: 'Developers maintaining several products',
      problem: 'After switching projects, developers may deploy to the wrong account or environment.',
      solution: 'Compare the selected account, project and branch with a local release checklist. Flag mismatches before deployment.',
      alternatives: 'Check the terminal prompt and cloud console by hand before each release.',
      business: 'Invite maintainers from developer groups to try a $9 monthly plan. Ask for a paid pilot after the demo.',
      validation: 'This week, give five developers two mock releases each, one with a wrong destination. Proceed if four spot it unaided and two request a paid pilot.',
      template: 'webapp', decision: 'explore'
    }
  },
  {
    topic: 'client approval', icon: 'edit',
    seed: {
      title: 'Keep client approval tied to a revision',
      audience: 'Studios juggling client projects',
      problem: 'A client approves a preview in chat, then the studio ships a different revision.',
      solution: 'Show one revision, its changes and a decision on a phone-friendly approval page. Keep the decision attached to that revision.',
      alternatives: 'Search chat threads for sign-off and compare timestamps with preview links.',
      business: 'Offer a $25 monthly plan per studio through design communities. Test whether studio leads would pay for an approval history.',
      validation: 'In two weeks, walk three studios through a handoff with two revisions. Proceed if all identify the approved version and one commits to a paid pilot.',
      template: 'mobile', decision: 'explore'
    }
  },
  {
    topic: 'duplicate events', icon: 'chart',
    seed: {
      title: 'Catch duplicate checkout events',
      audience: 'Growth teams reviewing funnel data',
      problem: 'A checkout change can count one order twice and make a campaign look more effective.',
      solution: 'Compare a local sample of purchase events with order counts. Flag duplicate transaction IDs and show the corrected conversion count.',
      alternatives: 'Spot-check event totals in a dashboard and reconcile them in a spreadsheet.',
      business: 'Test a $40 one-time audit through analytics consultancies. Ask whether they would add it to a client launch review.',
      validation: 'This week, give four analysts a synthetic export with duplicates. Compare with their usual workflow. Proceed if three reconcile it correctly in under five minutes and one requests a paid audit.',
      template: 'webapp', decision: 'explore'
    }
  }
] as const satisfies readonly { topic: string; icon: 'branch' | 'edit' | 'chart'; seed: Partial<IdeaDraft> }[]

// Localize only the built-in examples, never an edited or saved draft.
export function starterHypotheses(lang: Language) {
  const t = (key: string) => translate(lang, ideasMessages, key)
  return hypotheses.map(({ topic, icon, seed }) => ({
    topic: t(topic), icon,
    seed: {
      ...seed, title: t(seed.title), audience: t(seed.audience), problem: t(seed.problem),
      solution: t(seed.solution), alternatives: t(seed.alternatives), business: t(seed.business), validation: t(seed.validation)
    }
  }))
}

// External text stays in the evidence field. The editable working title comes from the user's topic.
export function ideaFromSignal(query: string, signal: Signal, lang: Language = 'en'): Partial<IdeaDraft> {
  const t = (key: string) => translate(lang, ideasMessages, key)
  return {
    title: query.trim(), decision: 'explore',
    evidence: [t(sources[signal.source].name) + ' · ' + ideaDate(signal.at, lang), signal.title, signal.url].join('\n'),
    validation: t('This week, look for two independent examples of the same problem. Ask when it last happened, what people tried and what it cost. Reconsider if no one has a recurring cost.')
  }
}

interface ResultsProps extends Props {
  results: Signal[]
  source: SignalSource
  query: string
}

export function DiscoveryResults({ results, source, query, profile, capture }: ResultsProps) {
  const t = useText(ideasMessages)
  const lang = useLanguage()
  const [opening, setOpening] = useState('')
  const [failed, setFailed] = useState('')
  async function open(signal: Signal) {
    if (opening) return
    setFailed('')
    setOpening(signal.url)
    try { await window.planaria.profiles.openLink(signal.url) }
    catch { setFailed(signal.url) }
    finally { setOpening('') }
  }

  if (!results.length) return <p role="status">{t('No matches for “{query}”. Try a broader topic or switch sources.', { query })}</p>
  return <section className="discover-section">
    <div className="discover-heading">
      <h2 role="status">{t(results.length === 1 ? '{count} result' : '{count} results', { count: results.length })} · {t(sources[source].order)}</h2>
      <small>{t('Sources open in Planaria.')}{profile && ' · ' + profile.name}</small>
    </div>
    <small>{t('Comments indicate discussion. Check whether the problem recurs and what people already use.')}</small>
    <ul>
      {results.map(signal => <li className="discover-result" key={signal.url}>
        <div>
          <strong><bdi>{signal.title}</bdi></strong>
          <small><time dateTime={signal.at}>{ideaDate(signal.at, lang)}</time> · {t(signal.comments === 1 ? '{count} comment' : '{count} comments', { count: signal.comments })}</small>
          <small className="discover-url" title={signal.url}>{signal.url}</small>
        </div>
        <div className="discover-buttons">
          <button type="button" disabled={!!opening} onClick={() => void open(signal)}>
            {opening === signal.url ? t('Opening…') : t('Open source')}<Icon name="external" size={13}/>
          </button>
          <button type="button" onClick={() => capture(ideaFromSignal(query, signal, lang))}>{t('Capture idea')}<Icon name="arrow" size={13}/></button>
        </div>
        {failed === signal.url && <small className="error" role="alert">{t('Could not open this source in Planaria.')}</small>}
      </li>)}
    </ul>
  </section>
}

export function Discover(props: Props) {
  return <DiscoveryPanel key={props.profile?.id} {...props}/>
}

function DiscoveryPanel({ profile, capture }: Props) {
  const t = useText(ideasMessages)
  const starters = starterHypotheses(useLanguage())
  const input = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<SignalSource>('github')
  const [topic, setTopic] = useState('')
  const [results, setResults] = useState<Signal[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const query = topic.trim()
  const valid = query.length >= 2 && query.length <= 80
  function reset() {
    setResults(undefined)
    setError('')
  }
  async function search() {
    if (busy || !valid) return
    reset()
    setBusy(true)
    try { setResults(await window.planaria.ideas.search(source, query)) }
    catch (e) { setError(e instanceof Error ? e.message.replace(/^.*Error: /, '') : t('Search unavailable. Try again later.')) }
    finally { setBusy(false) }
  }

  return <div className="discover">
    <form className="discover-section" onSubmit={e => { e.preventDefault(); void search() }}>
      <h2>{t('Search public discussions')}</h2>
      <div className="discover-controls">
        <select aria-label={t('Research source')} value={source} disabled={busy}
          onChange={e => { reset(); setSource(e.target.value as SignalSource) }}>
          <option value="github">{t(sources.github.name)}</option>
          <option value="hn">{t(sources.hn.name)}</option>
        </select>
        <input ref={input} type="search" placeholder={t('Public keywords')} aria-label={t('Public topic')} aria-describedby="topic-info"
          autoComplete="off" spellCheck={false} disabled={busy} value={topic} onChange={e => { reset(); setTopic(e.target.value) }}/>
        <button type="submit" className="primary" disabled={busy || !valid}><Icon name="search" size={14}/>{busy ? t('Searching…') : t('Search')}</button>
      </div>
      <small id="topic-info">{t('Search sends only your keywords to {source}. Use 2–80 characters and leave out private details.', { source: t(sources[source].search) })}</small>
      <div className="discover-topics">
        <small>{t('Try')}</small>
        {starters.map(({ topic }) => <button type="button" key={topic} disabled={busy}
          onClick={() => { reset(); setTopic(topic); input.current?.focus() }}>{topic}</button>)}
      </div>
    </form>
    {busy && <small role="status">{t('Searching {source}…', { source: t(sources[source].name) })}</small>}
    {error && <div role="alert" className="error"><ErrorText message={error}/></div>}
    {results && <DiscoveryResults results={results} source={source} query={query} profile={profile} capture={capture}/>}
    <section className="discover-section">
      <div className="discover-heading"><h2>{t('Starter hypotheses')}</h2><small>{t('Available offline')}</small></div>
      <small>{t('Choose a hypothesis to edit the audience, proposed solution and first test.')}</small>
      {starters.map(({ seed, icon }) => <button type="button" className="discover-hypothesis" key={seed.title}
        onClick={() => capture({ ...seed })}>
        <Icon name={icon} size={17}/>
        <span><small>{seed.audience}</small><strong>{seed.title}</strong><small>{seed.problem}</small></span>
        <Icon name="arrow" size={15}/>
      </button>)}
    </section>
  </div>
}

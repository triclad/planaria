import { SplitBody } from './ui/SplitBody'
import { Button, Dialog } from './ui'
import { DialogControls } from './WindowControls'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLanguage, useText } from './i18n'
import { publishMessages } from '../../main/domain/locales/publish'
import { helps, siteName, validAppId, type Channel, type Help, type LinkId, type PublishChoices, type PublishView, type StepState } from '../../main/domain/publish'
import { parseAnalytics, type AnalyticsChoice, type AnalyticsProvider } from '../../main/domain/analytics'
import type { AgentKind, Product, Workspace } from '../../main/domain/model'
import { Icon } from './Icon'
import { OwnDomain } from './OwnDomain'
import { AccountBrowser, useProfile } from './AccountBrowser'
import { linkChromeFirst } from '../../main/domain/account-browser'
import { AgentSetup } from './AgentSetup'
import './publish.css'

interface Props {
  product: Product
  workspaces: Workspace[]
  agents: Record<AgentKind, boolean>
  recheck(): Promise<boolean>
  initial?: Channel
  /** The owner tried a worktree and merged it. The main copy goes online. */
  merged?: boolean
  /** The product is online already and the owner pressed the button to send this version: go on without another press. */
  send?: boolean
  /** What else a launch needs: the readiness checks, CI and the log. */
  checks?(): void
  close(): void
  activate(session: string): void
}
const places: { id: Channel; title: string; detail: string; icon: 'laptop' | 'globe' | 'code' }[] = [
  { id: 'rehearsal', title: 'Rehearsal', detail: 'Only this computer. Free, and nobody else can see it.', icon: 'laptop' },
  { id: 'cloudflare', title: 'Website', detail: 'A public address on Cloudflare’s free plan.', icon: 'globe' },
  { id: 'android', title: 'Android app', detail: 'From a signed file to your testers on Google Play.', icon: 'code' }
]
const finished: Record<Channel, string> = { rehearsal: 'The rehearsal works', cloudflare: 'It is live', android: 'Your app is with Google Play' }
const marks: Record<StepState, string> = { waiting: '', running: '…', done: '✓', you: '!', failed: '×' }
const errorMessage = (error: unknown) => String(error).replace(/^.*Error: /, '')

export function Publish({ product, workspaces, agents, recheck, initial, merged: ready, send, checks, close, activate }: Props) {
  const t = useText(publishMessages)
  const lang = useLanguage()
  const api = window.planaria.publish
  const attention = useRef<HTMLElement>(null)
  const [channel, setChannel] = useState<Channel>(initial ?? 'rehearsal')
  const [workspace, setWorkspace] = useState(() => ready ? '' : workspaces.find(w => w.starter)?.id ?? '')
  const [merged, setMerged] = useState(!!ready)
  const [creating, setCreating] = useState(false)
  const [view, setView] = useState<PublishView>()
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<PublishChoices>({})
  // The counting form keeps every field while the owner switches services; only the chosen one is saved.
  const [counting, setCounting] = useState<Record<string, string>>({})
  const [personalKey, setPersonalKey] = useState('')
  const [playAccount, setPlayAccount] = useState('')
  const profile = useProfile()
  const unlinked = profile !== undefined && !profile?.directory
  const scope = { product: product.id, ...(workspace ? { workspace } : {}) }

  // Answers can arrive after the owner has chosen another place; only the newest question's answer is shown.
  const asked = useRef(0)
  const refresh = useCallback(async () => {
    const turn = ++asked.current
    try {
      const next = await api.view({ product: product.id, ...(workspace ? { workspace } : {}) }, channel)
      if (turn === asked.current) setView(next)
    } catch (e) { if (turn === asked.current) setError(errorMessage(e)) }
  }, [channel, workspace, product.id])
  // An act that ends after a change of place refreshes the new place, not the one it started from.
  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => { setView(undefined); setDraft({}); setCounting({}); setError(''); void refresh() }, [refresh])
  useEffect(() => api.subscribe(() => void refresh()), [refresh])
  useEffect(() => { if (view?.stop) attention.current?.scrollIntoView({ block: 'nearest' }) }, [view?.stop?.code, view?.stop?.step])

  const act = async (task: () => Promise<unknown>) => {
    setError('')
    try { await task() } catch (e) { setError(errorMessage(e)) }
    await latest.current()
  }
  const choices = { ...view?.choices, ...draft }
  const site = choices.site ?? view?.suggested.site ?? ''
  const appId = choices.appId ?? view?.suggested.appId ?? ''
  const bound = !view?.choices.analytics && view?.counting ? { provider: 'ga4', measurementId: view.counting.measurementId, propertyId: view.counting.propertyId } : undefined
  const saved = (view?.choices.analytics ?? bound) as (AnalyticsChoice & Record<string, string>) | undefined
  const besides = saved && 'posthog' in saved ? saved.posthog as unknown as Record<string, string> | undefined : undefined
  const field = (key: string) => counting[key] ?? (saved as Record<string, string> | undefined)?.[key] ?? (besides as Record<string, string> | undefined)?.[key] ?? ''
  const provider = (counting.provider ?? saved?.provider ?? '') as AnalyticsProvider | ''
  // PostHog can count beside either Google service.
  const both = (provider === 'ga4' || provider === 'gtm') && (counting.both ?? (besides ? 'yes' : '')) === 'yes'
  const countingDraft = (): AnalyticsChoice | undefined => {
    if (!provider) return
    const keys = { none: [], ga4: ['measurementId', 'propertyId'], gtm: ['containerId', 'measurementId', 'propertyId'], posthog: ['projectKey', 'region', 'projectId'] }[provider]
    const read = (names: string[]) => Object.fromEntries(names.map(k => [k, k === 'region' ? field(k) || 'us' : field(k).trim()]).filter(([, v]) => v))
    try { return parseAnalytics({ provider, ...read(keys), ...(both ? { posthog: read(['projectKey', 'region', 'projectId']) } : {}) }) } catch { return }
  }
  const countingValid = channel === 'android' || !provider || !!countingDraft()
  const valid = (channel !== 'cloudflare' ? channel !== 'android' || validAppId(appId) : siteName.test(site)) && countingValid
  const begin = (done = false) => act(async () => {
    // Save the owner's answers first. The app ID is only used once the owner has seen it.
    if (channel === 'cloudflare') await api.choose(scope, channel, { site, hidden: !!choices.hidden, ...(choices.cloudflare ? { cloudflare: choices.cloudflare } : {}) })
    if (channel === 'android' && (view?.stop?.code === 'appid' || draft.appId)) await api.choose(scope, channel, { appId })
    const analytics = channel !== 'android' && (bound || Object.keys(counting).length) ? countingDraft() : undefined
    if (analytics) await api.choose(scope, channel, { analytics })
    setCounting({})
    setDraft({})
    await api.start(scope, channel, done ? view?.stop?.step : undefined)
  })
  const sent = useRef(!send)
  useEffect(() => {
    if (sent.current || !view || view.channel !== 'cloudflare' || workspace) return
    sent.current = true
    if (!view.running && valid && view.releases.some(r => r.state === 'live')) void begin()
  })
  const firstLaunch = () => act(async () => {
    if (workspace) { if (!await api.merge(scope)) return; setMerged(true); setWorkspace('') }
    setChannel('cloudflare')
  })
  const createId = () => act(async () => {
    setCreating(true)
    try { await api.count(scope, channel, site); setCounting({}) } finally { setCreating(false) }
  })
  const noAnalytics = 'This Firebase project has no Google Analytics yet. Turn it on once on Firebase’s page, then try again.'
  // Save how versions reach Google Play, then go on: the guide tries it at once.
  const reachPlay = (choice: PublishChoices) => act(async () => { await api.choose(scope, 'android', choice); await api.start(scope, 'android') })
  const stop = view?.stop
  const help: Help | undefined = stop && helps[stop.code]
  const steps = view?.steps ?? []
  const complete = steps.length > 0 && steps.every(s => s.state === 'done')
  const started = steps.some(s => s.state !== 'waiting')
  const agent = agents.claude ? 'claude' : agents.codex ? 'codex' : undefined
  const running = !!view?.running
  const live = view?.releases.find(r => r.state === 'live')

  return <Dialog aria-label={t('Launch guide')} className="setup publish product-page" data-maximized="true" onDismiss={close}>
    <header><Icon name="up" size={16}/><strong>{t('Versions and launch')}</strong><span className="path">{product.name}</span>
      <DialogControls name="publish" full closeLabel={t('Close launch guide')}/>
    </header>
    <SplitBody className="setup-body">
      <nav>
        <h2>{t('Where should it go?')}</h2>
        {places.map(place => <Button key={place.id} data-channel={place.id} aria-pressed={channel === place.id} onClick={() => setChannel(place.id)}>
          <Icon name={place.icon}/><span className="publish-place"><b>{t(place.title)}</b><small>{t(place.detail)}</small></span></Button>)}
        {checks && <Button className="publish-checks" data-action="launch-checks" onClick={checks}><Icon name="release"/><span className="publish-place"><b>{t('Launch checks')}</b><small>{t('What is ready, and what is still missing')}</small></span></Button>}
      </nav>
      <article aria-busy={running}>
        {error === linkChromeFirst ? <AccountBrowser profile={profile}/> : error && <div role="alert" className="error">{t(error)}
          {error === noAnalytics && <Button data-action="firebase-analytics" onClick={() => act(() => api.link(scope, 'firebaseAnalytics'))}><Icon name="external"/>{t('Turn on Analytics at Firebase')}</Button>}</div>}
        {channel === 'cloudflare' && merged && !workspace && !live && view && <p role="status" data-merged="true">{t('This version is in the main copy. Check the address below, then start the launch.')}</p>}
        {view && <>
          <h1>{t(places.find(p => p.id === channel)!.title)}</h1>
          <p>{t('Planaria does the technical steps and stops only for what must be you: signing up, signing in, paying and submitting.')}</p>
          <div className="publish-choices">
            {workspaces.length > 0 && <label>{t('Which version?')}<select value={workspace} disabled={running} onChange={e => setWorkspace(e.target.value)}>
              {workspaces.map(w => <option key={w.id} value={w.id}>{w.starter && w.name === 'bootstrap' ? t('First version') : w.name}</option>)}<option value="">{t('Main copy')}</option></select></label>}
            {channel === 'cloudflare' && <>
              <label>{t('Address name')}<span className="publish-address">https://<input name="site" value={site} maxLength={58} spellCheck={false} disabled={running}
                title={t('Use 2–58 lowercase letters, digits or hyphens.')} aria-invalid={!valid} onChange={e => setDraft({ ...draft, site: e.target.value.trim().toLowerCase() })}/>.pages.dev</span></label>
              {!siteName.test(site) && <small role="status" className="publish-hint">{t('Use 2–58 lowercase letters, digits or hyphens.')}</small>}
              <label className="publish-check"><input name="hidden" type="checkbox" checked={!!choices.hidden} disabled={running} onChange={e => setDraft({ ...draft, hidden: e.target.checked })}/>
                {t('Ask search engines to stay away (for a test site)')}</label>
              {view.bound ? <span className="publish-bound"><small>{t('Cloudflare account')}</small><b>{view.bound.name}</b></span> : (view.accounts?.length ?? 0) > 1 && <label>{t('Cloudflare account')}<select name="account" value={choices.cloudflare ?? ''} disabled={running}
                onChange={e => setDraft({ ...draft, cloudflare: e.target.value || undefined })}><option value="">{t('Choose an account')}</option>
                {view.accounts!.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
            </>}
            {channel !== 'android' && <fieldset className="publish-counting" disabled={running}>
              <legend>{t('Visit counting')}</legend>
              <label>{t('Service')}<select name="analytics" value={provider} onChange={e => setCounting({ ...counting, provider: e.target.value })}>
                <option value="">{t('Choose a service')}</option><option value="ga4">Google Analytics 4</option><option value="gtm">Google Tag Manager</option>
                <option value="posthog">PostHog</option><option value="none">{t('Do not count visits')}</option></select></label>
              {bound && provider === 'ga4' && <small data-bound="ga4">{t('Filled in from the infrastructure profile: {name}. You can choose something else.', { name: view.counting!.label })}</small>}
              {(provider === 'ga4' || !provider) && !field('measurementId') && (view.counter ? <span className="publish-create">
                <Button variant="primary" data-action="create-measurement" disabled={creating || running || !siteName.test(site)} onClick={createId}><Icon name="add"/>{t('Create the ID for me')}</Button>
                <small role="status">{creating ? t('Creating it at Google. This can take a minute.') : t('No ID yet? Planaria makes one in your Firebase project {project} and fills it in.', { project: view.counter })}</small>
              </span> : provider === 'ga4' && <small>{t('No ID yet? Connect Firebase in the infrastructure profile, then Planaria can make one here.')}</small>)}
              {provider === 'ga4' && <>
                <label>{t('Measurement ID')}<input name="measurementId" placeholder="G-XXXXXXXXXX" spellCheck={false} value={field('measurementId')} aria-invalid={!countingValid}
                  onChange={e => setCounting({ ...counting, measurementId: e.target.value.trim().toUpperCase() })}/></label>
                <label>{t('Property ID (optional, numbers only)')}<input name="propertyId" inputMode="numeric" value={field('propertyId')} onChange={e => setCounting({ ...counting, propertyId: e.target.value.trim() })}/></label>
                <small>{t('In Google Analytics: Admin, Data streams, your web stream. With the property ID and a bound GA4 sign-in, Planaria sees the test visit arrive itself.')}</small>
              </>}
              {provider === 'gtm' && <>
                <label>{t('Container ID')}<input name="containerId" placeholder="GTM-XXXXXXX" spellCheck={false} value={field('containerId')} aria-invalid={!countingValid}
                  onChange={e => setCounting({ ...counting, containerId: e.target.value.trim().toUpperCase() })}/></label>
                <label>{t('Measurement ID of the Google Analytics tag in the container (optional)')}<input name="measurementId" placeholder="G-XXXXXXXXXX" spellCheck={false} value={field('measurementId')}
                  onChange={e => setCounting({ ...counting, measurementId: e.target.value.trim().toUpperCase() })}/></label>
                <label>{t('Property ID (optional, numbers only)')}<input name="propertyId" inputMode="numeric" value={field('propertyId')} onChange={e => setCounting({ ...counting, propertyId: e.target.value.trim() })}/></label>
                <small>{t('Tag Manager loads Google Analytics itself, so Planaria does not add a second Google Analytics tag. With the measurement ID it also checks that one visit is counted once.')}</small>
              </>}
              {(provider === 'ga4' || provider === 'gtm') && <label className="publish-check"><input name="both" type="checkbox" checked={both} onChange={e => setCounting({ ...counting, both: e.target.checked ? 'yes' : 'no' })}/>
                {t('Also count with PostHog, with the same consent bar')}</label>}
              {(provider === 'posthog' || both) && <>
                <label>{t('Region')}<select name="region" value={field('region') || 'us'} onChange={e => setCounting({ ...counting, region: e.target.value })}>
                  <option value="us">US</option><option value="eu">EU</option></select></label>
                <label>{t('Project API key')}<input name="projectKey" placeholder="phc_…" spellCheck={false} value={field('projectKey')} aria-invalid={!countingValid}
                  onChange={e => setCounting({ ...counting, projectKey: e.target.value.trim() })}/></label>
                <label>{t('Project ID (optional, numbers only)')}<input name="projectId" inputMode="numeric" value={field('projectId')} onChange={e => setCounting({ ...counting, projectId: e.target.value.trim() })}/></label>
                <small>{t('The project API key is public: it is in every page that uses PostHog. A personal key lets Planaria see the test visit arrive; it stays in the system keychain.')}</small>
                <span className="publish-address">
                  <input type="password" autoComplete="off" aria-label={t('PostHog personal API key')} placeholder={view.posthogKey ? t('Saved') : 'phx_…'} value={personalKey} onChange={e => setPersonalKey(e.target.value)}/>
                  <Button disabled={!personalKey} onClick={() => act(async () => { await api.posthogKey(personalKey); setPersonalKey('') })}>{t('Save key')}</Button>
                  {view.posthogKey && <Button onClick={() => act(() => api.posthogKey(null))}>{t('Remove key')}</Button>}
                </span>
              </>}
              {provider && !countingValid && <small role="status" className="publish-hint">{t(both ? 'Fill in the ID above and the PostHog project API key to go on. The key starts with phc_. A property or project ID has only digits.' : ({
                ga4: 'Fill in the measurement ID to go on. It starts with G-, such as G-ABC123DEF4. A property ID has only digits.',
                gtm: 'Fill in the container ID to go on. It starts with GTM-, such as GTM-ABC1234.',
                posthog: 'Fill in the project API key to go on. It starts with phc_. A project ID has only digits.', none: ''
              } as const)[provider])}</small>}
              {provider && provider !== 'none' && <Button variant="ghost" onClick={() => act(() => api.link(scope,
                (provider === 'posthog' ? (field('region') === 'eu' ? 'posthogEu' : 'posthogUs') : provider) as LinkId))}><Icon name="external"/>{t('Where do I find it?')}</Button>}
              {view.measured && <small role="status" data-measured={view.measured.state}>{t(({
                off: 'Visits are not counted.', rehearsed: 'Rehearsal: the consent bar and the counting tag work. Nothing was sent.',
                sent: 'The test visit was sent. Planaria has not seen it arrive yet.', arrived: 'Visits are counted: the test visit arrived.', confirmed: 'Visits are counted: you saw the test visit arrive.'
              } as const)[view.measured.state])}</small>}
            </fieldset>}
            {channel === 'android' && <label>{t('App ID')}<input name="appId" value={appId} spellCheck={false} aria-invalid={!valid}
              disabled={running || steps.find(s => s.id === 'project')?.state === 'done'} onChange={e => setDraft({ ...draft, appId: e.target.value.trim() })}/>
              {!validAppId(appId) && <small role="status" className="publish-hint">{t('Use two or more parts with dots between them, in lowercase letters, such as app.kiteshop.mobile. Google Play refuses names that start with com.example, android or com.google.')}</small>}</label>}
          </div>

          {!stop && <div className="actions publish-main">
            {running ? <Button onClick={() => act(() => api.stop(scope))}><Icon name="stop"/>{t('Stop')}</Button> :
              <Button variant="primary" data-action="start" disabled={!valid} onClick={() => begin()}><Icon name="up"/>{t(started ? 'Publish again' : 'Start the launch')}</Button>}
            {running && <small role="status">{t('Working on it…')}</small>}
          </div>}

          {complete && !running && !stop && <section className="publish-card good" role="status">
            <h2>{t(finished[channel])}</h2>
            {(view.url ?? live?.url) && <p className="path">{view.url ?? live?.url}</p>}
            {channel === 'rehearsal' && <p>{t('Next: your first launch. Planaria merges this version into the main copy, then prepares the public address. It asks before each.')}</p>}
            <div className="actions">
              {channel === 'rehearsal' && <Button variant="primary" data-action="go-live" onClick={firstLaunch}><Icon name="up"/>{t('It looks right: put it online')}</Button>}
              {channel !== 'android' && <Button variant={channel === 'rehearsal' ? undefined : 'primary'} onClick={() => act(() => api.open(scope, channel))}><Icon name="external"/>{t('Open it')}</Button>}
              {channel === 'android' && <Button onClick={() => act(() => api.reveal(scope, 'files'))}><Icon name="folder"/>{t('Show the files')}</Button>}
            </div>
          </section>}

          {stop && help && <section ref={attention} className={'publish-card ' + (help.kind === 'you' ? 'you' : stop.code === 'stopped' ? '' : 'bad')} data-stop={stop.code} role="status">
            <small>{t(help.kind === 'you' ? 'Your turn' : stop.code === 'stopped' ? 'Paused' : 'This needs attention')}</small>
            <h2>{t(help.title, stop.params)}</h2>
            <ol>{help.steps.map(step => <li key={step}>{t(step, stop.params)}</li>)}</ol>
            {help.actions?.includes('signin') && error !== linkChromeFirst && <AccountBrowser profile={profile}/>}
            <div className="actions">
              {help.actions?.includes('signin') && <>
                <Button disabled={unlinked} variant={view.signing ? undefined : 'primary'} data-action="signin" onClick={() => act(() => api.signIn(scope))}><Icon name="user"/>{t(view.device ? 'Use the linked Chrome' : view.signing ? 'Open the page again' : 'Sign in')}</Button>
                {!view.device && <Button data-action="signin-elsewhere" onClick={() => act(() => api.signIn(scope, true))}><Icon name="laptop"/>{t('Sign in on another device')}</Button>}
              </>}
              {help.open && <Button disabled={unlinked && help.actions?.includes('signin')} onClick={() => act(() => api.link(scope, (stop.params?.link as LinkId | undefined) ?? help.open!))}><Icon name="external"/>{t(help.openLabel!)}</Button>}
              {help.actions?.includes('play-key') && <>
                <Button variant="primary" data-action="play-key" onClick={() => act(async () => { if (await api.playKey()) await reachPlay({ play: 'key' }) })}><Icon name="user"/>{t('Choose the key file')}</Button>
                {view.playKey && <Button data-action="play-saved" onClick={() => reachPlay({ play: 'key' })}>{t('Use the saved key of {email}', { email: view.playKey })}</Button>}
                {stop.code === 'play-key' && <Button data-action="play-hand" onClick={() => reachPlay({ play: 'hand' })}>{t('I will upload by hand')}</Button>}
              </>}
              {help.actions?.includes('reveal') && <Button onClick={() => act(() => api.reveal(scope, 'files'))}><Icon name="folder"/>{t('Show the files')}</Button>}
              {help.actions?.includes('agent') && agent && <Button variant="primary" onClick={() => act(async () => { activate(await api.repair(scope, channel, agent)); close() })}>
                <Icon name="agent"/>{t('Let the AI repair it')}</Button>}
              {stop.code === 'play-key' ? null : help.confirm ? <Button variant="primary" data-action="done" onClick={() => begin(true)}>{t('I have done this')}</Button> :
                <Button data-action="continue" variant={help.actions?.length || help.open ? undefined : 'primary'} disabled={!valid} onClick={() => begin()}>{t(help.kind === 'you' ? 'Continue' : 'Try again')}</Button>}
              {help.actions?.includes('agent') && !agent && <AgentSetup recheck={recheck}/>}
              {help.actions?.includes('log') && <Button variant="ghost" onClick={() => act(() => api.reveal(scope, 'log'))}>{t('Show the details')}</Button>}
            </div>
            {help.actions?.includes('play-key') && view.gcloud && <label className="publish-gcloud">{t('Or use this profile’s gcloud sign-in, without a key file')}
              <span className="publish-address"><input name="playAccount" placeholder="planaria@my-project.iam.gserviceaccount.com" spellCheck={false}
                value={playAccount || choices.playAccount || ''} onChange={e => setPlayAccount(e.target.value.trim())}/>
                <Button data-action="play-gcloud" disabled={!(playAccount || choices.playAccount)}
                  onClick={() => reachPlay({ play: 'gcloud', playAccount: playAccount || choices.playAccount })}>{t('Use gcloud')}</Button></span></label>}
            {view.device ? <div className="publish-device" role="status">
              <p>{t('On your other computer or phone, open this page, enter the code and press Allow. Planaria then continues by itself. The code works for 5 minutes.')}</p>
              <code>{view.device.url}</code><strong>{view.device.code}</strong>
              <small>{t('Enter the code yourself. Whoever uses it signs this Planaria in to their account, so never use a code someone sent you.')}</small>
            </div> : view.signing ? <small className="publish-waiting" role="status">{t('The sign-in page is open in the linked Chrome. Press Allow there; Planaria then continues by itself.')}</small> :
              help.detects && <small>{t('Planaria is watching for this and continues by itself.')}</small>}
          </section>}

          <ol className="publish-steps">{steps.map(step => <li key={step.id} data-step={step.id} data-state={step.state} className={step.state}>
            <span className="publish-mark" aria-label={t(step.state === 'done' ? 'Done' : step.state === 'running' ? 'Working on it…' : step.state === 'you' ? 'Your turn' : step.state === 'failed' ? 'This needs attention' : 'Waiting')}>{marks[step.state]}</span>
            <span><b>{t(step.title)}</b>{step.note && <small>{t(step.note.text, step.note.params)}</small>}</span>
            <small>{t(step.actor === 'you' ? 'You do this' : 'Planaria does this')}</small>
          </li>)}</ol>

          {channel === 'cloudflare' && live && <OwnDomain product={product.id} workspace={workspace}/>}

          {view.releases.length > 0 && <section><h2>{t('Versions')}</h2><ul className="publish-versions">{view.releases.map(release => <li key={release.id}>
            <span>{release.version ? <b>{t('Version {version}', { version: release.version })} · </b> : null}{new Date(release.at).toLocaleString(lang)} <code>{release.commit.slice(0, 7)}</code>{release.restores && <small> · {t('Restored')}</small>}</span>
            {release.state === 'live' ? <small>{t(channel === 'android' ? 'Testers get this' : 'Online now')}</small> :
              <Button disabled={running} onClick={() => act(() => api.rollback(scope, channel, release.id))}>{t(channel === 'android' ? 'Send this version again' : 'Go back to this version')}</Button>}
          </li>)}</ul></section>}
        </>}
      </article>
    </SplitBody>
  </Dialog>
}

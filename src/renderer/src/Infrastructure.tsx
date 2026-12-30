import { Button, Dialog } from './ui'
import { useSignInClose } from './SignInClose'
import { DialogControls } from './WindowControls'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { GuideId } from '../../main/domain/guided'
import { inventoryLifetimeMs } from '../../main/domain/accounts'
import { guidedMessages } from '../../main/domain/locales/guided'
import { infrastructureMessages } from '../../main/domain/locales/infrastructure'
import {
  googleService, registrationPage, serviceIds, services, troubles, type InfrastructureView, type PageId, type ProductRow, type ServiceId, type ServiceState, type ServiceView, type Target
} from '../../main/domain/infrastructure'
import type { SessionProfile } from '../../main/domain/model'
import { linkChromeFirst } from '../../main/domain/account-browser'
import { AccountBrowser, useProfile } from './AccountBrowser'
import { ErrorText } from './ErrorText'
import { ResourceInventory } from './Accounts'
import { ServiceIcon } from './ServiceIcon'
import { Icon } from './Icon'
import { useLanguage, useText } from './i18n'
import { DeviceLink } from './EmbeddedPage'
import { onboardingMessages } from '../../main/domain/locales/onboarding'
import './infrastructure.css'

const api = () => window.planaria.infrastructure
const message = (error: unknown) => String(error).replace(/^.*Error: /, '')
const pills: Record<ServiceState, { text: string; tone: 'good' | 'wait' | 'bad' | '' }> = {
  unchecked: { text: 'Not checked', tone: '' }, 'signed-out': { text: 'Not signed in', tone: '' }, expired: { text: 'Sign in again', tone: 'wait' },
  'wrong-account': { text: 'Another account', tone: 'wait' }, 'no-target': { text: 'Nothing in it yet', tone: 'wait' }, choose: { text: 'Connected', tone: 'good' },
  ready: { text: 'Ready', tone: 'good' }, trouble: { text: 'Needs attention', tone: 'bad' }
}

/** A Cloudflare account's number means nothing to its owner, so it shows only where two have the same name. */
const targetText = ({ id, label }: Target, { id: service, targets }: ServiceView) =>
  label === id || (service === 'cloudflare' && targets.filter(v => v.label === label).length < 2) ? label : label + ' · ' + id

export interface CardProps {
  row: ServiceView
  /** In the checklist, show connection and inventory controls only. No product or default choices. */
  checklist?: boolean
  trial?: boolean
  registering?: true
  register?(enabled: boolean): void
  google?: string
  project?: string
  projects?: Target[]
  otherBusy?: boolean
  goToGoogle?(): void
  act(work: () => Promise<unknown>): void
  /** Lead the owner through the whole setup of this service. */
  guide?(): void
}

/** One service: who is signed in, whether that is true now, what new products get, and the one thing to do next. */
export function ServiceCard({ row, google, project, projects, otherBusy, goToGoogle, act, guide, checklist, registering, register, trial }: CardProps) {
  const t = useText(infrastructureMessages)
  const g = useText(guidedMessages)
  const lang = useLanguage()
  const { id, state, trouble, account, seen, signing, checking } = row
  const spec = services[id]
  const [code, setCode] = useState('')
  const [reader, setReader] = useState<string>()
  const [copied, setCopied] = useState<'done' | 'failed'>()
  useEffect(() => { setCopied(undefined); setCode('') }, [signing?.code, signing?.wantsCode])
  const [selectedQuota, setQuota] = useState<string>()
  const [changeQuota, setChangeQuota] = useState(false)
  const [workflows, allowWorkflows] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const usesGoogle = googleService(id)
  const owner = useProfile()
  // The acceptance window has no profile. Everywhere else, sign-in pages wait for a linked Chrome.
  const unlinked = !trial && owner !== undefined && !owner?.directory
  const on = useText(onboardingMessages)
  const signup = registrationPage(id)
  const registration = signup && !account && !signing && register ? <div className="plan-register">
    {registering && <p role="status">{t('Complete sign-up and any email or phone checks on the provider website. Return here and connect the new account. Keep passwords and codes on that website.')}</p>}
    <div className="actions">
      <Button className="line" data-action="register" disabled={checking || otherBusy || unlinked}
        onClick={() => act(async () => { await api().page(signup); register(true) })}>
        <Icon name="external" size={14}/>{t(registering ? 'Reopen sign-up' : 'Create a {provider} account', { provider: id === 'gcp' ? 'Google' : spec.name })}
      </Button>
      {registering && <Button className="line" data-action="leave-registration" disabled={checking || otherBusy}
        onClick={() => register(false)}>{t('Use an existing account')}</Button>}
    </div>
  </div> : null
  const currentQuota = row.quotaProject ?? (id === 'ga4' ? project : undefined)
  const quota = selectedQuota ?? currentQuota ?? ''
  const quotaValid = !usesGoogle || !!projects?.some(v => v.id === quota)
  const words = { tool: spec.tool.name, service: spec.name, project: currentQuota ?? '', account: google ?? account ?? '' }
  const help = state === 'trouble' ? troubles[trouble ?? 'unexpected'] : state === 'expired' ? troubles.expired : undefined
  const can = (action: string) => !signing && !!help?.actions.some(row => row === action)
  // A Mac or a Linux computer needs one more sentence, because neither page offers a plain installer.
  const here = typeof window === 'undefined' ? undefined : window.planaria?.mac ? spec.tool.mac : window.planaria?.linux ? spec.tool.linux : undefined
  const signIn = (options: { elsewhere?: boolean; replace?: boolean } = {}) =>
    act(() => api().signIn(id, { ...options, ...(usesGoogle ? { quotaProject: quota } : {}), ...(id === 'github' ? { workflows } : {}) }))
  const blocked = checking || otherBusy || !quotaValid
  // Google refuses its own tool’s sign-in page for Analytics, so a reading account is offered first. The acceptance window changes nothing.
  const canPrepare = id === 'ga4' && !trial && !!google
  const prepare = canPrepare && <Button variant="primary" data-action="prepare-reader" disabled={blocked || preparing}
    onClick={() => { setPreparing(true); act(() => api().setUpReader(quota).finally(() => setPreparing(false))) }}>
    <Icon name="agent"/>{t(preparing ? 'Setting up. This can take a few minutes…' : 'Set up reading access')}</Button>
  const signInButtons = (label: string, replace = false) => <>
    {prepare}
    <Button variant={canPrepare ? undefined : 'primary'} data-action="signin" disabled={blocked || unlinked && id !== 'firebase'} onClick={() => signIn({ replace })}><Icon name="user"/>{t(id === 'firebase' ? 'Connect Firebase' : label, { account: account ?? '' })}</Button>
    {(id === 'gcp' || id === 'ga4' || id === 'cloudflare') && <Button data-action="signin-elsewhere" disabled={blocked} onClick={() => signIn({ elsewhere: true, replace })}><Icon name="laptop"/>{t('Sign in on another device')}</Button>}
    {(id === 'github' || id === 'gcp' || id === 'ga4') && <small>{on('If a new sign-in is needed, the linked Chrome opens. Check the account there before approving.')}</small>}
  </>
  const page = (target: PageId, label: string) => <Button variant="ghost" data-page={target} onClick={() => act(() => api().page(target))}><Icon name="external"/>{t(label)}</Button>
  const check = <Button data-action="check" disabled={checking || otherBusy}
    onClick={() => act(() => trouble === 'tool' ? api().plan() : api().verifyService(id))}>
    <Icon name="search"/>{t(state === 'unchecked' ? 'Check saved account' : 'Check again')}</Button>
  const bringCode = (event: FormEvent) => { event.preventDefault(); act(async () => { await api().bring(id, code); setCode('') }) }
  const choosing = !signing && (state === 'choose' || state === 'ready')
  const listedOnly = state === 'no-target' && !!row.inventory?.resources.length
  const shown = signing ? { text: 'Waiting for you', tone: 'wait' } : checking ? { text: 'Checking…', tone: '' } : trouble === 'needs-google' ? { text: 'Connect Google Cloud first', tone: '' } :
    listedOnly || state === 'unchecked' && row.passedAt || checklist && (choosing || state === 'no-target') ? pills.choose : pills[state]

  return <section className="infra-card" data-service={id} data-state={state} aria-busy={!!checking || !!signing}>
    <ServiceIcon id={id}/>
    <div>
      <header>
        <h2>{spec.name}</h2>
        <span className={'infra-pill ' + shown.tone} role="status">{t(shown.text)}</span>
        <small>{t(spec.use)}</small>
      </header>
      {account && !signing && <p className="infra-account"><Icon name="user" size={14}/><b>{account}</b>
        {(choosing || listedOnly) && row.checkedAt && <small>{t('Checked at {time}', { time: new Date(row.checkedAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) })}</small>}</p>}

      {checklist && !trial && !account && !signing && id !== 'firebase' && <AccountBrowser profile={owner}/>}
      {signing && <div className="infra-now" data-browser={signing.browser}>
        {signing.browser === 'failed' && <b role="alert">{on('The browser could not open. Retry or use the other device option if available.')}</b>}
        {id === 'firebase' ? <p>{t('Checking Firebase access…')}</p> : signing.preparing ? <p>{t(id === 'cloudflare' ? 'Getting Cloudflare’s own sign-in tool ready. The first time takes about a minute.' : 'Opening the sign-in page…')}</p> :
          signing.code ? <>
            <p>{signing.browser ? on('Enter this device code on the {service} verification page, then approve access.', words)
              : t('On your other computer or phone, open this page and enter this code there.')}</p>
            <span className="infra-code"><strong dir="ltr">{signing.code}</strong>
              <Button data-action="copy-code" onClick={() => void navigator.clipboard.writeText(signing.code!)
                .then(() => setCopied('done'), () => setCopied('failed'))}>
                <Icon name={copied === 'done' ? 'check' : 'copy'}/>{t(copied === 'done' ? 'Copied' : 'Copy code')}</Button></span>
            {copied === 'failed' && <small role="alert">{on('Select the code to copy it manually.')}</small>}
            {signing.page && <code>{signing.page}</code>}
            <small>{t('Only use a code you see here. Never use one that somebody sent you.')}</small>
          </> : signing.browser ? <p>{on('Choose your {service} account in the browser and review the requested permissions.', words)}</p> :
          signing.wantsCode ? <>
            <p>{t('Open this address on your other computer or phone and press Allow. The page then shows a code. Enter it here.')}</p>
            {signing.page && <DeviceLink url={signing.page}/>}
            <form className="infra-line" onSubmit={bringCode}>
              <input name="code" type="password" autoComplete="off" spellCheck={false} aria-label={t('Code from the page')} placeholder={t('Code from the page')} value={code} onChange={e => setCode(e.target.value)}/>
              <Button type="submit" variant="primary" disabled={!code.trim()}>{t('Continue')}</Button>
            </form>
          </> : signing.elsewhere ? <p>{t('Finishing the sign-in…')}</p> : <>
            <p>{t('Finish signing in to {service} in the linked Chrome. Reopen the page if you closed it.', words)}</p>
            {signing.page && <code className="infra-address">{signing.page}</code>}
          </>}
        {(signing.browser || signing.code) && <div className="verification-wait" role="status"><i className="assist-spin" aria-hidden="true"/>
          {on('Waiting for authorization. Planaria will check your account automatically.')}</div>}
        <small>{t(spec.asks)}</small>
        {id === 'ga4' && !trial && <small>{t('If Google says that this app is blocked, press Cancel and choose Set up reading access.')}</small>}
        <div className="actions">
          {signing.browser ? <Button data-action="reopen" disabled={signing.browser === 'opening'} onClick={() => signIn({ elsewhere: signing.elsewhere })}>
            <Icon name="external"/>{t(signing.browser === 'waiting' ? 'Reopen in browser' : 'Open in browser')}</Button> :
          !signing.preparing && !signing.elsewhere && <Button data-action="reopen" onClick={() => signIn()}><Icon name="external"/>{t('Open the page again')}</Button>}
          {!signing.preparing && !signing.elsewhere && id !== 'github' && <Button data-action="signin-elsewhere" onClick={() => signIn({ elsewhere: true })}><Icon name="laptop"/>{t('Sign in on another device')}</Button>}
          <Button variant="ghost" data-action="cancel" onClick={() => act(() => api().cancel(id))}>{t('Cancel')}</Button>
        </div>
      </div>}

      {!signing && usesGoogle && google && trouble !== 'needs-google' && <>
        {(!account || account !== google) && <p className="infra-account"><Icon name="user" size={14}/>{google}</p>}
        {(state === 'signed-out' || !!help || changeQuota || id === 'ga4' && reader !== undefined) ? <div className="infra-line infra-quota">
          <label>{t('API quota project')}
            <select name={'quota-' + id} value={quotaValid ? quota : ''} disabled={checking || otherBusy} onChange={e => setQuota(e.target.value)}>
              <option value="" disabled>{t('Choose a quota project')}</option>
              {projects?.map(v => <option key={v.id} value={v.id}>{v.id === v.label ? v.id : v.label + ' · ' + v.id}</option>)}
            </select>
          </label>
          <small>{t('For API requests only. This does not set a default for new products.')}</small>
          {!projects?.length && <Button data-action="go-google" onClick={goToGoogle}>{t('Check Google Cloud')}</Button>}
          {changeQuota && !help && state !== 'signed-out' && <>
            <Button data-action="apply-quota" disabled={blocked || quota === (currentQuota ?? '')} onClick={() => {
              signIn()
              setChangeQuota(false)
            }}>{t('Check with this quota project')}</Button>
            <Button variant="ghost" onClick={() => { setQuota(undefined); setChangeQuota(false) }}>{t('Cancel')}</Button>
          </>}
        </div> : account && <div className="infra-line">
          {currentQuota && <small>{t('API quota · {project}', { project: currentQuota })}</small>}
          <Button data-action="quota" variant="ghost" onClick={() => { setQuota(undefined); setChangeQuota(true) }}>{t('Change API quota project')}</Button>
        </div>}
      </>}
      {!checklist && !signing && id === 'github' && (state === 'signed-out' || can('signin')) &&
        <label className="infra-option"><input type="checkbox" name="workflows" checked={workflows} onChange={e => allowWorkflows(e.target.checked)}/>{t('Allow GitHub workflow changes')}</label>}
      {!signing && state === 'signed-out' && <>
        <p>{t(spec.asks)}</p>
        <div className="actions">{signInButtons(registering ? 'Connect the new account' : 'Connect account', !!registering)}{!checklist && page(spec.start.page, id === 'gcp' ? 'What is this? Open Google Cloud' : usesGoogle ? spec.start.label : 'No account yet? Sign up for free')}</div>
      </>}
      {(state === 'signed-out' || state === 'trouble' && trouble === 'tool') && registration}

      {!signing && help && <>
        <p><b>{t(help.title, words)}</b><br/>{t(help.next, words)}{trouble === 'tool' && here && <><br/>{t(here.note)}</>}</p>
        <div className="actions">
          {trouble === 'needs-google' && <Button data-action="go-google" onClick={goToGoogle}>{t('Check Google Cloud')}</Button>}
          {can('install') && (id === 'gcp' || id === 'github') && <Button variant="primary" data-action="locate" disabled={checking} onClick={() => act(() => api().locate(id))}>
            <Icon name="search"/>{t('Choose installed {tool}…', { tool: id === 'github' ? 'gh' : 'gcloud' })}</Button>}
          {can('install') && spec.tool.page && <Button data-action="install" onClick={() => act(() => api().page(here?.page ?? spec.tool.page!))}><Icon name="external"/>{t('Open the official page')}</Button>}
          {trial && can('fix') && <small>{t('Use a test project with the APIs already enabled. This window cannot change cloud settings.')}</small>}
          {!trial && can('fix') && quota === currentQuota && <Button variant="primary" data-action="fix" disabled={checking || otherBusy || !quotaValid} onClick={() => act(() => api().fix(id))}>{t(id === 'firebase' ? 'Add Firebase' : 'Turn them on')}</Button>}
          {(can('signin') || !account && !usesGoogle && trouble === 'offline' || usesGoogle && !!google && trouble !== 'needs-google' && trouble !== 'launchkit' && quota !== (currentQuota ?? '') && quotaValid) && signInButtons('Connect account')}
          {can('start') && <><Button data-page="firebaseTerms" onClick={() => act(() => api().page('firebaseTerms'))}><Icon name="external"/>{t('Accept the Firebase terms')}</Button>{page(spec.start.page, spec.start.label)}</>}
          {(trouble === 'reader-waits' || trouble === 'not-allowed' || trouble === 'launchkit') && prepare}
          {can('check') && (account || trouble === 'tool' || usesGoogle) && check}
        </div>
      </>}

      {!signing && state === 'wrong-account' && <>
        <p><b>{t('{seen} is signed in, but this profile uses {account}', { seen: seen ?? '', account: account ?? '' })}</b><br/>{t('Planaria publishes and creates nothing with the other account.')}</p>
        <div className="actions">
          {row.accounts.includes(account ?? '') ? <Button variant="primary" data-action="switch-back" onClick={() => act(() => api().useAccount(id, account!))}>{t('Switch back to {account}', { account: account ?? '' })}</Button> :
            signInButtons('Sign in as {account}')}
          {seen && <Button data-action="use-seen" onClick={() => act(() => api().useAccount(id, seen))}>{t('Use {account} from now on', { account: seen })}</Button>}
        </div>
      </>}

      {!signing && row.inventory && (choosing || listedOnly) && (checklist ?
        <ResourceInventory key={row.checkedAt} id={id} inventory={row.inventory} checkedAt={row.checkedAt}/> :
        <details className="infra-inventory" key={account}>
          <summary>{t('View resources ({count})', { count: row.inventory.resources.length })}</summary>
          <ResourceInventory id={id} inventory={row.inventory} checkedAt={row.checkedAt}/>
        </details>)}
      {!signing && listedOnly && <small>{t('These resources can be viewed but cannot be used as defaults.')}</small>}

      {!signing && id === 'ga4' && row.serviceAccount && state === 'no-target' && <div className="infra-now" data-reader>
        <p><b>{t('One step is left, in Google Analytics')}</b><br/>{t('Open Admin, then Property access management. Add this address as a Viewer and leave the email notice off. Planaria checks by itself for ten minutes after you open the page.')}</p>
        <small>{t('If Google says that no Google account matches this address, the address is right but too new. Try again in a few hours and do not make another one.')}</small>
        <div className="infra-line"><code className="infra-address" dir="ltr">{row.serviceAccount}</code>
          <Button data-action="copy-reader" onClick={() => void navigator.clipboard.writeText(row.serviceAccount!).then(() => setCopied('done'), () => setCopied('failed'))}>
            <Icon name={copied === 'done' ? 'check' : 'copy'}/>{t(copied === 'done' ? 'Copied' : 'Copy address')}</Button></div>
        <div className="actions"><Button variant="primary" data-page="ga4New" onClick={() => act(() => api().page('ga4New'))}><Icon name="external"/>{t('Open Google Analytics')}</Button>{page('ga4Access', 'How to add a Viewer')}{check}</div>
      </div>}
      {!signing && state === 'no-target' && !listedOnly && !(id === 'ga4' && row.serviceAccount) && (checklist && id !== 'firebase' ?
        <p>{t('This account was checked. No resources were visible.')}</p> : <>
        <p>{t(spec.empty)}</p>
        <div className="actions">{page(id === 'cloudflare' ? 'cloudflareNew' : spec.start.page, id === 'cloudflare' ? 'Open Cloudflare' : id === 'github' ? 'Open GitHub' : spec.start.label)}{id === 'ga4' && page('ga4Access', 'How to add a Viewer')}{check}</div>
      </>)}

      {!checklist && choosing && <div className="infra-line">
        <label>{t(spec.targetName)}
          <select name={'target-' + id} value={row.targets.some(v => v.id === row.target?.id) ? row.target!.id : ''} disabled={checking} onChange={e => act(() => api().choose(id, e.target.value))}>
            {!row.targets.some(v => v.id === row.target?.id) && <option value="" disabled>{row.target ? row.target.label : t('No default selected')}</option>}
            {row.targets.map(v => <option key={v.id} value={v.id}>{targetText(v, row)}</option>)}
          </select>
        </label>
        {row.target && <Button variant="ghost" data-action="clear-default" disabled={checking || otherBusy}
          onClick={() => act(() => api().choose(id, null))}>{t('Clear default')}</Button>}
        {state === 'choose' && <small>{t('Optional. Select a default only if new products should use it.')}</small>}
        {row.partial && <small>{t('The list is long, so only a part is shown.')}</small>}
      </div>}
      {!signing && state === 'unchecked' && !checking && <div className="actions">{check}</div>}
      {checklist && !signing && (choosing || state === 'no-target' && id !== 'firebase' && !(id === 'ga4' && row.serviceAccount)) && <div className="actions">{check}</div>}

      {!signing && account && state !== 'wrong-account' && <details>
        <summary>{t('Change the account')}</summary>
        <div className="actions">
          {!usesGoogle && state !== 'trouble' && row.accounts.filter(v => v !== account).map(v => <Button key={v} data-account={v} disabled={checking} onClick={() => act(() => api().useAccount(id, v))}>{t('Use {account} from now on', { account: v })}</Button>)}
          {usesGoogle ? <small>{t('Change the Google account in Google Cloud, then reconnect this service.')}</small> :
            state !== 'expired' && <Button data-action="another" disabled={checking} onClick={() => signIn({ replace: true })}><Icon name="add"/>{t('Sign in with another account')}</Button>}
          {!checklist && state === 'ready' && check}
        </div>
      </details>}
      {!signing && id === 'ga4' && google && <details open={trouble === 'launchkit' || !!row.serviceAccount}>
        <summary>{t('Read through a service account')}</summary>
        <p>{t('Google may block the simple sign-in for Analytics. Set up reading access makes a service account for you. If you already have one, add its email as a Viewer in Analytics and enter it here. No key file is needed.')}</p>
        <form className="infra-line" onSubmit={e => { e.preventDefault(); act(() => api().readThrough((reader ?? row.serviceAccount ?? '').trim() || null, quota)) }}>
          <input name="service-account" autoComplete="off" spellCheck={false} aria-label={t('Service account email')} placeholder="reader@example-project.iam.gserviceaccount.com"
            value={reader ?? row.serviceAccount ?? ''} onChange={e => setReader(e.target.value)}/>
          <Button type="submit" disabled={blocked || (reader ?? row.serviceAccount ?? '').trim() === (row.serviceAccount ?? '')}>{t('Use it')}</Button>
        </form>
      </details>}
      {guide && !signing && <div className="infra-line infra-guide">
        <Button variant="ghost" data-action="guide" disabled={otherBusy} onClick={guide}><Icon name="agent"/>{t('Guided setup for new resources')}</Button>
        <small>{g('Planaria opens the right pages, the AI shows you where to press, and nothing is created before you say yes.')}</small>
      </div>}
    </div>
  </section>
}

interface ProductsProps { products: ProductRow[]; rows: ServiceView[]; act(work: () => Promise<unknown>): void }
/** Which account and target each product has. It copied them once; the owner may give one product something else. */
export function ProductAccounts({ products, rows, act }: ProductsProps) {
  const t = useText(infrastructureMessages)
  if (!products.length) return <p>{t('No products yet. A new product takes over the accounts above.')}</p>
  return <div className="infra-products"><table>
    <thead><tr><th scope="col">{t('Product')}</th>{serviceIds.map(id => <th key={id} scope="col">{services[id].name}</th>)}</tr></thead>
    <tbody>{products.map(product => <tr key={product.id} data-product={product.id}>
      <th scope="row"><b>{product.name}</b>
        {product.open > 0 && <Button data-action="adopt" onClick={() => act(() => api().adopt(product.id))}>{t('Use the accounts above')}</Button>}</th>
      {serviceIds.map(id => {
        const { relation, target } = product.services[id]
        const row = rows.find(v => v.id === id)!
        const known = row.targets.find(v => v.id === target)?.label ?? target
        const usable = row.state === 'ready' || row.state === 'choose'
        return <td key={id} data-relation={relation}>
          <select aria-label={product.name + ' · ' + services[id].name} value={relation} disabled={!row.target && !usable}
            onChange={e => act(() => api().assign(product.id, id, e.target.value === 'profile' ? null : e.target.value.slice(3)))}>
            {relation === 'none' && <option value="none" disabled>{t('Not set')}</option>}
            {relation === 'own' && <option value="own">{t('Its own: {target}', { target: known ?? '' })}</option>}
            {row.target && <option value="profile">{t('Same as above')}</option>}
            {usable && row.targets.filter(v => v.id !== row.target?.id && !(relation === 'own' && (id === 'github' ? target?.startsWith(v.id + '/') : v.id === target)))
              .map(v => <option key={v.id} value={'to:' + v.id}>{v.label}</option>)}
          </select>
          {relation !== 'none' && <small title={target}>{known}</small>}
        </td>
      })}
    </tr>)}</tbody>
  </table></div>
}

interface Props {
  profile: SessionProfile | null
  initial?: ServiceId
  close(): void
  profiles(): void
  accounts(): void
  guide?(id: GuideId): void
}

export function Infrastructure({ profile, initial, close, profiles, accounts, guide }: Props) {
  const t = useText(infrastructureMessages)
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<InfrastructureView>()
  const [error, setError] = useState('')

  const sequence = useRef(0)
  const show = useCallback(async () => {
    const ticket = ++sequence.current
    try {
      const data = await api().view()
      if (ticket === sequence.current) setView(data)
    } catch (e) {
      if (ticket === sequence.current) { setView(undefined); setError(message(e)) }
    }
  }, [])
  // Every act ends with what is true now. The centre reports the steps in between.
  const act = useCallback((work: () => Promise<unknown>) => {
    setError('')
    void (async () => { try { await work() } catch (e) { setError(message(e)) } await show() })()
  }, [show])

  useEffect(() => {
    if (!profile) return
    // Opening a panel, including from a Skill, only reads local information. The owner initiates provider checks.
    const off = [api().subscribe(show), window.planaria.release.subscribe(show)]
    void show()
    window.addEventListener('focus', show)
    return () => { sequence.current++; off.forEach(stop => stop()); window.removeEventListener('focus', show) }
  }, [profile, show])
  // Hide inventories at expiry, even when the user leaves the same card open.
  useEffect(() => {
    const due = view?.services.flatMap(row => row.inventory && row.checkedAt ? [row.checkedAt + inventoryLifetimeMs] : [])
    if (!due?.length) return
    const timer = setTimeout(() => void show(), Math.max(0, Math.min(...due) - Date.now()))
    return () => clearTimeout(timer)
  }, [view, show])
  const missing = !!view?.services.some(row => row.trouble === 'tool')
  useEffect(() => {
    if (!missing) return
    const timer = setInterval(show, 4000)
    return () => clearInterval(timer)
  }, [missing, show])
  const loaded = !!view
  useEffect(() => { if (initial && loaded) dialog.current?.querySelector('[data-service=' + initial + ']')?.scrollIntoView({ block: 'start' }) }, [initial, loaded])

  const google = view?.services.find(row => row.id === 'gcp')
  const jump = (id: ServiceId) => dialog.current?.querySelector('[data-service=' + id + ']')?.scrollIntoView({ block: 'start' })
  const active = view?.services.find(row => row.signing)
  const [lastService, setLastService] = useState<ServiceId>()
  const activeId = active?.id
  const guard = useSignInClose(activeId, close, setError)
  useEffect(() => { if (activeId) setLastService(activeId) }, [activeId])
  const verified = google && !google.signing && ['choose', 'ready', 'no-target'].includes(google.state)
  return <Dialog ref={dialog} aria-label={t('Infrastructure profile')} className="setup infrastructure" onDismiss={guard.request}>
    {guard.prompt}
    <header><Icon name="layers"/><strong>{t('Infrastructure profile')}</strong><span className="path">{profile?.name ?? t('Local')}</span>
      <DialogControls name="infra" service={active ?? view?.services.find(row => row.id === lastService)} closeLabel={t('Close infrastructure profile')}/></header>
    <article>
      {!profile ? <>
        <h1>{t('Open a profile first')}</h1>
        <p>{t('Each profile keeps its own sign-ins, so one company’s accounts never mix with another’s. The Local window has none.')}</p>
        <div className="actions"><Button variant="primary" onClick={profiles}>{t('Create or open a profile')}<Icon name="arrow"/></Button></div>
      </> : <>
        <h1>{t('Connect existing accounts')}</h1>
        <p>{t('Confirm each service separately to view resources. Defaults are optional. Your credentials stay on this computer.')}</p>
        <AccountBrowser profile={profile}/>
        {error && error !== linkChromeFirst && <div className="error" role="alert"><ErrorText message={error}/></div>}
        {!view ? !error && <small role="status">{t('Checking…')}</small> : <>
          <div className="infra-progress" role="status"><b>{t('{count} connected · {ready} defaults', {
            count: view.services.filter(s => !s.signing && ['ready', 'choose', 'no-target'].includes(s.state)).length,
            ready: view.services.filter(s => s.target).length
          })}</b>
            <Button variant="ghost" data-action="check-all" disabled={!!active || view.services.some(row => row.checking)}
              onClick={() => act(() => view.services.some(row => row.account) ? api().verifySaved() : api().plan())}>{t('Check all')}</Button></div>
          <nav className="infra-index" aria-label={t('Services')}>
            {view.services.map(row => <Button key={row.id} data-jump={row.id} onClick={() => jump(row.id)}>
              <ServiceIcon id={row.id} size={20}/>{services[row.id].name}
              {row.inventory && <b>{row.inventory.resources.length}</b>}
            </Button>)}
          </nav>
          {view.services.map(row => <ServiceCard key={row.id + (googleService(row.id) ? google?.account ?? '' : '')} row={row} act={act}
            otherBusy={!!active && active.id !== row.id} goToGoogle={() => jump('gcp')}
            google={google?.account} projects={verified ? google.targets : []} project={row.account ? google?.target?.id : undefined}
            guide={guide && (row.id === 'gcp' ? () => guide('google') : row.id === 'github' ? () => guide('github') : undefined)}/>)}
          <h1>{t('Products')}</h1>
          <p>{t('A product keeps the accounts it started with. Changing a default above never moves a product that is already online.')}</p>
          <ProductAccounts products={view.products} rows={view.services} act={act}/>
          <div className="actions"><Button variant="ghost" onClick={accounts}><Icon name="link"/>{t('Other services: Accounts & connections')}</Button></div>
        </>}
      </>}
    </article>
  </Dialog>
}

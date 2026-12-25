import { DialogControls } from './WindowControls'
import { useEffect, useRef, useState } from 'react'
import { workbenchMessages } from '../../main/domain/locales/workbench'
import { publishMessages } from '../../main/domain/locales/publish'
import { providers } from '../../main/domain/resources'
import type { Product, Workspace } from '../../main/domain/model'
import type { TaskScope, WorkbenchData } from '../../main/domain/workbench'
import { AccountBrowser, useProfile } from './AccountBrowser'
import { AgentSetup } from './AgentSetup'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { ShareTab } from './ShareTab'
import { AgentPicker, type AgentProps } from './Workbench'
import { useText } from './i18n'

interface Props extends AgentProps {
  scope: TaskScope
  products: Product[]
  openSite(product: Product, workspaces: Workspace[]): void
  close(): void
  edit(): void
}

/** Neither the key field nor the pairing code is exposed to the Planaria GUI tools. */
export function WorkbenchPanel({ scope, close, edit, agents, recheck, activate, preferred, prefer, products, openSite }: Props) {
  const t = useText(workbenchMessages)
  const publish = useText(publishMessages)
  const profile = useProfile()
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<WorkbenchData>()
  const [busy, setBusy] = useState(false)
  const [remove, confirmRemoval] = useState(false)
  const [error, setError] = useState('')
  const [website, setWebsite] = useState('')
  const [missing, setMissing] = useState(false)
  const agent = preferred && agents[preferred] ? preferred : agents.claude ? 'claude' : 'codex'
  const { id, task } = scope
  const service = providers[id]
  const saved = view?.connections.find(c => c.id === id)
  const hasKey = (id === 'posthog' || id === 'play') && view?.keys[id]
  useEffect(() => {
    dialog.current?.showModal()
    let live = true
    void window.planaria.workbench.view().then(value => { if (live) setView(value) },
      e => { if (live) setError(String(e)) })
    return () => { live = false }
  }, [])
  async function act(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }
  async function update(forget: boolean) {
    if (id === 'posthog') {
      const key = field.current?.value ?? ''
      if (field.current) field.current.value = ''
      await window.planaria.publish.posthogKey(forget ? null : key)
    } else if (id === 'play') await window.planaria.publish.playKey(forget)
    confirmRemoval(false)
    setView(await window.planaria.workbench.view())
  }
  async function openGuide() {
    const product = products.find(p => p.id === website)
    if (!product) return
    const workspaces = await window.planaria.workspaces.list(product.id)
    const workspace = workspaces.find(w => w.starter)?.id
    const domain = await window.planaria.domains.view({ product: product.id, workspace })
    if (domain.site) openSite(product, workspaces)
    else setMissing(true)
  }
  const title = service.name + ' · ' + t(task === 'web' ? 'Review tab permission' : id === 'cloudflare' ? 'Domain token' : 'API key')
  return <dialog ref={dialog} className="setup desk-dialog" aria-label={title}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <header><strong>{title}</strong>
      <DialogControls name="panel"><button data-window="close" className="icon" aria-label={t('Close')} disabled={busy} onClick={close}><Icon name="close"/></button></DialogControls>
    </header>
    <div className="desk-dialog-body">
      {error && <div role="alert" className="error"><ErrorText message={error}/></div>}
      {view && task === 'key' && id === 'cloudflare' && <>
        <b role="status" data-role="domain-site">{view.keys.cloudflare ? t('Key saved') : t('No key')}</b>
        {products.length ? <>
          <p>{t('Choose a site already published to Cloudflare in this profile. Its launch guide checks the token permissions before saving.')}</p>
          <select name="website" value={website} disabled={busy} aria-label={t('Choose a website')}
            onChange={e => { setWebsite(e.target.value); setMissing(false); setError('') }}>
            <option value="">{t('Choose a website')}</option>
            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {missing && <p role="status">{t('This product has no live Cloudflare site in Planaria. Choose another website.')}</p>}
          <button className="primary" data-action="site-guide" disabled={!website || busy} onClick={() => void act(openGuide)}>
            {publish('Launch guide')} · {publish('Website')}<Icon name="arrow"/>
          </button>
        </> : <p>{t('This profile has no products yet. A domain token is only needed for a live Cloudflare site.')}</p>}
      </>}
      {view && task === 'key' && (id === 'posthog' || id === 'play') && <>
        <b role="status">{hasKey ? t('Key saved') : t('No key')}</b>
        <p>{t('Stored with system encryption in this profile. Saving a key does not verify access. Never paste it in an AI chat.')}</p>
        {remove ? <>
          <p>{t('Remove this profile’s saved key? Services using it may stop working.')}</p>
          <div className="actions">
            <button onClick={() => confirmRemoval(false)} disabled={busy}>{t('Cancel')}</button>
            <button onClick={() => void act(() => update(true))} disabled={busy}>{t('Confirm removal')}</button>
          </div>
        </> : <>
          {id === 'posthog' ? <label>{publish('PostHog personal API key')}
            <input type="password" ref={field} autoComplete="off" spellCheck={false} maxLength={88} disabled={busy}/>
          </label> : <p>{t('Choose the Google Play service account JSON file in the system file picker.')}</p>}
          <div className="actions">
            <button className="primary" data-action="save-key" disabled={busy} onClick={() => void act(() => update(false))}>
              {id === 'play' ? t('Import JSON') : publish('Save key')}</button>
            {hasKey && <button disabled={busy} onClick={() => confirmRemoval(true)}>{publish('Remove key')}</button>}
          </div>
        </>}
      </>}
      {view && task === 'web' && <>
        <b>{new URL(service.console).origin}</b>
        {!saved || saved.status === 'stale' ? <>
          <p>{t('Save the expected service account before sharing a tab.')}</p>
          <button data-action="edit-account" onClick={edit}>{t('Edit account')}</button>
        </> : <>
          <p>{t('Check that the signed-in account matches {account}. Share only the settings tab for this service.', { account: saved.account })}</p>
          <AccountBrowser profile={profile}/>
          <button data-action="open-website" onClick={() => void act(() => window.planaria.profiles.openLink(service.console))} disabled={busy || !profile?.directory}>
            {t('Open service website')}<Icon name="external"/></button>
          <p>{t('The second session uses a separate permission. It can review visible access settings for up to 15 minutes. Page labels may go to the AI provider.')}</p>
          {agents.claude || agents.codex ? <>
            <AgentPicker agents={agents} value={agent} choose={prefer} disabled={busy}/>
            <ShareTab review={{ id, revision: saved.revision }} live={true} setLive={() => {}} url={service.console}
              busy={busy} canStart={agents[agent]} saved={true}
              start={code => act(async () => activate((await window.planaria.workbench.tab(id, code, agent)).id))}/>
          </> : <AgentSetup recheck={recheck}/>}
        </>}
      </>}
    </div>
  </dialog>
}

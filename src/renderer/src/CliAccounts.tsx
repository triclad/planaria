import { Button } from './ui'
import { useCallback, useEffect, useState } from 'react'
import { cliNames, type CliId, type CliView } from '../../main/domain/cli'
import { prepareMessages } from '../../main/domain/locales/prepare'
import type { ResourceId } from '../../main/domain/resources'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { ServiceIcon } from './ServiceIcon'
import { useText } from './i18n'

const allowed: Partial<Record<CliId, ResourceId>> = { github: 'github', gcp: 'gcp' }

/** The accounts that commands in this profile's terminals use, and who its commits are from. */
export function CliAccounts({ allow, claude }: { allow(id: ResourceId): void; claude?: string }) {
  const t = useText(prepareMessages)
  const api = window.planaria.cli
  const [view, setView] = useState<CliView>()
  const [git, setGit] = useState<{ name: string; email: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const read = useCallback(() => { void api.view().then(setView, e => setError(String(e))) }, [api])
  useEffect(() => {
    read()
    window.addEventListener('focus', read)
    const stop = window.planaria.infrastructure.subscribe(read)
    return () => { window.removeEventListener('focus', read); stop() }
  }, [read, claude]) // A finished Claude Code sign-in shows here at once.
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    void work().catch(e => setError(String(e))).finally(() => setBusy(false))
  }
  if (!view) return null
  const github = view.rows.some(row => row.id === 'github' && row.account)
  return <section className="browser-access prepare cli-accounts">
    <div className="browser-heading"><h2>{t('Command line accounts')}</h2></div>
    <p>{t('Terminals and AI sessions of this profile use only these accounts. A sign-in in Chrome does not sign in a command line tool.')}</p>
    {error && <div className="error" role="alert"><ErrorText message={error}/></div>}
    <ul>
      {view.rows.map(row => {
        const grant = allowed[row.id]
        return <li key={row.id} data-cli={row.id} data-signed={!!row.account} data-shared={row.shared.length}>
          <ServiceIcon id={row.id} size={26}/>
          <strong>{cliNames[row.id]}</strong>
          <div>{row.account ? <bdi>{row.account}</bdi> : <span>{t('Not signed in here')}</span>}
            {!!row.shared.length && <small data-tone="warn">{t('Same account as {profiles}. Keep it only if you mean to.', { profiles: row.shared.join(', ') })}</small>}</div>
          <div className="browser-buttons">{grant && <Button data-do="cli-allow" variant={row.account ? 'ghost' : undefined} onClick={() => allow(grant)}>{t(row.account ? 'Details' : 'Sign in')}</Button>}</div>
        </li>
      })}
      <li data-cli="git" data-signed={!!view.git}>
        <Icon name="user" size={20}/>
        <strong>{t('Git commits')}</strong>
        {git ? <form onSubmit={event => { event.preventDefault(); run(async () => { setView(await api.saveGit(git)); setGit(undefined) }) }}>
          <input name="git-name" aria-label={t('Name')} placeholder={t('Name')} maxLength={100} required value={git.name} onChange={e => setGit({ ...git, name: e.target.value })}/>
          <input name="git-email" type="email" aria-label={t('Email')} placeholder={t('Email')} maxLength={254} required value={git.email} onChange={e => setGit({ ...git, email: e.target.value })}/>
          <div className="browser-buttons">
            <Button data-do="git-github" variant="ghost" disabled={busy || !github} onClick={() => run(async () => setGit(await api.suggest()))}>{t('Fill in from GitHub')}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setGit(undefined)}>{t('Cancel')}</Button>
            <Button type="submit" data-do="git-save" variant="primary" disabled={busy}>{t('Save')}</Button>
          </div>
        </form> : <>
          <div>{view.git ? <bdi>{view.git.name} · {view.git.email}</bdi> : <span>{t('No author yet. Git refuses to commit until you set one.')}</span>}</div>
          <div className="browser-buttons"><Button data-do="git-edit" variant={view.git ? 'ghost' : undefined} onClick={() => setGit(view.git ?? { name: '', email: '' })}>{t(view.git ? 'Change' : 'Set')}</Button></div>
        </>}
      </li>
      <li data-cli="ssh" data-keys={view.keys}>
        <Icon name="terminal" size={20}/>
        <strong>SSH</strong>
        <div><span>{t(view.keys ? 'Uses the key of this profile.' : 'No key in this profile. GitHub works through the GitHub CLI sign-in.')}</span>
          <small>{t('Your personal keys are not used here.')}</small></div>
        <div/>
      </li>
    </ul>
    <small>{t('This keeps accounts apart, not programs. All profiles run as the same user of this computer. Open a new terminal after a change.')}</small>
  </section>
}

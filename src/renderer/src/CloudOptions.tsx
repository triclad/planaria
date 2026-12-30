import { Button } from './ui'
import { presets, type CloudChoices } from '../../main/domain/cloud'
import { releaseMessages } from '../../main/domain/locales/release'
import { useText } from './i18n'
import { Icon } from './Icon'

const fields = {
  source: {
    label: 'Repository', options: {
      none: 'None', github: 'GitHub · existing', 'github-create': 'GitHub · new private repo', gitlab: 'GitLab · new project'
    }
  },
  hosting: { label: 'Web hosting', options: { none: 'None', cloudflare: 'Cloudflare Pages', vercel: 'Vercel' } },
  google: { label: 'Google Cloud', options: {
    none: 'None', existing: 'Review GCP and Firebase', provision: 'Provision Google stack'
  } },
  mobile: { label: 'Mobile app', options: { none: 'None', ios: 'iOS', android: 'Android', both: 'iOS and Android' } }
}

export function changeSource(choices: CloudChoices, source: CloudChoices['source']): CloudChoices {
  return {
    ...choices, source,
    ...(source === 'none' && { hosting: 'none' }),
    ...(source !== 'github' && source !== 'github-create' && { ci: false, push: false, deploy: false })
  }
}

interface Props {
  value: CloudChoices
  change(value: CloudChoices): void
  save(): void
  cancel?: () => void
  busy: boolean
}

export function CloudOptions({ value, change, save, cancel, busy }: Props) {
  const t = useText(releaseMessages)
  const selected = presets.find(p => (Object.keys(p.choices) as (keyof CloudChoices)[]).every(k => p.choices[k] === value[k]))
  const github = value.source === 'github' || value.source === 'github-create'
  const platforms = [
    value.hosting !== 'none' || value.mobile === 'none' ? t('Web') : '',
    value.mobile === 'ios' || value.mobile === 'both' ? 'TestFlight' : '',
    value.mobile === 'android' || value.mobile === 'both' ? t('Play internal') : ''
  ].filter(Boolean).join(' · ')

  return <>
    <fieldset disabled={busy} className="cloud-options">
      <legend>{t('Choose a starting point')}</legend>
      <div className="cloud-presets">
        {presets.map(p => <Button key={p.id} title={t(p.description)} aria-pressed={p === selected}
          onClick={() => change({ ...p.choices })}>{t(p.title)}</Button>)}
      </div>
      <small>{t(selected?.description ?? 'Custom configuration for this checkout.')}</small>
      <div className="cloud-fields">
        {(Object.keys(fields) as (keyof typeof fields)[]).map(key => <label key={key}>{t(fields[key].label)}
          <select value={value[key]} disabled={key === 'hosting' && value.source === 'none'}
            onChange={e => change(key === 'source' ? changeSource(value, e.target.value as CloudChoices['source']) :
              { ...value, [key]: e.target.value })}>
            {Object.entries(fields[key].options).map(([id, text]) => <option key={id} value={id}>{t(text)}</option>)}
          </select>
        </label>)}
      </div>
      {value.google === 'provision' && <small className="cloud-note">{t('Launchkit manages GCP, Firebase and GA4 according to launch.yaml. Applying the plan may incur charges.')}</small>}
      <div className="cloud-switches">
        {([['analytics', 'Review GA4 & wire events'], ['ci', 'Draft CI workflows'],
          ['push', 'Review push & check CI'], ['deploy', 'Dispatch deployment']] as const).map(([key, text]) =>
          <label key={key}><input type="checkbox" checked={value[key]} disabled={key !== 'analytics' && !github}
            onChange={e => change({ ...value, [key]: e.target.checked })}/>{t(text)}</label>)}
      </div>
      {!github && <small>{t('Choose a repository for hosting. CI and deployment require GitHub.')}</small>}
      {github && (value.ci || value.deploy) && <small>{t('Workflows · {platforms}', { platforms })}</small>}
      {(value.push || value.deploy) && <small className="cloud-note">{t('A push may trigger automatic deployment. Check the target before approving delivery.')}</small>}
    </fieldset>
    <div className="cloud-actions">
      <small>{t('Review saves locally. No cloud calls.')}</small>
      {cancel && <Button disabled={busy} onClick={cancel}>{t('Cancel')}</Button>}
      <Button disabled={busy} variant="primary" onClick={save}>{t('Review plan')}<Icon name="arrow"/></Button>
    </div>
  </>
}

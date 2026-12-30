import { Button } from './ui'
import { needNames, pageNeeds, type NeedsPage, type ReleaseView } from '../../main/domain/release'
import { releaseMessages } from '../../main/domain/locales/release'
import { guidedMessages } from '../../main/domain/locales/guided'
import { Icon } from './Icon'
import { useText } from './i18n'

const why: Record<NeedsPage, string> = {
  Infrastructure: 'This page is for a Google Cloud that already has its own service account for Planaria. A first launch does not need it: use the launch guide.',
  Repository: 'These steps work in GitHub. New products take the account and repository chosen in Infrastructure profile.',
  Delivery: 'These steps work in GitHub. New products take the account and repository chosen in Infrastructure profile.'
}
interface Props {
  page: NeedsPage
  view: ReleaseView
  organization?(): void
  signIn?(): void
  /** Lead the owner through everything on this list. */
  guide?(): void
}

/** What this page still needs, and the ways to it. A guided setup gets its button here, from the same list. */
export function ReleaseNeeds({ page, view, organization, signIn, guide }: Props) {
  const t = useText(releaseMessages)
  const g = useText(guidedMessages)
  const needs = pageNeeds(page, view)
  if (!needs.length) return null
  return <section className="release-needs" data-needs={needs.join(' ')} aria-label={t('Still missing')}>
    <p>{t(why[page])}</p>
    <strong>{t('Still missing')}</strong>
    <ul>{needs.map(id => <li key={id}>{t(needNames[id])}</li>)}</ul>
    {guide && <p>{g('Planaria opens the right pages, the AI shows you where to press, and nothing is created before you say yes.')}</p>}
    <div className="release-buttons">
      {guide && <Button variant="primary" data-action="guide" onClick={guide}><Icon name="agent"/>{g('Set it up with me')}</Button>}
      {organization && needs.some(id => id === 'google-agent' || id === 'google-ops') && <Button onClick={organization}>{t('Fill in')}</Button>}
      {signIn && needs.includes('github-sign-in') && <Button onClick={signIn}>{t('Sign in to GitHub')}</Button>}
    </div>
  </section>
}

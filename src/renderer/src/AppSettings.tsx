import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { languageNames, type LanguageSetting } from '../../main/domain/language'
import { appMessages } from '../../main/domain/locales/app'
import { defaultTransparency, maxTransparency, THEMES, type Theme, type Transparency } from '../../main/domain/theme'
import type { Background } from '../../main/domain/background'
import { VoiceFields } from './ui/VoiceInput'
import { BackgroundFields } from './ui/Wallpaper'
import { ErrorText } from './ErrorText'
import { Icon } from './Icon'
import { SettingContext, useLanguage, useText } from './i18n'
import { Button, Choice, Dialog } from './ui'
import { DialogControls } from './WindowControls'

/** The footer and Settings edit the same app-wide preference, including on the Local page. */
export function AppearanceFields({ theme, compact, onError }: {
  theme: Theme; compact?: boolean; onError(message: string): void
}) {
  const t = useText(appMessages)
  const setting = useContext(SettingContext)
  const language = useLanguage()
  const themes = Object.fromEntries(Object.entries(THEMES).map(([id, name]) => [id, t(name)])) as Record<Theme, string>
  const save = (change: Promise<void>) => {
    if (!compact) onError('')
    void change.catch(error => onError(String(error)))
  }
  return <>
    <label className={compact ? 'theme-switch language-switch' : 'preference-row'}>
      <Icon name="globe" size={compact ? 14 : 18}/>
      {!compact && <span>{t('Display language')}</span>}
      <Choice<LanguageSetting> id={compact ? 'language' : 'settings-language'} data-initial-focus={!compact || undefined}
        aria-label={t('Language')} title={t('Language for all windows')} value={setting}
        options={{ system: t('System language') + (!compact && setting === 'system' ? ' · ' + languageNames[language] : ''), ...languageNames }}
        onValue={value => save(window.planaria.language.set(value))}/>
    </label>
    <label className={compact ? 'theme-switch' : 'preference-row'}>
      <Icon name="palette" size={compact ? 14 : 18}/>
      {!compact && <span>{t('Theme')}</span>}
      <Choice id={compact ? 'theme' : 'settings-theme'} aria-label={t('Theme')} title={t('Theme for all windows')}
        value={theme} options={themes} onValue={value => save(window.planaria.theme.set(value))}/>
    </label>
  </>
}

function TransparencyFields({ value, onError }: { value: Transparency; onError(message: string): void }) {
  const t = useText(appMessages)
  const group = useRef<HTMLFieldSetElement>(null)
  const [preview, setPreview] = useState<Transparency>()
  const [reduced, setReduced] = useState(false)
  const current = preview ?? value
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)')
    const sync = () => setReduced(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])
  useLayoutEffect(() => {
    if (!preview || reduced) return
    const style = document.documentElement.style
    style.setProperty('--preview-cards', preview.cards + '%')
    style.setProperty('--preview-dialogs', preview.dialogs + '%')
    return () => {
      style.removeProperty('--preview-cards')
      style.removeProperty('--preview-dialogs')
    }
  }, [preview, reduced])

  const save = useCallback((next: Transparency) => {
    onError('')
    void window.planaria.theme.setTransparency(next).catch(error => onError(String(error))).finally(() => setPreview(undefined))
  }, [onError])
  // Native change fires at the end of a drag or on each keyboard step. React's
  // onChange fires for every pixel, which is useful only for the local preview.
  useEffect(() => {
    const fields = group.current!
    const commit = (event: Event) => {
      const input = event.target
      if (input instanceof HTMLInputElement) save({ ...value, [input.name]: input.valueAsNumber })
    }
    fields.addEventListener('change', commit)
    return () => fields.removeEventListener('change', commit)
  }, [value, save])
  return <fieldset className="transparency" ref={group} disabled={reduced}>
    <legend>{t('Transparency')}</legend>
    {reduced ? <p>{t('Transparency is reduced by your system settings.')}</p> : <>
      {(['cards', 'dialogs'] as const).map(key => {
        const label = t(key === 'cards' ? 'Cards' : 'Dialogs')
        const percent = current[key] + '%'
        return <label className="preference-row" key={key}>
          <span className="surface-preview" aria-hidden="true">
            <span className={key === 'cards' ? 'surface-card' : 'surface-dialog'}><Icon name={key === 'cards' ? 'layers' : 'copy'} size={15}/></span>
          </span>
          <span>{label}</span>
          <span className="range-value">
            <input type="range" name={key} min="0" max={maxTransparency[key]} value={current[key]}
              aria-label={label} aria-valuetext={percent}
              onChange={e => setPreview({ ...current, [key]: e.currentTarget.valueAsNumber })}/>
            <span aria-hidden="true">{percent}</span>
          </span>
        </label>
      })}
      <Button variant="ghost" data-action="reset-transparency"
        disabled={current.cards === defaultTransparency.cards && current.dialogs === defaultTransparency.dialogs}
        onClick={() => save(defaultTransparency)}>{t('Reset transparency')}</Button>
    </>}
  </fieldset>
}

export function AppSettings({ theme, background, transparency = defaultTransparency, close }: {
  theme: Theme; background?: Background; transparency?: Transparency; close(): void
}) {
  const t = useText(appMessages)
  const [error, setError] = useState('')
  return <Dialog className="setup preferences" aria-label={t('Settings')} onDismiss={close}>
    <header><strong>{t('Settings')}</strong>
      <DialogControls name="preferences" closeLabel={t('Close settings')}/>
    </header>
    <article>
      <AppearanceFields theme={theme} onError={setError}/>
      <BackgroundFields background={background} onError={setError}/>
      <VoiceFields onError={setError}/>
      <TransparencyFields value={transparency} onError={setError}/>
      <p>{t('Changes apply immediately to all profiles.')}</p>
      {error && <div role="alert" className="error"><ErrorText message={error}/></div>}
    </article>
  </Dialog>
}

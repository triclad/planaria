import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import './styles.css'
import { WindowShelf } from './WindowControls'
import { App } from './App'
import { EmbeddedPage } from './EmbeddedPage'
import { AccountTrialWindow } from './AccountTrial'
import type { LanguageState } from '../../main/domain/language'
import { LanguageContext, SettingContext } from './i18n'

function LocalizedApp() {
  const [state, setState] = useState<LanguageState>()
  useEffect(() => {
    const apply = (next: LanguageState) => {
      document.documentElement.lang = next.language
      setState(next)
    }
    let changed = false
    const off = window.planaria.language.subscribe(next => { changed = true; apply(next) })
    void window.planaria.language.current().then(next => { if (!changed) apply(next) }, () => {
      if (!changed) apply({ setting: 'system', language: 'en' })
    })
    return off
  }, [])
  return state && <SettingContext.Provider value={state.setting}>
    <LanguageContext.Provider value={state.language}>{window.planaria.trial.active ? <AccountTrialWindow/> : <App />}<EmbeddedPage/><WindowShelf/></LanguageContext.Provider>
  </SettingContext.Provider>
}

createRoot(document.getElementById('root')!).render(<LocalizedApp />)

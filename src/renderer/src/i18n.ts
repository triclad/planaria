import { createContext, useContext, useCallback } from 'react'
import { translate, type Language, type LanguageSetting, type Messages, type Parameters } from '../../main/domain/language'

export const LanguageContext = createContext<Language>('en')
export const SettingContext = createContext<LanguageSetting>('system')
export const useLanguage = () => useContext(LanguageContext)
export function useText(catalog: Messages) {
  const lang = useLanguage()
  return useCallback((key: string, params?: Parameters) => translate(lang, catalog, key, params), [lang, catalog])
}

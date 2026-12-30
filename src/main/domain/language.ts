export const languageNames = { en: 'English', 'zh-CN': '简体中文', 'zh-TW': '繁體中文' } as const
export type Language = keyof typeof languageNames
export type LanguageSetting = Language | 'system'
export interface LanguageState { setting: LanguageSetting; language: Language }
export type Messages = Record<string, readonly [string, string]>
export type Parameters = Record<string, string | number>

export function isLanguageSetting(value: unknown): value is LanguageSetting {
  return typeof value === 'string' && (value === 'system' || Object.hasOwn(languageNames, value))
}

export function resolveLanguage(setting: LanguageSetting, locales: readonly string[]): Language {
  if (setting !== 'system') return setting
  for (const tag of locales) {
    try {
      // POSIX locales may carry an encoding or modifier, e.g. zh_TW.UTF-8.
      const locale = new Intl.Locale(tag.split(/[.@]/, 1)[0].replaceAll('_', '-'))
      if (locale.language === 'en') return 'en'
      if (locale.language === 'zh' || locale.language === 'yue') {
        const script = locale.maximize().script
        return script === 'Hant' ? 'zh-TW' : 'zh-CN'
      }
    } catch { /* Ignore unsupported system locale identifiers. */ }
  }
  return 'en'
}

// English is the source language. Interpolate after lookup so dynamic values
// (including titles and account names that resemble translations) stay untouched.
export function translate(language: Language, catalog: Messages, key: string, params?: Parameters): string {
  const text = language !== 'en' && Object.hasOwn(catalog, key) ?
    catalog[key][language === 'zh-CN' ? 0 : 1] : key
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (token, name) => Object.hasOwn(params, name) ? String(params[name]) : token)
}

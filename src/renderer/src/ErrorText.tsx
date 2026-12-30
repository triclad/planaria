import { trackerMessages } from '../../main/domain/locales/tracker'
import { editorMessages } from '../../main/domain/locales/task-editor'
import { connectionMessages } from '../../main/domain/locales/connection'
import { translate, type Language, type Parameters } from '../../main/domain/language'
import { appMessages } from '../../main/domain/locales/app'
import { errorMessages } from '../../main/domain/locales/errors'
import { accountBrowserMessages } from '../../main/domain/locales/account-browser'
import { ideasMessages } from '../../main/domain/locales/ideas'
import { cloudMessage, releaseMessages } from '../../main/domain/locales/release'
import { guidedMessages } from '../../main/domain/locales/guided'
import { infrastructureMessages } from '../../main/domain/locales/infrastructure'
import { toolError } from '../../main/domain/locales/tools'
import { useLanguage } from './i18n'

// Resolve IPC messages at display time, including errors already visible in other windows.
// Leave unexpected diagnostics and dynamic values in their original language.
export function errorText(language: Language, raw: string, release = false) {
  const message = raw.replace(/^(?:Error: )?(?:Error invoking remote method '[^']+': )?(?:\w*Error: )?/, '')
  if (language === 'en') return message
  const t = (key: string, params?: Parameters) => translate(language, errorMessages, key, params)
  if (Object.hasOwn(editorMessages, message)) return translate(language, editorMessages, message)
  if (Object.hasOwn(trackerMessages, message)) return translate(language, trackerMessages, message)
  if (Object.hasOwn(connectionMessages, message)) return translate(language, connectionMessages, message)
  if (Object.hasOwn(releaseMessages, message)) return translate(language, releaseMessages, message)
  if (Object.hasOwn(errorMessages, message)) return t(message)
  if (Object.hasOwn(accountBrowserMessages, message)) return translate(language, accountBrowserMessages, message)
  if (Object.hasOwn(appMessages, message)) return translate(language, appMessages, message)
  if (Object.hasOwn(infrastructureMessages, message)) return translate(language, infrastructureMessages, message)
  if (Object.hasOwn(guidedMessages, message)) return translate(language, guidedMessages, message)
  if (Object.hasOwn(ideasMessages, message)) return translate(language, ideasMessages, message)
  const invalid = /^Check (product name|slug|product brief|repository|domain|project ID|GA4 property ID) \(up to (\d+) characters\)\.$/.exec(message)
  if (invalid) return t('Check {field} (up to {limit} characters).', { field: t(invalid[1]), limit: invalid[2] })
  const git = /^(.+) is not a git repository$/.exec(message)
  if (git) return t('{path} is not a git repository', { path: git[1] })
  const result = toolError(language, message)
  return release && result === message
    ? cloudMessage((key, params) => translate(language, releaseMessages, key, params), message)
    : result
}

export function ErrorText({ message, release }: { message: string; release?: boolean }) {
  return errorText(useLanguage(), message, release)
}

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { isLanguageSetting, resolveLanguage, translate } from '../src/main/domain/language'
import { readLanguage, saveLanguage } from '../src/main/settings/language'
import { browserMessages } from '../src/main/domain/locales/claude-browser'
import { prepareMessages } from '../src/main/domain/locales/prepare'
import { enrollmentMessages } from '../src/main/domain/locales/enrollment'
import { updateMessages } from '../src/main/domain/locales/updates'
import { appMessages } from '../src/main/domain/locales/app'
import { errorMessages } from '../src/main/domain/locales/errors'
import { extensionMessages } from '../src/main/domain/locales/extension'
import { ideasMessages } from '../src/main/domain/locales/ideas'
import { infrastructureMessages } from '../src/main/domain/locales/infrastructure'
import { nativeMessages } from '../src/main/domain/locales/native'
import { releaseMessages } from '../src/main/domain/locales/release'
import { toolsMessages } from '../src/main/domain/locales/tools'
import { extensionsMessages } from '../src/main/domain/locales/extensions'
import { growthMessages } from '../src/main/domain/locales/growth'
import { dashboardMessages } from '../src/main/domain/locales/dashboard'
import { trackerMessages } from '../src/main/domain/locales/tracker'
import { workbenchMessages } from '../src/main/domain/locales/workbench'
import { blankIdea } from '../src/main/domain/ideas'
import { prepareResearch } from '../src/main/products/idea-research'
import { errorText } from '../src/renderer/src/ErrorText'

it('uses the first supported system language and respects Chinese script overrides', () => {
  for (const tag of ['zh_CN', 'zh', 'zh-SG', 'zh-Hans-HK', 'zh_SG.UTF-8']) {
    expect(resolveLanguage('system', [tag]), tag).toBe('zh-CN')
  }
  for (const tag of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant-CN', 'yue-HK', 'zh_TW.UTF-8@variant']) {
    expect(resolveLanguage('system', [tag]), tag).toBe('zh-TW')
  }
  expect(resolveLanguage('system', ['bad tag', 'ko', 'en-GB', 'zh-CN'])).toBe('en')
  expect(resolveLanguage('system', ['fr', 'zh-Hant', 'en-US'])).toBe('zh-TW')
  expect(resolveLanguage('system', [])).toBe('en')
  expect(resolveLanguage('zh-TW', ['en-US'])).toBe('zh-TW')
})

it('restores the one global preference, fails closed on invalid writes, and recovers from malformed files', () => {
  const root = mkdtempSync(join(tmpdir(), 'language-'))
  const file = join(root, 'language.json')
  expect(readLanguage(root)).toBe('system')
  writeFileSync(file, '{')
  expect(readLanguage(root)).toBe('system')
  writeFileSync(file, '{"setting":"invalid"}')
  expect(readLanguage(root)).toBe('system')
  saveLanguage(root, 'zh-CN')
  for (const invalid of ['constructor', '__proto__', 'fr', null, ['en'], { setting: 'en' }]) {
    expect(isLanguageSetting(invalid)).toBe(false)
    expect(() => saveLanguage(root, invalid)).toThrow()
  }
  expect(readLanguage(root)).toBe('zh-CN')
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ setting: 'zh-CN' })
  saveLanguage(root, 'system')
  expect(readLanguage(root)).toBe('system')
})

it('keeps every placeholder in both translations, including approval targets', () => {
  const tokens = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
  const catalogs = [browserMessages, prepareMessages, enrollmentMessages, updateMessages, appMessages, errorMessages, extensionMessages, ideasMessages, infrastructureMessages, nativeMessages, releaseMessages, toolsMessages, workbenchMessages, dashboardMessages, trackerMessages, extensionsMessages, growthMessages]
  for (const catalog of catalogs) {
    for (const [key, pair] of Object.entries(catalog)) {
      for (const value of pair) {
        expect(value.trim(), key).not.toBe('')
        expect(tokens(value), key).toEqual(tokens(key))
      }
    }
  }
})

it('treats profile and account labels as data and preserves unknown messages', () => {
  const account = 'New task · $& {account}'
  expect(translate('zh-CN', appMessages, 'Verify {account} in the site before sharing.', { account }))
    .toBe('分享前请确认网站当前账号为 ' + account + '。')
  expect(translate('zh-TW', appMessages, 'constructor')).toBe('constructor')
  expect(translate('zh-TW', appMessages, 'Unknown {n}', { n: 0 })).toBe('Unknown 0')
  expect(errorText('zh-CN', "Error invoking remote method 'desktop:create': Error: Choose a short profile name"))
    .toBe('请输入简短的档案名称。')
  expect(errorText('zh-TW', 'Error: /tmp/Release is not a git repository')).toBe('/tmp/Release 不是 Git 儲存庫。')
  expect(errorText('zh-TW', 'unrecognized output')).toBe('unrecognized output')
})

it('selects a fixed report language without interpolating any draft content into the CLI', () => {
  const root = mkdtempSync(join(tmpdir(), 'lang-brief-'))
  const draft = { ...blankIdea, title: '私有草稿 · {account}' }
  for (const [language, label] of [['en', 'English'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文']] as const) {
    const { prompt, cwd } = prepareResearch(root, draft, language)
    expect(prompt).toContain('Write the report in ' + label + '.')
    expect(prompt).not.toContain(draft.title)
    expect(readFileSync(join(cwd, 'brief.md'), 'utf8')).toContain(draft.title)
  }
})

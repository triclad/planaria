import { expect, it } from 'vitest'
import { textLocale } from '../src/main/integrations/tool-folders'
import { restOfLine } from '../src/renderer/src/terminal-composition'

/** A line as xterm keeps it: a wide letter takes two cells, the second of width 0. */
const line = (text: string, dim = false) => {
  const cells = [...text].flatMap(chars => {
    const cell = (chars: string, width: number) => ({ getChars: () => chars, getWidth: () => width, isDim: () => dim ? 1 : 0 })
    return /[\u{2e80}-\u{9fff}]/u.test(chars) ? [cell(chars, 2), cell('', 0)] : [cell(chars, 1)]
  })
  return { length: cells.length, getCell: (x: number) => cells[x] } as unknown as Parameters<typeof restOfLine>[0]
}

it('moves the text behind the cursor aside while an input method is at work', () => {
  expect(restOfLine(line('echo 原来的文字   '), 9)).toBe('的文字')
  expect(restOfLine(line('ls -la'), 6)).toBe('')
  expect(restOfLine(line('git commit'), 4)).toBe('commit')
  expect(restOfLine(undefined, 0)).toBe('')
})
it('drops a suggestion that goes away with the first letter', () => {
  expect(restOfLine(line('扩展跑完了', true), 0)).toBe('')
})
it('counts letters, not bytes, when the desktop gave no language', () => {
  expect(textLocale({}, 'darwin')).toEqual({ LANG: 'en_US.UTF-8' })
  expect(textLocale({}, 'linux')).toEqual({ LANG: 'C.UTF-8' })
  expect(textLocale({}, 'win32')).toEqual({})
  for (const key of ['LANG', 'LC_ALL', 'LC_CTYPE']) expect(textLocale({ [key]: 'de_DE.UTF-8' }, 'darwin')).toEqual({})
})

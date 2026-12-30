import { describe, expect, it } from 'vitest'
import { commandIds, commands, commandsIn, isCommand, accelerator, pressedCommand, keyCaps, ariaShortcut,
  unavailable, quickChecks } from '../src/main/domain/app-menu'
import { terminalChecks } from '../src/main/domain/terminal'
import { menuMessages } from '../src/main/domain/locales/menu'
import { translate } from '../src/main/domain/language'

function input(combo: string) {
  const key = combo.split('+').at(-1)!
  const code = ({ '/': 'Slash', ',': 'Comma', '`': 'Backquote', '\\': 'Backslash' } as Record<string, string>)[key]
    ?? (/^[A-Z]$/.test(key) ? 'Key' : /^\d$/.test(key) ? 'Digit' : '') + key
  return { code, metaKey: combo.includes('Cmd'), ctrlKey: combo.includes('Ctrl'),
    shiftKey: combo.includes('Shift'), altKey: false, isComposing: false }
}

describe('desktop menu and command shortcuts', () => {
  it.each([true, false])('assigns distinct keys that match both input and the help text (Mac %s)', mac => {
    const seen = new Set<string>()
    for (const id of commandIds) {
      const combo = accelerator(id, mac)
      if (!combo) continue
      expect(seen.has(combo), id).toBe(false)
      seen.add(combo)
      expect(pressedCommand(input(combo), mac, false)).toBe(id)
      expect(keyCaps(combo)).not.toContain('CmdOrCtrl')
      expect(ariaShortcut(combo)).toMatch(/^(Meta|Control)\+/)
    }
    expect(accelerator('commands', mac)).toBe(mac ? 'Cmd+K' : 'Ctrl+Shift+P')
    expect(accelerator('preferences', mac)).toBe(mac ? 'Cmd+,' : 'Ctrl+,')
    expect(unavailable('settings')).toBe('Choose a profile first')
    expect(accelerator('terminal', mac)).toBe('Ctrl+`')
    expect(accelerator('aiBrowser', mac)).toBe(mac ? 'Cmd+6' : 'Ctrl+6')
  })
  it('permits only declared command names, with labels and disabled reasons in both Chinese locales', () => {
    const groups = new Set(commandIds.map(id => commands[id].group))
    expect([...groups].flatMap(commandsIn).sort()).toEqual([...commandIds].sort())
    for (const id of commandIds) {
      expect(isCommand(id)).toBe(true)
      for (const label of [commands[id].label, unavailable(id)]) {
        expect(menuMessages[label],label).toHaveLength(2)
        for (const lang of ['zh-CN', 'zh-TW'] as const) expect(translate(lang,menuMessages,label)).not.toBe('')
      }
    }
    expect([...quickChecks].sort()).toEqual(Object.keys(terminalChecks).sort())
    for (const value of ['__proto__','constructor','toString','github --help', undefined, {}, ['terminal']])
      expect(isCommand(value)).toBe(false)
  })
  it('leaves normal input, editor commands, terminal shortcuts and IME composition alone', () => {
    for (const mac of [true,false]) {
      for (const combo of ['Ctrl+C','Ctrl+R','Ctrl+W','Ctrl+B','Ctrl+K','Ctrl+Shift+P','Ctrl+Shift+F'])
        expect(pressedCommand(input(combo), mac, true)).toBeUndefined()
      for (const change of [{ isComposing:true }, { altKey:true }, { ctrlKey:true, metaKey:true }, { ctrlKey:false, metaKey:false }])
        expect(pressedCommand({ ...input(accelerator('commands',mac)!), ...change },mac,false)).toBeUndefined()
      expect(pressedCommand(input('Ctrl+`'),mac,true)).toBe('terminal')
    }
    expect(pressedCommand(input('Ctrl+Shift+T'),false,true)).toBe('newTerminal')
    expect(keyCaps('Cmd+Shift+Enter')).toEqual(['⌘','⇧','↵'])
  })
})

import { expect, it } from 'vitest'
import { terminalCommands } from '../src/main/domain/terminal'
import { terminalColors, terminalLook } from '../src/renderer/src/terminal-theme'

const surfaces = { graphite: '#171717', midnight: '#111525', forest: '#101c1a', light: '#ffffff' }
const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
  return .2126 * r + .7152 * g + .0722 * b
}
const contrast = (a: string, b: string) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y)
  return (high + .05) / (low + .05)
}

it('keeps every terminal colour readable on its own background', () => {
  for (const [look, colors] of Object.entries(terminalColors))
    for (const [name, color] of Object.entries(colors))
      if (name !== 'black') expect(contrast(color, surfaces[look as keyof typeof surfaces]), look + ' ' + name).toBeGreaterThanOrEqual(4.5)
})
it('follows the look of the app', () => {
  expect(terminalLook('midnight', false)).toBe('midnight')
  expect(terminalLook('forest', false)).toBe('forest')
  expect(terminalLook('system', true)).toBe('light')
  expect(terminalLook('system', false)).toBe('graphite')
  expect(terminalLook(undefined, false)).toBe('graphite')
})
it('never sends Enter with a quick command', () => {
  for (const { text } of Object.values(terminalCommands)) expect(text).toMatch(/^[a-z][a-z0-9 -]*$/)
})

import { expect, it } from 'vitest'
import { resolve } from 'node:path'
import { backgroundCheck } from '../src/main/qa-window'

const driver = { 'user-data-dir': resolve('tmp', 'app-data'), 'remote-debugging-port': '33221', 'planaria-background-qa': '' }
const hidden = (args: Record<string, string>) => backgroundCheck({
  hasSwitch: key => Object.hasOwn(args, key), getSwitchValue: key => args[key] ?? ''
})

it('keeps ordinary desktops and owner acceptance visible, isolates the empty startup probe', () => {
  const trial = { 'user-data-dir': driver['user-data-dir'], 'planaria-trial': 'trial' }
  expect(hidden({})).toBe(false)
  expect(hidden(trial)).toBe(false)
  expect(hidden({ ...trial, 'planaria-trial-startup': '' })).toBe(true)
  expect(hidden({ 'user-data-dir': trial['user-data-dir'], 'planaria-trial-startup': '' })).toBe(false)
})

it('requires an explicit UI driver, dedicated data folder and debugging port to run in the background', () => {
  expect(hidden(driver)).toBe(true)
  for (const key of Object.keys(driver)) expect(hidden(Object.fromEntries(Object.entries(driver).filter(([k]) => k !== key)))).toBe(false)
  expect(hidden({ ...driver, 'user-data-dir': resolve('personal') })).toBe(false)
  expect(hidden({ ...driver, 'user-data-dir': 'app-data' })).toBe(false)
})

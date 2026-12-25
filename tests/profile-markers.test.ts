import { expect, it } from 'vitest'
import { profileMarkers } from '../src/main/domain/profile-markers'

it('distinguishes profiles in registry order without sharing IDs, directories or email addresses', () => {
  const profiles = [
    { id: 'first', name: 'Paper Harbor', directory: 'chrome-a', email: 'writer@example.invalid' },
    { id: 'second', name: 'Paper Hills' },
    { id: 'third', name: '拾光' },
    { id: 'fourth', name: 'reader@example.invalid' }
  ]
  const result = profileMarkers(profiles, 'second')
  expect(result).toEqual([
    { slot: 0, label: 'Paper Harbor', initials: 'PH', current: false },
    { slot: 1, label: 'Paper Hills', initials: 'P2', current: true },
    { slot: 2, label: '拾光', initials: '拾', current: false },
    { slot: 3, label: '#4', initials: '4', current: false }
  ])
  expect(profileMarkers(profiles).some(row => row.current)).toBe(false)
  expect(profileMarkers(profiles.slice(0, 1))[0]).toEqual(result[0])
})

it('keeps the visible mark distinct for matching first letters and Unicode names', () => {
  const names = ['桔', '桔子', '桔灯', '🌿 Blue', '🌿 Brook', 'Fable', 'Fern', 'Fleet']
  const markers = profileMarkers(names.map((name, i) => ({ name, id: String(i) })), '4')
  expect(new Set(markers.map(row => row.initials)).size).toBe(names.length)
  expect(markers.filter(row => row.current).map(row => row.slot)).toEqual([4])
})

it('disambiguates repeated display names in tooltips even when emails are removed', () => {
  const profiles = ['Casey', 'Casey writer@example.invalid', 'casey'].map((name, i) => ({ id: String(i), name }))
  const markers = profileMarkers(profiles, '2')
  expect(markers.map(row => row.label)).toEqual(['Casey', 'Casey · 2', 'casey · 3'])
  expect(markers.map(row => row.initials)).toEqual(['C', 'C2', 'C3'])
  expect(markers.at(-1)?.current).toBe(true)
})

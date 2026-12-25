import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { openAccountPage } from '../src/main/browser/account-page'
import { accountSite, linkChromeFirst } from '../src/main/domain/account-browser'
import { providers } from '../src/main/domain/resources'
import type { SessionProfile } from '../src/main/domain/model'

const page = 'https://dash.cloudflare.com/oauth2/auth?state=example'
const profile = (directory?: string) => ({ id: 'one', name: 'Kite studio', directory }) as SessionProfile

describe('account pages', () => {
  it('uses the Chrome profile that is linked to the window', async () => {
    const linked = vi.fn(async () => {}), owner = profile('Profile 7')
    await openAccountPage(owner, page, linked)
    expect(linked).toHaveBeenCalledExactlyOnceWith(owner, page)
  })
  it('opens nothing and asks for a link when the window has no Chrome of its own', async () => {
    const linked = vi.fn(async () => {})
    await expect(openAccountPage(profile(), page, linked)).rejects.toThrow(linkChromeFirst)
    await expect(openAccountPage(undefined, page, linked)).rejects.toThrow(linkChromeFirst)
    expect(linked).not.toHaveBeenCalled()
  })
  it('reports a linked Chrome that cannot be opened', async () => {
    const linked = vi.fn(async () => { throw new Error('Chrome is not available') })
    await expect(openAccountPage(profile('Profile 7'), page, linked)).rejects.toThrow('Chrome is not available')
  })
  it('opens nothing but secure pages', async () => {
    const linked = vi.fn(async () => {})
    for (const url of ['http://dash.cloudflare.com/', 'file:///etc/hosts', 'javascript:alert(1)', 'nonsense'])
      await expect(openAccountPage(profile('Profile 7'), url, linked)).rejects.toThrow('secure')
    expect(linked).not.toHaveBeenCalled()
  })
  it('knows the pages that depend on who is signed in', () => {
    for (const { console } of Object.values(providers)) expect(accountSite(console), console).toBe('account')
    for (const url of ['https://accounts.google.com/signup', 'https://eu-west-1.console.aws.amazon.com/s3', 'https://vercel.com/new',
      'https://gitlab.com/projects/new', 'https://github.com/settings/tokens', 'https://play.google.com/console']) expect(accountSite(url), url).toBe('account')
    for (const url of ['https://github.com/example/paper-kite/actions/runs/1', 'https://vercel.com/docs']) expect(accountSite(url), url).toBe('shared')
    for (const url of ['https://paper-kite.pages.dev/', 'https://play.google.com/store/apps/details?id=example.kite', 'http://127.0.0.1:4567/',
      'https://dash.cloudflare.com.example.invalid/', 'http://dash.cloudflare.com/', 'nonsense']) expect(accountSite(url), url).toBeUndefined()
  })
  it('never hands a page to the system’s default browser', () => {
    // The acceptance window is a separate test program without a profile, so it has no Chrome to link.
    const source = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
      entry.isDirectory() ? source(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [])
    expect(source('src').filter(file => /\bopenExternal\(/.test(readFileSync(file, 'utf8'))).map(file => file.split(/[\\/]/).at(-1))).toEqual(['account-trial.ts'])
  })
})

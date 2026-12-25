import { describe, expect, it } from 'vitest'
import { googleOAuth, pageRules, type PagePurpose } from '../src/main/domain/embedded-page'
import { pages } from '../src/main/domain/infrastructure'

describe('in-window service pages', () => {
  it('permits only official registration URLs, respects host boundaries and keeps the origin free of URL parameters', () => {
    const page = pageRules(pages.githubNew, 'signup')
    expect(page.origin).toBe('https://github.com')
    expect(page.check('https://github.com/login/device')).toBeUndefined()
    expect(page.check('https://docs.github.com/en/')).toBeUndefined()
    for (const site of ['https://github.com.example.invalid/', 'https://github.com:81/', 'https://user:p@github.com/',
      'javascript:void(0)', 'http://github.com/', 'ftp://host.invalid/', 'https://127.0.0.1/', 'http://localhost:8123/'])
      expect(page.check(site), site).toBe('blocked')
    expect(page.check('https://static.example.invalid/image.png', false)).toBeUndefined()
    for (const site of ['https://192.168.1.1/', 'https://[::1]:8080/', 'http://localhost:8080/', 'file:///a'])
      expect(page.check(site, false)).toBe('blocked')
    expect(() => pageRules('https://github.com/signup?next=somewhere','signup')).toThrow()
  })
  it('keeps developer previews separate from login, signup and tool installation', () => {
    const site = 'http://127.0.0.1:3809/start'
    const preview = pageRules(site,'site')
    expect(preview.check('http://127.0.0.1:3809/app')).toBeUndefined()
    expect(preview.check('http://127.0.0.1:3808/app')).toBe('blocked')
    for (const purpose of ['login', 'signup', 'help'] as PagePurpose[]) expect(() => pageRules(site, purpose)).toThrow()
    expect(pageRules(pages.gcpTool,'help').check('https://dl.google.com/file')).toBeUndefined()
    expect(pageRules(pages.googleSignup,'signup').check('https://dl.google.com/file')).toBe('blocked')
  })
  it('disallows Google OAuth in top-level pages, URLs nested in an SSO redirect and subrequests', () => {
    const google = pageRules(pages.googleSignup, 'signup')
    expect(google.check('https://accounts.google.com/next')).toBeUndefined()
    const github = pageRules(pages.githubNew, 'signup')
    for (const site of ['https://accounts.google.com/o/oauth2/v2/auth?state=s', 'https://accounts.google.com/device',
      'https://accounts.google.cn/any?client_id=sample','https://accounts.google.com./%6f/oauth2/auth',
      'https://accounts.google.com/ServiceLogin?continue=https%253A%252F%252Faccounts.google.com%252Fo%252Foauth2%252Fauth',
      'https://accounts.google.com/SignIn?redirect_uri=https%3A%2F%2Fexample.invalid']) {
      expect(googleOAuth(new URL(site)), site).toBe(true)
      expect(() => pageRules(site, 'site')).toThrow()
      expect(google.check(site), site).toBe('google')
      expect(github.check(site, false)).toBe('google')
    }
  })
  it('limits the native callback to the supplied origin, port, path and state, only for the main sign-in page', () => {
    const callback = 'http://localhost:8931/oauth/callback'
    const url = 'https://dash.cloudflare.com/oauth2/auth?state=opaque&redirect_uri=' + encodeURIComponent(callback)
    const page = pageRules(url, 'login')
    const ok = callback + '?code=fictional&state=opaque'
    expect(page.origin).toBe('https://dash.cloudflare.com')
    expect(page.check(ok)).toBeUndefined()
    expect(page.check(ok, false)).toBe('blocked')
    for (const bad of [callback, ok.replace('opaque','other'), ok.replace('8931','8932'), ok.replace('callback','other'),
      ok.replace('localhost','127.0.0.1'), ok.replace('localhost','localhost.example.invalid')]) expect(page.check(bad)).toBe('blocked')
    expect(pageRules(url, 'site').check(ok)).toBe('blocked')
  })
})

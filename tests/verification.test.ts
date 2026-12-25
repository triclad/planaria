import { describe, expect, it } from 'vitest'
import { githubDevicePage, verificationPage } from '../src/main/domain/verification'

const google = 'https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=fixture&state=test&redirect_uri='
describe('provider verification browser', () => {
  it('accepts only the selected service and its exact device endpoint', () => {
    expect(verificationPage('github',githubDevicePage)).toBe(true)
    expect(verificationPage('cloudflare','https://dash.cloudflare.com/device')).toBe(true)
    for (const site of [githubDevicePage + '?user_code=TEST',githubDevicePage + '#link',
      'https://github.com@other.invalid/login/device','http://github.com/login/device',
      'https://github.com/login','https://github.com:444/login/device','https://github.com.invalid/login/device'])
      expect(verificationPage('github',site)).toBe(false)
    for (const id of ['firebase','cloudflare','ga4','gcp'] as const) expect(verificationPage(id,githubDevicePage)).toBe(false)
  })
  it('keeps Google callback authorization distinct from manual code entry', () => {
    const callback = 'http://localhost:8844/'
    for (const id of ['gcp','ga4'] as const) {
      const site = google + encodeURIComponent(callback)
      expect(verificationPage(id,site)).toBe(true)
      expect(verificationPage(id,site.replace('v2/',''))).toBe(true)
      for (const target of ['http://localhost:88/','http://localhost:99999/', 'https://other.invalid/', callback + 'jump',
        'http://localhost.invalid:9000/', 'http://user@127.0.0.1:8844/','urn:ietf:wg:oauth:2.0:oob'])
        expect(verificationPage(id,google + encodeURIComponent(target))).toBe(false)
      for (const other of [site + '&redirect_uri=' + callback, site + '&state=more',site + '#fragment',site + '\n',
        site.replace('accounts.google.com','accounts.google.com@other.invalid'),site.replace('state=', 'missing=')])
        expect(verificationPage(id,other)).toBe(false)
    }
  })
})

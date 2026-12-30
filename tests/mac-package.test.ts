import { readFileSync } from 'node:fs'
import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { SECRETS, builderArgs, builderEnv, gatekeeperAccepts, signingPlan, type SecretName } from '../scripts/mac-signing.mjs'

const all: Record<SecretName, string> = {
  MAC_CERTIFICATE_P12: Buffer.from([0x30, 0x82, 1, 2, 3]).toString('base64'),
  MAC_CERTIFICATE_PASSWORD: 'fictional password ',
  APPLE_API_KEY_P8: '-----BEGIN PRIVATE KEY-----\nZmljdGlvbmFs\n-----END PRIVATE KEY-----',
  APPLE_API_KEY_ID: 'ABCDE12345',
  APPLE_API_ISSUER: '00000000-0000-4000-8000-000000000000'
}

describe('Mac package signing', () => {
  it('builds an ad-hoc package when no secret is set, also when GitHub passes them as empty text', () => {
    const empty = Object.fromEntries(Object.keys(SECRETS).map(name => [name, '']))
    for (const env of [{}, empty]) expect(signingPlan(env)).toEqual({ notarized: false })
    expect(builderArgs({ notarized: false })).toContain('--config.mac.identity=-')
  })

  it('signs and notarizes with all five, and forgives spaces around pasted values except the password', () => {
    const plan = signingPlan({ ...all, APPLE_API_KEY_ID: ' ABCDE12345\n', MAC_CERTIFICATE_P12: all.MAC_CERTIFICATE_P12 + '\n' })
    expect(plan).toEqual({ notarized: true, ...all })
    expect(builderArgs(plan)).toContain('--config.forceCodeSigning=true')
    expect(builderArgs(plan).join(' ')).not.toContain('identity')
  })

  it('stops on a half-finished setup and names what is missing without showing a value', () => {
    const { APPLE_API_ISSUER: _, ...rest } = all
    expect(() => signingPlan(rest)).toThrow(/missing:\n- APPLE_API_ISSUER/)
    for (const [name, value] of [['MAC_CERTIFICATE_P12', 'not a file!'], ['APPLE_API_KEY_P8', 'AuthKey_X.p8'], ['APPLE_API_KEY_ID', 'short'], ['APPLE_API_ISSUER', 'wrong-one']]) {
      let message = ''
      try { signingPlan({ ...all, [name]: value }) } catch (error) { message = String(error) }
      expect(message).toContain(`- ${name}: should be`)
      expect(message).not.toContain(value)
    }
  })

  it('hands electron-builder only what it reads, and nothing at all for an ad-hoc package', () => {
    const outside = { PATH: '/bin', CSC_LINK: 'stray', APPLE_ID: 'stray', ...all }
    expect(builderEnv({ notarized: false }, outside)).toEqual({ PATH: '/bin', CSC_FOR_PULL_REQUEST: 'true', CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
    const env = builderEnv(signingPlan(all), outside, '/tmp/key.p8')
    expect(env).toEqual({ PATH: '/bin', CSC_FOR_PULL_REQUEST: 'true', CSC_LINK: all.MAC_CERTIFICATE_P12, CSC_KEY_PASSWORD: all.MAC_CERTIFICATE_PASSWORD,
      APPLE_API_KEY: '/tmp/key.p8', APPLE_API_KEY_ID: all.APPLE_API_KEY_ID, APPLE_API_ISSUER: all.APPLE_API_ISSUER })
  })

  it('believes Gatekeeper only when it is on and names Apple’s notarization', () => {
    expect(gatekeeperAccepts(0, 'Planaria.app: accepted\nsource=Notarized Developer ID\norigin=Developer ID Application: Example')).toBe(true)
    expect(gatekeeperAccepts(0, 'Planaria.app: accepted\nsource=Notarized Developer ID\noverride=security disabled')).toBe(false)
    expect(gatekeeperAccepts(3, 'Planaria.app: rejected\nsource=Unnotarized Developer ID')).toBe(false)
  })

  it('keeps the hardened runtime on, with one entitlements file for the app and its helpers', () => {
    const { mac } = load(readFileSync('electron-builder.yml', 'utf8')) as { mac: Record<string, unknown> }
    expect(mac).toMatchObject({ hardenedRuntime: true, entitlements: 'resources/entitlements.mac.plist', entitlementsInherit: 'resources/entitlements.mac.plist' })
    expect(mac).not.toHaveProperty('identity')
    expect(mac.extendInfo).toMatchObject({ NSMicrophoneUsageDescription: expect.stringContaining('voice input') })
    const entitlements = readFileSync('resources/entitlements.mac.plist', 'utf8')
    expect(entitlements).toContain('com.apple.security.device.audio-input')
    expect(entitlements).not.toContain('com.apple.security.device.camera')
  })

  it('passes the five secrets to the packing step of both Mac workflows and to no other step', () => {
    type Step = { id?: string; env?: Record<string, string> }
    for (const [file, job] of [['build-mac', 'dmg'], ['walkthrough', 'mac']]) {
      const { jobs } = load(readFileSync(`.github/workflows/${file}.yml`, 'utf8')) as { jobs: Record<string, { steps: Step[] }> }
      const steps = Object.values(jobs).flatMap(each => each.steps).filter(step => JSON.stringify(step).includes('secrets.'))
      expect(steps).toEqual([jobs[job].steps.find(step => step.id === 'pack')])
      expect(steps[0].env).toEqual(Object.fromEntries(Object.keys(SECRETS).map(name => [name, `\${{ secrets.${name} }}`])))
    }
  })
})

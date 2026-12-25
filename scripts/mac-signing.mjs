// Which Mac package can be built with the secrets at hand. No commands run here, so any system can test it.

/** The repository secrets, and what each one is. The names are the ones in docs/mac-package.md. */
export const SECRETS = {
  MAC_CERTIFICATE_P12: 'the Developer ID Application certificate (.p12) as base64 text',
  MAC_CERTIFICATE_PASSWORD: 'the password chosen when that .p12 was exported',
  APPLE_API_KEY_P8: 'the whole text of the AuthKey_….p8 file from App Store Connect',
  APPLE_API_KEY_ID: 'the 10-character Key ID shown beside that key',
  APPLE_API_ISSUER: 'the Issuer ID shown above the list of team keys'
}

const problems = {
  MAC_CERTIFICATE_P12: value => /^[A-Za-z0-9+/=\s]+$/.test(value) && Buffer.from(value, 'base64')[0] === 0x30,
  APPLE_API_KEY_P8: value => /-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(value),
  APPLE_API_KEY_ID: value => /^[A-Z0-9]{10}$/.test(value),
  APPLE_API_ISSUER: value => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
}

/**
 * None of the secrets: an ad-hoc package for testing. All five: signed and notarized. Anything in between is a
 * mistake in the setup, so it stops with the names (never the values) instead of quietly shipping the lesser package.
 */
export function signingPlan(env) {
  const names = Object.keys(SECRETS)
  // A password may start or end with a space on purpose; the others only get one by accident while pasting.
  const values = Object.fromEntries(names.map(name => [name, name === 'MAC_CERTIFICATE_PASSWORD' ? env[name] ?? '' : (env[name] ?? '').trim()]))
  const missing = names.filter(name => !values[name])
  if (missing.length === names.length) return { notarized: false }
  if (missing.length) throw new Error('These signing secrets are missing:\n' + missing.map(name => `- ${name}: ${SECRETS[name]}`).join('\n'))
  const wrong = names.filter(name => problems[name] && !problems[name](values[name]))
  if (wrong.length) throw new Error('These signing secrets do not look right:\n' + wrong.map(name => `- ${name}: should be ${SECRETS[name]}`).join('\n'))
  return { notarized: true, ...values }
}

export function builderArgs(plan) {
  return ['--mac', 'dmg', '--arm64', '--config.dmg.writeUpdateInfo=false', ...(plan.notarized
    ? ['--config.forceCodeSigning=true', '--config.dmg.sign=true']
    : ['--config.mac.identity=-'])]
}

/** electron-builder's environment: the signing values under the names it reads, or none of them. */
export function builderEnv(plan, env, keyFile) {
  const rest = Object.fromEntries(Object.entries(env).filter(([name]) => !(name in SECRETS) && !/^(CSC_|APPLE_)/.test(name)))
  // electron-builder skips signing on pull requests by default. Forks never receive the secrets.
  const shared = { ...rest, CSC_FOR_PULL_REQUEST: 'true' }
  if (!plan.notarized) return { ...shared, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }
  return {
    ...shared,
    CSC_LINK: plan.MAC_CERTIFICATE_P12.replace(/\s/g, ''),
    CSC_KEY_PASSWORD: plan.MAC_CERTIFICATE_PASSWORD,
    APPLE_API_KEY: keyFile,
    APPLE_API_KEY_ID: plan.APPLE_API_KEY_ID,
    APPLE_API_ISSUER: plan.APPLE_API_ISSUER
  }
}

/** Gatekeeper's answer (`spctl -a -vv`) for a package Apple notarized, on a Mac where Gatekeeper is really on. */
export function gatekeeperAccepts(code, output) {
  return code === 0 && /^source=Notarized Developer ID$/m.test(output) && !/override=/.test(output)
}

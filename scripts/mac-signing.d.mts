export type SecretName = 'MAC_CERTIFICATE_P12' | 'MAC_CERTIFICATE_PASSWORD' | 'APPLE_API_KEY_P8' | 'APPLE_API_KEY_ID' | 'APPLE_API_ISSUER'
export type SigningPlan = { notarized: false } | ({ notarized: true } & Record<SecretName, string>)
export const SECRETS: Record<SecretName, string>
export function signingPlan(env: Record<string, string | undefined>): SigningPlan
export function builderArgs(plan: SigningPlan): string[]
export function builderEnv(plan: SigningPlan, env: Record<string, string | undefined>, keyFile?: string): Record<string, string | undefined>
export function gatekeeperAccepts(code: number, output: string): boolean

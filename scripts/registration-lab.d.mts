type Provider = 'github' | 'gcp' | 'cloudflare'
export function registrationLab(): Promise<{
  accounts: Record<Provider, string>
  register(id: Provider): Promise<void>
  signIn(id: Provider): Promise<string>
  close(): Promise<void>
}>

export class FakePlay {
  constructor(appId: string)
  app?: string
  appId: string
  invited: boolean
  apiEnabled: boolean
  setUp: boolean
  inReview: boolean
  withdrawn?: boolean
  track: string
  bundles: { versionCode: number; sha256: string }[]
  releases: { name: string; versionCodes: string[]; status: string }[]
  calls: string[]
  refuse: string
  email: string
  keyFile: string
  uploadByHand(file: Buffer, version: number, status?: string): void
  startDraft(): void
  answer(method: string, address: string, headers: Record<string, string>, body: Buffer): { status: number; body: unknown }
  versionOf(body: Buffer): number
  serve(): Promise<string>
  fetch: typeof fetch
}

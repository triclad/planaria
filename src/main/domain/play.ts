// What Planaria knows about Google Play, as plain facts and rules. Reading the file and talking to Google live in
// publish/aab.ts and publish/play.ts. Rules checked against Google's own pages on 2026-12-22; docs/android.md names them.
import type { StopCode } from './publish'

/** New apps and updates must target this Android API level (since 31 August 2026). Google raises it every year. */
export const playTargetApi = 36
/** Native code has to load on phones with 16 KB memory pages. */
export const pageSize = 16_384
/** Google's pages call the internal test track `qa`; its API has long answered to `internal` as well. */
export const internalTracks = ['internal', 'qa']

/** What the finished file says about itself, read from the file and not from the project. */
export interface BundleFacts {
  appId: string
  version: number
  targetApi: number
  debuggable: boolean
  permissions: string[]
  /** 64-bit native libraries that are not built for 16 KB pages. */
  smallPages: string[]
}
type Problem = { code: StopCode; params?: Record<string, string | number> }

/** The first reason Google Play would refuse the file, or refuse it as an update of this app. */
export function bundleProblem(facts: BundleFacts, expected: { appId: string; version: number }): Problem | undefined {
  if (facts.appId !== expected.appId) return { code: 'aab-id', params: { found: facts.appId, id: expected.appId } }
  if (facts.version !== expected.version) return { code: 'bundle' }
  if (facts.debuggable) return { code: 'aab-debug' }
  if (facts.targetApi < playTargetApi) return { code: 'aab-target', params: { found: facts.targetApi, needed: playTargetApi } }
  if (facts.smallPages.length) return { code: 'aab-pages', params: { file: facts.smallPages[0] } }
}

export type ReleaseStatus = 'draft' | 'inProgress' | 'halted' | 'completed'
export interface PlayState {
  /** Every file Google holds for this app, whatever track it is on. */
  bundles: { version: number; sha256: string }[]
  track: string
  releases: { status: ReleaseStatus; versions: number[] }[]
}
/**
 * serving: internal testers get exactly this file. draft: it waits in Play Console for the owner. unreleased: Google
 * has the file, but no release uses it. different: this number belongs to another file. absent: Google has no such version.
 */
export type Standing = 'serving' | 'draft' | 'unreleased' | 'different' | 'absent'
export function standing(state: PlayState, version: number, sha256: string): Standing {
  const file = state.bundles.find(b => b.version === version)
  if (!file) return 'absent'
  if (file.sha256.toLowerCase() !== sha256.toLowerCase()) return 'different'
  const on = state.releases.filter(r => r.versions.includes(version)).map(r => r.status)
  return on.includes('completed') ? 'serving' : on.includes('draft') ? 'draft' : 'unreleased'
}
export const highestVersion = (state: PlayState) => Math.max(0, ...state.bundles.map(b => b.version), ...state.releases.flatMap(r => r.versions))

/** Google explains refusals in English sentences. Only the ones an owner can act on get a stop of their own. */
export function playProblem(status: number, message: string): StopCode {
  if (/has not been used in project|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(message)) return 'play-api'
  if (/package not found/i.test(message) || status === 404) return 'play-missing'
  if (/version code .*(?:already|has been) (?:been )?used|cannot update a published|does not allow any existing users to upgrade/i.test(message)) return 'play-version'
  if (/signed with the (?:wrong|upload)|wrong key|not been signed/i.test(message)) return 'play-signature'
  if (/(?:changes|review).*in review|in review/i.test(message)) return 'play-review'
  if (status === 401 || status === 403 || /invalid_grant|does not have permission|insufficient permission/i.test(message)) return 'play-denied'
  return 'play-refused'
}
/** An app that has never been set up in full only takes draft releases from the API. */
export const draftOnly = (message: string) => /only releases with status draft/i.test(message)

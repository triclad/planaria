import type { TrialRequest, TrialReceipt } from '../src/main/domain/account-trial'
export type Candidate = {
  version: string
  sourceSha256: string
  packageSha256: string
  appSha256: string
  notarized: boolean
  update?: { sha512: string; size: number }
}
export type Report = {
  schema: 1
  runId: string
  startedAt: number
  completedAt?: number
  candidate: Candidate
  suiteSha256: string
  steps: { id: string; ok: boolean; cases: number; skipped?: number }[]
  assisted?: { request: TrialRequest; receipt: TrialReceipt }
}
export const releaseSteps: string[]
export const languages: string[]
export function packageFolder(path: string): string
export function buildInputs(root?: string): string
export function testInputs(root?: string): string
export function hashFile(file: string): string
export function requiredCases(step: string): number
export function checkWalk(step: string, output: string): void
export function checkCandidate(meta: unknown, version: string, source: string, dmg: string, app: string): Candidate
export function automaticPassed(report: unknown, candidate: Candidate, now?: number): boolean
export function releaseBlockers(report: unknown, candidate: Candidate, now?: number): string[]
export function summary(report: Report, candidate: Candidate): string

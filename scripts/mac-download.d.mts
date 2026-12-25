import type { Report } from './release-policy.mjs'
export function validateDownload(release: unknown, proof?: unknown): void
export function downloadAddress(url: string): string
export function verifyDownload(url: string, bytes: number, sha256: string, get?: typeof fetch): Promise<void>
export function stagedDownload(current: Record<string, unknown>, url: string, bytes: number, report: Report, updateUrl?: string): {
  release: { url: string; version: string; updating: boolean; sha256: string; size: string; [key: string]: unknown }
  proof: { url: string; bytes: number; report: Report; updateUrl?: string }
}

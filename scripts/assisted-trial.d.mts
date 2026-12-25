import type { ServiceId } from '../src/main/domain/infrastructure'
export function trialOptions(profile?: string, services?: string): { profile: string; services: ServiceId[] }
export function trialEnvironment(base: string, env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv
export function withLock<T>(root: string, work: () => T): T
export function readJson(path: string, limit?: number): unknown
export function saveFile(path: string, body: string): void

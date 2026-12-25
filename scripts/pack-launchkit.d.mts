type Probe = (file: string, args: string[]) => { code: number; output: string }
export function findPython(probe?: Probe, env?: Record<string, string | undefined>): { file: string; args: string[]; version: string }
export function tryPacked(folder: string): void
export function tooNewForMacs(target: string): boolean

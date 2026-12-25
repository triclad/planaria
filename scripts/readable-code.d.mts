export interface Traces { names: Set<string>; comments: Set<string> }
export function sourceTraces(folder: string): Traces
export function readable(traces: Traces, files: [string, string][]): string[]

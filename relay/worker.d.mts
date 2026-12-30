export type RelayEnv = Record<string, string | undefined>
export function handle(request: Request, env: RelayEnv, web?: typeof fetch): Promise<Response>
declare const worker: { fetch(request: Request, env: RelayEnv): Promise<Response> }
export default worker

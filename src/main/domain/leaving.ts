// What would be cut off if Planaria ended now. An idle terminal is not work; an agent, a test run or a launch is.
import type { SessionInfo } from './model'

export interface Busy { panelCommands?: number; launching?: boolean; settingUp?: boolean; signingIn?: boolean }
export type Unfinished = { text: string; params?: { count: number } }

export function unfinished(windows: { sessions: SessionInfo[]; busy: Busy }[]): Unfinished[] {
  const open = windows.flatMap(row => row.sessions).filter(s => !s.endedAt)
  const agents = open.filter(s => s.agent !== 'shell' && !s.program).length
  const programs = open.filter(s => s.program).length
  const commands = windows.reduce((sum, row) => sum + (row.busy.panelCommands ?? 0), 0)
  const any = (key: keyof Busy) => windows.some(row => row.busy[key])
  return [
    ...(agents ? [{ text: 'AI sessions still open: {count}. You can continue a conversation later.', params: { count: agents } }] : []),
    ...(programs ? [{ text: 'Previews, tests or tools still running: {count}.', params: { count: programs } }] : []),
    ...(commands ? [{ text: 'Closing will interrupt {count} terminal command(s).', params: { count: commands } }] : []),
    ...(any('launching') ? [{ text: 'A launch is under way. It goes on from the same step next time.' }] : []),
    ...(any('settingUp') ? [{ text: 'A service setup step is under way.' }] : []),
    ...(any('signingIn') ? [{ text: 'A sign-in is waiting for you in the browser.' }] : [])
  ]
}

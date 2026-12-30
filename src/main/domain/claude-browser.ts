import type { SessionInfo } from './model'

/** Only non-secret display fields cross the renderer boundary. The comparison
 * value and the browser challenge stay in the main process. */
export type ClaudeAuthState = 'missing' | 'signed-out' | 'unsupported' | 'wrong-directory' | 'unknown' | 'ready'
export interface ClaudeStatus {
  state: ClaudeAuthState
  email?: string
  organization?: string
}
export type ClaudeExtension =
  | { state: 'missing' | 'disabled' | 'unknown' }
  | { state: 'outdated' | 'installed'; version: string }

export interface BrowserIdentity {
  chrome: 'unlinked' | 'unavailable' | 'linked'
  extension: ClaudeExtension
  paired: boolean
  claude: ClaudeStatus
  binding: 'none' | 'matched' | 'different' | 'unconfirmed'
  /** Identifies the exact status the owner reviewed, valid in this desktop only. */
  review?: string
}

/** Only a plain Claude Code session of the owner can go on with Chrome. Tasks that Planaria controls keep their own limits. */
export function canUseChrome(s: SessionInfo): boolean {
  return s.agent === 'claude' && (!s.program || !!s.chromeCheck) && (!s.chromeCheck || !!s.endedAt) && !s.panel && !s.connectionTask &&
    !s.ideaResearch && !s.resourceReview && !s.marketResearch && !s.lane && !s.sharedOrigin
}

export type ChromeCheck = 'waiting' | 'matched' | 'different' | 'changed' | 'expired' | 'interrupted'

export const chromeChecks: Record<ChromeCheck, string> = {
  waiting: 'Checking the Chrome window. If Claude Code asks something below, answer it to continue.',
  matched: 'Chrome window matched at startup',
  different: 'Wrong Chrome window. Check /chrome and try again.',
  changed: 'Could not confirm the account, organization or extension during startup. Check again.',
  expired: 'Window check expired. Check the extension and try again.',
  interrupted: 'Window check did not finish.'
}

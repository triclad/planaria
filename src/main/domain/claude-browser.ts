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

export type ChromeCheck = 'waiting' | 'matched' | 'different' | 'changed' | 'expired' | 'interrupted'

export const chromeChecks: Record<ChromeCheck, string> = {
  waiting: 'Checking the Chrome window. If Claude Code asks something below, answer it to continue.',
  matched: 'Chrome window matched at startup',
  different: 'Wrong Chrome window. Check /chrome and try again.',
  changed: 'Could not confirm the account, organization or extension during startup. Check again.',
  expired: 'Window check expired. Check the extension and try again.',
  interrupted: 'Window check did not finish.'
}

import { basename, isAbsolute } from 'node:path'

/** Only an isolated UI driver or the empty startup probe can request a hidden
 * window. A regular launch and an owner's assisted sign-in always stay visible. */
export function backgroundCheck(args: { hasSwitch(name: string): boolean; getSwitchValue(name: string): string }) {
  const data = args.getSwitchValue('user-data-dir')
  if (!isAbsolute(data) || basename(data) !== 'app-data') return false
  if (args.hasSwitch('planaria-trial') && args.hasSwitch('planaria-trial-startup')) return true
  return args.hasSwitch('planaria-background-qa') && /^[1-9]\d{0,4}$/.test(args.getSwitchValue('remote-debugging-port'))
}

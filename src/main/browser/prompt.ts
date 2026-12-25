// The prompt that starts a browser task. The account check comes first: it is what keeps a session's actions
// on the account its lane is bound to.
import { BROWSER_SERVER, FILES_SERVER } from './agent-wiring'
import type { LaneConfig } from './lanes'

export const ACCOUNT_LINE = 'PLANARIA_ACCOUNT:'

export function browserTaskPrompt(lane: LaneConfig, url: string, task: string): string {
  const expected = lane.expectedAccount?.trim()
  return [
    `You are working in the Planaria browser lane for product "${lane.productId}".`,
    `Use only the "${BROWSER_SERVER}" MCP tools for the browser. Do not start, attach to or ask for any other browser or profile.`,
    '',
    `Step 1. Open ${url} in a new page of that browser.`,
    'Step 2. Find which account is signed in on that page (the email shown in the account menu, header or profile page).',
    // The marker is spelled out in words so the echoed prompt itself never looks like a report.
    '        Print exactly one line made of the word PLANARIA_ACCOUNT, a colon, a space and the email',
    '        (or the word none if nobody is signed in).',
    expected
      ? `Step 3. The expected account is ${expected}. If the signed-in account is different or none, print "PLANARIA_STOP: account mismatch" and stop. Do nothing else on the site.`
      : 'Step 3. No expected account is set for this lane. Report the account and stop; do not act on the site.',
    '',
    'Only if the account matches, do the task below. Do not sign in, sign up, submit, pay, publish or accept terms; stop before any of those and say what is ready.',
    `Files: to upload, click the site's upload button, then call ${FILES_SERVER}.attach_file with a kind (see ${FILES_SERVER}.list_files) or paths inside the product folder; never type or pick a path anywhere else.`,
    `Downloads are saved and filed in the product folder automatically; ${FILES_SERVER}.downloads says where. If a site opens a "Save as" dialog or asks to drag a file in, stop and say which file and folder you need.`,
    '',
    `Task: ${task.trim() || '(none: only report the account)'}`
  ].join('\n')
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g

/** What the agent reported, read from its output (terminal escape codes removed). */
export function parseAccountLine(output: string): string | null {
  const line = output.replace(ANSI, '').split(/\r?\n/).reverse().find((l) => l.includes(ACCOUNT_LINE))
  if (!line) return null
  const value = line.slice(line.indexOf(ACCOUNT_LINE) + ACCOUNT_LINE.length).trim().replace(/[`*]/g, '')
  return value.split(/\s+/)[0] || null
}

export function accountMatches(lane: LaneConfig, reported: string | null): boolean {
  const expected = lane.expectedAccount?.trim().toLowerCase()
  return !!expected && !!reported && reported.toLowerCase() === expected
}

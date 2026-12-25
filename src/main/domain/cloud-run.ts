import type { CloudChoices, CloudStep } from './cloud'
import type { BrowserAgent } from './model'
import type { ReleaseScope } from './release'
import type { TabRequest } from '../browser/tab-share'

export interface CloudView {
  choices: CloudChoices
  steps: CloudStep[]
  cursor: number
  phase: 'draft' | 'running' | 'pairing' | 'terminal' | 'review' | 'paused' | 'complete'
  message: string
  session?: string
  pairing?: TabRequest
  ready?: boolean
  authorized?: boolean
  preparing?: boolean
  agent?: BrowserAgent
}
export type CloudRequest = ReleaseScope & {
  op: 'plan' | 'prepare' | 'start' | 'continue' | 'confirm' | 'stop'
  choices?: CloudChoices
  agent?: BrowserAgent
  login?: string
  account?: string
}

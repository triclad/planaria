import type { GrowthStatus } from './growth'
import type { Product } from './model'

/** How a product looks in the list. Only Planaria shows it: folder, address and repository keep their names. */
export const productIcons = ['folder', 'globe', 'layers', 'bulb', 'chart', 'chat', 'cloud', 'compass', 'code', 'agent', 'board', 'android', 'apple', 'palette', 'user', 'resources'] as const
export type ProductIcon = typeof productIcons[number]
export const productColors = ['gray', 'violet', 'blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink'] as const
export type ProductColor = typeof productColors[number]
export interface ProductLook { name: string; icon: ProductIcon; color: ProductColor }

export function parseLook(input: unknown): ProductLook {
  const { name, icon, color } = (input && typeof input === 'object' ? input : {}) as Partial<ProductLook>
  const text = typeof name === 'string' ? name.trim() : ''
  if (!text || text.length > 60 || /[\x00-\x1f\x7f-\x9f]|\p{Bidi_Control}/u.test(text)) throw new Error('Enter a name of up to 60 characters on one line.')
  if (!productIcons.includes(icon!) || !productColors.includes(color!)) throw new Error('Choose an icon and a color from the list.')
  return { name: text, icon: icon!, color: color! }
}
export const lookOf = (product: Product): ProductLook => ({ name: product.name,
  icon: productIcons.find(id => id === product.icon) ?? 'folder', color: productColors.find(id => id === product.color) ?? 'gray' })

/** What the list says next to each part of a product. A part that could not be read is left out and shown as unknown. */
export interface ProductStatus {
  product: string
  /** Steps of choosing a direction and its data report; optional ones do not count. Zero of zero for a product that was added. */
  direction?: { done: number; total: number }
  tasks?: { open: number; waiting: number }
  work?: { copies: number; running: number }
  version?: { live: boolean; ahead?: number }
  resources?: { bound: number; stale: number }
  /** 'counting': visits arrive, but Planaria has nothing to read them from yet. 'ready': it has, and nobody opened it yet. */
  numbers?: 'on' | 'ready' | 'counting' | 'waiting' | 'off'
  growth?: GrowthStatus
}
export const productParts = ['analysis', 'tasks', 'work', 'version', 'resources', 'creatives', 'social', 'ads', 'numbers'] as const
export type ProductPart = typeof productParts[number]
export type Tone = 'good' | 'act' | 'quiet'
export interface Note { text: string; params?: Record<string, number>; tone: Tone }

export function partNote(part: ProductPart, s: ProductStatus | undefined): Note {
  const note = (text: string, tone: Tone = 'quiet', params?: Record<string, number>): Note => ({ text, tone, ...(params ? { params } : {}) })
  const unknown = note(s ? 'Unknown' : '…')
  if (!s) return unknown
  if (part === 'analysis') return !s.direction ? unknown : !s.direction.total ? note('Added product') : s.direction.done === s.direction.total ? note('Direction chosen', 'good') : note('{done} of {total} steps', 'quiet', { ...s.direction })
  if (part === 'tasks') return !s.tasks ? unknown : s.tasks.waiting ? note('{count} waiting for you', 'act', { count: s.tasks.waiting }) : s.tasks.open ? note('{count} open', 'quiet', { count: s.tasks.open }) : note('No open tasks')
  if (part === 'work') return !s.work ? unknown : s.work.running ? note('{count} running', 'good', { count: s.work.running }) : s.work.copies ? note('{count} copies', 'quiet', { count: s.work.copies }) : note('Not started')
  if (part === 'version') return !s.version ? unknown : !s.version.live ? note('Not online') : s.version.ahead === undefined ? unknown : s.version.ahead ? note('{count} changes to publish', 'act', { count: s.version.ahead }) : note('Up to date', 'good')
  if (part === 'resources') return !s.resources ? unknown : s.resources.stale ? note('{count} to reconnect', 'act', { count: s.resources.stale }) : s.resources.bound ? note('{count} linked', 'good', { count: s.resources.bound }) : note('None linked')
  if (part === 'creatives') return !s.growth ? unknown : s.growth.social.failed ? note('{count} posts failed', 'act', { count: s.growth.social.failed }) : s.growth.social.scheduled ? note('{count} scheduled', 'good', { count: s.growth.social.scheduled }) : s.growth.creatives ? note('{count} files', 'quiet', { count: s.growth.creatives }) : note('None yet')
  if (part === 'social') {
    if (!s.growth) return unknown
    const { linked, signedIn } = s.growth.social
    return !linked ? note('Not connected') : signedIn ? note('Connected', 'good') : note('Sign in again', 'act')
  }
  if (part === 'ads') {
    if (!s.growth) return unknown
    const { linked, signedIn, running, paused } = s.growth.ads
    // Money that is being spent comes first, also when the sign-in has run out.
    return running ? note('{count} spending', 'act', { count: running }) : !linked ? note('Not connected') : !signedIn ? note('Sign in again', 'act') : paused ? note('{count} paused', 'quiet', { count: paused }) : note('Connected', 'good')
  }
  return s.numbers ? s.numbers === 'on' ? note('Counting', 'good') : s.numbers === 'ready' ? note('Ready to read', 'good') : s.numbers === 'counting' ? note('Counting, reading not set up', 'act') : s.numbers === 'waiting' ? note('Check the test visit', 'act') : note('Not set up') : unknown
}

import type { SessionProfile } from '../domain/model'
import { linkChromeFirst } from '../domain/account-browser'

/**
 * Pages where the owner signs up, signs in or pays open only in the Chrome that is linked to this window's profile, so
 * one profile keeps one set of sign-ins. Without a link the page does not open: the system's default browser and an
 * embedded page could both be signed in as somebody else.
 */
export async function openAccountPage(profile: SessionProfile | undefined, url: string,
  linked: (profile: SessionProfile, url: string) => Promise<unknown>): Promise<void> {
  if (URL.parse(url)?.protocol !== 'https:') throw new Error('Choose a secure provider URL.')
  if (!profile?.directory) throw new Error(linkChromeFirst)
  await linked(profile, url)
}

// Adds the consent-first counting loader to a finished build. The product's own pages are read once: a tag that is
// already there is kept and not added twice, and a tag that would count the same visit twice stops the launch.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTags, loaderPath, loaderScript, planTag, withLoader, type AnalyticsChoice, type FoundTags } from '../domain/analytics'
import { StepStop } from '../domain/publish'
import { hash, type SiteBuild } from './site-build'

const text = /\.(?:html?|js|mjs)$/i
const page = /\.html?$/i

export function tagSite(out: string, site: SiteBuild, choice: AnalyticsChoice | undefined): { site: SiteBuild; pages: number; already: boolean } {
  if (!choice || choice.provider === 'none') return { site, pages: 0, already: false }
  const read = (path: string) => readFileSync(join(out, path.slice(1)), 'utf8')
  const found: FoundTags = { ga4: [], gtm: [], posthog: false }
  for (const file of site.files) {
    if (!text.test(file.path) || file.path === loaderPath || file.bytes > 2 ** 21) continue
    const tags = findTags(read(file.path))
    found.ga4.push(...tags.ga4.filter(id => !found.ga4.includes(id)))
    found.gtm.push(...tags.gtm.filter(id => !found.gtm.includes(id)))
    found.posthog ||= tags.posthog
  }
  const plan = planTag(choice, found)
  if ('double' in plan) throw new StepStop('double-tag', { id: plan.double })
  if (!plan.add) return { site, pages: 0, already: true }
  const files = site.files.filter(f => f.path !== loaderPath).map(file => {
    if (!page.test(file.path)) return file
    const body = withLoader(read(file.path))
    writeFileSync(join(out, file.path.slice(1)), body)
    return { ...file, hash: hash(body), bytes: Buffer.byteLength(body) }
  })
  const loader = loaderScript(choice)
  writeFileSync(join(out, loaderPath.slice(1)), loader)
  files.push({ path: loaderPath, hash: hash(loader), bytes: Buffer.byteLength(loader) })
  return { site: { ...site, files }, pages: files.filter(f => page.test(f.path)).length, already: false }
}

// Launchkit comes with Planaria, packed with its own Python (vendor/launchkit), so nobody has to find or install it.
// Its Google plan also needs Terraform. HashiCorp publishes that as one program per system, about 30 MB; it is fetched
// once, when an owner first asks for a plan, and only if it is exactly the file whose checksum stands here.
import { createHash, randomUUID } from 'node:crypto'
import { accessSync, constants, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zipEntries } from '../publish/aab'
import { ReleaseError } from './manifest'

const program = (name: string, platform: NodeJS.Platform) => platform === 'win32' ? name + '.exe' : name
const runs = (file: string) => {
  try { accessSync(file, constants.X_OK); return statSync(file).isFile() } catch { return false }
}

/** The copy inside this Planaria, or nothing when it was started from source without `pnpm build:launchkit`. */
export function ownLaunchkit(folder: string, platform: NodeJS.Platform = process.platform): string | undefined {
  const file = join(folder, program('launch', platform))
  return runs(file) ? file : undefined
}

export const terraformVersion = '1.16.7'
// From terraform_1.16.7_SHA256SUMS on releases.hashicorp.com.
export const terraformSums: Record<string, string> = {
  darwin_amd64: 'd17d1053bcbde650a8a919b7218ef2886eac76c474306e9ecd8bd64427408741',
  darwin_arm64: '81e98d9186e0cd1bc88caeb2403453fdd4bdeedd574ca4dbe8fb6a2880c9c51a',
  linux_amd64: '5454efcf7fc87f0c2113111b9a5c7182f0ca1c6f0f23a1e110a50770a8fe473b',
  linux_arm64: '2d6a3f1098de94f1672aaa4e6873ef91ade9eac38851d3a403e2009193208de4',
  windows_amd64: 'b22dfa64a9530c9b7774f840d98e9bfadc1ae33b1bd2083ffa976828c46e542c',
  windows_arm64: '8e99c2009ea9f64c7307a885bd5d4eb0b848a2d861f48df4c293afa756866fac'
}

export interface Terraform { ready(): string | undefined; fetch(): Promise<string> }
interface Options {
  root: string
  fetch: typeof fetch
  platform?: NodeJS.Platform
  arch?: string
  sums?: Record<string, string>
}

/** Terraform for all profiles, kept beside Planaria's other fetched tools. */
export function terraformTool({ root, fetch, platform = process.platform, arch = process.arch, sums = terraformSums }: Options): Terraform {
  const file = join(root, 'terraform-' + terraformVersion, program('terraform', platform))
  const ready = () => runs(file) ? file : undefined
  let fetching: Promise<string> | undefined
  const get = async () => {
    const system = (platform === 'win32' ? 'windows' : platform) + '_' + (arch === 'x64' ? 'amd64' : arch)
    const sum = sums[system]
    if (!sum) throw new ReleaseError('Terraform has no version for this computer.')
    // Built beside the final place and moved there whole, so a lost connection never leaves half a tool.
    const temp = join(root, 'terraform.' + randomUUID())
    try {
      let archive: Buffer
      try {
        const response = await fetch('https://releases.hashicorp.com/terraform/' + terraformVersion + '/terraform_' + terraformVersion + '_' + system + '.zip',
          { signal: AbortSignal.timeout(600_000) })
        if (!response.ok) throw new Error('HTTP ' + response.status)
        archive = Buffer.from(await response.arrayBuffer())
      } catch { throw new ReleaseError('Terraform could not be downloaded. Check the network and try again.') }
      if (createHash('sha256').update(archive).digest('hex') !== sum) {
        throw new ReleaseError('The downloaded Terraform is not the file HashiCorp published, so it was not used. Try another network.')
      }
      const body = zipEntries(archive).get(program('terraform', platform))?.()
      if (!body) throw new ReleaseError('Terraform could not be unpacked.')
      mkdirSync(temp, { recursive: true, mode: 0o700 })
      writeFileSync(join(temp, program('terraform', platform)), body, { mode: 0o700 })
      rmSync(join(file, '..'), { recursive: true, force: true })
      renameSync(temp, join(file, '..'))
      return file
    } finally { rmSync(temp, { recursive: true, force: true }) }
  }
  return {
    ready,
    fetch: () => {
      const known = ready()
      if (known) return Promise.resolve(known)
      return fetching ??= get().finally(() => { fetching = undefined })
    }
  }
}

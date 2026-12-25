// Connects the infrastructure profile to the rest of one profile window: its accounts, its products' resources and the
// provider tools in the profile's own environment.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Cloudflare } from '../publish/cloudflare'
import { runCommand } from '../publish/commands'
import { installWrangler, wranglerReady } from '../publish/tool'
import { readLaunch } from '../release/manifest'
import type { PlanariaService } from '../service'
import type { ProfileRuntime } from '../terminals/profile-env'
import type { Git } from '../workspaces/worktrees'
import type { AccountCenter } from './accounts'
import { InfrastructureCenter, type InfrastructureHost } from './infrastructure'
import { analyticsTool, cloudflareTool, firebaseTool, githubTool, googleCloudTool } from './infrastructure-tools'
import type { ResourceCenter } from './resources'
import { rememberProgram, type ProfileTool } from './tool-folders'

export interface Wiring extends Pick<InfrastructureHost, 'approve' | 'open' | 'authorize' | 'linked' | 'inline' | 'dismissLogin' | 'text' | 'changed' | 'busy' | 'hosted' | 'serviceAccount'> {
  pickTool?(tool: ProfileTool): Promise<string | undefined>
  root: string
  runtime: Pick<ProfileRuntime, 'env'>
  service: Pick<PlanariaService, 'listProducts'>
  accounts: Pick<AccountCenter, 'view' | 'keep'>
  /** Made after this centre, because both use the accounts. */
  resources(): Pick<ResourceCenter, 'view' | 'bind'>
  git: Git
  node: string
  fetch: typeof fetch
}

/** owner/repository when an address belongs to github.com, in any of the forms Git accepts. */
export function githubRepository(address: string): string | undefined {
  return /^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[\w.-]{1,100}?)(?:\.git)?\/?$/i.exec(address.trim())?.[1]
}

export function createInfrastructure(wiring: Wiring): InfrastructureCenter {
  const { root, runtime: { env }, service, accounts, resources, git, node, fetch, busy, hosted, serviceAccount, approve, open, text, changed } = wiring
  // The launch guide keeps its copy of Cloudflare's tool here too, so it is fetched once.
  const tool = join(root, 'publish', 'tools', 'wrangler')
  const client = (signal?: AbortSignal) => {
    // An empty folder: settings of a product must not change who is signed in.
    const cwd = join(root, 'infrastructure')
    mkdirSync(cwd, { recursive: true, mode: 0o700 })
    return new Cloudflare({ tool, cwd, node, env, run: runCommand, log() {}, signal })
  }
  return new InfrastructureCenter(root, {
    locate: async name => {
      const selected = await wiring.pickTool?.(name)
      if (!selected) return false
      try {
        return await rememberProgram(name, env, selected, resolved => approve(
          text('Use this program for {tool}?', { tool: name }),
          resolved + '\n\n' + text('Only confirm an official installation you trust. This profile will run it for sign-in and account checks.')))
      } catch { throw new Error(text('Select the installed {tool} program inside its installation folder.', { tool: name })) }
    },
    connections: () => accounts.view().connections,
    keep: (connection, inventory) => accounts.keep(connection, inventory),
    products: () => service.listProducts(),
    bindings: id => resources().view(id).bindings,
    bind: (product, connection, target) => { resources().bind(product, connection, target) },
    manifest: product => readLaunch(product.repoPath)?.manifest,
    repository: async product => githubRepository(await git(['remote', 'get-url', 'origin'], product.repoPath).catch(() => '')),
    hosted, serviceAccount, busy, approve, open, authorize: wiring.authorize, linked: wiring.linked, inline: wiring.inline, dismissLogin: wiring.dismissLogin, text, changed
  }, {
    github: githubTool({ env }), gcp: googleCloudTool({ env }), firebase: firebaseTool({ env }), ga4: analyticsTool({ env }),
    cloudflare: cloudflareTool({
      ready: () => wranglerReady(tool), client,
      install: signal => installWrangler(tool, { node, env, run: runCommand, fetch, log() {}, signal })
    })
  })
}

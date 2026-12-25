// A stand-in for wrangler 4.151.3 and the pages.dev addresses. It answers with the same output formats and keeps
// "deployed" files in memory, so a launch can run to its end without an account. Nothing leaves the computer.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { RunCommand } from '../../src/main/publish/commands'
import { runCommand } from '../../src/main/publish/commands'
import { wrangler } from '../../src/main/publish/tool'

export const accountId = 'a'.repeat(32)
export class FakePages {
  signedIn = false
  allow = true
  accounts = [{ id: accountId, name: 'Paper Kite Studio' }]
  sites = new Map<string, { domain: string; files: Map<string, Buffer> }>()
  calls: string[][] = []
  /** Set to an error text to make the next deploy fail the way wrangler reports it. */
  failDeploy = ''
  stale = 0
  /** Finishes a waiting sign-in with a code. */
  enterCode?: () => void

  install(root: string) {
    const dist = join(root, 'tools', 'wrangler', 'node_modules', 'wrangler', 'wrangler-dist')
    mkdirSync(dist, { recursive: true })
    writeFileSync(join(dist, 'cli.js'), '')
    writeFileSync(join(dist, '..', 'package.json'), JSON.stringify({ version: wrangler }))
    writeFileSync(join(root, 'tools', 'wrangler', 'runtime.cjs'), '')
  }
  run: RunCommand = async (file, args, options) => {
    if (!args.some(a => a.endsWith(join('wrangler-dist', 'cli.js')))) return runCommand(file, args, options)
    const command = args.slice(args.findIndex(a => a.endsWith('cli.js')) + 1)
    this.calls.push(command)
    const answer = (output: string, code = 0) => { options.log?.(output); options.onOutput?.(output); return { code, output } }
    const banner = '\n ⛅️ wrangler 4.151.3\n───────────────\n'
    if (command[0] === 'whoami') return this.signedIn ? answer(JSON.stringify({ loggedIn: true, authType: 'OAuth Token', email: 'kite@example.invalid', accounts: this.accounts }, null, 2))
      : answer('{"loggedIn":false}\n', 1)
    if (command[0] === 'login' && command.includes('--device')) {
      answer(banner + 'To authorize Wrangler, please visit:\n\n  https://dash.cloudflare.com/device\n\nand enter the code:\n\n  KITE-2468\n\nYou have 5 minutes to approve this request.\n')
      await new Promise<void>((done, fail) => { this.enterCode = done; options.signal?.addEventListener('abort', () => fail(new Error('aborted')), { once: true }) })
      this.signedIn = this.allow
      return answer(this.allow ? 'Successfully logged in.\n' : '✘ [ERROR] Consent denied\n', this.allow ? 0 : 1)
    }
    if (command[0] === 'login') {
      answer(banner + 'Attempting to login via OAuth...\nVisit this link to authenticate: https://dash.cloudflare.com/oauth2/auth?response_type=code&state=private-state\n')
      this.signedIn = this.allow
      return answer(this.allow ? 'Successfully logged in.\n' : '✘ [ERROR] Consent denied\n', this.allow ? 0 : 1)
    }
    if (!this.signedIn) return answer('✘ [ERROR] In a non-interactive environment, it\'s necessary to set a CLOUDFLARE_API_TOKEN environment variable\n', 1)
    if (command[1] === 'project' && command[2] === 'list') return answer(JSON.stringify([...this.sites].map(([name, s]) => ({ 'Project Name': name, 'Project Domains': s.domain, 'Git Provider': 'No', 'Last Modified': 'now' })), null, 2))
    if (command[1] === 'project' && command[2] === 'create') {
      this.sites.set(command[3], { domain: command[3] + '-k1t.pages.dev', files: new Map() })
      return answer(banner + "✨ Successfully created the '" + command[3] + "' project.")
    }
    if (command[1] === 'deploy') {
      if (this.failDeploy) { const text = this.failDeploy; this.failDeploy = ''; return answer(text, 1) }
      const site = command[command.indexOf('--project-name') + 1]
      const files = new Map<string, Buffer>()
      const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else files.set('/' + relative(command[2], path).split(sep).join('/'), readFileSync(path)) } }
      walk(command[2])
      this.sites.get(site)!.files = files
      writeFileSync(options.env.WRANGLER_OUTPUT_FILE_PATH!, JSON.stringify({ type: 'pages-deploy', version: 1, pages_project: site, deployment_id: 'd1', url: 'https://d1.' + site + '.pages.dev' }) + '\n')
      return answer(banner + '✨ Deployment complete!')
    }
    return answer('✘ [ERROR] Unknown command', 1)
  }
  fetch = (async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    if (!url.hostname.endsWith('.pages.dev')) return fetch(input, init)
    const site = [...this.sites.values()].find(s => s.domain === url.hostname)
    if (this.stale-- > 0) throw new TypeError('fetch failed')
    const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname
    const body = site?.files.get(path)
    return new Response(body ? new Uint8Array(body) : 'none', { status: body ? 200 : 404 })
  }) as typeof fetch
}

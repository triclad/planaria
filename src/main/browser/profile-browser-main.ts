// Profile shell and MCP entry point. Never echo a URL or authentication parameters on failure.
import { createInterface } from 'node:readline'
import { profileOpen } from '../terminals/profile-open'
import { openChromeProfile } from './profiles'
import { profileMessage } from './profile-mcp'

const [directory, email, mode, ...args] = process.argv.slice(2)
const open = (site?: string) => openChromeProfile(directory, undefined, undefined, email, site)
if (mode === 'browser' && args.length === 1 && args[0] === '--mcp') {
  createInterface({ input: process.stdin }).on('line', async (line) => {
    try {
      const reply = await profileMessage(JSON.parse(line), open, !!directory)
      if (reply) process.stdout.write(JSON.stringify(reply) + '\n')
    } catch {
      process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}}\n')
    }
  })
} else {
  void profileOpen(mode, args, open).catch(() => {
    process.stderr.write('Could not open this target. Use one HTTPS or loopback preview URL with a linked Chrome profile, or a local file or folder.\n')
    process.exitCode = 1
  })
}

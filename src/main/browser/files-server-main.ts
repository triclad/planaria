// Entry of the planaria_files MCP server (built to out/main/planaria-files.js). Planaria starts it with its
// own Electron binary as Node (ELECTRON_RUN_AS_NODE=1), so the user needs no separate Node for it.
//   planaria-files --browser-url http://127.0.0.1:<port> --files-root <~/Planaria> --product <id>
import { productFolders } from './folders'
import { runStdio } from './files-server'

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`)
  const value = i >= 0 ? process.argv[i + 1] : undefined
  if (!value) {
    process.stderr.write(`planaria_files: missing --${name}\n`)
    process.exit(2)
  }
  return value
}

void runStdio({ browserUrl: arg('browser-url'), folders: productFolders(arg('files-root'), arg('product')) })

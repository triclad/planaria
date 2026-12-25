// planaria_files: an MCP server that each browser task gets next to its browser tool. It owns the two places
// where a website touches the user's disk, so no system file dialog opens and no folder is picked by hand:
//
// - Uploads: it intercepts the file chooser of every page in the lane's Chrome (the agent clicks the site's
//   upload button; no Finder window opens) and fills it with files from the product folder only.
// - Downloads: everything the lane's Chrome downloads lands in the product's downloads folder for the day,
//   then is filed by the rules (reports/, documents/ …) under its own name.
//
// The browser tool's own upload_file is switched off for the session, so this guard is the only way in.
import { mkdirSync, realpathSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { connectCdp, type Cdp, type CdpEvent } from './cdp'
import { downloadFolder, ensureProductFolders, fileDownload, filesOfKind, readRules, resolveUploadPath, type ProductFolders } from './folders'

interface PendingChooser {
  sessionId: string
  backendNodeId: number
  mode: string
}

export interface FilesServerOptions {
  browserUrl: string
  folders: ProductFolders
  connect?: (ws: string) => Promise<Cdp>
}

export interface ToolResult {
  text: string
  isError?: boolean
}

export const FILE_TOOLS = [
  {
    name: 'list_files',
    description: 'List the product files an upload can use. With kind (e.g. store-screenshots), the files of that kind, newest first; without, the kinds and their files.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string' } } }
  },
  {
    name: 'attach_file',
    description: "Fill the page's open file chooser. First click the site's upload button with the browser tool (no system dialog opens), then call this with a kind or with paths relative to the product folder. Files outside the product folder are refused.",
    inputSchema: { type: 'object', properties: { kind: { type: 'string' }, paths: { type: 'array', items: { type: 'string' } } } }
  },
  {
    name: 'set_download_folder',
    description: "Put this task's downloads in a subfolder of today's downloads folder (e.g. 'play-console-reports').",
    inputSchema: { type: 'object', properties: { subfolder: { type: 'string' } }, required: ['subfolder'] }
  },
  {
    name: 'downloads',
    description: 'Downloads finished since the last call, with where each was filed. wait_seconds waits for one to finish.',
    inputSchema: { type: 'object', properties: { wait_seconds: { type: 'number' } } }
  }
] as const

export class FilesServer {
  private cdp!: Cdp
  private chooser: PendingChooser | null = null
  private downloadDir: string
  private readonly incoming: string
  private readonly starting = new Map<string, string>() // guid -> suggested file name
  private finished: string[] = []
  private waiters: (() => void)[] = []
  /** The product folder's real path (Windows 8.3 short names and macOS /var → /private/var resolved). */
  private readonly rootReal: string

  constructor(private readonly opts: FilesServerOptions) {
    ensureProductFolders(opts.folders)
    this.rootReal = realpathSync.native(opts.folders.root)
    this.downloadDir = realpathSync.native(downloadFolder(opts.folders))
    this.incoming = join(opts.folders.downloads, '.incoming') // hidden: never uploadable
    mkdirSync(this.incoming, { recursive: true })
  }

  async start(): Promise<void> {
    const version = (await (await fetch(`${this.opts.browserUrl}/json/version`)).json()) as { webSocketDebuggerUrl: string }
    this.cdp = await (this.opts.connect ?? connectCdp)(version.webSocketDebuggerUrl)
    this.cdp.on((e) => void this.onEvent(e))
    // Chrome saves each download as <guid> in .incoming; it is filed under its own name when it completes.
    await this.cdp.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: this.incoming, eventsEnabled: true })
    // Attach to every page, existing and new. New pages wait until the chooser interception is on, so an agent
    // that opens a page and clicks "Upload" at once never gets a system dialog.
    await this.cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
  }

  private async watchPage(sessionId: string, waiting: boolean): Promise<void> {
    try {
      await this.cdp.send('Page.enable', {}, sessionId)
      await this.cdp.send('Page.setInterceptFileChooserDialog', { enabled: true }, sessionId)
    } catch {
      /* the page closed meanwhile */
    } finally {
      if (waiting) await this.cdp.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => undefined)
    }
  }

  private async onEvent(e: CdpEvent): Promise<void> {
    const p = e.params as Record<string, unknown>
    if (e.method === 'Target.attachedToTarget') {
      const info = p.targetInfo as { type: string }
      const sessionId = p.sessionId as string
      const waiting = p.waitingForDebugger === true
      if (info.type === 'page') await this.watchPage(sessionId, waiting)
      else if (waiting) await this.cdp.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => undefined)
    } else if (e.method === 'Page.fileChooserOpened' && e.sessionId) {
      this.chooser = { sessionId: e.sessionId, backendNodeId: p.backendNodeId as number, mode: p.mode as string }
    } else if (e.method === 'Target.detachedFromTarget' && this.chooser?.sessionId === p.sessionId) {
      this.chooser = null
    } else if (e.method === 'Browser.downloadWillBegin') {
      this.starting.set(p.guid as string, p.suggestedFilename as string)
    } else if (e.method === 'Browser.downloadProgress' && p.state === 'completed') {
      const guid = p.guid as string
      const name = this.starting.get(guid) ?? guid
      this.starting.delete(guid)
      try {
        this.finished.push(fileDownload(join(this.incoming, guid), name, this.downloadDir, readRules(this.opts.folders.root).downloads))
      } catch (err) {
        process.stderr.write(`planaria_files: could not file ${name}: ${(err as Error).message}\n`)
      }
      for (const w of this.waiters.splice(0)) w()
    }
  }

  /** Paths shown to the agent: relative to the product folder, with / on every platform. */
  private rel(path: string): string {
    return relative(this.rootReal, path).split(sep).join('/')
  }

  async call(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    try {
      if (name === 'list_files') {
        const rules = readRules(this.opts.folders.root)
        if (typeof args.kind === 'string') return { text: filesOfKind(this.opts.folders.root, args.kind, rules).map((f) => this.rel(f)).join('\n') || '(none)' }
        return { text: rules.files.map((r) => `${r.kind}: ${filesOfKind(this.opts.folders.root, r.kind, rules).map((f) => this.rel(f)).join(', ') || '(none)'}`).join('\n') }
      }
      if (name === 'attach_file') {
        const root = this.opts.folders.root
        let files = Array.isArray(args.paths) ? (args.paths as string[]).map((p) => resolveUploadPath(root, p)) : []
        if (typeof args.kind === 'string') files = files.concat(filesOfKind(root, args.kind))
        if (files.length === 0) return { text: 'no files: give a kind or paths inside the product folder', isError: true }
        const chooser = this.chooser
        if (!chooser) return { text: "no file chooser is open: click the site's upload button first", isError: true }
        if (chooser.mode === 'selectSingle') files = files.slice(0, 1)
        await this.cdp.send('DOM.setFileInputFiles', { files, backendNodeId: chooser.backendNodeId }, chooser.sessionId)
        this.chooser = null
        return { text: `attached: ${files.map((f) => this.rel(f)).join(', ')}` }
      }
      if (name === 'set_download_folder') {
        this.downloadDir = realpathSync.native(downloadFolder(this.opts.folders, String(args.subfolder ?? '')))
        return { text: `downloads go to ${this.rel(this.downloadDir)}` }
      }
      if (name === 'downloads') {
        const wait = Math.min(Number(args.wait_seconds ?? 0), 300)
        if (this.finished.length === 0 && wait > 0) await new Promise<void>((r) => { this.waiters.push(r); setTimeout(r, wait * 1000) })
        const done = this.finished.splice(0)
        return { text: done.map((f) => this.rel(f)).join('\n') || '(no finished downloads yet)' }
      }
      return { text: `unknown tool ${name}`, isError: true }
    } catch (e) {
      return { text: e instanceof Error ? e.message : String(e), isError: true }
    }
  }

  close(): void {
    this.cdp?.close()
  }
}

type JsonRpc = { jsonrpc: '2.0'; id?: number | string; method: string; params?: Record<string, unknown> }

/** One MCP JSON-RPC message in, one answer out (or none for a notification). */
export async function handleMcp(server: FilesServer, msg: JsonRpc): Promise<Record<string, unknown> | null> {
  if (msg.id === undefined) return null
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id, result })
  if (msg.method === 'initialize') {
    return reply({ protocolVersion: (msg.params?.protocolVersion as string) ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'planaria_files', version: '0.1.0' } })
  }
  if (msg.method === 'ping') return reply({})
  if (msg.method === 'tools/list') return reply({ tools: FILE_TOOLS })
  if (msg.method === 'tools/call') {
    const r = await server.call(String(msg.params?.name), (msg.params?.arguments as Record<string, unknown>) ?? {})
    return reply({ content: [{ type: 'text', text: r.text }], isError: r.isError ?? false })
  }
  return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `unknown method ${msg.method}` } }
}

/** stdio transport: newline-delimited JSON-RPC. */
export async function runStdio(opts: FilesServerOptions): Promise<void> {
  const server = new FilesServer(opts)
  const ready = server.start()
  let buffer = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk: string) => {
    buffer += chunk
    let nl: number
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (!line) continue
      void (async () => {
        const msg = JSON.parse(line) as JsonRpc
        if (msg.method === 'tools/call') await ready
        const out = await handleMcp(server, msg)
        if (out) process.stdout.write(JSON.stringify(out) + '\n')
      })()
    }
  })
  process.stdin.on('end', () => {
    server.close()
    process.exit(0)
  })
  await ready.catch((e: Error) => process.stderr.write(`planaria_files: ${e.message}\n`))
}

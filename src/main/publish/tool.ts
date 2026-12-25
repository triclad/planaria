// Cloudflare's own command-line tool, installed for Planaria alone. It runs on the Node.js runtime inside Planaria,
// so the owner does not need Node.js. npm's archive is pinned by its published checksum; npm then checks wrangler.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { StepStop } from '../domain/publish'
import type { RunCommand } from './commands'

export const wrangler = '4.151.3'
const npm = {
  url: 'https://registry.npmjs.org/npm/-/npm-12.2.3.tgz',
  sha512: 'ovmNRRe76Jvcp1E6iOePQ6H9Zr4XMOrqgfaeGNhtRvP3XSl2Lo/a9C1N5/jRlLLrsqCem/omgGdZHpZ5a6yn1Q=='
}

/** Unpack the regular files of an npm archive. Links and paths outside the folder are refused. */
export function unpack(archive: Buffer, into: string) {
  const data = gunzipSync(archive)
  let longName = ''
  for (let at = 0; at + 512 <= data.length;) {
    const head = data.subarray(at, at + 512)
    if (!head[0]) break
    const field = (from: number, size: number) => head.subarray(from, from + size).toString('utf8').split('\0')[0]
    const size = parseInt(field(124, 12).trim() || '0', 8)
    const kind = String.fromCharCode(head[156] || 48)
    const body = data.subarray(at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
    if (kind === 'x') { longName = /\d+ path=([^\n]+)\n/.exec(body.toString('utf8'))?.[1] ?? ''; continue }
    if (kind === 'g' || kind === '5') continue
    const name = longName || [field(345, 155), field(0, 100)].filter(Boolean).join('/')
    longName = ''
    const parts = name.split('/').slice(1)
    if (kind !== '0' || !parts.length || parts.some(p => !p || p === '..' || p === '.' || p.includes('\\'))) throw new Error('Unexpected entry in archive')
    const file = join(into, ...parts)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body)
  }
}

export interface ToolOptions { node: string; env: NodeJS.ProcessEnv; run: RunCommand; fetch: typeof fetch; log(text: string): void; signal: AbortSignal }
const entry = (root: string) => join(root, 'node_modules', 'wrangler', 'wrangler-dist', 'cli.js')

/** The arguments that start wrangler on the bundled runtime. */
export function wranglerArgs(root: string, args: string[]) { return ['-r', join(root, 'runtime.cjs'), '--no-warnings', entry(root), ...args] }
export function wranglerReady(root: string) {
  try {
    return JSON.parse(readFileSync(join(root, 'node_modules', 'wrangler', 'package.json'), 'utf8')).version === wrangler &&
      existsSync(entry(root)) && existsSync(join(root, 'runtime.cjs'))
  } catch { return false }
}

export async function installWrangler(root: string, options: ToolOptions): Promise<void> {
  if (wranglerReady(root)) return
  // Built beside the final place and moved there whole, so a lost connection never leaves half a tool.
  const temp = root + '.' + randomUUID()
  const npmDir = join(temp, 'npm')
  try {
    mkdirSync(npmDir, { recursive: true, mode: 0o700 })
    const response = await options.fetch(npm.url, { signal: AbortSignal.any([options.signal, AbortSignal.timeout(120_000)]) })
    if (!response.ok) throw new Error('npm archive: HTTP ' + response.status)
    const archive = Buffer.from(await response.arrayBuffer())
    if (createHash('sha512').update(archive).digest('base64') !== npm.sha512) throw new Error('npm archive: checksum differs')
    unpack(archive, npmDir)
    const target = join(temp, 'tool')
    mkdirSync(target)
    // The preload makes command-line parsers treat the bundled runtime as plain Node.js.
    writeFileSync(join(target, 'runtime.cjs'), 'process.defaultApp = true\n')
    writeFileSync(join(target, 'package.json'), '{"private":true}\n')
    const { code } = await options.run(options.node, ['-r', join(target, 'runtime.cjs'), join(npmDir, 'bin', 'npm-cli.js'), 'install', 'wrangler@' + wrangler,
      '--prefix', target, '--ignore-scripts', '--no-audit', '--no-fund', '--no-save', '--registry', 'https://registry.npmjs.org/'],
      { cwd: target, env: { ...options.env, ELECTRON_RUN_AS_NODE: '1' }, signal: options.signal, timeout: 600_000, log: options.log })
    if (code || !wranglerReady(target)) throw new Error('npm install ended with ' + code)
    rmSync(root, { recursive: true, force: true })
    renameSync(target, root)
  } catch (error) {
    options.log(String(error))
    throw new StepStop(options.signal.aborted ? 'stopped' : 'tool')
  } finally { rmSync(temp, { recursive: true, force: true }) }
}

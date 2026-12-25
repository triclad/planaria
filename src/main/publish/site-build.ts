// Turn a running product into a folder of plain files that any static host can serve. The product is started the
// way its own preview starts it, then Planaria follows the links from the home page. Only what a visitor could
// load is collected, so private files of the repository can never be part of a release.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { StepStop } from '../domain/publish'
import { leaks } from './leaks'
import { serveFolder } from './static-server'

export interface SiteFile { path: string; hash: string; bytes: number }
export interface SiteBuild { files: SiteFile[]; title: string }
export const hash = (body: string | Uint8Array) => createHash('sha256').update(body).digest('hex')

const maxFiles = 1000
const maxBytes = 25 * 1024 * 1024
const textual = /^(?:text\/|image\/svg|application\/(?:json|javascript|xml|manifest))/
const listed = (paths: string[]) => paths.slice(0, 5).join(', ') + (paths.length > 5 ? ' …' : '')

/** Links a page certainly needs (hard) and strings that merely look like one of its files (soft). */
export function references(body: string, type: string): { hard: string[]; soft: string[] } {
  const hard: string[] = []
  const soft: string[] = []
  const all = (pattern: RegExp, into: string[]) => { for (const match of body.matchAll(pattern)) into.push(match[1]) }
  if (type.startsWith('text/html')) {
    all(/<(?:script|img|source|audio|video|iframe|embed)\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi, hard)
    all(/<link\b[^>]*?\shref\s*=\s*["']([^"']+)["']/gi, hard)
    all(/<a\b[^>]*?\shref\s*=\s*["']([^"']+)["']/gi, hard)
    for (const match of body.matchAll(/\ssrcset\s*=\s*["']([^"']+)["']/gi)) hard.push(...match[1].split(',').map(v => v.trim().split(/\s+/)[0]))
    all(/<meta\b[^>]*?property=["']og:image["'][^>]*?content=["']([^"']+)["']/gi, soft)
  }
  if (type.startsWith('text/css') || type.startsWith('text/html')) {
    all(/url\(\s*["']?([^"')\s]+)["']?\s*\)/gi, hard)
    all(/@import\s+["']([^"']+)["']/gi, hard)
  }
  if (type.includes('javascript') || type.startsWith('text/html')) {
    all(/(?:\bfrom|\bimport)\s*\(?\s*["']((?:\.{0,2}\/)[^"']+)["']/g, hard)
    all(/["'`](\.{0,2}\/[\w./-]+\.[a-z0-9]{2,11})["'`]/gi, soft)
  }
  if (type.includes('manifest') || type.includes('json')) all(/"(?:src|start_url)"\s*:\s*"([^"]+)"/g, hard)
  // A template in a script (${name}.webp) and a part of a picture written into the page (%23n) name no file.
  const real = (reference: string) => !/^%23|\$\{/.test(reference)
  return { hard: hard.filter(real), soft: soft.filter(real) }
}

/** An address on this computer that the page would load, link to or call. A tutorial may name one in its text. */
export function pointsHome(body: string, type: string): boolean {
  const used = type.startsWith('text/html')
    ? [...body.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map(m => m[2]).concat(body.match(/<[a-z][^>]*>/gi) ?? []).join('\n') : body
  return /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])/i.test(used)
}

/** Collect every page and file reachable from the home page of `origin` into `out`. */
export async function collect(origin: string, out: string): Promise<SiteBuild> {
  const queue: { path: string; hard: boolean }[] = [{ path: '/', hard: true }]
  const seen = new Map([['/', true]])
  const files: SiteFile[] = []
  const missing = new Set<string>()
  let title = ''
  while (queue.length) {
    const { path, hard } = queue.shift()!
    const response = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
    const type = response.headers.get('content-type') ?? ''
    if (path === '/' && response.ok && type.startsWith('application/json')) throw new StepStop('service')
    if (path === '/' && (!response.ok || !type.startsWith('text/html'))) throw new StepStop('no-site')
    if (!response.ok) { if (hard) missing.add(path); continue }
    const body = Buffer.from(await response.arrayBuffer())
    // A page without a file ending is stored as a folder, which every host serves at the same address.
    const html = type.startsWith('text/html')
    const file = path.endsWith('/') ? path + 'index.html' : html && !/\.html?$/i.test(path) ? path + '/index.html' : path
    if (body.length > maxBytes) throw new StepStop('size', { file })
    if (files.length >= maxFiles) throw new StepStop('size', { file })
    if (textual.test(type)) {
      const text = body.toString('utf8')
      if (pointsHome(text, type)) throw new StepStop('local', { file })
      if (leaks(text)) throw new StepStop('secret', { file })
      if (path === '/') title = /<title[^>]*>([^<]*)<\/title>/i.exec(text)?.[1].trim() ?? ''
      const found = references(text, type)
      for (const [list, required] of [[found.hard, true], [found.soft, false]] as const) for (const reference of list) {
        if (/^(?:#|data:|blob:|mailto:|tel:|javascript:|sms:)/i.test(reference)) continue
        let url: URL
        try { url = new URL(reference, origin + path) } catch { continue }
        if (url.origin !== origin || seen.has(url.pathname)) continue
        seen.set(url.pathname, required)
        queue.push({ path: url.pathname, hard: required })
      }
    }
    if (!files.some(f => f.path === file)) {
      const target = join(out, ...decodeURIComponent(file).split('/').filter(part => part && part !== '..' && part !== '.'))
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, body)
      files.push({ path: file, hash: hash(body), bytes: body.length })
    }
  }
  if (missing.size) throw new StepStop('broken', { files: listed([...missing]) })
  return { files, title }
}

export interface BuildOptions {
  /** The runtime inside Planaria, so a computer without Node.js can still build. */
  node: string
  path?: string
  log(text: string): void
  signal: AbortSignal
}

/** Start the product's own server.mjs, or read a plain folder with an index.html. */
export async function buildSite(cwd: string, out: string, options: BuildOptions): Promise<SiteBuild> {
  mkdirSync(out, { recursive: true })
  if (!existsSync(join(cwd, 'server.mjs'))) {
    if (!existsSync(join(cwd, 'index.html'))) throw new StepStop('no-site')
    const site = await serveFolder(cwd)
    try { return await collect(site.url, out) } finally { site.close() }
  }
  const child = spawn(options.node, ['server.mjs'], {
    cwd, signal: options.signal, stdio: ['ignore', 'pipe', 'pipe'],
    // Nothing from the owner's own environment reaches code that an agent wrote.
    env: { ELECTRON_RUN_AS_NODE: '1', PORT: '0', PATH: options.path ?? '', ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}) }
  })
  try {
    const origin = await new Promise<string>((done, fail) => {
      let output = ''
      const timer = setTimeout(() => fail(new StepStop('start')), 20_000)
      const read = (chunk: Buffer) => {
        options.log(String(chunk))
        output = (output + chunk).slice(-4000)
        const address = /http:\/\/(?:127\.0\.0\.1|localhost):(\d+)/.exec(output)
        if (address) { clearTimeout(timer); done('http://127.0.0.1:' + address[1]) }
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      child.once('error', error => { clearTimeout(timer); fail(options.signal.aborted ? new StepStop('stopped') : (options.log(String(error)), new StepStop('start'))) })
      child.once('exit', () => { clearTimeout(timer); fail(new StepStop('start')) })
    })
    return await collect(origin, out)
  } finally { child.kill() }
}

/** Files a public site needs and a preview does not. The product's own versions win. */
export function finishSite(out: string, build: SiteBuild, release: { id: string; commit: string }, hidden: boolean): SiteBuild {
  const files = [...build.files]
  const add = (path: string, body: string) => {
    if (files.some(f => f.path === path)) return
    writeFileSync(join(out, path.slice(1)), body)
    files.push({ path, hash: hash(body), bytes: Buffer.byteLength(body) })
  }
  add('/404.html', '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>404</title></head><body style="font:17px/1.5 system-ui;margin:15vh auto;max-width:30rem;padding:0 1rem"><h1>404</h1><p><a href="/">Back to the home page</a></p></body></html>\n')
  add('/robots.txt', 'User-agent: *\n' + (hidden ? 'Disallow: /\n' : 'Allow: /\n'))
  // Tells the check after publishing which version the address really serves.
  add('/release.json', JSON.stringify({ release: release.id, commit: release.commit }) + '\n')
  writeFileSync(join(out, '_headers'), ['/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: strict-origin-when-cross-origin',
    ...(hidden ? ['  X-Robots-Tag: noindex, nofollow'] : []), '/release.json', '  Cache-Control: no-store', ''].join('\n'))
  return { ...build, files }
}

import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'

const windows = process.platform === 'win32'
export const pathOf = (env: NodeJS.ProcessEnv) => env.PATH ?? env.Path ?? ''

/** Find a program on the search path, with the endings Windows uses. */
export function findProgram(name: string, env: NodeJS.ProcessEnv): string | undefined {
  const endings = windows ? ['.exe', '.cmd', '.bat'] : ['']
  for (const dir of pathOf(env).split(delimiter).filter(isAbsolute)) for (const ending of endings) {
    const file = join(dir, name + ending)
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return file
    } catch { /* keep looking */ }
  }
}

/**
 * npm installs a .cmd file on Windows. Starting that goes through cmd.exe, which breaks arguments with quotes or
 * line breaks, so start the program it points to instead.
 */
export function directCommand(file: string, env: NodeJS.ProcessEnv): { file: string; args: string[] } | undefined {
  if (!/\.(?:cmd|bat)$/i.test(file)) return { file, args: [] }
  const target = /"%(?:~dp0|dp0%)\\([^"%]+\.(?:c?js|mjs|exe))"/i.exec(readFileSync(file, 'utf8'))?.[1]
  if (!target) return
  const path = resolve(dirname(file), target)
  if (!existsSync(path)) return
  if (/\.exe$/i.test(path)) return { file: path, args: [] }
  const beside = join(dirname(file), 'node.exe')
  const node = existsSync(beside) ? beside : findProgram('node', env)
  return node ? { file: node, args: [path] } : undefined
}

export interface Result { code: number; output: string }
export interface RunOptions { cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal; timeout?: number; log?(text: string): void; onOutput?(text: string): void; /** One line typed into the program when it is ready. Never logged. */ answer?: Promise<string> }
export type RunCommand = (file: string, args: string[], options: RunOptions) => Promise<Result>

/** Run a program to its end and keep its output. Never goes through a shell. */
export const runCommand: RunCommand = (name, args, { cwd, env, signal, timeout = 120_000, log, onOutput, answer }) => new Promise((done, fail) => {
  const command = directCommand(name, env)
  if (!command) { fail(new Error('Cannot start ' + name)); return }
  const child = spawn(command.file, [...command.args, ...args], { cwd, env, signal, stdio: [answer ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true })
  child.stdin?.on('error', () => {})
  void answer?.then(line => child.stdin?.end(line + '\n'), () => {})
  let output = ''
  // A sign-in that was given up must not wait on in the background, where a late press could still finish it.
  const force = () => { setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') }, 1500).unref() }
  signal?.addEventListener('abort', force, { once: true })
  const timer = setTimeout(() => { child.kill(); force(); fail(new Error('Timed out: ' + name)) }, timeout)
  const read = (chunk: Buffer) => {
    output = (output + chunk).slice(-400_000)
    log?.(String(chunk))
    onOutput?.(output)
  }
  child.stdout!.on('data', read)
  child.stderr!.on('data', read)
  child.once('error', error => { clearTimeout(timer); fail(error) })
  child.once('close', code => { clearTimeout(timer); signal?.removeEventListener('abort', force); done({ code: code ?? 1, output }) })
})


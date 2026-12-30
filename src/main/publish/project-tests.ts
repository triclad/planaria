// Which tests a product has. Products made here keep them in test.mjs; an imported project names its own command in
// package.json. A project that has tests which cannot start must never pass as one without tests.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { directCommand, findProgram } from './commands'

export interface ProjectTests { /** What a person would type. */ command: string; file: string; args: string[] }
const managers = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun']] as const

/** undefined: there are no tests. `needs`: there are, but this tool or the project's packages are missing. */
export function projectTests(cwd: string, node: string, env: NodeJS.ProcessEnv): ProjectTests | { command: string; needs: string } | undefined {
  if (existsSync(join(cwd, 'test.mjs'))) return { command: 'node --test test.mjs', file: node, args: ['--test', 'test.mjs'] }
  if (!existsSync(join(cwd, 'package.json'))) return
  let manifest: { scripts?: Record<string, unknown>; dependencies?: object; devDependencies?: object }
  try { manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) ?? {} } catch { return { command: 'package.json', needs: 'package.json' } }
  const script = typeof manifest.scripts?.test === 'string' ? manifest.scripts.test.trim() : ''
  // What `npm init` writes when there are none.
  if (!script || script.includes('no test specified')) return
  // Node's own test runner needs nothing installed: Planaria brings Node.js along.
  if (/^node --test(?: [\w./*-]+)*$/.test(script)) return { command: script, file: node, args: script.split(' ').slice(1) }
  const tool = managers.find(([lock]) => existsSync(join(cwd, lock)))?.[1] ?? 'npm'
  const command = tool + ' run test'
  const file = findProgram(tool, env)
  if (!file || !directCommand(file, env)) return { command, needs: tool }
  if (Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).length && !existsSync(join(cwd, 'node_modules')) && !existsSync(join(cwd, '.pnp.cjs')))
    return { command, needs: tool + ' install' }
  return { command, file, args: ['run', 'test'] }
}
/** How many passed, as Node's runner, Vitest and Jest print it. */
export const passed = (output: string) => Number(/^(?:# |ℹ )pass (\d+)/m.exec(output)?.[1] ?? /^\s*Tests:?\s.*?(\d+) passed/m.exec(output)?.[1] ?? 0)

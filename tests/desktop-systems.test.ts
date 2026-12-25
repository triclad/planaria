// What Windows and Linux need beyond the Mac: copy and paste keys in the terminal, and a computer without Git.
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { gitFolders, toolFolders, withGit } from '../src/main/integrations/tool-folders'
import { createStarter } from '../src/main/products/bootstrap'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { errorMessages } from '../src/main/domain/locales/errors'
import { findGit, gitMissing, gitWithEnv, isGitRepo } from '../src/main/workspaces/worktrees'
import { errorText } from '../src/renderer/src/ErrorText'
import { clipboardKey } from '../src/renderer/src/terminal-keys'

const key = (name: string, held = 'ctrl', type = 'keydown') => ({ type, key: name, ctrlKey: held.includes('ctrl'),
  shiftKey: held.includes('shift'), altKey: held.includes('alt'), metaKey: held.includes('meta') })
const windows = { mac: false, windows: true }, linux = { mac: false, windows: false }, mac = { mac: true, windows: false }

it('copies on Windows only while text is selected, so Ctrl+C still stops a program', () => {
  expect(clipboardKey(key('c'), windows, true)).toBe('copy')
  expect(clipboardKey(key('c'), windows, false)).toBeUndefined()
  expect(clipboardKey(key('v'), windows, false)).toBe('paste')
  expect(clipboardKey(key('C', 'ctrl shift'), windows, true)).toBe('copy')
  expect(clipboardKey(key('v', 'ctrl alt'), windows, false)).toBeUndefined()
  expect(clipboardKey(key('v', 'ctrl', 'keyup'), windows, false)).toBeUndefined()
})

it('leaves Ctrl+C and Ctrl+V to the program on Linux and every key alone on a Mac', () => {
  expect(clipboardKey(key('c'), linux, true)).toBeUndefined()
  expect(clipboardKey(key('v'), linux, false)).toBeUndefined()
  expect(clipboardKey(key('C', 'ctrl shift'), linux, true)).toBe('copy')
  expect(clipboardKey(key('V', 'ctrl shift'), linux, false)).toBe('paste')
  for (const held of ['ctrl', 'ctrl shift', 'meta']) for (const name of ['c', 'v']) expect(clipboardKey(key(name, held), mac, true)).toBeUndefined()
})

it('says in plain words that Git is missing, in every language, instead of calling a folder no repository', async () => {
  const empty = mkdtempSync(join(tmpdir(), 'no-git-'))
  // Git may really be installed where Windows puts it, so look there only when nothing else is asked for.
  expect(findGit({ PATH: empty }, [])).toBeUndefined()
  if (process.platform !== 'win32') {
    await expect(gitWithEnv({ PATH: empty })(['--version'], empty)).rejects.toThrow(gitMissing)
    await expect(isGitRepo(empty, gitWithEnv({ PATH: empty }))).rejects.toThrow(gitMissing)
  }
  expect(Object.hasOwn(errorMessages, gitMissing)).toBe(true)
  expect(errorText('zh-CN', "Error invoking remote method 'products:add': Error: " + gitMissing)).toContain('git-scm.com')
})

it('makes no folder for a product while Git is missing, so the same name works afterwards', async () => {
  const root = mkdtempSync(join(tmpdir(), 'no-git-product-'))
  const input = { name: 'Kite list', slug: 'kite-list', template: 'webapp' as const, prompt: 'A list of kites.' }
  const create = () => createStarter(input, join(root, 'products'), join(root, 'workspaces'), async () => { throw new Error(gitMissing) })
  await expect(create()).rejects.toThrow(gitMissing)
  expect(existsSync(join(root, 'products'))).toBe(false)
})

it('finds a Git that was installed after Planaria started', () => {
  const folder = join(mkdtempSync(join(tmpdir(), 'late-git-')), 'Git', 'cmd')
  mkdirSync(folder, { recursive: true })
  const file = join(folder, process.platform === 'win32' ? 'git.exe' : 'git')
  writeFileSync(file, '', { mode: 0o755 })
  expect(findGit({ PATH: '' }, [folder])).toBe(file)
  const env = { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\Kite\\AppData\\Local' }
  expect(gitFolders(env, 'win32')).toEqual(['C:\\Program Files\\Git\\cmd', 'C:\\Users\\Kite\\AppData\\Local\\Programs\\Git\\cmd'])
  expect(toolFolders('C:\\Users\\Kite', env, 'win32')).toContain('C:\\Program Files\\Git\\cmd')
  expect(gitFolders(env, 'linux')).toEqual([])
})

it('gives terminals and agents a Git that was installed after Planaria started', () => {
  const late = 'C:\\Program Files\\Git\\cmd'
  expect(withGit({ ProgramFiles: 'C:\\Program Files', Path: 'C:\\Windows;' }, 'win32').Path).toBe('C:\\Windows;' + late)
  const known = { ProgramFiles: 'C:\\Program Files', Path: 'C:\\Windows;c:\\program files\\git\\cmd\\' }
  expect(withGit(known, 'win32')).toBe(known)
  const linux = { PATH: '/usr/bin' }
  expect(withGit(linux, 'linux')).toBe(linux)
})

it.runIf(process.platform === 'win32')('starts PowerShell in a new profile with the list of commands this computer already has', () => {
  const root = mkdtempSync(join(tmpdir(), 'powershell-'))
  const { env } = profileRuntime(root, { id: 'studio', name: 'Studio' }, { PATH: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\Kite\\AppData\\Local' })
  expect(env.PSModuleAnalysisCachePath).toBe('C:\\Users\\Kite\\AppData\\Local\\Microsoft\\Windows\\PowerShell\\ModuleAnalysisCache')
  expect(env.LOCALAPPDATA).toContain(root)
})

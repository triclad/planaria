import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentEnvironment } from '../src/main/agents/environment'
import { localSetup } from '../src/main/integrations/local-setup'
import { googleCloudTool } from '../src/main/integrations/infrastructure-tools'
import { shellGcloud } from '../src/main/integrations/shell-sdk'
import { gcloudCommand, interactiveToolEnvironment, profileProgram, rememberProgram } from '../src/main/integrations/tool-folders'
import { findProgram } from '../src/main/publish/commands'
import { terminalProgram } from '../src/main/terminals/panel'
import { profileRuntime } from '../src/main/terminals/profile-env'
import { operation } from '../src/main/updates/assist'
import { locate } from '../src/main/updates/discover'

function put(file: string, data: string, mode = 0o600) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, data, { mode })
  return file
}

function installation(dir: string) {
  const sdk = join(dir, 'google-cloud-sdk')
  put(join(sdk, 'VERSION'), '511.2.3\n')
  put(join(sdk, 'lib/gcloud.py'), '# test')
  for (const shell of ['zsh', 'bash', 'fish']) put(join(sdk, 'path.' + shell + '.inc'), '# test')
  put(join(sdk, 'bin/gh'), '#!/bin/sh\nexit 1\n', 0o700)
  return put(join(sdk, 'bin/gcloud'), '#!/bin/sh\nexit 1\n', 0o700)
}

function fixture() {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'planaria-sdk-')))
  const home = join(temp, 'Sample Home')
  const system = { HOME: home, SHELL: '/bin/zsh', PATH: join(temp, 'empty') }
  const file = installation(join(home, 'Downloads'))
  const start = join(home, '.zshrc')
  const source = 'source "$HOME/Downloads/google-cloud-sdk/path.zsh.inc"'
  return { temp, home, system, file, start, source }
}

describe.skipIf(process.platform === 'win32')('GUI discovery of a terminal-configured Google Cloud SDK', () => {
  it.each([
    ['fish', '.config/fish/config.fish', '    source "$HOME/Downloads/google-cloud-sdk/path.fish.inc"'],
    ['fish', '.config/fish/config.fish', 'fish_add_path --path --prepend --move "$HOME/Downloads/google-cloud-sdk/bin"'],
    ['zsh', '.zshrc', "if [ -f 'HOME_DIR/Downloads/google-cloud-sdk/path.zsh.inc' ]; then . 'HOME_DIR/Downloads/google-cloud-sdk/path.zsh.inc'; fi"],
    ['zsh', '.zprofile', 'export PATH="${HOME}/Downloads/google-cloud-sdk/bin:$PATH"'],
    ['bash', '.bash_profile', '. ~/Downloads/google-cloud-sdk/path.bash.inc'],
    ['bash', '.bashrc', 'export PATH="$HOME/Downloads/google-cloud-sdk/bin":$PATH'],
    ['bash', '.profile', 'PATH="$PATH:$HOME/Downloads/google-cloud-sdk/bin" # SDK'],
    ['', '.config/fish/config.fish', 'source "$HOME/Downloads/google-cloud-sdk/path.fish.inc"']
  ])('finds a literal %s installer entry in %s (%s)', (shell, dotfile, line) => {
    const { home, file, system } = fixture()
    put(join(home, dotfile), line.replaceAll('HOME_DIR', home))
    expect(shellGcloud({ ...system, SHELL: shell && '/bin/' + shell })).toBe(file)
  })

  it('refreshes an existing profile, and keeps the same executable for onboarding, providers, quick checks, shells and updates', () => {
    const { home, temp, file, system, start, source } = fixture()
    const marker = join(temp, 'started')
    const runtime = profileRuntime(join(temp, 'profile'), { id: 'example', name: 'Example' }, system)
    const { env } = runtime
    // Keep developer machine packages out of the fixture's search path.
    env.PATH = system.PATH
    expect(localSetup(runtime, system).services.gcp.installed).toBe(false)
    put(start, 'touch "' + marker + '"\nexport EXAMPLE=private-value\n' + source)
    const scan = localSetup(runtime, system)
    for (const id of ['gcp', 'firebase', 'ga4'] as const)
      expect(scan.services[id]).toEqual({ installed: true, profileConfig: false, systemConfig: false })
    expect(scan.gcloudFromShell).toBe(true)
    expect(JSON.stringify(scan)).not.toContain(home)
    expect(env.HOME).not.toBe(home)
    expect(env.CLOUDSDK_CONFIG).toBe(join(runtime.root, 'home/.config/gcloud'))
    expect(JSON.stringify(env)).not.toContain(home)
    expect(JSON.stringify(env)).not.toContain('private-value')
    expect(googleCloudTool({ env }).installed?.()).toBe(true)
    expect(gcloudCommand(env)).toEqual({ file, args: [] })
    const copied = { ...agentEnvironment(env, home), PATH: system.PATH }
    expect(terminalProgram('google', copied)).toMatchObject({ file, args: ['--version'] })
    expect(locate('gcloud', copied)).toMatchObject({ file, installed: '511.2.3', source: 'native' })
    expect(operation({ id: 'gcloud', source: 'native', state: 'available', latest: '512.0.0' }, copied))
      .toMatchObject({ file, args: ['components', 'update'] })
    expect(findProgram('gcloud', interactiveToolEnvironment(copied))).toBe(file)
    expect(findProgram('gcloud', env)).toBeUndefined()
    expect(profileProgram('gh', copied)).toBeUndefined()
    expect(existsSync(marker)).toBe(false)
    put(start, '# removed')
    expect(profileProgram('gcloud', env)).toBeUndefined()
    expect(localSetup(runtime, system).gcloudFromShell).toBeUndefined()
  })

  it('respects existing PATH and pinned choices and never falls back after the chosen file changes', async () => {
    const { temp, system, start, source } = fixture()
    put(start, source)
    const { env } = profileRuntime(join(temp, 'profile'), { id: 'example', name: 'Example' }, system)
    const pathFile = installation(join(temp, 'other'))
    env.PATH = dirname(pathFile)
    expect(profileProgram('gcloud', env)).toBe(pathFile)
    const choice = installation(join(temp, 'approved'))
    expect(await rememberProgram('gcloud', env, choice, async () => true)).toBe(true)
    expect(profileProgram('gcloud', env)).toBe(choice)
    put(choice, 'changed')
    expect(profileProgram('gcloud', env)).toBeUndefined()
    env.PATH = system.PATH
    expect(profileProgram('gcloud', env)).toBeUndefined()
    expect(interactiveToolEnvironment(env)).toBe(env)
  })

  it('ignores unreferenced downloads, expressions, comments, oversized files and non-executable or unsafe SDKs', () => {
    const { home, file, system, start, source } = fixture()
    const sdk = dirname(dirname(file))
    expect(shellGcloud(system)).toBeUndefined()
    for (const line of ['# ' + source, 'echo ' + source, source + ' && echo done', source.replace('$HOME', '$(pwd)'),
      source.replace('Downloads', '../Sample Home/Downloads'), 'x'.repeat(256 * 1024) + '\n' + source]) {
      put(start, line)
      expect(shellGcloud(system)).toBeUndefined()
    }
    put(start, source)
    expect(shellGcloud({ ...system, PLANARIA_PROFILE_ID: 'nested' })).toBeUndefined()
    for (const item of [start, file, sdk, dirname(sdk), join(sdk, 'lib')]) {
      chmodSync(item, 0o777)
      expect(shellGcloud(system)).toBeUndefined()
      chmodSync(item, 0o700)
    }
    chmodSync(file, 0o600)
    expect(shellGcloud(system)).toBeUndefined()
    chmodSync(file, 0o700)
    put(join(sdk, 'VERSION'), 'invalid')
    expect(shellGcloud(system)).toBeUndefined()
    put(join(sdk, 'VERSION'), '511.2.3')
    expect(shellGcloud(system)).toBe(file)
    renameSync(sdk, join(home, 'moved'))
    symlinkSync(join(home, 'moved'), sdk)
    expect(shellGcloud(system)).toBeUndefined()
  })
})

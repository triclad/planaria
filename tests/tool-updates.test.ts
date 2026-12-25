import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toolGroups, toolNames, type ToolId, type ToolVersion } from '../src/main/domain/updates'
import { androidComponent, installSource, locate, managed, parseVersion, toolState } from '../src/main/updates/discover'
import { androidRelease, registry, stableVersion } from '../src/main/updates/versions'
import { guides, installerEnvironment, operation } from '../src/main/updates/assist'

const roots: string[] = []
function directory() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tool-versions-')))
  roots.push(root)
  return root
}
afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('tool versions', () => {
  it('accounts for every supported tool once, with an official guide or a pinned release', () => {
    const ids = Object.values(toolGroups).flat()
    expect([...ids].sort()).toEqual(Object.keys(toolNames).sort())
    expect(ids).toContain('claude')
    expect(ids).toContain('codex')
    for (const id of ids) {
      if (managed[id]) {
        expect(toolState(locate(id, {})).state).toBe('managed')
        expect(operation({ id, state: 'available', latest: '99.0.0' }, {})).toBeUndefined()
      } else expect(guides[id]).toMatch(/^https:\/\//)
    }
  })

  it.each([
    ['claude', '2.1.3 (Claude Code)', '2.1.3'], ['codex', 'codex-cli 0.109.10', '0.109.10'],
    ['gemini', '0.49.0', '0.49.0'], ['opencode', '1.3.12', '1.3.12'],
    ['gh', 'gh version 2.3.4 (2026-01-01)', '2.3.4'], ['git', 'git version 2.41.0 (Apple Git-140)', '2.41.0'],
    ['gcloud', 'Google Cloud SDK 510.2.6\nbq 1.2.3', '510.2.6'], ['wrangler', '\x1b[0mwrangler 4.40.1\x1b[39m', '4.40.1'],
    ['aws', 'aws-cli/2.19.0 Python/3.11', '2.19.0'], ['az', 'azure-cli  2.71.3', '2.71.3'],
    ['node', 'v24.1.0', '24.1.0'], ['java', 'openjdk version "17.0.1"', '17.0.1'],
    ['terraform', 'Terraform v1.3.0', '1.3.0'], ['python', 'Python 3.12.9', '3.12.9']
  ] as const)('extracts only a numeric version from %s', (id, text, expected) => {
    expect(parseVersion(id, text)).toBe(expected)
    expect(parseVersion(id, 'failed: private text')).toBeUndefined()
  })

  it('does not treat an unrecognized version as missing or an offline check as success', () => {
    expect(toolState({ id: 'gh' }, '1.2.3').state).toBe('missing')
    expect(toolState({ id: 'gh', file: '/private/location' }, '1.2.3').state).toBe('unknown')
    expect(toolState({ id: 'gh', installed: '1.9.10' }).state).toBe('offline')
    expect(toolState({ id: 'gh', installed: '1.9.10' }, '1.10.0').state).toBe('available')
    expect(toolState({ id: 'gh', installed: '1.10' }, '1.10.0').state).toBe('current')
    for (const bad of ['1.2.3; action', '1.2.3-beta', '1.1.1.1.1', '', null, false, '1234567890.0.0'])
      expect(stableVersion(bad)).toBeUndefined()
  })

  it('reads the embedded Dart version separately from Flutter and verifies the cached Corepack executable', () => {
    const root = directory()
    const bin = join(root, 'bin')
    const sdk = join(bin, 'cache/dart-sdk')
    const corepack = join(root, 'corepack')
    const manager = join(corepack, 'v1/pnpm/10.4.1')
    const shim = join(corepack, 'dist')
    for (const dir of [sdk, manager, shim]) mkdirSync(dir, { recursive: true })
    writeFileSync(join(root, 'version'), '3.27.4')
    writeFileSync(join(sdk, 'version'), '3.6.2')
    const suffix = process.platform === 'win32' ? '.exe' : ''
    for (const name of ['flutter', 'dart']) writeFileSync(join(bin, name + suffix), 'stub', { mode: 0o700 })
    writeFileSync(join(shim, 'pnpm' + suffix), 'stub', { mode: 0o700 })
    writeFileSync(join(corepack, 'lastKnownGood.json'), JSON.stringify({ pnpm: '10.4.1+sha512.test' }))
    const env = { PATH: [bin, shim].join(delimiter), COREPACK_HOME: corepack }
    expect(locate('flutter', env).installed).toBe('3.27.4')
    expect(locate('dart', env)).toMatchObject({ source: 'Flutter', installed: '3.6.2' })
    expect(locate('pnpm', env).installed).toBeUndefined()
    writeFileSync(join(manager, 'package.json'), JSON.stringify({ name: 'pnpm', version: '10.4.1' }))
    expect(locate('pnpm', env)).toMatchObject({ source: 'Corepack', installed: '10.4.1' })
    expect(toolState({ id: 'aws', incompatible: true, file: 'aws' }).state).toBe('incompatible')
  })

  it('finds Android SDK packages without running the SDK manager or accepting licenses', () => {
    const sdk = directory()
    for (const [name, version] of [['platforms/android-34', '3'], ['platforms/android-35', '2'], ['build-tools/34.0.0', '34.0.0'],
      ['build-tools/35.0.0', '35.0.0'], ['cmdline-tools/latest', '14.0'], ['platform-tools', '35.0.1']]) {
      mkdirSync(join(sdk, name), { recursive: true })
      writeFileSync(join(sdk, name, 'source.properties'), 'Pkg.Desc=sample\nPkg.Revision=' + version + '\n')
    }
    expect(androidComponent(sdk, 'platforms')).toBe('35')
    expect(androidComponent(sdk, 'buildTools')).toBe('35.0.0')
    expect(locate('sdkmanager', { ANDROID_HOME: sdk })).toMatchObject({ installed: '14.0', source: 'SDK Manager' })
    expect(androidComponent(sdk, 'android')).toBe('35.0.1')
    const xml = '<remotePackage path="platforms;android-35"></remotePackage>' +
      '<remotePackage path="platforms;android-36"><channelRef ref="channel-1"/></remotePackage>' +
      '<remotePackage path="build-tools;36.0.0-rc1"></remotePackage>' +
      '<remotePackage path="build-tools;34.0.0"></remotePackage>' +
      '<remotePackage path="build-tools;35.0.0" obsolete="true"></remotePackage>' +
      '<remotePackage path="platform-tools"><revision><major>36</major><minor>0</minor><micro>2</micro></revision></remotePackage>'
    expect(androidRelease(xml, 'platforms')).toBe('35')
    expect(androidRelease(xml, 'buildTools')).toBe('34.0.0')
    expect(androidRelease(xml, 'android')).toBe('36.0.2')
  })

  it('reuses shared catalog requests and ignores pre-release and remotely supplied command text', async () => {
    const get = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('nodejs')) return Response.json([{ lts: 'test', version: 'v22.0.1' }, { lts: false, version: 'v23.1.0' }])
      if (String(input).includes('npmjs')) return Response.json({ version: '1.3.1;bad', install: 'attempt' })
      return new Response('<remotePackage path="platforms;android-35"></remotePackage>')
    })
    const check = registry(get, new AbortController().signal)
    await Promise.all([check({ id: 'sdkmanager' }), check({ id: 'platforms' }), check({ id: 'buildTools' })])
    expect(get).toHaveBeenCalledOnce()
    expect(await check({ id: 'codex' })).toBeUndefined()
    expect(await check({ id: 'node' })).toBe('22.0.1')
  })
})

describe('assisted tool setup', () => {
  it('distinguishes known installer origins and never guesses how to upgrade unmanaged tools', () => {
    expect(installSource('codex', '/opt/homebrew/Caskroom/codex/1/bin/codex')).toBe('Homebrew')
    expect(installSource('codex', '/usr/local/lib/node_modules/@openai/codex/bin/codex.js')).toBe('npm')
    expect(installSource('claude', '/home/test/.local/share/claude/versions/2.0.0')).toBe('native')
    expect(installSource('gemini', '/usr/bin/gemini')).toBe('system')
    for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'AWS_PROFILE', 'CLOUDSDK_CONFIG', 'SSH_AUTH_SOCK', 'NPM_TOKEN', 'NODE_OPTIONS'])
      expect(installerEnvironment({ [key]: 'do-not-propagate' })).not.toHaveProperty(key)
  })

  it.skipIf(process.platform === 'win32')('uses the original npm prefix and invalidates a replaced CLI at the same path', () => {
    const root = directory()
    const bin = join(root, 'node-v22/bin')
    const target = join(root, 'node-v22/lib/node_modules/@openai/codex/bin/codex.js')
    mkdirSync(dirname(target), { recursive: true })
    mkdirSync(bin, { recursive: true })
    writeFileSync(target, 'fixture', { mode: 0o700 })
    symlinkSync(target, join(bin, 'codex'))
    writeFileSync(join(root, 'npm'), 'other node', { mode: 0o700 })
    const env = { PATH: [root, bin].join(delimiter) }
    const row: ToolVersion = { id: 'codex', state: 'available', latest: '1.1.0', source: 'npm' }
    expect(operation(row, env)).toBeUndefined()
    const npm = join(bin, 'npm')
    writeFileSync(npm, 'matching node', { mode: 0o700 })
    const step = operation(row, env)
    expect(step?.file).toBe(npm)
    expect(step?.args).toContain('--prefix=' + dirname(bin))
    writeFileSync(target, 'replaced fixture')
    expect(operation(row, env)?.fingerprint).not.toBe(step?.fingerprint)
  })

  it('uses fixed npm package names and argv and refuses unrecognized commands and version strings', () => {
    const root = directory()
    const npm = join(root, process.platform === 'win32' ? 'npm.exe' : 'npm')
    writeFileSync(npm, 'fixture', { mode: 0o700 })
    const env = { PATH: root }
    for (const [id, pkg] of [['codex', '@openai/codex'], ['claude', '@anthropic-ai/claude-code'], ['gemini', '@google/gemini-cli']] as const) {
      const step = operation({ id, state: 'missing', latest: '1.0.0' }, env)
      expect(step).toMatchObject({ file: npm, args: ['install', '--global', '--registry=https://registry.npmjs.org/', pkg + '@1.0.0'] })
      expect(operation({ id, state: 'missing', latest: '1.0.0; run' }, env)).toBeUndefined()
      expect(operation({ id, state: 'available', source: 'system' }, env)).toBeUndefined()
    }
    const rows: ToolId[] = ['gh', 'java', 'supabase', 'managedTerraform']
    for (const id of rows) {
      const row: ToolVersion = { id, state: 'missing' }
      expect(operation(row, env)).toBeUndefined()
    }
  })
})

import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { StepStop } from '../src/main/domain/publish'
import { addAndroidProject, buildBundle, findToolchain, gradle, listingText, projectAppId, signingKey, type AndroidOptions, type Vault } from '../src/main/publish/android'
import { androidFiles, gradleVersion } from '../src/main/publish/android-template'
import { runCommand, type RunCommand } from '../src/main/publish/commands'

vi.mock(import('node:fs'), async importOriginal => {
  const fs = await importOriginal()
  return { ...fs, existsSync: vi.fn(fs.existsSync) }
})

const suffix = process.platform === 'win32' ? '.exe' : ''
const temp = () => mkdtempSync(join(tmpdir(), 'android-guide-'))
function java(dir: string, version = 17) {
  mkdirSync(join(dir, 'bin'), { recursive: true })
  for (const tool of ['java', 'keytool', 'jarsigner', 'jar']) writeFileSync(join(dir, 'bin', tool + suffix), '')
  writeFileSync(join(dir, 'release'), 'JAVA_VERSION="' + version + '.0.9"\n')
  return dir
}
function sdk(dir: string, accepted = true) {
  mkdirSync(join(dir, 'licenses'), { recursive: true })
  if (accepted) writeFileSync(join(dir, 'licenses', 'android-sdk-license'), 'hash')
  return dir
}
const vault: Vault = { protect: value => Buffer.from(Buffer.from(value).map(b => b ^ 0x2a)), reveal: value => Buffer.from(value.map(b => b ^ 0x2a)).toString() }
const options = (run: RunCommand = vi.fn(async () => ({ code: 0, output: '' })), more: Partial<AndroidOptions> = {}): AndroidOptions & { lines: string[] } => {
  const lines: string[] = []
  return { env: { PATH: process.env.PATH }, run, log: text => { lines.push(text) }, signal: new AbortController().signal, fetch, lines, ...more }
}
const stop = async (work: Promise<unknown>) => work.then(() => 'none', error => error instanceof StepStop ? error.code : String(error))

describe('launch guide · Android', () => {
  it('finds a usable Java and SDK, and does not accept the SDK licence for the owner', ({ onTestFinished }) => {
    const root = temp()
    const home = join(root, 'home')
    // Keep an installed Android Studio from supplying a second JDK to the fixture.
    vi.mocked(existsSync).mockImplementation(path => String(path).startsWith(root + sep) && fs.existsSync(path))
    onTestFinished(() => { vi.mocked(existsSync).mockReset() })
    const good = java(join(root, 'jdk17')), sdkDir = sdk(join(root, 'sdk'))
    expect(findToolchain({ JAVA_HOME: good, ANDROID_HOME: sdkDir }, home, process.platform)).toEqual({ java: good, sdk: sdkDir })
    expect(findToolchain({ JAVA_HOME: java(join(root, 'jdk11'), 11), ANDROID_HOME: sdkDir }, home, process.platform)).toBeUndefined()
    expect(findToolchain({ JAVA_HOME: good, ANDROID_HOME: sdk(join(root, 'fresh'), false) }, home, process.platform)).toBeUndefined()
    expect(findToolchain({ JAVA_HOME: good }, home, process.platform)).toBeUndefined()
  })

  it('adds a project once and never rewrites the owner’s own', () => {
    const cwd = temp()
    expect(addAndroidProject(cwd, 'Kite "Notes" & Co <1>', 'test.example.kites')).toBe(true)
    expect(projectAppId(cwd)).toBe('test.example.kites')
    const script = join(cwd, 'android', 'app', 'build.gradle.kts')
    writeFileSync(script, readFileSync(script, 'utf8') + '\n// mine\n')
    expect(addAndroidProject(cwd, 'Kite', 'test.example.other')).toBe(false)
    expect(readFileSync(script, 'utf8')).toContain('// mine')
    const strange = temp()
    mkdirSync(join(strange, 'android'))
    expect(() => addAndroidProject(strange, 'Kite', 'test.example.kites')).toThrow(StepStop)
  })

  it('writes a project without secrets whose name is safe in XML', () => {
    const files = androidFiles('Kite "Notes" & Co <1>', 'test.example.kites')
    const all = Object.values(files).join('\n')
    expect(all).toContain('System.getenv("PLANARIA_KEY_PASSWORD")')
    expect(all).not.toMatch(/storePassword\s*=\s*"/)
    expect(files['app/src/main/res/values/strings.xml']).toContain('&amp; Co &lt;1')
  })

  const jdk = [process.env.JAVA_HOME_17_X64, process.env.JAVA_HOME_17_arm64, process.env.JAVA_HOME].find(dir => dir && existsSync(join(dir, 'bin', 'keytool' + suffix)))
  it.skipIf(!jdk)('makes one signing key with the real keytool, reuses it and never replaces a lost one', { timeout: 60_000 }, async () => {
    const dir = join(temp(), 'keys')
    const work = options(runCommand)
    expect(await stop(signingKey(dir, jdk!, undefined, work))).toBe('no-keychain')
    const first = await signingKey(dir, jdk!, vault, work)
    expect(first.created).toBe(true)
    expect(readFileSync(join(dir, 'upload.password')).toString()).not.toContain(first.password)
    expect(work.lines.join('')).not.toContain(first.password)
    expect(await signingKey(dir, jdk!, vault, work)).toEqual({ ...first, created: false })
    const kept = readFileSync(first.file)
    writeFileSync(join(dir, 'upload.password'), vault.protect('another-password'))
    expect(await stop(signingKey(dir, jdk!, vault, work))).toBe('key-lost')
    expect(readFileSync(first.file).equals(kept)).toBe(true)
    rmSync(first.file)
    expect(await stop(signingKey(dir, jdk!, vault, work))).toBe('key-lost')
  })

  it('refuses a Gradle download with another checksum and leaves nothing behind', async () => {
    const root = join(temp(), 'tools')
    const asked: string[] = []
    const work = options(undefined, { fetch: (async (url: string) => { asked.push(url); return new Response('not gradle') }) as unknown as typeof fetch })
    expect(await stop(gradle(root, java(join(root, 'jdk')), work))).toBe('offline')
    expect(asked).toEqual(['https://services.gradle.org/distributions/gradle-' + gradleVersion + '-bin.zip'])
    expect(work.lines.join('')).toContain('checksum differs')
    expect(existsSync(join(root, 'gradle-' + gradleVersion))).toBe(false)
  })

  it('hands over a bundle only when the owner’s key signed it', async () => {
    const cwd = temp(), out = join(temp(), 'store')
    let signed = 'jar verified.'
    const calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = []
    const run: RunCommand = async (file, args, { env }) => {
      calls.push({ file, args, env })
      if (args.includes(':app:bundleRelease')) {
        const dir = join(cwd, 'android', 'app', 'build', 'outputs', 'bundle', 'release')
        mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'app-release.aab'), 'bundle')
        return { code: 0, output: '' }
      }
      return { code: 0, output: signed }
    }
    mkdirSync(join(cwd, 'android'))
    const tools = { java: 'jdk', sdk: 'sdk' }, key = { file: 'upload.jks', password: 'pass-for-test' }
    expect(await buildBundle(cwd, out, tools, 'gradle.jar', key, 3, 'cache', options(run))).toMatchObject({ version: 3, bytes: 6 })
    expect(calls[0].env).toMatchObject({ PLANARIA_VERSION_CODE: '3', PLANARIA_VERSION_NAME: '1.2', PLANARIA_KEYSTORE: 'upload.jks' })
    expect(calls.flatMap(c => c.args).join(' ')).not.toContain('pass-for-test')
    rmSync(out, { recursive: true })
    signed = 'jar is unsigned.'
    expect(await stop(buildBundle(cwd, out, tools, 'gradle.jar', key, 4, 'cache', options(run)))).toBe('bundle')
    expect(existsSync(out)).toBe(false)
    expect(await stop(buildBundle(cwd, out, tools, 'gradle.jar', key, 5, 'cache', options(async () => ({ code: 1, output: '' }))))).toBe('gradle')
  })

  it('drafts a listing inside Google’s limits and says what is still the owner’s', () => {
    const text = listingText('A'.repeat(50), 'B'.repeat(200), 'test.example.kites')
    expect(text).toContain('\n' + 'A'.repeat(30) + '\n')
    expect(text).toContain('\n' + 'B'.repeat(80) + '\n')
    expect(text).toMatch(/privacy policy[\s\S]*data safety/)
  })
})

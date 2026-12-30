import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { animatedBackground, backgroundType, imageLimit, parseBackground, validIntensity } from '../src/main/domain/background'
import { BackgroundStore, readAppearance, saveTheme, saveTransparency } from '../src/main/settings/appearance'
import { LocalVoice, wav } from '../src/main/settings/voice'
import { terminalDraft } from '../src/renderer/src/ui/dictation'

const directory = () => mkdtempSync(join(tmpdir(), 'planaria-media-'))
const webp = Buffer.from('RIFF....WEBP')
const mp4 = Buffer.from('....ftypisom')

describe('local desktop background', () => {
  it('selects the decoder from bytes, rejecting executables, SVG, oversized files and paths', () => {
    expect(backgroundType(webp)).toBe('image/webp')
    expect(backgroundType(mp4)).toBe('video/mp4')
    for (const [head, type] of [['89504e470d0a1a0a', 'image/png'], ['ffd8ff', 'image/jpeg'], ['1a45dfa3', 'video/webm']])
      expect(backgroundType(Buffer.concat([Buffer.from(head, 'hex'), Buffer.alloc(12)]))).toBe(type)
    const huge = Buffer.alloc(imageLimit + 1)
    webp.copy(huge)
    for (const value of [huge, Buffer.from('....ftypavif'), Buffer.from('<svg onload=script>'), '/private/fixture.webp', null])
      expect(() => backgroundType(value as Uint8Array)).toThrow()
  })
  it('enables playback only for motion backgrounds', () => {
    expect(animatedBackground('image/webp', webp)).toBe(false)
    expect(animatedBackground('image/webp', Buffer.from('RIFF....WEBPVP8X....\x02'))).toBe(true)
    expect(animatedBackground('image/png', Buffer.from('............acTL....'))).toBe(true)
    expect(animatedBackground('image/png', Buffer.from('............IDAT....'))).toBe(false)
    expect(animatedBackground('video/mp4', mp4)).toBe(true)
  })
  it('preserves the file while changing the theme and opacity, including concurrent writes', async () => {
    const root = directory()
    const store = new BackgroundStore(root)
    const promise = store.replace(webp)
    saveTheme(root, 'forest')
    saveTransparency(root, { cards: 12, dialogs: 5 })
    const first = (await promise)!
    expect(readAppearance(root)).toEqual({ theme: 'forest', transparency: { cards: 12, dialogs: 5 }, background: first })
    expect(await store.bytes(first.id)).toEqual(webp)
    store.adjust(first.id, 45, true)
    expect(readAppearance(root).background).toMatchObject({ intensity: 45, paused: true })
    await expect(store.replace(Buffer.from('bad file'))).rejects.toThrow()
    expect(await store.bytes(first.id)).toEqual(webp)
    const next = (await store.replace(mp4))!
    expect(next).toMatchObject({ type: 'video/mp4', intensity: 45, paused: false })
    expect(await store.bytes(first.id)).toBeUndefined()
    expect(() => store.adjust(first.id, 20, true)).toThrow()
    expect(await new BackgroundStore(root).bytes(next.id)).toEqual(mp4)
    await store.replace(null)
    expect(readAppearance(root).background).toBeUndefined()
    expect(existsSync(join(root, 'desktop-background.bin'))).toBe(false)
  })
  it('rejects malformed metadata and non-numeric opacity', () => {
    for (const v of [0, 46, 2.5, NaN, '15', {}, null]) expect(validIntensity(v)).toBe(false)
    const value = { id: 'a'.repeat(36), type: 'image/png', animated: false, intensity: 20, paused: true }
    expect(parseBackground({ ...value, url: 'unexpected' })).toEqual(value)
    for (const v of [{ type: 'text/html' }, { paused: 1 }, { intensity: 99 }, { id: '../unsafe' }])
      expect(parseBackground({ ...value, ...v })).toBeUndefined()
  })
})

describe('voice input', () => {
  it('writes correctly sized 16 kHz signed mono WAV data and bounds the input', () => {
    const audio = wav(Int16Array.from([-32768, 0, 32767]))
    expect(audio.toString('ascii', 0, 4)).toBe('RIFF')
    expect(audio.readUInt32LE(4)).toBe(audio.length - 8)
    expect(audio.readUInt32LE(24)).toBe(16000)
    expect(audio.readUInt32LE(40)).toBe(6)
    expect(audio.subarray(44)).toEqual(Buffer.from([0, 128, 0, 0, 255, 127]))
    for (const x of [[], null, Buffer.from('bad'), new Int16Array(0), new Int16Array(16000 * 62)])
      expect(() => wav(x)).toThrow()
  })
  it('rejects invalid models and never silently falls back from local to system dictation', async () => {
    const root = directory()
    const program = join(root, process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli')
    writeFileSync(program, 'unused', { mode: 0o700 })
    const model = join(root, 'test.bin')
    const engine = new LocalVoice(root, { PATH: root })
    expect(() => engine.select('../fixture.bin')).toThrow()
    writeFileSync(model, 'unsupported')
    expect(() => engine.select(model)).toThrow()
    writeFileSync(model, 'lmgg')
    expect(engine.select(model)).toEqual({ available: true, model: 'test.bin' })
    const noProgram = new LocalVoice(root, { PATH: '' })
    expect(noProgram.status()).toEqual({ available: false, model: 'test.bin' })
    await expect(noProgram.transcribe(new Int16Array(100), new AbortController().signal)).rejects.toThrow()
    expect(noProgram.select().model).toBeUndefined()
    expect(readFileSync(model, 'utf8')).toBe('lmgg')
  })
  it('keeps a reviewed terminal draft on one line and strips terminal and bidi controls', () => {
    expect(terminalDraft('   hello\r\nnext\x1b[1m\u202e!\x7f ')).toBe('hello  next [1m !')
  })
})

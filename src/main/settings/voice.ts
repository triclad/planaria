import { spawn } from 'node:child_process'
import { closeSync, lstatSync, openSync, readFileSync, readSync, renameSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { agentEnvironment } from '../agents/environment'
import { findProgram } from '../publish/commands'

/** Mono signed 16-bit 16 kHz samples. Audio is piped directly into whisper.cpp. */
export function wav(samples: unknown) {
  if (!(samples instanceof Int16Array) || !samples.length || samples.length > 16000 * 61)
    throw new Error('Invalid voice input.')
  const data = Buffer.alloc(44 + samples.byteLength)
  data.write('RIFF')
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(16000, 24)
  data.writeUInt32LE(32000, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(samples.byteLength, 40)
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(samples[i], 44 + i * 2)
  return data
}

function checkModel(path: unknown): path is string {
  if (typeof path !== 'string' || !isAbsolute(path) || !/\.bin$/i.test(path)) return false
  try {
    if (!lstatSync(path).isFile()) return false
    const file = openSync(path, 'r')
    try {
      const header = Buffer.alloc(4)
      return readSync(file, header) === 4 && header.readUInt32LE() === 0x67676d6c
    } finally { closeSync(file) }
  } catch { return false }
}

/** No arbitrary executable, path or options from the renderer. Use the app's
 * search path independent of terminal profiles and project directories. */
export class LocalVoice {
  private file: string
  private model?: string
  private program?: string
  private env: NodeJS.ProcessEnv
  constructor(root: string, env = agentEnvironment(process.env)) {
    this.file = join(root, 'voice.json')
    this.env = { PATH: env.PATH ?? env.Path, SystemRoot: env.SystemRoot, HOME: env.HOME, TEMP: env.TEMP, TMPDIR: env.TMPDIR }
    const program = findProgram('whisper-cli', env)
    if (program && !/\.(cmd|bat)$/i.test(program)) this.program = program
    try {
      const { model } = JSON.parse(readFileSync(this.file, 'utf8'))
      if (typeof model === 'string' && isAbsolute(model)) this.model = model
    } catch { /* System dictation by default. */ }
  }
  status() {
    return { available: !!this.program, model: this.model ? basename(this.model) : undefined }
  }
  select(path?: string) {
    if (path !== undefined && (!this.program || !checkModel(path))) throw new Error('Cannot load voice model.')
    writeFileSync(this.file + '.tmp', JSON.stringify({ model: path }), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    this.model = path
    return this.status()
  }
  async transcribe(samples: unknown, signal: AbortSignal): Promise<string> {
    const { model, program } = this
    const failure = new Error('Voice transcription failed.')
    if (!program || !checkModel(model) || signal.aborted) throw failure
    const input = wav(samples)
    return new Promise<string>((resolve, reject) => {
      const child = spawn(program, ['-m', model, '-l', 'auto', '-nt', '-np', '-f', '-'],
        { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, shell: false, timeout: 90000, signal, env: this.env })
      let result = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', chunk => {
        if (result.length > 16384) return
        result += chunk
        if (result.length > 16384) child.kill()
      })
      child.on('error', () => reject(failure))
      child.stdin.on('error', () => reject(failure))
      child.on('close', code => {
        if (code !== 0 || signal.aborted || result.length > 16384) reject(failure)
        else resolve(result.trim().replace(/\s*\n\s*/g, ' '))
      })
      child.stdin.end(input)
    })
  }
}

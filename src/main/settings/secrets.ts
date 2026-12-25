import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

// Keys for paid MCP servers, encrypted with a key the operating system keeps (Electron safeStorage: Keychain on macOS,
// DPAPI on Windows, the Secret Service on Linux). Only the main process reads them; the renderer can set or remove a key
// and learn whether one is saved, never read it back. Agents never see them: the spend guard sends them upstream itself.

export interface Cipher {
  available(): boolean
  encrypt(text: string): Buffer
  decrypt(data: Buffer): string
}

const name = /^[A-Za-z0-9_-]{1,40}$/

export class SecretStore {
  private dir: string
  /** `folder` keeps kinds apart: API keys in secrets/, sign-in tokens in oauth/. */
  constructor(root: string, private cipher: Cipher, folder: 'secrets' | 'oauth' = 'secrets') { this.dir = join(root, folder) }

  private file(key: string) {
    if (!name.test(key)) throw new Error('Choose an MCP server with a plain name (letters, digits, - or _).')
    return join(this.dir, key + '.bin')
  }

  has(key: string) { return existsSync(this.file(key)) }

  set(key: string, value: unknown) {
    if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\s\x00-\x1f\x7f]/.test(value.trim()))
      throw new Error('Paste the key as one line of text.')
    if (!this.cipher.available()) throw new Error('This computer offers no system keychain, so Planaria will not store the key.')
    const path = this.file(key)
    if (existsSync(this.dir) && !lstatSync(this.dir).isDirectory()) throw new Error('Check the local secrets folder.')
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const temp = join(this.dir, randomUUID() + '.tmp')
    writeFileSync(temp, this.cipher.encrypt(value.trim()), { flag: 'wx', mode: 0o600 })
    renameSync(temp, path)
  }

  get(key: string): string | undefined {
    const path = this.file(key)
    if (!existsSync(path)) return
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.size > 16384) return
    try { return this.cipher.decrypt(readFileSync(path)) } catch { return }
  }

  remove(key: string) { rmSync(this.file(key), { force: true }) }
}

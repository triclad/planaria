import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { templates } from '../src/main/domain/bootstrap'
import { starterFiles } from '../src/main/products/templates'

const name = 'Sample & 作品 "</title><script>bad()</script>'

it.each(templates)('boots $id with no install or external service', async ({ id, event }) => {
  const files = starterFiles(id, name)
  const cwd = mkdtempSync(join(tmpdir(), 'product starter-'))
  for (const [path, content] of Object.entries(files)) {
    expect(path).toMatch(/^[\w-]+\.[a-z]+$/)
    writeFileSync(join(cwd, path), content, { flag: 'wx' })
  }

  const pkg = JSON.parse(files['package.json'])
  expect(pkg.scripts).toEqual({ start: 'node server.mjs', test: 'node --test test.mjs' })
  expect(pkg.dependencies).toBeUndefined()
  expect(files['server.mjs']).toContain("const host = '127.0.0.1'")
  expect(files['app.js'] ?? files['routes.mjs']).toContain("'" + event + "'")
  for (const file of ['server.mjs', 'app.js', 'sw.js']) {
    if (files[file]) execFileSync(process.execPath, ['--check', file], { cwd })
  }
  execFileSync(process.execPath, ['--test', 'test.mjs'], { cwd })

  if (id !== 'api') {
    expect(files['index.html']).toContain('Sample &amp; 作品')
    expect(files['index.html']).not.toContain('<script>bad()')
    expect(files['app.js']).not.toContain('innerHTML')
  }

  const server = spawn(process.execPath, ['server.mjs'], { cwd, env: { PORT: '0' }, timeout: 4_000 })
  try {
    const address = await new Promise<string>((resolve, reject) => {
      server.once('error', reject)
      server.once('exit', code => reject(new Error('Server exited with code ' + code)))
      server.stdout.once('data', data => resolve(String(data).trim().split(' ').at(-1)!))
    })
    expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const response = await fetch(address, { redirect: 'error' })
    expect(response.status).toBe(200)
    if (id === 'api') expect(await response.json()).toMatchObject({ product: name })
    else expect(await response.text()).toBe(files['index.html'])
    expect((await fetch(address + '/.planaria/brief.md')).status).toBe(404)
  } finally {
    server.kill()
  }
})

it('pairs the installable web manifest, worker and local icon', () => {
  const mobile = starterFiles('mobile', name)
  const manifest = JSON.parse(mobile['manifest.webmanifest'])
  expect(manifest).toMatchObject({ name, display: 'standalone', start_url: '/' })
  expect(mobile[manifest.icons[0].src.slice(1)]).toContain('<svg')
  expect(mobile['app.js']).toContain("register('/sw.js')")
  expect(mobile['sw.js']).toContain('cache.addAll')
  expect(starterFiles('webapp', name)).not.toHaveProperty('sw.js')
})

it('rejects template names outside the built-in catalog', () => {
  expect(() => starterFiles('__proto__' as never, 'Sample')).toThrow('Unknown starter')
})

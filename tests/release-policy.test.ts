import { createHash, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { load } from 'js-yaml'
import { describe, expect, it, vi } from 'vitest'
import { trialServices, type TrialRequest } from '../src/main/domain/account-trial'
import { automaticPassed, checkCandidate, checkWalk, languages, packageFolder, releaseBlockers, releaseSteps, requiredCases,
  summary, testInputs, type Candidate, type Report } from '../scripts/release-policy.mjs'
import { trialEnvironment, trialOptions, withLock } from '../scripts/assisted-trial.mjs'
import { registrationLab } from '../scripts/registration-lab.mjs'
import { releasePage } from '../scripts/release-page.mjs'
import { offer } from '../src/main/updates/feed'
import { desktopRelease } from '../scripts/desktop-updates.mjs'
import { downloadAddress, stagedDownload, validateDownload, verifyDownload } from '../scripts/mac-download.mjs'

const sha = (label: string) => createHash('sha256').update(label).digest('hex')
const candidate: Candidate = { version: '0.1.0', packageSha256: sha('dmg'), appSha256: sha('app'), sourceSha256: sha('sources'), notarized: true }
function evidence(): Report {
  const { version, packageSha256, appSha256 } = candidate
  const request: TrialRequest = { version, packageSha256, appSha256, startedAt: 30, nonce: randomUUID(), kind: 'assisted', services: [...trialServices] }
  return { schema: 1, runId: randomUUID(), startedAt: 10, completedAt: 20, candidate, suiteSha256: sha('tests'),
    steps: releaseSteps.map(id => id === 'tests' ? { id, ok: true, cases: 24, skipped: 2 } : { id, ok: true, cases: requiredCases(id) }),
    assisted: { request, receipt: { ...request, completedAt: 40, results: request.services.map(id => ({ id, inventory: 'visible' })) } } }
}

describe('local creation and the handoff boundary', () => {
  it('creates a fresh identity on each run and requires registration and confirmation before login', async () => {
    const lab = await registrationLab()
    try {
      await expect(lab.signIn('github')).rejects.toThrow()
      for (const id of ['gcp', 'github', 'cloudflare'] as const) {
        await lab.register(id)
        expect(await lab.signIn(id)).toBe(lab.accounts[id])
        expect(await lab.signIn(id)).toBe(lab.accounts[id])
      }
    } finally { await lab.close() }
    const another = await registrationLab()
    try {
      expect(another.accounts.github).not.toBe(lab.accounts.github)
      await expect(another.signIn('github')).rejects.toThrow()
    } finally { await another.close() }
  })
  it('runs the real window without inherited cloud credentials, test browsers, shell overrides or debuggers', () => {
    const base = join(tmpdir(), 'acceptance')
    const env = trialEnvironment(base, { HOME: '/personal', PATH: '/untrusted', LANG: 'zh_CN.UTF-8', GH_TOKEN: 'private',
      GOOGLE_APPLICATION_CREDENTIALS: '/personal/key', NODE_OPTIONS: '--inspect', ELECTRON_RUN_AS_NODE: '1', PLANARIA_CHROME: '/custom' })
    expect(env.HOME).toBe(join(base, 'home'))
    expect(env.LANG).toBe('zh_CN.UTF-8')
    expect(JSON.stringify(env)).not.toMatch(/personal|untrusted|private|inspect|custom|ELECTRON/)
    expect(trialOptions().services).toEqual(trialServices)
    expect(trialOptions('group-1', 'ga4,github').services).toEqual(['gcp', 'github', 'ga4'])
    expect(() => trialOptions('../personal')).toThrow()
    expect(() => trialOptions('qa', '')).toThrow()
    expect(() => trialOptions('qa', 'github,github')).toThrow()
  })
  it('fails closed on overlapping runs and releases the lock on error', () => {
    const root = mkdtempSync(join(tmpdir(), 'trial-lock-'))
    try {
      expect(() => withLock(root, () => withLock(root, () => {}))).toThrow(/Another/)
      expect(existsSync(join(root, '.verification-lock'))).toBe(false)
      expect(withLock(root, () => 'ok')).toBe('ok')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
})

describe('versioned Mac acceptance', () => {
  it('requires a fresh verification when the menu audio and background checks change', () => {
    const root = mkdtempSync(join(tmpdir(), 'planaria-suite-'))
    try {
      mkdirSync(join(root, 'tests'))
      cpSync('vitest.config.mts', join(root, 'vitest.config.mts'))
      cpSync('scripts', join(root, 'scripts'), { recursive: true })
      const before = testInputs(root)
      writeFileSync(join(root, 'scripts', 'media-check.mjs'), '// changed test')
      expect(testInputs(root)).not.toBe(before)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('accepts only a matching package, application and working sources in a local output directory', () => {
    const check = (over: Partial<Candidate>) => checkCandidate({ ...candidate, ...over }, candidate.version,
      candidate.sourceSha256, candidate.packageSha256, candidate.appSha256)
    expect(check({})).toEqual(candidate)
    for (const field of ['appSha256', 'sourceSha256', 'packageSha256']) expect(() => check({ [field]: sha('other') })).toThrow()
    expect(() => check({ version: '0.2.0' })).toThrow()
    expect(packageFolder('dist/preview-1.2')).toBe('dist/preview-1.2')
    for (const path of ['/private', 'dist/../home', 'dist/.', 'dist/a/b', 'dist/..']) expect(() => packageFolder(path)).toThrow()
  })
  it('requires complete, distinct UI checks in every language and the paired workbench walk', () => {
    const rows = Array.from({ length: 5 }, (_, i) => 'PASS  case ' + i)
    for (const lang of languages) {
      const id = 'registration-' + lang
      expect(() => checkWalk(id, rows.join('\n'))).not.toThrow()
      expect(() => checkWalk(id, rows.slice(1).join('\n'))).toThrow()
      expect(() => checkWalk(id, rows.map(() => rows[0]).join('\n'))).toThrow()
      expect(() => checkWalk(id, [...rows, 'FAIL  late error'].join('\n'))).toThrow()
    }
    const updates = Array.from({ length: 7 }, (_, i) => 'PASS  updates ' + i)
    const enrollment = Array.from({ length: 18 }, (_, i) => 'PASS  enrollment ' + i)
    const browser = Array.from({ length: 12 }, (_, i) => 'PASS  browser ' + i)
    const signin = Array.from({ length: 12 }, (_, i) => 'PASS  signin ' + i)
    const menu = Array.from({ length: 8 }, (_, i) => 'PASS  menu ' + i)
    const terminal = Array.from({ length: 8 }, (_, i) => 'PASS  terminal ' + i)
    for (const lang of languages) {
      expect(() => checkWalk('updates-' + lang, updates.join('\n'))).not.toThrow()
      expect(() => checkWalk('updates-' + lang, updates.slice(1).join('\n'))).toThrow()
      expect(() => checkWalk('enrollment-' + lang, enrollment.join('\n'))).not.toThrow()
      expect(() => checkWalk('enrollment-' + lang, enrollment.slice(1).join('\n'))).toThrow()
      expect(() => checkWalk('browser-' + lang, browser.join('\n'))).not.toThrow()
      expect(() => checkWalk('browser-' + lang, browser.slice(1).join('\n'))).toThrow()
      expect(() => checkWalk('signin-' + lang, signin.join('\n'))).not.toThrow()
      expect(() => checkWalk('signin-' + lang, signin.slice(1).join('\n'))).toThrow()
      expect(() => checkWalk('menu-' + lang, menu.join('\n'))).not.toThrow()
      expect(() => checkWalk('menu-' + lang, menu.slice(1).join('\n'))).toThrow()
      expect(() => checkWalk('terminal-' + lang, terminal.join('\n'))).not.toThrow()
      expect(() => checkWalk('terminal-' + lang, terminal.slice(1).join('\n'))).toThrow()
    }
    expect(() => checkWalk('workbench', 'PASS · window')).not.toThrow()
    expect(() => checkWalk('workbench', 'PASS  case 1')).toThrow()
    for (const [id, total] of [['launch', 17], ['domain', 10], ['guided', 17]] as const) {
      const lines = Array.from({ length: total }, (_, i) => 'PASS  ' + id + ' ' + i)
      expect(() => checkWalk(id, lines.join('\n'))).not.toThrow()
      expect(() => checkWalk(id, lines.slice(1).join('\n'))).toThrow()
      expect(() => checkWalk(id, [...lines, 'FAIL  real     late error'].join('\n'))).toThrow()
    }
    expect(() => checkWalk('registration-unexpected', rows.join('\n'))).toThrow()
    expect(releaseSteps.reduce((total, step) => total + (/-zh-|-en$/.test(step) ? requiredCases(step) : 0), 0)).toBe(336)
  })
  it('blocks every missing, failed, incomplete or reordered step and future completions', () => {
    expect(automaticPassed(evidence(), candidate, 50)).toBe(true)
    for (const id of releaseSteps) {
      const report = evidence()
      const row = report.steps.find(step => step.id === id)!
      row.ok = false
      expect(releaseBlockers(report, candidate, 50)).toContain('automatic-checks')
      row.ok = true
      row.cases = 0
      expect(automaticPassed(report, candidate, 50)).toBe(false)
      report.steps.splice(report.steps.indexOf(row), 1)
      expect(automaticPassed(report, candidate, 50)).toBe(false)
    }
    const report = evidence()
    expect(automaticPassed(report, candidate, 19)).toBe(false)
    expect(automaticPassed(report, { ...candidate, packageSha256: sha('other') }, 50)).toBe(false)
    report.steps.reverse()
    expect(automaticPassed(report, candidate, 50)).toBe(false)
    expect(releaseBlockers(undefined, { ...candidate, notarized: false })).toEqual(['automatic-checks', 'apple-notarization', 'assisted-verification'])
  })
  it('makes an offline report that keeps simulation coverage and live checks separate', () => {
    const report = evidence()
    const file = 'dist/preview/mac-package.json'
    const accepted = releasePage(report, file)
    expect(accepted).toContain('381 / 381')
    expect(accepted).toContain('<th>AI 与浏览器</th>')
    expect(accepted).toContain('<th>AI 创建账号</th>')
    expect(accepted).toContain('input[value="5"]:checked~.gallery figure:nth-child(6)')
    expect(accepted).toContain('<th>菜单</th>')
    expect(accepted).toContain('<th>登录与窗口</th>')
    expect(accepted).toContain('<th>终端</th>')
    expect(accepted).toContain('5 / 5')
    expect(accepted).toContain('检查通过，等待发布负责人复核')
    expect(accepted).not.toContain(report.assisted!.request.nonce)
    expect(accepted).not.toMatch(/<script|<iframe|<form|https?:\/\//i)
    delete report.assisted
    const blocked = releasePage(report, file)
    expect(blocked).toContain('暂不可公开发布')
    expect(blocked).toContain('0 / 5')
    expect(blocked.match(/>待验收</g)).toHaveLength(5)
    expect(blocked).toContain('pnpm qa:assist --manifest=' + file + ' --plan')
  })
  it('never substitutes a simulation, stale receipt, another image or a saved login for assisted acceptance', () => {
    const report = evidence()
    expect(releaseBlockers(report, candidate, 50)).toEqual([])
    expect(releaseBlockers({ ...report, assisted: undefined }, candidate, 50)).toEqual(['assisted-verification'])
    const adHoc = { ...candidate, notarized: false }
    expect(releaseBlockers({ ...report, candidate: adHoc }, adHoc, 50)).toEqual(['apple-notarization'])
    for (const over of [{ kind: 'sandbox' }, { startedAt: 19 }, { packageSha256: sha('other') }, { appSha256: sha('altered') },
      { version: '0.1.2' }, { user: 'private@example.invalid' }]) {
      const { request, receipt } = report.assisted!
      const changed = { ...report, assisted: { request: { ...request, ...over }, receipt: { ...receipt, ...over } } }
      expect(releaseBlockers(changed, candidate, 50)).toContain('assisted-verification')
    }
    expect(releaseBlockers(report, candidate, 39)).toContain('assisted-verification')
    const { request, receipt } = report.assisted!
    request.services = receipt.services = ['gcp']
    receipt.results = [{ id: 'gcp', inventory: 'empty' }]
    expect(releaseBlockers(report, candidate, 50)).toEqual(['all-five-services', 'resource-visibility'])
    expect(summary(report, candidate)).toContain('暂无可见资源')
    expect(summary(report, candidate)).not.toContain(request.nonce)
  })
})

describe('download promotion', () => {
  const url = 'https://downloads.example.invalid/client.dmg'
  it('keeps other platforms untouched and refuses unverified URLs, checksums or extra private fields', () => {
    const before = { windows: { url: '' }, linux: { url: '' }, updating: true }
    const { proof, release } = stagedDownload(before, url, 1234567, evidence())
    expect(release).toMatchObject({ ...before, updating: false, url, sha256: candidate.packageSha256, version: candidate.version })
    expect(() => validateDownload(release, proof)).not.toThrow()
    expect(() => validateDownload({ url: '' })).not.toThrow()
    expect(() => validateDownload(release)).toThrow()
    for (const over of [{ url: 'https://other.example.invalid/client.dmg' }, { sha256: sha('other') }, { version: '0.0.0' }, { size: '10 MB' }])
      expect(() => validateDownload({ ...release, ...over }, proof)).toThrow()
    expect(() => validateDownload(release, { ...proof, email: 'private' })).toThrow()
    expect(() => validateDownload(release, { ...proof, report: { ...proof.report, user: 'private' } })).toThrow()
    const blocked = evidence()
    delete blocked.assisted
    expect(() => stagedDownload(before, url, 1234567, blocked)).toThrow()
  })
  it('binds the app update ZIP to the accepted Mac download and desktop feed', () => {
    const report = evidence()
    const update = { size: 654, sha512: createHash('sha512').update('zip').digest('base64') }
    report.candidate = { ...candidate, update }
    const url = 'https://downloads.planaria.dev/0.1.0/Planaria-0.1.0-arm64.dmg'
    const zip = url.replace(/dmg$/, 'zip')
    const { proof, release } = stagedDownload({ windows: { url: '' } }, url, 1234567, report)
    const asset = { ...update, version: '0.1.0', url: zip }
    expect(proof.updateUrl).toBe(zip)
    expect(release.update).toEqual(asset)
    expect(offer(release, '0.0.9', 'mac')).toMatchObject({ asset, state: { stage: 'available' } })
    expect(offer(release, '0.1.0', 'mac').state.stage).toBe('current')
    expect(offer(release, '0.0.9', 'windows').state.stage).toBe('paused')
    for (const other of [undefined, { ...asset, size: 655 }, { ...asset, version: '0.0.9' },
      { ...asset, sha512: createHash('sha512').update('different').digest('base64') },
      { ...asset, url: zip.replace('downloads.', 'dl.') }, { ...asset, token: 'private' }])
      expect(() => validateDownload({ ...release, update: other }, proof)).toThrow()
    expect(() => stagedDownload({}, url, 1234567, report, zip.replace('downloads.planaria.dev', 'example.org'))).toThrow()
    expect(() => stagedDownload({}, url, 1234567, report, zip + '?param=test')).toThrow()
  })
  it('makes isolated Windows and Linux metadata from exact release artifacts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'planaria-test-update-files-'))
    const base = 'https://downloads.planaria.dev/test/'
    try {
      const paths = ['Planaria-Setup-0.1.0-x64.exe', 'Planaria-0.1.0-amd64.deb', 'Planaria-0.1.0-x86_64.AppImage']
      for (const name of paths) writeFileSync(join(dir, name), name)
      const windows = await desktopRelease('windows', dir, '0.1.0', base)
      const linux = await desktopRelease('linux', dir, '0.1.0', base)
      const release = { url: '', ...windows, ...linux }
      validateDownload(release)
      for (const [i, system] of (['windows', 'deb', 'appimage'] as const).entries()) {
        const name = paths[i]
        expect(offer(release, '0.0.9', system).asset).toEqual({ url: base + name, version: '0.1.0', size: name.length,
          sha512: createHash('sha512').update(name).digest('base64') })
      }
      await expect(desktopRelease('linux', dir, '0.1.0', 'https://example.org/')).rejects.toThrow()
      await expect(desktopRelease('windows', dir, '0.1.0', base + '?secret=/')).rejects.toThrow()
      expect(() => validateDownload({ ...release, windows: { ...(windows.windows as object), version: '1.2.3' } })).toThrow()
      expect(() => validateDownload({ ...release, update: {} })).toThrow()
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('compares actual remote bytes without redirects, query secrets or inherited credentials', async () => {
    const get = vi.fn(async () => new Response('dmg'))
    await verifyDownload(url, 3, sha('dmg'), get)
    expect(get).toHaveBeenCalledWith(url, expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
    await expect(verifyDownload(url, 2, sha('dmg'), get)).rejects.toThrow()
    await expect(verifyDownload(url, 3, sha('abc'), get)).rejects.toThrow()
    await expect(verifyDownload(url, 3, sha('dmg'), async () => new Response('blocked', { status: 401 }))).rejects.toThrow()
    for (const address of ['http://example.invalid/a.dmg', url + '?token=private', url + '#other',
      'https://example.invalid/login', 'https://user:secret@example.invalid/a.dmg']) expect(() => downloadAddress(address)).toThrow()
  })
  it('tests pull requests locally and uploads only named evidence for the Mac build', () => {
    for (const workflow of ['ci', 'build-mac', 'site']) {
      const yaml = readFileSync('.github/workflows/' + workflow + '.yml', 'utf8')
      expect(load(yaml)).toHaveProperty('jobs')
      expect(yaml).toContain(workflow === 'ci' ? 'node scripts/infrastructure-walk.mjs' :
        workflow === 'build-mac' ? 'pnpm qa:verify' : 'node scripts/mac-download.mjs')
      expect(yaml).not.toMatch(/pnpm qa:assist|--stage-url|verification\/screenshots/)
      if (workflow === 'ci') expect(yaml).not.toContain('macos-') // the owner runs Mac checks on a Mac, not on Actions
    }
  })
})

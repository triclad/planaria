// Release evidence is deliberately small. Only the automatic runner and the dedicated account window write it.
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { validIntegrity } from '../src/main/domain/update-asset.ts'
import { trialServices, validReceipt, validTrial } from '../src/main/domain/account-trial.ts'

export const languages = ['zh-CN', 'zh-TW', 'en']
export const flows = { registration: 5, checklist: 14, infrastructure: 18, terminal: 8, updates: 7, menu: 8, signin: 12, enrollment: 18, browser: 12, panes: 10 }
/** Walked once, in the language of the script: the workbench in all three, then an idea to a public site, a domain, and
 * a guided first setup. The outside services in them are stand-ins. scripts/real-launch.mjs is the one without any. */
export const single = { workbench: 1, launch: 17, domain: 10, guided: 17 }
export const releaseSteps = ['typecheck', 'tests', 'mac-image', 'mac-signature', 'assisted-startup',
  ...languages.flatMap(language => Object.keys(flows).map(key => key + '-' + language)), ...Object.keys(single)]
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const stamp = value => Number.isSafeInteger(value) && value > 0
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)
export const hashFile = file => createHash('sha256').update(readFileSync(file)).digest('hex')

export function packageFolder(path) {
  if (typeof path !== 'string' || !/^dist(?:\/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,90})?$/.test(path))
    throw new Error('Use dist or a named folder under dist.')
  return path
}

/** Include new, uncommitted files. Never walk a profile or an output directory. */
function fingerprint(root, paths) {
  const hash = createHash('sha256')
  const add = path => {
    const file = join(root, path)
    const stat = lstatSync(file)
    if (stat.isDirectory()) {
      for (const name of readdirSync(file).sort()) {
        if (!['.DS_Store', '__pycache__', '.pytest_cache', '.git'].includes(name)) add(path + '/' + name)
      }
    } else if (stat.isFile()) hash.update(path + '\0' + hashFile(file) + '\n')
    else throw new Error('Unsupported build input.')
  }
  for (const path of paths) add(path)
  return hash.digest('hex')
}

export function buildInputs(root = '.') {
  return fingerprint(root, ['package.json', 'pnpm-lock.yaml', 'electron-builder.yml', 'electron.vite.config.ts', 'tsconfig.json',
    'src', 'resources', 'NOTICE.md', 'vendor/launchkit', 'scripts/check-contents.mjs', 'scripts/readable-code.mjs', 'scripts/pack-mac.mjs', 'scripts/pack-launchkit.mjs', 'scripts/mac-signing.mjs'])
}

export function testInputs(root = '.') {
  return fingerprint(root, ['tests', 'vitest.config.mts', ...['release-check', 'release-policy', 'release-page', 'check-mac', 'assisted-trial',
    'mac-download', 'desktop-updates', 'drive-app', 'linked-chrome', 'registration-lab', 'enrollment-cases', 'infrastructure-walk', 'workbench-walk', 'terminal-walk', 'updates-walk', 'menu-walk', 'media-check', 'panes-walk', 'extensions-walk', 'signin-walk', 'browser-walk', 'browser-extension-fixture',
    'walkthrough', 'domain-walk', 'guided-walk', 'test-keychain'].map(name => 'scripts/' + name + '.mjs'), 'scripts/guided-stand-ins'])
}

export function requiredCases(step) {
  return single[step] ?? flows[step.split('-')[0]] ?? 1
}
export function checkWalk(step, output) {
  if (!releaseSteps.includes(step) || !Object.hasOwn(single, step) && !Object.hasOwn(flows, step.split('-')[0]))
    throw new Error('Unknown UI check.')
  const rows = output.trim().split(/\r?\n/)
  const pass = rows.filter(line => line.startsWith(step === 'workbench' ? 'PASS · ' : 'PASS  '))
  if (rows.some(line => /^FAIL\b/.test(line.trim())) || pass.some(line => !line.slice(6).trim()) || pass.length !== requiredCases(step) || new Set(pass).size !== pass.length)
    throw new Error('Incomplete acceptance evidence for ' + step)
}

export function versionOf() { return JSON.parse(readFileSync('package.json', 'utf8')).version }
export function checkCandidate(meta, version, sourceSha256, packageSha256, appSha256) {
  if (!meta || meta.version !== version || !digest(packageSha256) || !digest(appSha256) || !digest(sourceSha256) ||
    typeof meta.notarized !== 'boolean' || meta.packageSha256 !== packageSha256 || meta.appSha256 !== appSha256 ||
    meta.sourceSha256 !== sourceSha256) throw new Error('The candidate or build inputs changed. Build and test again.')
  if (meta.update !== undefined && (!validIntegrity(meta.update) || Object.keys(meta.update).length !== 2))
    throw new Error('Invalid update package information.')
  return { version, sourceSha256, packageSha256, appSha256, notarized: meta.notarized, ...(meta.update ? { update: meta.update } : {}) }
}

export function automaticPassed(report, candidate, now = Date.now()) {
  if (!candidate || Object.keys(candidate).length !== (candidate.update ? 6 : 5) ||
    candidate.update && (!validIntegrity(candidate.update) || Object.keys(candidate.update).length !== 2) || ![candidate.sourceSha256, candidate.packageSha256, candidate.appSha256].every(digest) ||
    typeof candidate.notarized !== 'boolean' || !report || report.schema !== 1 || !same(report.candidate, candidate) ||
    !digest(report.suiteSha256) || typeof report.runId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(report.runId) ||
    !stamp(report.startedAt) || !stamp(report.completedAt) || report.completedAt < report.startedAt || report.completedAt > now ||
    !Array.isArray(report.steps) || report.steps.length !== releaseSteps.length ||
    Object.keys(report).some(k => !['schema', 'candidate', 'suiteSha256', 'runId', 'startedAt', 'completedAt', 'steps', 'assisted'].includes(k))) return false
  return releaseSteps.every((step, i) => {
    const result = report.steps[i]
    if (result?.id !== step || result.ok !== true) return false
    return step === 'tests' ? stamp(result.cases) && Number.isSafeInteger(result.skipped) && result.skipped >= 0 &&
      Object.keys(result).length === 4 : result.cases === requiredCases(step) && Object.keys(result).length === 3
  })
}

export function releaseBlockers(report, candidate, now = Date.now()) {
  const blockers = []
  if (!automaticPassed(report, candidate, now)) blockers.push('automatic-checks')
  if (candidate?.notarized !== true) blockers.push('apple-notarization')
  const request = report?.assisted?.request
  const receipt = report?.assisted?.receipt
  if (!validTrial(request) || Object.keys(report.assisted).length !== 2 || request.kind !== 'assisted' || request.startedAt < report.completedAt ||
    request.version !== candidate?.version || request.appSha256 !== candidate?.appSha256 ||
    request.packageSha256 !== candidate?.packageSha256 || !validReceipt(receipt, request, now)) {
    blockers.push('assisted-verification')
  } else {
    if (!same(request.services, trialServices)) blockers.push('all-five-services')
    if (receipt.results.some(row => row.inventory === 'empty')) blockers.push('resource-visibility')
  }
  return blockers
}

export const reasons = {
  'automatic-checks': '本轮自动检查未全部通过，或安装包已变化。',
  'apple-notarization': '等待 Developer ID 签名、Apple 公证和 Gatekeeper 验证。',
  'assisted-verification': '等待此安装包的专用测试账号验收。模拟注册无法替代这一步。',
  'all-five-services': '本轮只验收了部分服务。请用同一安装包核对全部五项。',
  'resource-visibility': '登录已核对，但部分账号没有可见资源。需要用已有样例资源验证读取。'
}

export function summary(report, candidate) {
  const blockers = releaseBlockers(report, candidate)
  const lines = ['# Planaria · ' + candidate.version + ' 发布验收', '',
    '**' + (blockers.length ? '暂不可公开发布' : '检查通过，可交由发布负责人复核') + '**', '',
    '本次安装包 SHA-256 为 `' + candidate.packageSha256 + '`。', '',
    ...(candidate.update ? ['应用内更新 ZIP 的 SHA-512 为 `' + candidate.update.sha512 + '`。', ''] : []),
    ...blockers.map(reason => '- ' + reasons[reason]), '',
    '## 自动检查', '', '| 项目 | 状态 | 场景数 |', '| --- | --- | --- |']
  for (const id of releaseSteps) {
    const row = report.steps.find(item => item.id === id)
    lines.push('| ' + id + ' | ' + (row?.ok ? '通过' : row ? '失败' : '未执行') + ' | ' + (row?.ok ? row.cases + (row.skipped ? '，另有 ' + row.skipped + ' 项跳过' : '') : '—') + ' |')
  }
  lines.push('', '自动注册只使用本地临时账号。三个身份覆盖五项服务。所有服务响应、邮件、网页登录和 AI 都由本机测试程序模拟。', '',
    '## 半托管验收', '')
  if (blockers.includes('assisted-verification')) lines.push('尚无本轮有效的实测结果。')
  else {
    const labels = { visible: '已核对并列出资源', partial: '已核对，资源清单不完整', empty: '已核对，暂无可见资源' }
    for (const row of report.assisted.receipt.results) lines.push('- ' + row.id + ' · ' + labels[row.inventory])
  }
  lines.push('', '报告不包含账号、验证码、令牌或资源标识。验收过程不会上传安装包，也不会改动公开下载链接。', '')
  return lines.join('\n')
}

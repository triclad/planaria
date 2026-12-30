// Offline, script-free reading copy. Only the local test drivers’ fixed screenshots can be embedded.
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { automaticPassed, flows, languages, reasons, releaseBlockers, single } from './release-policy.mjs'
import { trialServices } from '../src/main/domain/account-trial.ts'

const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const names = { gcp: 'Google Cloud', cloudflare: 'Cloudflare', github: 'GitHub', firebase: 'Firebase', ga4: 'Google Analytics 4' }
const languagesText = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', en: 'English' }
const inventoryText = { visible: '已核对资源', partial: '已读取部分资源', empty: '已连接，暂无资源' }

// Each gallery has its own radio group. Never load files from assisted or personal profile sessions.
const setupFrames = [
  ['workbench/01-start', '创建档案', '打开应用就能看到本机检测。创建档案或从左侧打开已有档案。'],
  ['workbench/01-profile-start', '本机检测', '在同一窗口查看工具、读取档案登录或请求 AI 协助。'],
  ['checklist-zh-CN/01-local-identity', '查看本机账号', '查看系统登录名不会把该账号关联到新档案。'],
  ['checklist-zh-CN/02-manual-continue', '手动继续', '账号未全部通过也能创建或导入程序，未验证的状态保持不变。'],
  ['checklist-zh-CN/12-verified-accounts', '账号全绿', '所选账号已验证。没有选择默认项目，发布前仍需核对具体项目。']
]
const profileFrames = [
  ['workbench/02-existing-profiles', '选择档案', '首页、左栏列表和最左侧共用档案头像。悬停在头像上可查看名称。'],
  ['workbench/01-second-profile', '切到 SD', '直接点最左侧的 SD。头像外圈和左侧竖线标明当前档案，账号列表只显示这个档案的状态。'],
  ['workbench/01-collapsed-profile', '收起后切换', '在收起导航的情况下切回 PH，切换后仍能看到当前档案的标识。'],
  ['workbench/02-first-profile', '切回 PH', '展开导航，核对档案名称、账号和任务标签。普通终端在原档案中保留。'],
  ['workbench/01-many-profiles', '多档案', '最小窗口中有 32 个档案。当前档案会滚到可见位置，窗口重新获得焦点时保留手动滚动的位置。'],
  ['workbench/03-empty', '接入账号', '选择服务，再选择连接已有账号或用 AI 创建账号。下方的 Skills 用于执行所选任务。'],
  ['workbench/01-needs-review', '待核对', '在账号工作台筛选需要复核的连接，也可按登录授权、API 密钥、MCP 或资源清单查看。']
]
const menuFrames = [
  ['menu-zh-CN/06-command-menu', '命令菜单', '点左上角的 Planaria，或在 Mac 按 ⌘K。输入工具名称可以查找命令。'],
  ['menu-zh-CN/07-shortcuts', '键盘快捷键', '当前平台的组合键与可用条件。此处使用浅色主题和最小窗口。'],
  ['menu-zh-CN/01-profile-icons', '服务图标', '本机检测、账号工作台和更新中心共用图标。账号状态另行标注。']
]
const browserFrames = [
  ['browser-zh-CN/01-choose', '补绑 Chrome', '在原档案选择一份 Chrome 个人资料。已有的程序和服务账号保留。'],
  ['browser-zh-CN/07-missing', '当前档案缺少扩展', '即使另一份 Chrome 个人资料已经安装扩展，当前档案也不能发送任务。'],
  ['browser-zh-CN/09-outdated', '扩展需要更新', '从商店返回后自动检查版本。低于 1.0.36 时无法发起核对。'],
  ['browser-zh-CN/02-account', '检查登录和安装状态', '使用模拟的 CLI 账号和扩展安装记录。扩展中的登录账号需要本人核对。'],
  ['browser-zh-CN/03-confirmed', '保存绑定', '保存后仍要单独确认启动。此处测试取消，不会向模型发请求。'],
  ['browser-zh-CN/08-disabled', '绑定后停用扩展', '发送前再次检查，发现扩展已停用。本次没有请求订阅额度，也没有启动 Claude 会话。'],
  ['browser-zh-CN/04-managed', '受管模式', '需要限制在一个已授权页面时，使用 Planaria 扩展。'],
  ['browser-zh-CN/05-organization', '组织发生变化', '切回原登录或确认更换绑定，之后才能再次启动。'],
  ['browser-zh-CN/06-unavailable', 'Chrome 登录变化', 'Chrome 个人资料里的账号发生变化，重新绑定前禁止启动。']
]
const signinFrames = [
  ['signin-zh-CN/01-assistant-login', '助手未登录', '区分助手与服务的登录状态。可在当前档案登录助手、切换助手或直接连接服务。'],
  ['signin-zh-CN/02-session-controls', '任务窗口', '关闭运行中的任务前会先询问。最小化可保留任务，放大后可还原。'],
  ['signin-zh-CN/03-device', '设备验证', '示例使用虚构的设备码。实际使用时，在浏览器里完成 GitHub 验证。'],
  ['signin-zh-CN/04-parked', '后台等待', '最小化登录窗口后可以继续其他工作，在底部查看验证进度。'],
  ['signin-zh-CN/05-verified', '自动复查', '模拟服务确认登录后，应用自动核对账号并读取资源，不指定默认项目。'],
  ['signin-zh-CN/06-workbench-account', '工作台核对账号', '助手未登录时可直接进入服务设置。切换助手保留原任务。']
]
const terminalFrames = [
  ['terminal-zh-CN/02-local-terminal', '本机命令', '在侧栏点「终端」，可以直接运行 Git 和 Node.js 命令。收起后会保留会话。'],
  ['terminal-zh-CN/01-profile-terminal', '档案检查', '在档案内运行快捷检查。结果显示在独立的标签里，原有命令行仍保留。'],
  ['terminal-zh-CN/02-repository-terminal', '仓库状态', '打开程序后，新终端从仓库目录启动。这里展示 Git 报告的未跟踪文件。']
]
const updateFrames = [
  ['updates-zh-CN/01-available', '更新提醒', '使用模拟版本清单检查应用、AI 工具和 SDK。图中的版本和文件大小仅用于演练。'],
  ['updates-zh-CN/02-review', '确认命令', '安装前核对命令与影响范围。验收仅更新临时目录中的模拟工具。'],
  ['updates-zh-CN/03-restart', '重启确认', '模拟下载完成后的确认界面。可以取消，继续使用当前版本。验收不会替换电脑上的应用。']
]
const enrollmentFrames = [
  ['enrollment-zh-CN/01-enrollment-plan', '确认范围', '选择服务与助手。独立演练使用临时账号，不会改变真实连接。'],
  ['enrollment-zh-CN/02-rehearsal', '完成演练', '测试身份通过邮箱确认和授权后读取资源。演练结束后清理。'],
  ['enrollment-zh-CN/03-device-handoff', '等待本人操作', '用本地服务模拟设备码验证。授权完成后自动继续下一项。'],
  ['enrollment-zh-CN/04-resources-ready', '核对结果', '三个隔离服务都返回了资源。这里展示的是模拟结果，不计入官网账号验收。']
]
const registrationFrames = [
  ['registration-zh-CN/01-trial', '开始验收', '从新的测试档案开始，逐项检查服务状态。'],
  ['registration-zh-CN/02-handoff', '注册接手', '注册和登录分开进行。完成服务商要求的验证后，回到原步骤。'],
  ['registration-zh-CN/03-verified', '核对资源', '三个模拟身份对应五项服务。Firebase 和 GA4 各自核对访问权限。'],
  ['registration-zh-CN/04-recorded', '确认记录', '这里显示的是本地模拟回执，不计入真实账号验收。']
]
function gallery(folder, run, prefix, title, frames) {
  if (!folder || !/^[a-f0-9-]{36}$/.test(run)) return ''
  const cards = []
  for (const [file, label, hint] of frames) {
    const path = join(folder, 'screenshots', run, file + '.png')
    if (!existsSync(path) || !lstatSync(path).isFile() || lstatSync(path).size > 2000000) return ''
    const png = readFileSync(path)
    if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return ''
    cards.push('<figure><img alt="' + title + ' · ' + label + '" src="data:image/png;base64,' +
      png.toString('base64') + '"><figcaption>' + hint + '</figcaption></figure>')
  }
  return '<section><h2>' + title + '</h2><p>下图来自安装包的真实界面。账号和资源均为本地模拟数据。</p><fieldset><legend>选择步骤</legend>' +
    frames.map(([, label], i) => '<input type="radio" id="' + prefix + i + '" name="' + prefix + '" value="' + i + '"' + (!i ? ' checked' : '') +
      '><label for="' + prefix + i + '">' + label + '</label>').join('') + '<div class="gallery">' + cards.join('') + '</div></fieldset></section>'
}

const maxFrames = Math.max(...[setupFrames, profileFrames, menuFrames, browserFrames, signinFrames, terminalFrames, updateFrames, registrationFrames, enrollmentFrames].map(group => group.length))
const selectedFrames = Array.from({ length: maxFrames }, (_, i) =>
  'input[value="' + i + '"]:checked~.gallery figure:nth-child(' + (i + 1) + ')').join(',')

export function releasePage(report, manifest, folder) {
  const candidate = report.candidate
  const blocked = releaseBlockers(report, candidate)
  const automatic = automaticPassed(report, candidate)
  const passed = id => report.steps.find(row => row.id === id && row.ok)?.cases ?? 0
  const tests = report.steps.find(row => row.id === 'tests')
  const results = blocked.includes('assisted-verification') ? [] : report.assisted.receipt.results
  const count = languages.reduce((n, lang) => n + Object.keys(flows).reduce((a, f) => a + passed(f + '-' + lang), 0), Object.keys(single).reduce((n, id) => n + passed(id), 0))
  const total = Object.values(flows).reduce((n, value) => n + value, 0) * languages.length + Object.values(single).reduce((n, value) => n + value, 0)
  const status = id => passed(id) ? '<span class="ok">通过</span>' : '<span class="pending">未通过或未执行</span>'
  const metric = (label, value, caption) => '<div class="metric">' + label + '<b>' + value + '</b><small>' + caption + '</small></div>'
  const when = new Date(report.completedAt ?? report.startedAt).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
  const ui = languages.map(lang => '<tr><th scope="row">' + languagesText[lang] + '</th>' +
    Object.entries(flows).map(([flow, total]) => '<td>' + passed(flow + '-' + lang) + ' / ' + total + '</td>').join('') + '</tr>').join('')
  const services = trialServices.map(id => {
    const item = results.find(row => row.id === id)
    return '<li><span>' + names[id] + '</span><span class="' + (item && item.inventory !== 'empty' ? 'ok' : 'pending') + '">' +
      (item ? inventoryText[item.inventory] : '待验收') + '</span></li>'
  }).join('')
  const command = ' --manifest=' + esc(manifest)
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Planaria · ${esc(candidate.version)} 发布验收</title>
<style>
*{box-sizing:border-box}body{background:#f3f5f7;color:#192438;font:15px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;margin:0}
main{width:min(100% - 48px,1000px);margin:0 auto 56px}header,footer,.title,li{display:flex;justify-content:space-between;align-items:center;gap:14px}
header{padding:30px 0 20px;font-size:17px;font-weight:650}header b{font-size:21px;letter-spacing:-.6px}time,small{font-size:13px;font-weight:450;color:#617087}
section,.hero{border-radius:18px;padding:28px 30px;margin-bottom:18px;background:#fff;border:1px solid #dee4ec}
.hero{background:#141e34;color:#e8efff;border:none}h1,h2,p,figure{margin:0}h1{font-size:clamp(22px,4vw,34px);font-weight:650;letter-spacing:-.6px}
h2{font-size:19px;margin-bottom:12px}p{color:#51627b}p+p{margin-top:7px}
.hero p{color:#d6e2f5}.hero p+p{margin-top:3px}.hero .title{margin-bottom:12px;flex-wrap:wrap}.tag{font:14px ui-monospace,monospace;color:#cedbff}
.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:24px;padding-top:22px;border-top:1px solid #3b4760}
.metric{color:#c5d2eb;font-size:14px}.metric b{font-size:25px;display:block;color:#fff;font-variant-numeric:tabular-nums}.metric small{color:#bccce4}
.grid{display:grid;gap:18px;grid-template-columns:1.1fr 1fr}.grid section{min-width:0}
.table-scroll{overflow-x:auto}table{border-collapse:collapse;font-variant-numeric:tabular-nums;width:100%}td,th{text-align:left;font-size:14px;padding:11px 3px;border-bottom:1px solid #e8ecf2;white-space:nowrap}thead th{font-size:13px;color:#596884;font-weight:500}
ul{margin:0;padding:0}li{gap:8px;border-bottom:1px solid #e8ecf2;padding:9px 0}li:last-child{border:0}.grid p{margin:14px 0 0;font-size:14px}
.ok,.pending{font-weight:550;font-size:14px;color:#04715b}.pending{color:#99560c}
fieldset{border:0;margin:19px 0 0;padding:0;min-width:0}input,legend{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
label{display:inline-block;background:#edf1f7;padding:8px 16px;border-radius:9px;cursor:pointer;font-size:14px;margin:0 6px 8px 0}
input:checked+label{background:#243958;color:#fff}input:focus-visible+label{outline:3px solid #588fe3;outline-offset:2px}
figure{display:none}
${selectedFrames}{display:block}
img{width:100%;height:auto;display:block;border-radius:12px;margin:8px 0 13px}figcaption{color:#51627b;font-size:14px}
code,pre{font:13px/1.65 ui-monospace,Menlo,monospace;overflow-wrap:anywhere;white-space:pre-wrap}
pre{background:#f1f5f9;padding:16px;border-radius:10px;margin-bottom:0}summary{cursor:pointer;color:#365a8e}details{margin-top:20px}details code{display:block;color:#324467;margin-top:7px}
footer{font-size:13px;color:#64738a;flex-wrap:wrap}a{color:#224d8d;text-underline-offset:3px}
@media(max-width:820px){.grid{grid-template-columns:1fr;gap:0}.metrics{grid-template-columns:1fr 1fr}section,.hero{padding:21px}main{width:calc(100% - 28px)}header{padding:20px 0 14px}}
@media(max-width:500px){header{flex-wrap:wrap;gap:3px}time{font-size:12px;width:100%}table td,table th{font-size:12px}.metric b{font-size:21px}label{padding:7px 9px;font-size:13px}}
@media(max-width:380px){section{padding:14px}table td,table th{font-size:11px;padding:10px 2px}}
@media print{body{background:white}main{width:100%}.hero{print-color-adjust:exact;-webkit-print-color-adjust:exact}section,.hero{break-inside:avoid}.grid{display:block}footer{display:none}}
</style></head><body><main>
<header><b>Planaria　·　发布验收</b><time>${when}</time></header>
<div class="hero"><div class="title"><h1>${blocked.length ? '暂不可公开发布' : '检查通过，等待发布负责人复核'}</h1><span class="tag">macOS arm64　${esc(candidate.version)}</span></div>
${blocked.map(key => '<p>' + reasons[key] + '</p>').join('')}
<div class="metrics">
${metric('自动验收', automatic ? '通过' : '未完成', '类型检查与安装包回归')}
${metric('单元与集成测试', tests?.ok ? tests.cases : '—', tests?.ok ? '另有 ' + tests.skipped + ' 项跳过' : '待核对')}
${metric('界面场景', count + ' / ' + total, '三种语言、工作台与发布')}
${metric('真实服务', results.length + ' / 5', '专用测试账号确认')}
</div></div>
<div class="grid"><section><h2>安装包自动测试</h2>
<div class="table-scroll"><table><thead><tr><th>语言</th><th>注册</th><th>接入清单</th><th>基础设施</th><th>终端</th><th>更新</th><th>菜单</th><th>登录与窗口</th><th>AI 创建账号</th><th>AI 与浏览器</th><th>分屏</th></tr></thead><tbody>${ui}</tbody></table></div>
<ul><li>工作台与 AI 授权边界${status('workbench')}</li><li>从创意到网站上线 · 外部服务为替身${status('launch')}</li><li>购买并连接域名 · 外部服务为替身${status('domain')}</li><li>Google 与 GitHub 首次设置 · 外部服务为替身${status('guided')}</li><li>独立验收窗口启动${status('assisted-startup')}</li>
<li>${candidate.update ? 'DMG 与更新 ZIP 完整性' : 'DMG 完整性'}${status('mac-image')}</li><li>${candidate.notarized ? '签名与公证' : '本地临时签名'}${status('mac-signature')}</li></ul></section>
<section><h2>账号持有人验收</h2><ul>${services}</ul><p>本地注册使用三个临时身份。真实验收需要账号持有人在服务商页面完成验证，再回到 Planaria 核对身份和资源。</p><p>验收窗口不会创建云资源、开启 API 或设置默认项目。</p></section></div>
${passed('checklist-zh-CN') && passed('workbench') ? gallery(folder, report.runId, 'setup', '从本机检测到创建程序', setupFrames) : ''}
${passed('workbench') ? gallery(folder, report.runId, 'profiles', '切换档案与管理账号', profileFrames) : ''}
${passed('browser-zh-CN') ? gallery(folder, report.runId, 'browser', 'AI 与浏览器 · 模拟账号', browserFrames) : ''}
${passed('enrollment-zh-CN') ? gallery(folder, report.runId, 'enrollment', 'AI 创建资源账号 · 隔离测试', enrollmentFrames) : ''}
${passed('menu-zh-CN') ? gallery(folder, report.runId, 'menu', '菜单、快捷键与服务图标', menuFrames) : ''}
${passed('signin-zh-CN') ? gallery(folder, report.runId, 'signin', '登录与窗口', signinFrames) : ''}
${passed('terminal-zh-CN') ? gallery(folder, report.runId, 'terminal', '使用应用内终端', terminalFrames) : ''}
${passed('updates-zh-CN') ? gallery(folder, report.runId, 'updates', '检查更新与安装辅助', updateFrames) : ''}
${passed('registration-zh-CN') ? gallery(folder, report.runId, 'registration', '查看自动注册过程', registrationFrames) : ''}
<section><h2>复测这个安装包</h2><p>在仓库根目录执行。第一行只预览计划，第二行打开专用验收窗口，第三行核对是否满足发布条件。</p>
<pre>pnpm qa:assist${command} --plan
pnpm qa:assist${command}
pnpm qa:gate${command}</pre>
<details><summary>查看版本和校验值</summary>
<code>DMG　${esc(candidate.packageSha256)}</code><code>应用　${esc(candidate.appSha256)}</code>
${candidate.update ? '<code>更新 ZIP · SHA-512　' + esc(candidate.update.sha512) + '</code>' : ''}
<code>源码　${esc(candidate.sourceSha256)}</code><code>测试　${esc(report.suiteSha256)}</code></details></section>
<footer><span>本地验收记录 · 未执行发布</span><span><a href="VERIFICATION.md">Markdown 报告</a>　<a href="summary.json">JSON 记录</a></span></footer>
</main></body></html>\n`
}

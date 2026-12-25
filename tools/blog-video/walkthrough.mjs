// What each video says and does. One beat = one spoken line + the real clicks that go with it.
// say: subtitle (and speech, unless `tts` is given) · cam: part of the window to show, in CSS px [x, y, w, h] · badge: honest label
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const SAMPLE = '样例数据，数字是虚构的', CODE = '演示：代码是事先写好的', CLOUD = '演示：本机程序代替 Cloudflare', ID = '演示：编号是示例，不是真实账号'
const full = [0, 0, 1278, 799], dialog = [148, 26, 984, 615], low = [148, 160, 984, 615]
const put = (ctx, commit) => execSync(`git -C "${ctx.packing}" archive ${commit} | tar x -C "${ctx.work}"`)

export default [
  { id: 'tour', title: '认识 Planaria', beats: [
    { say: '这是 Planaria。左边是产品和要走的每一步，中间是干活的地方，右边看状态。', cam: full, do: async c => { await c.hover('.sidebar, aside', 0.2, 0.5); await c.pause(2600); await c.point(640, 420); await c.pause(2200); await c.point(1130, 300) } },
    { say: '右边这一栏，是它在这台电脑上找到的 AI 编程工具。绿点表示能用，至少要有一个。', cam: [758, 90, 520, 325], do: async c => c.point(1190, 190) },
    { say: '右下角可以换语言和主题。', cam: [758, 475, 520, 325], do: async c => { await c.point(1105, 787); await c.pause(900); await c.point(1225, 787) } },
    { say: '第一次打开是空的，我们从左边的方向选型开始。', cam: [0, 110, 560, 350], do: async c => c.hover('button', '方向选型') }
  ] },
  { id: 'direction', title: '选方向', beats: [
    { say: '先别急着写代码，先想清楚做什么。打开方向选型。', cam: full, do: async c => c.click('方向选型') },
    { say: '用一句话写下方向，再写上你现在知道的情况，然后保存。', cam: dialog, do: async c => { await c.type('.direction-form input', '短途旅行的小工具'); await c.type('.direction-form textarea', '出门前总担心漏带东西，每次都要从头想一遍。'); await c.click('保存方向') } },
    { say: '一个方向下面，最多放八个候选。先加第一个，出门清单。', cam: dialog, do: async c => { await c.type('input[aria-label="候选标题"]', '出门清单'); await c.type('input[placeholder="一句话说首版做什么"]', '选好行程，得到能打勾的行李清单'); await c.click('加候选') } },
    { say: '再加一个旅行小账本，方便对比。', cam: dialog, do: async c => { await c.type('input[aria-label="候选标题"]', '旅行小账本'); await c.click('加候选') } },
    { say: '点加样例数据，先把流程走一遍。这些数字是虚构的，不能用来做决定。', badge: SAMPLE, cam: dialog, do: async c => { await c.clickNth('加样例数据', 0); await c.pause(900); await c.clickNth('加样例数据', 1) } },
    { say: '真实数据有两个来源：让 AI 去调研，或者导入 AppMagic 的导出文件。', tts: '真实数据有两个来源，让 AI 去调研，或者，导入 App Magic 的导出文件。', badge: SAMPLE, cam: low, do: async c => { await c.hover('dialog button', '用 MCP 调研…', true); await c.pause(2200); await c.hover('dialog button', '导入 AppMagic 导出文件（可选）…', true) } },
    { say: '点生成选型报告。', badge: SAMPLE, cam: low, do: async c => { await c.click('生成选型报告'); await c.w.see('停止条件') } },
    { say: '每个候选都有总分，还有需求、收入和进入空间三项分数。分数只用来比较候选，不是预测。', badge: SAMPLE, cam: dialog, do: async c => c.scroll('.direction-report, dialog table, dialog pre', 'start') },
    { say: '报告最后写着停止条件。先定好什么时候放弃，再开始花钱。', badge: SAMPLE, cam: low, shot: 'report-end', do: async c => c.scroll('dialog article, dialog .setup-body > :last-child', 'bottom') }
  ] },
  { id: 'create', title: '启动项目', beats: [
    { say: '选定出门清单，它就变成一个产品创意。', cam: dialog, do: async c => { await c.scroll('dialog article, dialog .setup-body > :last-child', 'cards'); await c.clickNth('选定这个候选', 0); await c.w.see('打开这个创意'); await c.pause(700); await c.click('打开这个创意') } },
    { say: '创意里列着还要验证的问题。动手之前，先找几个真实用户问一问。', cam: dialog, do: async c => { await c.w.see('接下来要验证的事项'); await c.point(700, 420) } },
    { say: '点从创意新建产品。模板选好了 Web 应用，简报的草稿也写好了，可以直接改。', cam: dialog, do: async c => { await c.click('从创意新建产品'); await c.pause(1500); await c.hover('dialog.new-product textarea') } },
    { say: '给文件夹起一个短一点的英文名，再点创建产品。', cam: dialog, do: async c => { await c.type('input[name=slug]', 'packing-list'); await c.pause(600); await c.click(undefined, 'dialog.new-product button[type=submit]'); await c.w.see('运行测试') } },
    { say: '现在项目文件夹有了，Git 仓库有了，还有一份能运行的模板。', cam: [230, 90, 832, 520], do: async c => c.point(640, 220) },
    { say: '点运行测试。两个测试都通过，说明模板没有问题。', cam: [230, 20, 832, 520], do: async c => { await c.click('运行测试'); await c.w.until('/pass 2/.test(document.querySelector(".xterm-rows")?.innerText)', 'tests', 30) } }
  ] },
  { id: 'develop', title: '开发', beats: [
    { say: '写代码的是你自己的 AI 工具。点按简报开发，它会启动 Claude Code，把简报交过去。', cam: [230, 90, 832, 520], do: async c => { await c.click('初始项目'); await c.pause(1600); await c.click('按简报开发', 'main button') } },
    { say: '第一次用，要先选外观，再登录你的 Claude 账号。每台电脑只要做一次。', cam: [230, 20, 832, 520], do: async c => { await c.w.until('/get started|Choose/.test([...document.querySelectorAll(".xterm-rows")].at(-1)?.innerText)', 'claude', 20) } },
    { say: '录像的电脑没有登录账号。所以下面这一段，代码是提前写好的，用来代替 AI。', badge: CODE, cam: full, do: async c => { put(c, '26927b5'); await c.pause(500); await c.click('初始项目') } },
    { say: '代码写完，再运行一次测试。现在是五个测试，全部通过。', badge: CODE, cam: [230, 20, 832, 520], do: async c => { await c.click('运行测试'); await c.w.until('/pass 5/.test([...document.querySelectorAll(".xterm-rows")].map(x=>x.innerText).join(" "))', 'tests', 30) } },
    { say: '回到初始项目，点本地运行，终端里会出现一个本机网址。', badge: CODE, cam: [230, 20, 832, 520], do: async c => { await c.click('初始项目'); await c.pause(500); await c.click('本地运行'); await c.w.until('/127.0.0.1:\\d+/.test([...document.querySelectorAll(".xterm-rows")].at(-1)?.innerText)', 'url', 20) } },
    { say: '用浏览器打开它。选行程和天数，点列清单，行李清单就出来了。', badge: CODE, cam: full, do: async c => { const url = /http:\/\/127\.0\.0\.1:\d+/.exec(await c.w.js('[...document.querySelectorAll(".xterm-rows")].at(-1).innerText'))[0]; await c.browse(url); await c.page.choose('#trip', 'beach'); await c.pagePoint('#days'); await c.page.type('#days', '3'); await c.pause(500); await c.pageClick('#plan button'); await c.pause(1500); await c.pageClick('#items li:nth-child(1) input'); await c.pause(500); await c.pageClick('#items li:nth-child(2) input') } },
    { say: '不满意，就回到 AI 的标签页继续提要求。改完再测试，再预览。', badge: CODE, cam: full, do: async c => { await c.closeBrowser(); await c.hover('main button', 'bootstrap · claude') } }
  ] },
  { id: 'rehearse', title: '彩排', beats: [
    { say: '上线之前，先彩排一遍。打开发布引导，它默认就在先彩排这一页。', cam: full, do: async c => { await c.click('发布引导', 'button.subitem'); await c.w.see('先彩排') } },
    { say: '先选怎么统计访问量。第一次可以选不统计，后面随时能加。', cam: dialog, do: async c => { await c.hover('select[name=analytics]'); await c.pause(900); await c.w.choose('select[name=analytics]', await c.w.js(`[...document.querySelector('select[name=analytics]').options].find(o => o.text === '不统计访问量').value`)) } },
    { say: '点开始发布。它会保存这一版、运行测试，再收集网站的文件。', badge: '演示：故意弄坏一个测试', cam: dialog, do: async c => { const f = c.work + '/test.mjs'; c.good = readFileSync(f, 'utf8'); writeFileSync(f, c.good + "\ntest('broken', () => { throw new Error('broken on purpose') })\n"); await c.pause(300); await c.click(undefined, '[data-action=start]'); await c.w.until('document.querySelector("[data-stop=tests]")', 'stop', 60) } },
    { say: '这里我故意弄坏了一个测试。它马上停下来，告诉你哪里不对，坏的版本不会发出去。', badge: '演示：故意弄坏一个测试', cam: dialog, shot: 'test-failed', do: async c => c.hover('[data-stop] button.primary') },
    { say: '可以让 AI 去修复。修好以后，点再试一次，它会从头检查一遍。', badge: '演示：故意弄坏一个测试', cam: dialog, do: async c => { await c.pause(1500); writeFileSync(c.work + '/test.mjs', c.good); await c.click(undefined, '[data-action=continue]'); await c.w.until('document.querySelector(".publish-card.good")', 'good', 60) } },
    { say: '全部打勾，彩排成功。这个网址只有这台电脑能打开，别人看不到。', cam: dialog, shot: 'rehearsed', do: async c => c.hover('.publish-card.good .path') }
  ] },
  { id: 'launch', title: '上线', beats: [
    { say: '现在把网站放到互联网上。左边选网站。这段录像用本机程序代替了 Cloudflare 的服务器。', badge: CLOUD, cam: dialog, do: async c => c.click(undefined, '[data-channel=cloudflare]') },
    { say: '起一个网址名字。测试用的网站，可以勾上不让搜索引擎收录。', badge: CLOUD, cam: dialog, do: async c => { await c.type('input[name=site]', 'planaria-launch-test-1222'); await c.click(undefined, 'input[name=hidden]') } },
    { say: '点开始发布。前面的步骤都自动完成，走到登录，就停下来等你。', badge: CLOUD, cam: dialog, shot: 'signin', do: async c => { await c.click(undefined, '[data-action=start]'); await c.w.until('document.querySelector("[data-stop=signin]")', 'signin', 60) } },
    { say: '点去登录，浏览器会打开 Cloudflare 的页面。没有账号就先注册，免费，不用绑卡。', badge: CLOUD, cam: dialog, do: async c => { await c.app.main.evaluate('globalThis.__allowAfter = 9000'); await c.pause(500); await c.click(undefined, '[data-action=signin]') } },
    { say: '在那里核对账号，点允许。再回到 Planaria，它会自动继续。', badge: CLOUD, cam: dialog, do: async c => { await c.dialogShown() } },
    { say: '上线之前，一定会问你一次。看清网址、账号和文件数，再点继续。', badge: CLOUD, cam: [240, 130, 800, 500], shot: 'approve', do: async c => { await c.pause(c.dur - 700); await c.dialogPress('ok') } },
    { say: '上线以后，它会打开公开网址，逐个文件核对。', badge: CLOUD, cam: dialog, shot: 'live', do: async c => { await c.w.until('document.querySelector(".publish-card.good")', 'live', 60); await c.pause(1500); await c.hover('.publish-card.good .path') } },
    { say: '已经上线了。这是出门清单真实的公开页面，谁都能打开。', cam: full, do: async c => { await c.browse('https://planaria-launch-test-1222.pages.dev/'); await c.pause(1200); await c.pagePoint('#trip'); await c.page.choose('#trip', 'weekend'); await c.pause(300); await c.pageClick('#plan button') } }
  ] },
  { id: 'update', title: '更新和回滚', beats: [
    { say: '用了几天，想加一个功能：返程的时候再检查一遍。让 AI 改好代码。', badge: CODE, cam: full, do: async c => { await c.closeBrowser(); put(c, 'd0f1e04') } },
    { say: '回到发布引导，点再发布一次。', badge: CLOUD, cam: dialog, do: async c => { await c.click(undefined, '[data-action=start]'); await c.dialogShown() } },
    { say: '六个测试通过。再确认一次，新版本就上线了。', badge: CLOUD, cam: dialog, do: async c => { await c.pause(2200); await c.dialogPress('ok'); await c.w.until('document.querySelector(".publish-card.good")', 'live', 60) } },
    { say: '往下看历史版本，哪一版在线，一眼就能看到。', badge: CLOUD, cam: low, shot: 'versions', do: async c => { await c.scroll('dialog.publish article', 'bottom'); await c.hover('.publish-versions li') } },
    { say: '如果新版本出了问题，点回到这个版本，确认以后，旧版本就恢复上线。', badge: CLOUD, cam: low, shot: 'restored', do: async c => { await c.click('回到这个版本'); await c.dialogShown(); await c.pause(1500); await c.dialogPress('ok'); await c.w.see('已恢复', 30); await c.scroll('dialog.publish article', 'bottom') } }
  ] },
  { id: 'data', title: '接上数据', beats: [
    { say: '网站上线以后，先要知道有没有人来。回到先彩排，在访问统计里选一个服务。', cam: dialog, do: async c => { await c.click(undefined, '[data-channel=rehearsal]'); await c.pause(500); await c.scroll('dialog.publish article', 0); await c.hover('select[name=analytics]'); await c.pause(1800); await c.w.choose('select[name=analytics]', 'ga4') } },
    { say: '这里用谷歌的统计服务做例子，把衡量编号粘贴进来。录像里填的是示例编号。', badge: ID, cam: dialog, do: async c => c.type('input[name=measurementId]', 'G-PACK1234') },
    { say: '点再发布一次。统计代码由它来装，先在这台电脑上离线检查，数据不会发出去。', badge: ID, cam: low, do: async c => { await c.click(undefined, '[data-action=start]'); await c.w.until('document.querySelector("[data-state=running]")', 'work', 10).catch(() => {}); await c.w.until('document.querySelector(".publish-card.good")', 'good', 60); await c.pause(600); await c.scroll('dialog.publish article', 'bottom') } },
    { say: '打开彩排的网站看看。访客会先看到一条提示，点了接受，才会开始统计。', badge: ID, cam: full, do: async c => { await c.browse(await c.w.js('document.querySelector(".publish-card.good .path").innerText')); await c.pause(1200); await c.pagePointAt(760, 560) } },
    { say: '真的上线以后，它会访问一次网站，再请你到实时视图里，确认数据到了。', badge: ID, cam: low, do: async c => { await c.closeBrowser(); await c.click(undefined, '[data-channel=cloudflare]'); await c.pause(500); await c.scrollStep('访问一次，看这次访问到达你的统计后台') } },
    { say: '最后这一步，我们还没有用真实账号试过。第一次用的时候，请自己多看一眼。', badge: ID, cam: low, do: async c => c.point(700, 420) }
  ] },
  { id: 'iterate', title: '看进度，做下一轮', beats: [
    { say: '打开产品旅程，看看整件事走到哪里了。', cam: full, do: async c => { await c.click(undefined, 'dialog.publish header button'); await c.click('产品旅程', 'button.subitem'); await c.w.see('下一步') } },
    { say: '从方向到迭代，一共八个阶段。每一步都写着谁来做：Planaria 自动，还是只能你做。', cam: dialog, shot: 'journey', do: async c => { await c.point(700, 260); await c.pause(2500); await c.scroll('dialog article, dialog .setup-body > :last-child', 420) } },
    { say: '有几步写着受阻，因为要先新建一个配置档案才能做。它们不影响网站上线。', cam: low, do: async c => c.scrollTo('.journey-stage summary', '数据追踪') },
    { say: '下一轮从新建任务开始。写清楚要改什么，AI 会在单独的副本里改，不影响线上的版本。', cam: full, shot: 'new-task', do: async c => { await c.click(undefined, 'dialog header button'); await c.click('新建任务'); await c.type('main input[placeholder="任务名称"]', 'share-list'); await c.type('main textarea', '给清单加一个分享按钮，把没装好的东西复制成文字。') } },
    { say: '改好，彩排，发布，再看效果。每一轮都是同一个圈。', cam: full, do: async c => c.point(640, 400) }
  ] },
  { id: 'intro', title: 'Planaria 是什么', beats: [
    { say: '写代码，AI 已经很快了。难的是前后那一段：做什么，怎么上线，上线以后怎么改。', cam: full, do: async c => { await c.click('初始项目'); await c.point(640, 260) } },
    { say: '这就是 Planaria。它装在你的电脑上，把这一整圈连起来。', cam: full, do: async c => { await c.click('产品旅程', 'button.subitem'); await c.w.see('下一步') } },
    { say: '动手之前，先比较几个方向，写清楚什么时候放弃。', badge: SAMPLE, cam: dialog, do: async c => { await c.click(undefined, 'dialog header button'); await c.click('方向选型'); await c.click('短途旅行的小工具', 'dialog nav button, dialog aside button, dialog button'); await c.click('生成选型报告'); await c.scroll('.direction-report, dialog table, dialog pre', 'start') } },
    { say: '开发的时候，它启动你自己的 Claude Code 或者 Codex，项目文件都在你的电脑上。', cam: [230, 90, 832, 520], do: async c => { await c.click(undefined, 'dialog header button'); await c.click('初始项目'); await c.hover('main button', '按简报开发') } },
    { say: '发布的时候，技术步骤由它来做。注册、登录、付款和最后点头，留给你。', badge: CLOUD, cam: dialog, do: async c => { await c.click('发布引导', 'button.subitem'); await c.click(undefined, '[data-channel=cloudflare]'); await c.pause(1200); await c.scroll('dialog.publish article', 200) } },
    { say: '每次上线都有记录，随时可以退回上一版。', badge: CLOUD, cam: low, do: async c => { await c.scroll('dialog.publish article', 'bottom'); await c.hover('.publish-versions li') } },
    { say: '它还很早期。自动从数据里找下一步，还没有做好。苹果手机应用也还没有。', cam: full, do: async c => { await c.click(undefined, 'dialog.publish header button'); await c.click('产品旅程', 'button.subitem'); await c.scrollTo('.journey-stage summary', '数据追踪') } },
    { say: '跟着教程，从一个想法，走到一个能打开的网址。', cam: full, do: async c => { await c.browse('https://planaria-launch-test-1222.pages.dev/'); await c.pause(600); await c.pageClick('#plan button') } }
  ] }
]

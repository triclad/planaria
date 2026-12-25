# 发布引导

产品下面的 **发布引导**（Launch guide）把做好的产品发布出去。技术步骤由 Planaria 自动完成，只在必须由你做的时候停下：
注册账号、登录、付款、接受条款、提交审核。Local 窗口里也能用，不需要先建 Profile，也不需要装 Node.js、Terraform 或 Launchkit。

## 三个去处

| 去处 | 做什么 | 你要做的 |
| --- | --- | --- |
| 先彩排 | 保存、测试、装统计代码、收集网站文件、在本机打开并逐个文件核对、离线访问一次看同意条和统计代码 | 选统计服务（或不统计）。免费，只有这台电脑看得到 |
| 网站 | 上面这些，再加准备 Cloudflare 工具、确认账号、上线、从公开网址逐个文件核对、真实访问一次看数据到没到 | 选统计服务；注册并登录 Cloudflare，核对后批准上线 |
| 安卓应用 | 加入原生 Kotlin 项目、签名打包（AAB）、按 Google 的规则检查成品、做商店图片和文案草稿、把每个新版本送到内部测试并回读核对 | 定应用 ID、装 Android Studio、注册 Google Play（25 美元一次）、建应用并上传第一个文件、批准每次发送、提交审核。详见 [安卓应用](android.md) |

安卓应用是一个小的原生应用，不是网站套壳；它和网站的功能不会自动同步，要让 AI 按创意继续开发 `android` 文件夹。
iOS 还没有做。

## 怎么停、怎么继续

- 每一步都有状态：完成、进行中、轮到你、需要处理。关掉 Planaria 再打开，从停下的那一步接着做。
- 登录 Cloudflare 和安装 Android Studio 会自动发现你做完了，不用回来点继续。Google Play 里的步骤 Planaria 看不到，做完点「我已完成」。
- 浏览器不在这台电脑上（例如 Planaria 跑在远程机器上）：点「在另一台设备上登录」，在有浏览器的设备上打开 Cloudflare 的网页、输入面板上的代码并允许。代码 5 分钟内有效，不写进日志。
- 登录、注册和付款页面在档案绑定的 Chrome 个人资料里打开，沿用那里已保存的登录。没有绑定时不会打开任何页面，先提示绑定 Chrome，进度保留。绑定的 Chrome 打不开时会报错，不会换到别的浏览器。
- 买域名是可选步骤，标有「可选」，默认收起。网站用免费网址就已上线。点「跳过这一步」后不再提示，之后仍可点「现在设置域名」。
- 登录时只申请查看账号和管理 Pages 网站的权限，不要域名、Workers 或账单的权限。买域名用另一个密钥，见 [own-domain.md](own-domain.md)。
- 出错时说明发生了什么、怎么办，并给出重试；能由 AI 修的（测试不过、链接打不开、文件太大、安卓编译失败）有「让 AI 修」，会在项目里启动 Claude Code 或 Codex。
- 工作内容变了，会从头重新保存、测试和打包；没变就只重做没完成的步骤。
- 每个版本都有记录，网站和彩排可以点「回到这个版本」，同样会逐个文件核对。Google Play 不能退回旧版本号，所以安卓的「重新发这一版」会把当时的内容用更高的版本号重新打包发出。

## 接入数据（统计访问量）

网站和彩排在打包前多一步「选择怎么统计访问量」，两边共用同一个选择：

| 服务 | 你填什么 | 哪里找 |
| --- | --- | --- |
| Google Analytics 4 | 衡量 ID `G-…`；可选媒体资源 ID（数字） | GA4 管理 → 数据流 → 网站数据流 |
| Google Tag Manager | 容器 ID `GTM-…`；可选容器里 GA4 代码的衡量 ID 和媒体资源 ID | Tag Manager 首页 |
| PostHog | 区域（US/EU）、项目 API 密钥 `phc_…`（公开的）；可选项目 ID 和个人密钥 `phx_…` | PostHog 项目设置 |
| 不统计 | 无 | 以后随时可以加 |

Planaria 做的：

1. 打包时给每个页面加一个小加载脚本 `/planaria-analytics.js`。它先显示同意条（网页是中文就用中文），访客点「接受」后才加载所选服务；点「拒绝」什么都不加载。左下角有「Cookie 设置」可以改主意。
2. 网站里本来就有同一个统计代码，就不重复加；本来有 GTM 又选了 GA4（或反过来，指向同一个 GA4 数据流），会停下说明「会统计两次」，可以让 AI 删掉旧代码。
3. 上线后在一个隐藏的、存储全空的窗口里访问一次：确认同意条先出现、同意前没有请求统计服务、同意后加载了正确的脚本、只有一次页面浏览，并发一个测试事件 `planaria_test`。彩排时所有外部请求都被拦下，什么都不发出去。
4. 在服务里确认数据到了，只用读权限：
   - GA4 和 GTM：产品在「资源」里绑定了 GA4（analytics.readonly）并填了媒体资源 ID 时，读实时报告，比较访问前后的 `planaria_test` 次数。
   - PostHog：保存了个人密钥（存在系统钥匙串，不回传窗口）并填了项目 ID 时，按这次访问的随机编号查询。
   - 读不到时，停在「请确认测试访问已到达」，给一个实时视图的按钮，你看到后点「我已完成」。
   - 能读时最多找约 10 分钟；第一次没找到就在这一步写「还在等」。新项目第一批数据要几分钟才查得到（2026-12-22 实测 PostHog 新项目约 3 分钟）。10 分钟还没到才停下，按「再试一次」会再发一次测试访问。
5. 产品旅程的「线上网站的访问量有统计」随之变成完成、待确认或「现在不统计」。

不会做的：不在你的 GA4、GTM 或 PostHog 里新建任何东西（数据流、容器、代码、密钥都要你自己建好），不申请写权限，不替访客点同意。测试访问会在你的报表里留下一个 `planaria_test` 事件。

## 不会做的事

- 不注册、不付款、不接受条款、不提交审核。唯一的例外是[买域名](own-domain.md)：你看过准确金额、接受协议并在系统弹窗里确认后，Planaria 才下单一次。
- 上线前一定弹确认框，写明网址、Cloudflare 账号和文件数。没批准就什么都不建。
- 不动不是自己建的同名网站，换个名字再试。
- 发现文件里像密钥的内容就停下，不发布。日志里的登录链接和密钥会被抹掉。
- 不推送代码，只在本机提交。

## 本机存什么

| 路径（`<app data>/publish/`，命名 Profile 在自己的文件夹里） | 内容 |
| --- | --- |
| `launches/<摘要>/<去处>.json` | 步骤、选择、版本记录 |
| `launches/<摘要>/details.log` | 技术日志（已抹掉密钥） |
| `launches/<摘要>/store/` | 签名包、图标、横幅、商店文案草稿 |
| `<profile>/secrets/posthog-personal.bin` | PostHog 个人密钥，由系统钥匙串加密 |
| `<profile>/secrets/google-play.bin` | Google Play 服务账号的邮箱和私钥，由系统钥匙串加密 |
| `keys/<产品>/` | 上传密钥，密码由系统钥匙串加密。**请备份这个文件夹** |
| `tools/` | wrangler 4.151.3 和 Gradle 9.9.4，下载时核对校验值 |

## 复测

```sh
pnpm test tests/publish.test.ts tests/publish-android.test.ts tests/play.test.ts
pnpm build
node scripts/walkthrough.mjs <截图文件夹> [打好包的 Planaria]   # 新手从创意走到发布，--no-android 跳过安卓
node scripts/walkthrough-research.mjs <截图文件夹>               # 付费调研的上限和拒绝，只支持 Linux
# 统计接入：在真实 Electron 窗口里对一个产品的副本彩排 GA4、GTM、PostHog，并判断重复计数
node_modules/.bin/rolldown scripts/counting-walk.ts --platform node --format cjs -e electron -o /tmp/counting-walk.cjs
xvfb-run -a node_modules/.bin/electron --no-sandbox /tmp/counting-walk.cjs <产品副本> <结果文件夹>
```

`walkthrough` 工作流在 Linux、Windows（PR 加 `walkthrough` 标签）和 macOS（加 `walkthrough-mac` 标签，分钟数约按 10 倍计）上打包并走同一条流程，截图存成 artifact。
三个替身写在输出里：写代码的 AI（由脚本改文件）、Cloudflare（本机程序，按 wrangler 的格式回答）和 Google Play（本机程序，按官方文档回答）。
Linux 上还会把打出来的三个安装包装进安卓模拟器试用（`scripts/android-emulator.mjs`）。

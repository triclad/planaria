# 方向选型与市场数据

侧栏 **Products → Directions** 打开方向选型。一个方向是一句话的判断（例如「爬宠饲养工具」），下面放最多 8 个候选。
每个候选挂自己的市场数据，Planaria 用同一套规则打分，生成结构化选型报告；选定一个候选后，它会变成一个创意，继续走[产品旅程](journey.md)。

## 数据从哪里来

默认用 MCP 调研，AppMagic 是可选项。没有 AppMagic 导出文件也能走完整个流程。

| 来源 | 状态 | 说明 |
| --- | --- | --- |
| MCP 调研（默认） | 已支持 | 选 Profile 里设置好的一个 MCP 服务器（第一个例子是 AIsa），点 **Research with MCP…**。Agent 在终端里调研，写出 `market.json`，再点 **Load research result** 载入 |
| AppMagic 导出文件 | 可选 | 有的话在自己的 AppMagic 账号里导出表格（CSV 或 TSV，UTF-8），点 **Import AppMagic export (optional)…** 导入 |
| AppMagic API | 未接入 | 需要你的 AppMagic 方案包含 API，价格要联系 AppMagic 销售 |
| 样例数据 | 已支持 | 虚构的 8 行数据，应用名、发行商、国家都以 SAMPLE 开头，只用来试流程 |

### MCP 调研怎么跑

1. 档案里还没有 MCP 服务器时，方向选型面板直接给两个按钮：**Add AIsa**（按 AIsa 文档加 `https://tools.aisa.one/mcp`）和 **Open Profile setup**（打开档案设置，加别的服务器）。Planaria 不写死任何一家，名称只要是字母、数字、`-` 或 `_` 就能选。
2. 在方向选型里选服务器，点 **Sign in…** 在浏览器里登录（档案绑定了 Chrome 时就在那个 Chrome 里打开）。也可以改为粘贴 API 密钥（**Save key**），保存了密钥就优先用密钥。登录令牌和密钥都用系统钥匙串加密，分别存在 `<Profile>/oauth/` 和 `<Profile>/secrets/`，只有主进程能读，界面拿不回来，Agent 也拿不到。
3. 选 Agent 和这次调研的花费上限（默认 $2，最多 $50）。再次打开面板时，沿用这个方向上一次调研的服务器、Agent、上限和估算价选项。如果这个档案里的 Claude Code 还没完成首次设置（选主题、登录），Planaria 不启动调研，先提示你在终端里运行一次 claude。有上限的调研只能用 Claude Code：Codex 还会读它自己设置里的 MCP 服务器，可能绕过中转直接连。
4. 点 **Research with MCP…** 后先弹确认框，写明：Agent 只能通过 Planaria 连到哪个服务器（带域名）、花费上限、估算价的调用怎么处理、失败或超时的调用先按已花费算、模型服务商和服务器会看到什么。你点「Approve once」才会启动。
5. Planaria 在本机开一个中转（花费守卫），地址是 `http://127.0.0.1:<端口>/mcp/<随机令牌>`。Agent 的 MCP 配置里只有这个地址，没有原服务器地址，也没有密钥；Claude Code 用 `--strict-mcp-config`，只开 Read 和 Write 工具，不开浏览器、网页和命令行。
6. 调研进行中可以点 **Check spending**，看守卫记账的金额，以及拒绝了几次调用、各是什么原因。
7. 会话结束后点 **Load research result**。Planaria 严格校验 Agent 写的 `market.json`，花费以中转的账本为准，不用 Agent 自报的数字。载入时会提示「拒绝了 N 次收费调用」和原因，数据集那一行和选型报告的来源里也会写。

### 登录（OAuth）

按 MCP 授权规范做，和 Claude Code 自己连 MCP 服务器的方式一样：

1. Planaria 先不带令牌访问 MCP 地址，服务器回 401，并在 `WWW-Authenticate` 里给出资源说明的地址；没给就按约定去 `/.well-known/oauth-protected-resource` 找。资源说明里写的地址必须就是这个 MCP 地址，否则不登录。
2. 按资源说明找到登录服务器，读它的说明（`/.well-known/oauth-authorization-server` 或 OpenID 配置），核对 issuer，要求支持 PKCE（S256），所有地址必须是 https。
3. 在登录服务器上自动注册 Planaria（公开客户端，不带客户端密钥），回调地址是本机 `http://127.0.0.1:<随机端口>/oauth/callback`，只等一次，最多 5 分钟。
4. 打开浏览器让你登录。等待时面板照常能用（只有「用 MCP 调研」要等登录结束），可以点 **Open the sign-in page again** 重新打开登录页（误关了标签页时用），或点 **Cancel sign-in** 不再等；关掉面板也会取消。同一服务器一次只等一个登录。登录请求带 PKCE、随机 state 和 `resource`（就是这个 MCP 地址）。回调的 state 对不上就拒绝。
5. 用授权码换令牌，存进系统钥匙串。令牌只发给它所属的那个地址：档案设置里服务器地址改了，旧令牌不会发到新地址。
6. 令牌快到期前 1 分钟自动续期；服务器提前作废令牌（回 401）时续期一次再重试；同一服务器的续期一次只跑一个。续期失败就标成「登录已过期」，面板提示重新登录。
7. **Sign out** 删除本机令牌，并在登录服务器提供作废地址时通知它作废。

点调研时，先连一次服务器，再问你是否同意花费：没登录、登录过期或密钥被拒就不弹花费确认框，直接提示；服务器拒绝令牌且续期不了时，这个登录标成「已过期」，面板上的服务器状态马上跟着变。调研中途登录失效时，这次调用没有执行，预留的钱退回上限，账本记一条「服务器登录缺失或已过期」。

### 花费守卫怎么拦

| 情况 | 守卫怎么做 |
| --- | --- |
| 免费工具（AIsa 的 search、batch_get_schema、batch_quote、account，或文档里的 AISA_SEARCH_TOOL、AISA_BATCH_GET_SCHEMA、AISA_BATCH_QUOTE） | 直接转发 |
| 收费工具（AIsa 的 batch_use 或 AISA_BATCH_USE） | 守卫自己先用同样的参数调对应的报价工具，按报价的保证上限预留金额；整批都放得下才执行，有一个放不下就整批不执行 |
| 预留后会超过花费上限 | 拒绝，调用没有执行 |
| 报价只是估算、没有保证上限 | 默认拒绝；你勾选「也执行只有估算价的调用」后按估算价预留，账单可能超过上限 |
| 多个调用同时进来 | 预留是同步记账，同时到的调用一个个排进账本，放不下的拒绝 |
| 调用失败或超时 | 预留金额按已花费计入，等你核对服务器账号 |
| 实际收费高于报价 | 按实际金额记账，之后所有收费调用都拒绝，免费工具仍可用，让 Agent 写完已有结果 |
| 不在允许清单里的工具（例如会发帖的 open_social_view） | 不列出，调用直接拒绝 |
| 不认识报价方式的服务器 | 默认什么都不放行，界面写「不保证上限」；你勾选「仍然使用」后全部放行，但不保证上限 |
| 不带令牌、令牌错、带浏览器 Origin 的请求 | 返回 404 |

账本存在 `<Profile>/market-research/ledgers/<任务>.json`（在 Agent 的任务文件夹之外），每次变化都写一次，重启后还能读到。会话结束时中转关闭，之后谁也连不上。

AIsa 的参考报价（2026 年 12 月 21 日免费报价，没有执行收费调用）：

| 工具 | 报价 | 类型 | 默认用不用 |
| --- | --- | --- | --- |
| `serpapi.google-play-search-apps` | 每次 $0.015 | 有上限 | 用 |
| `post_dataforseo_app_google_app_listings_search_live` | 20 个应用约 $0.15 | 只是估算 | 用，可按公开安装量排序 |
| `task_ads.search_ad_library`（Meta） | 每次 $0.084 | 有上限 | 用 |
| `similarweb.app-analysis.apps.ranks` | 一个应用 30 天约 $0.09 | 有上限 | 用 |
| `similarweb.app-analysis.apps.downloads` | 一个应用一个国家两个月最多 $16.58 | 有上限 | 不用，太贵 |

AIsa 目前没有应用收入估算工具，所以用 AIsa 调研的候选通常没有收入数据。守卫只按 `max_cost_micros_usd` 预留：`estimate_kind` 是 `exact` 或 `upper_bound`，且 `may_exceed_estimate` 为 false，才算有保证上限。12 月 22 日用免费报价核对过：Google Play 关键词搜索（`google-play.search-apps`）报 `exact`，0.00015 美元一次；同一批里有一个调用参数不合格时，整批报价直接报错，守卫按「无法报价」拒绝。

### 收入缺数据时

- 收入只来自工具真正返回的数字。没有就是缺失，不算 0 分，也不让 AI 猜。
- 总分只按有数据的部分加权：需求 0.35、收入 0.4、进入空间 0.25，缺的那项不计入分母。
- 报告表格里缺的分显示「缺失」，应用列表里显示「收入缺失」，推荐语会提醒「缺收入数据，开工前先用付费测试确认」。
- 间接信号单独列出，标明「不是收入」：多少应用要付费下载、多少有应用内购买、多少在投广告以及投了最久的天数、平均评分和评价数。它们不参与打分。
- 没有下载量但有商店公开安装量时，需求用安装量打分（累计区间下限，1 万次为 0 分，1 亿次为 5 分），报告里会注明。

### AppMagic 导出文件

导入规则：

- 认得中英文表头：应用名称、发行商、商店或平台、国家、日期、应用 ID、下载量、收入。至少要有应用名称，以及下载量或收入其中一列。
- 数字可以是 `1,234`、`$3.4M`、`1.2K`、`1万`。没有应用名或数字的行会跳过，并告诉你跳过了几行。
- 文件上限 2 MB、5000 行。只保存识别出的行和文件的 SHA-256 摘要，不保存原文件路径。
- 以 `= + - @` 开头的文本加 `'`，避免报告被复制到表格时当成公式执行。

### 打分

0 到 5 分，只用来在同一个方向里比较候选，不是预测：

- 需求：按下载量取对数，1 千次为 0 分，1000 万次为 5 分。
- 收入：按收入取对数，1 千美元为 0 分，1000 万美元为 5 分。
- 进入空间：前三名占比越低越高，5 ×（1 − 前三名占比）。
- 总分按有数据的部分加权平均，见上面「收入缺数据时」。

候选一旦有真实数据（MCP 调研或导入），样例数据就不再计入它的得分。只用样例数据打出的分在报告顶部和表格里都会标明「样例数据，不是真实市场数据」，推荐语也会提醒先换真实数据。

## AppMagic 的条款（2026 年 12 月 21 日查）

- AppMagic 在 2026 年 5 月被 Sensor Tower 收购，现在用 Sensor Tower 的服务条款（最后更新 2026 年 12 月 18 日）。[收购公告](https://appmagic.rocks/blog/appmagic-acquired-by-sensor-tower)，[服务条款](https://sensortower.com/tos)。
- [API 介绍页](https://appmagic.rocks/tool-descriptions/api) 写着有 50 多个接口，但没有公开价格、额度或文档链接。条款第 19(b) 条说 API 调用额度按订单写明。
- 数据只能用于自己公司内部（2.C(i)），不能转给第三方，包括关联公司（2.C(ii)）。每个人用自己的账号，不能共用（2.D）。不能用爬虫抓取（3.M）。
- [AI 补充条款](https://sensortower.com/tos-ai-supplement) 只允许把数据交给「许可的 AI 工具」：要有书面协议保证不保留、不用于训练，不能是消费版或免费版。所以 Planaria 不把这些行发给 Agent。

因此 Planaria 的做法是：每个用户用自己的 AppMagic 账号导出、数据只存在本机、不抓取网站、不发给模型。以后接 API 时，同样用用户自己的 API 凭据，凭据放系统钥匙串。现在不少人是通过远程桌面在另一台电脑上看 AppMagic，所以它只是可选来源，默认用 MCP 调研。

## 数据存在哪里

| 路径 | 内容 |
| --- | --- |
| `<Profile>/directions/<id>.json` | 方向、候选、数据集信息（来源、文件名、行数、摘要、导入时间）、选定的候选 |
| `<Profile>/directions/<id>/<数据集>.json` | 识别出的数据行 |
| `<Profile>/market-research/jobs/<任务>/` | MCP 调研任务文件夹（权限 700）：`brief.json` 和 Agent 写的 `market.json` |
| `<Profile>/market-research/ledgers/<任务>.json` | 花费守卫的账本（权限 600） |
| `<Profile>/secrets/<服务器>.bin` | 用系统钥匙串加密的 API 密钥（权限 600） |

## 本地复测

```sh
pnpm typecheck
pnpm test tests/market.test.ts tests/directions.test.ts tests/market-research.test.ts tests/spend-proxy.test.ts tests/research-guards.test.ts
pnpm dev
```

## 还没验证的

- 没在真实 Electron 窗口里打开过新的登录按钮。
- 没有真实登录 AIsa，也没有收费调用。AIsa 连接器（不是 tools.aisa.one/mcp 本身）的免费工具核对过：工具名是 search、batch_get_schema、batch_quote、batch_use，参数是 `calls[]{call_id, tool, arguments}` 加 `session_id`，报价字段和守卫读的一致。batch_use 的回报里扣款写在哪个字段，没有收费调用就看不到。登录和守卫只用假的 OAuth MCP 服务器测过：发现、注册、PKCE、resource、续期、401 后续期重试、续期失败、退出和作废、state 不符、超时、资源地址不符、没有 S256、非 https。
- AIsa 文档（agent quickstart）只写了 `https://tools.aisa.one/mcp`、Streamable HTTP、OAuth、「客户端负责浏览器登录和令牌」。它的资源说明、登录服务器说明、是否允许自动注册、要哪些 scope，这台云机器连不上 aisa.one，没能核对。如果 AIsa 不允许自动注册，Planaria 会提示「这个服务器不允许新应用注册」，就需要另一种客户端注册方式。
- AIsa 文档里的工具名是 AISA_SEARCH_TOOL、AISA_BATCH_QUOTE、AISA_BATCH_USE，参数和这里连接的 search、batch_quote、batch_use 是否一样没核对；守卫两种名字都认。
- AIsa 的 batch_use 回复里是否写明实际扣费、字段叫什么没核对；读不到时按预留的保证上限算已花费。
- Claude Code 首次设置的检查只看 `.claude.json` 里的 `hasCompletedOnboarding`，不看登录是否还有效。

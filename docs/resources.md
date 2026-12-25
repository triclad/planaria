# 产品资源绑定与 GA4 报表

在命名 Profile 中选中产品，侧栏直接打开 **Resources** 或 **Analytics**。还没有发布清单也可以使用。每个 Profile 独立保存设置。同一产品的不同工作树共享这些设置。每个服务当前支持一个目标，每个产品记住一组报表设置。

## 从目标资源开始

1. 检查窗口里的产品、Profile 和 Chrome 目录。搜索服务名称、分组或已保存的标识。
2. 填写公开标识，选连接方式。右上角的工作树决定清单建议、代码上下文和 Release 操作目录。**Use from manifest** 只填写草稿。核对后点 **Save binding**。不要输入口令、访问令牌、私钥或授权链接。
3. 选择下一步。保存只记录本地关系。**Unlink** 经确认仅移除本地引用，保留远端资源和授权。撤销访问需在相应服务或 CLI 中操作。

| 分组 | 绑定目标 | 实际操作 |
| --- | --- | --- |
| 云基础设施 | GCP 和 Firebase 项目 ID、AWS 账号 ID | GCP 和 Firebase 可进入 Infrastructure 计划。AWS 可选控制台或已配好的 MCP |
| 代码和构建 | GitHub 仓库、GitLab.com 项目路径 | GitHub 还可进入 Repository，使用当前 Profile 的 gh 和 Actions 流程 |
| 托管与边缘服务 | Cloudflare 账号、Vercel 团队和项目 | 在绑定的 Chrome 里打开控制台核对目标，Cloud setup 可准备集成 |
| 分析与归因 | GA4 媒体资源、PostHog 项目、AppsFlyer 应用 | GA4 可直接查询，其他服务可选控制台或 MCP。AppsFlyer 查询数据要用报表服务 |
| 广告与开发平台 | Meta Ads 广告账号、Meta Developer 应用 | 两个独立目标，广告数据读取、预算修改和应用审核需要不同权限 |
| 应用商店 | iOS Bundle ID、Android 包名 | 核对团队和应用，交付工作流仍在 Release 中审批 |

**打开控制台** 在当前档案绑定的 Chrome 里打开控制台，沿用那里已保存的登录。没有绑定 Chrome 时按钮不可用。支持目标链接的服务会带上已保存的标识，其他服务进入官方控制台首页。进入站点后要核对登录身份、地区和团队。若需要 AI 协助操作 Chrome 的指定页面，在 New task 中授权单个标签页。API 使用单独的授权。

**MCP server** 使用 Profile setup 中已有的 HTTPS 服务。先在相应 Agent 客户端完成授权，优先授予单个资源的只读权限。选择服务器并核对主机后保存。服务器缺失或同名地址变化时，重新检查地址并手动选择。**Review with agent…** 经确认后向 Codex 或 Claude Code 提交该目标的只读核查任务，可能消耗模型额度。Planaria 只向这次审查注入所选服务器，Claude Code 使用严格 MCP 配置，Codex 使用只读文件沙盒。CLI 自有配置以及服务端授权仍然有效，不能靠提示词限制服务端写入。退出后要从 Resources 重新发起。普通终端和开发会话仍使用各自的 Profile 配置。

**Cloud setup** 继续使用已审阅的发布清单。资源选择不会擅自改写清单或执行远端操作。相关目标冲突会阻止对应步骤。更改目标后重新审阅计划。已绑定 GA4 时，Launchkit 的 Google 操作要求 `google.ga4.property` 与绑定一致，以免推断或新建其他媒体资源。账户级 `google.ga4.account` 和 Organization 中的默认账号编号不能代替这个字段。

## 配置只读 GA4

在 **Resources → Google Analytics 4** 选择 **GA4 Data API**，填数字 Property ID。请从 GA4 管理界面的媒体资源详情核对。GA4 账号 ID 也可能全是数字，软件不能仅凭数字的外观区分两者。不要填网站数据流的 `G-` 衡量 ID。

Google Cloud 需要启用 [Google Analytics Data API](https://developers.google.com/analytics/devguides/reporting/data/v1/quickstart)，读取身份需要目标媒体资源的 Viewer 权限。以下两种路径选一种。先在当前 Profile 的 Terminal 里运行 `gcloud auth login`，核对浏览器和实际用户，将此邮箱填入 **Google account**。可选的 **Quota project** 填已授权的 GCP 项目 ID。确保启动 Planaria 时 PATH 能找到 gcloud。组织配置不会自动授予 GA4 权限。

### 已有基础设施授权时优先用服务账号

填入 **Service account** 邮箱。让服务账号拥有目标媒体资源的 Viewer 权限。登录用户需要拥有对该服务账号的 `iam.serviceAccounts.getAccessToken` 权限，相关项目需启用 IAM Service Account Credentials API。Planaria 核对当前 Google 用户后，申请有效期 600 秒且范围只有 `analytics.readonly` 的[短期令牌](https://docs.cloud.google.com/iam/docs/reference/credentials/rest/v1/projects.serviceAccounts/generateAccessToken)。不需要下载服务账号私钥，也不改写 Infrastructure 使用的 ADC。

### 直接使用个人 Google 授权

留空 **Service account**，给该用户授予媒体资源 Viewer 权限。使用自己的桌面 OAuth 客户端，授权同一个用户。下面的[登录命令](https://docs.cloud.google.com/sdk/gcloud/reference/auth/application-default/login)会替换这个 Profile 现有的应用默认凭据（ADC）。已经为 Launchkit 配置委派 ADC 时，优先采用上面的服务账号路径。

```sh
gcloud auth application-default login \
  --client-id-file=/path/to/desktop-client.json \
  --scopes=openid,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/analytics.readonly
```

本机 Google Cloud SDK 586.0.0 在首次登录时还要求 cloud-platform 范围。报表运行时仅请求 OpenID、邮箱和 Analytics 只读[范围](https://docs.cloud.google.com/sdk/gcloud/reference/auth/application-default/print-access-token)。凭据由 gcloud 在该 Profile 独立的配置目录中管理。把客户端文件放在仓库之外，不要发给 Agent 或粘贴到产品设置。

## 数据看板

在产品下打开 **Analytics**，选 **Google Analytics 4** 或 **PostHog**。两边共用六张卡片：每天的访客、来源、页面、事件、设备、国家或地区。可以勾选、排序，并选最近 7、28 或 90 个完整自然日。卡片和时间范围按产品保存在本机，读到的数字只留在窗口里，关闭后消失。

| | 读取 | 修改 |
| --- | --- | --- |
| GA4 | 总数与前一段时间对比，加上所选卡片 | 添加关键事件和自定义维度 |
| PostHog | 同样的总数与卡片 | 在你的项目里新建一个看板和对应的图 |

每次读取和修改都先列出账号、目标和全部内容，批准后才发送。批准期间账号或项目变了就停止。Planaria 不修改也不删除已有的条目。

**GA4 的看板放在 Planaria 里。** Google 没有提供创建其网页报告、探索或信息中心的接口（2026-12-25 核对 Admin 和 Data API 的 v1alpha、v1beta 方法列表）。能通过接口配置的是关键事件和自定义维度。自定义维度以后只能归档，不能删除。两者都只对今后的数据生效。

修改 GA4 需要媒体资源的编辑者权限和 `analytics.edit` 授权。绑定了服务账号时，给该账号编辑者权限即可。使用个人授权时，先点 **Allow changes first**，Google 授权页会在绑定的 Chrome 中打开，并替换此档案的 ADC。Google 可能拒绝 gcloud 默认客户端申请这个范围，届时请改用服务账号，或用自己的桌面 OAuth 客户端登录。

**PostHog** 需要区域、数字项目 ID 和个人 API 密钥。只看数据时密钥只需 `query:read`。要建看板再加 `dashboard:read`、`dashboard:write` 和 `insight:write`。密钥加密保存，供同一档案的产品共用，也用于发布后的到达检查。建看板中断后再点一次会接着做，不会出现第二个看板。

访客数在两边都按人去重，但算法和时区不同，不要期待两边数字相等。

## 查数和复查

以下是 **Run a single GA4 report** 里的单个报告。


先点 **Save binding**。进入 **Analytics** 选择模板和最近 7、28 或 90 个完整自然日。**Save report** 只保存本地设置，未绑定也可保存。**Run report** 使用当前选择，核对弹窗中的 Profile、产品、操作者、可选服务账号、媒体资源、日期和指标，再批准单次查询。每次都核对活动 gcloud 用户与 Google 返回的邮箱。身份或绑定变化时停止。直接调用 [Data API runReport](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport)，会消耗 API 配额，数据不经过模型。

| 模板 | 维度 | 指标 |
| --- | --- | --- |
| Daily overview | 日期 | 活跃用户、会话、事件、关键事件 |
| Acquisition | 会话默认渠道组 | 活跃用户、会话、事件、关键事件 |
| Events | 事件名称 | 事件数、总用户、关键事件 |
| Countries | 国家 | 活跃用户、会话、事件、关键事件 |

时间按媒体资源时区计算，截止昨天。按天升序，其他模板按第一项指标降序，最多显示 100 行。点击指标表头查看行间相对大小。跨行用户可能重复，不能把每天活跃用户简单相加。留意[采样、低量阈值或其他分组](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/ResponseMetaData)提示。成功读取后 Resources 在本次应用会话中显示最近成功时间，重绑或后续查询失败会清除标记。结果不写入产品文件。要在 GA4 后台长期发布报告，需有编辑者或管理员权限，另走[详情报告配置流程](https://support.google.com/analytics/answer/13844077?hl=zh-Hans)。

## 本机验收记录

2026-12-21，macOS arm64，独立 Electron 窗口，虚构产品「纸鸢清单」。使用打包应用的实际主进程、预加载、渲染和本地存储，测试脚本为 gcloud、Google 请求与审批对话框提供固定响应。未登录实际供应商账号、调用付费 Agent、修改云资源或发布产品。

| 操作 | 观测结果 |
| --- | --- |
| 检查目录、搜索、保存 AWS 目标 | 6 组、14 项，限定到当前产品 |
| 尝试保存 G- 开头的 ID，再改为数字 ID 并指定服务账号 | 前者被拒绝，后者保存成功 |
| 保存 Events 与 7 天设置，关闭并重新打开 | 设置保留。另一个 Profile 的同名产品仍无绑定，默认 28 天 |
| 模拟查询，核对用户、短期授权范围和请求目标 | 返回三行测试事件，显示最近成功读取标记 |
| 把 Google 返回邮箱换成另一个 Profile 的用户，再执行 | 清除旧结果及成功标记，未发出第二次 Data API 请求 |

可在 macOS 用以下命令复现。脚本使用独立的临时目录，输出截图目录和断言结果。两项故意触发的拒绝会在 Electron 终端中输出错误。

```sh
pnpm build
node_modules/.bin/electron scripts/resource-smoke.cjs
```

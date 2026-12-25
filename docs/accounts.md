# 账号与连接

在左侧选择或新建档案，默认进入 [**本机检测**](infrastructure.md)。要管理已有连接或使用 Skills，点左侧 **账号工作台**。按服务分类、登录授权、API 密钥或 MCP 筛选，也可以搜索账号、资源或服务器。点 **全部档案** 可在原窗口切换身份。每个档案为每项服务保存一个默认账号，同一团队的产品可以共用账号，分别绑定自己的仓库或项目。

首次使用时，默认选中 **自定义档案**。输入团队或项目名，点 **创建并打开**。无需关联 Chrome 就能检查工具、查看登录状态和在本机彩排。登录、注册、付款和打开控制台要先绑定 Chrome：创建前选择 **Chrome 配置档案**，或之后在提示里点 **绑定 Chrome**。

打开 **Skills 库**，选择要做的事和服务。在工作台核对步骤后，可以手动打开设置，也可以点 **让 AI 操作**。AI 可以读取连接状态、打开对应面板并请求只读核验。需要让 AI 查看个人 Chrome 网页时，再通过扩展单独授权一个标签页。每次点击都需要你确认。详见[工作台说明](workbench.md)。

自定义档案中，**网页核对** 只记录你期望看到的公开账号名。它不会替你登录，也不能直接用于绑定产品。从网页任务进入设置时，点 **保存并返回网页授权** 就能继续核对网站和账号。

想先看看账号里有哪些资源，可点 **接入服务**，勾选 Google Cloud、Cloudflare、GitHub、Firebase 或 GA4，逐项确认。选 **稍后继续** 可以回到工作台。下次在同一档案点 **继续接入** 即可。接入流程会保留原有默认值，新档案可以全部留空。

切到 **资源清单**，输入账号、项目名或仓库 ID 即可查找最近 15 分钟核对过的资源。搜索只查当前档案的本地清单。需要让新产品沿用某项资源时，再到[基础设施档案](infrastructure.md)选择默认值。下面介绍逐项手动设置的方式。

## 用已有 GitHub 仓库

1. 选 **GitHub → GitHub CLI**，填写预期的 GitHub 用户名并保存。只填公开标识，不填密码、Token 或授权链接。
2. 若尚未登录，点 **登录** 打开档案内的接入步骤，按 [GitHub CLI 登录](https://cli.github.com/manual/gh_auth_login) 的提示操作。在 Planaria 复制本次设备码，在浏览器的 [GitHub 验证页](https://github.com/login/device)输入并核对账号。授权成功后应用会自动复查账号并列出可见资源，最小化验证窗口后也会继续等待。
3. 如需再次核对，点击验证并列出资源，检查单次读取的授权提示。程序用 [GitHub GraphQL](https://docs.github.com/en/graphql/reference/users) 逐页核对用户并列出最多 500 个仓库。组织授权范围会影响列表。
4. 进入 **产品 → 资源 → GitHub**，从列表选择目标并绑定到产品。替换原有绑定前核对账号和完整仓库路径。
5. 在发布页面检查预期用户名及清单。推送和触发工作流仍需单独确认。保存默认账号不会修改产品仓库或自动提交代码。

## Google 资源

在 Google Cloud、Firebase 或 Google Analytics 4 中设置当前档案的 Google 用户邮箱。可选填委派服务账号邮箱和配额项目。通过 **本机检测** 发起新的 Google 授权时，可在弹出的浏览器里完成授权，等待自动复查。也可以选 **在其他设备上登录**，用可信设备扫码，再回到应用内填写返回码。GA4 个人授权还需在本档案中设置带 Analytics 只读权限的应用默认凭据，参见 [GA4 配置](resources.md)。已有基础设施委派凭据时，先检查现有配置再决定是否改用个人授权。

程序核对活动用户与 Google 返回的邮箱，按明确选择读取 [Cloud 项目](https://docs.cloud.google.com/resource-manager/reference/rest/v3/projects/search)、[Firebase 项目](https://firebase.google.com/docs/projects/api/reference/rest/v1beta1/projects/list) 或 [GA4 媒体资源](https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/accountSummaries/list)。每个服务最多读取三页、展示 100 个不同的目标。看不到某项时先检查身份、API 和组织权限。手工输入目标仍可用，但不会标记为验证成功。

## 数据与权限

- 账号默认值和产品绑定分开保存。修改或移除默认值不影响已有产品，不会撤销服务商授权。需要替换已有账号时，请在产品资源页面单独确认。
- 发现清单只在当前档案进程中可用，15 分钟后失效，重启后需重新验证。只读查询会使用 API 配额。能列出资源不代表能写入或发布。
- Chrome 与 MCP 的默认账号是供核对的公开标识。使用前仍须确认站点或 MCP 的实际登录身份。MCP 地址变化会使原绑定失效。
- 登录由相应 CLI 处理。账号设置文件保存公开标识和连接信息，不保存访问令牌、私钥或完整资源清单。

## 本地复测

运行 `pnpm typecheck`、`pnpm test` 和 `pnpm build`。在 macOS 上运行 `node_modules/.bin/electron scripts/language-smoke.cjs`，使用临时档案及模拟 GitHub 响应完成跨窗口隔离、账号核对、列出仓库和产品绑定。Google 清单、权限错误、过期与切号使用模拟测试覆盖。未使用真实的第三方账号进行资源发现。

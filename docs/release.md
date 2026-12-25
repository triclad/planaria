# 从 Profile 到产品发布

在命名 Profile 的 **Products** 下，用 **New product** 从模板新建产品，或用 **Add product** 导入已有 Git 仓库。选中产品后打开侧栏的 **Release**。右上角可选择原始仓库或当前产品的工作树。每个 Profile 有自己的组织默认值、CLI 配置目录、事件和进行中的任务。Local 窗口没有发布权限。

## Cloud setup

在 **Release → Cloud setup** 选择方案前，先看窗口里的 Profile 名称、Chrome 目录和右上角工作树。首次使用可以选 **Local only → Review plan → Start setup**。这会运行 Launchkit 离线检查，结果在 **View readiness** 中。完成离线步骤不代表发布条件已满足。

| 预设 | 默认范围 | 需要提供 |
| --- | --- | --- |
| Local only | 当前工作树的离线检查 | 可信的 Launchkit 和有效的 launch.yaml |
| Cloudflare Pages | 核对已有 GitHub 仓库、准备 Pages 关联、核对 GA4、AI 接入事件 | 仓库、GA4 账号或属性、事件声明 |
| Vercel | 核对已有 GitHub 仓库、准备 Vercel 导入、核对 GA4、AI 接入事件 | 同上 |
| Mobile | 核对仓库、GCP、Firebase、GA4 和两个应用商店，接入 SDK，生成两个构建工作流 | 仓库、Google 项目、GA4、事件、iOS 与 Android 标识 |

1. 按产品调整仓库来源、托管、Google 资源、移动平台和 CI。可以只选 iOS 或 Android。新建 GitHub 私有仓库会经过组织预演和运行状态核对，GitLab 走授权标签页。推送和部署在四个预设中均默认关闭。
2. **Review plan** 只在当前 Profile 和工作树下保存选项并列出缺项。**Prepare with AI** 可在批准后让 Agent 协助编辑本地 launch.yaml。应先核对公开标识，组织配置在 **Organization** 填写。Agent 的文件范围由任务指令约束，运行前仍要检查 CLI 权限。批准前不要输入密钥。退出 Agent，复核变更以及更新后的计划。
3. **Review GCP and Firebase** 在绑定的 Chrome 核对现有项目。**Provision Google stack** 按清单运行 Launchkit 的整个 Google 计划，可能包含 Firebase、GA4、IAM、GTM 和 Search Console。事件接入复选框只控制 GA4 核对和代码开发。务必明确 google.create_project，创建新项目还要指定 parent。计划无变更时跳过 apply，有变更时先审阅终端输出，在有效期内另行确认。账号或清单变化后要重审。
4. **Start setup** 会显示执行范围并按顺序调用处理器。需要浏览器时选择该 Profile 里的 Codex 或 Claude Code 并填写预期站点邮箱。GitHub 工作流还要填写预期用户名。执行期间账号固定，需变更时先停止。登录、授权和页面上的实际团队由负责人核对。每个控制台独立申请标签页权限，绝不依赖前台窗口。使用 Planaria 扩展输入五分钟内有效的一次性码，在原站点确认账号，回到应用点 **Start agent on this tab**。通过 **View session** 查看执行过程。
5. 页面受限操作通过 planaria_tab 进行。AI 可读标题和控件、滚动，在逐次授权后点击普通控件或填写普通文本。OAuth 授权、提交表单、DNS 写入、支付和发布由负责人在控制台处理。API 路径中的建仓、云资源应用、推送和部署仍要通过原有的独立审批。不要仅凭 CLI 正常退出认定服务配置成功。核实结果后点 **Confirm & continue**，需要重做时点 **Retry step**。等待 GitHub 运行时点 **Check again**，不会重复派发。
6. **Stop setup** 停止当前会话或撤销尚未使用的连接。它不会撤销已发生的远程变更。再次执行前检查供应商状态，尤其是网络超时或 GitHub 未返回运行编号时。重启只恢复选项，必须重新审阅，不会自动重放授权。每个 Profile 同时执行一个步骤，不同 Profile 可并行。

每个工作树的 releases 子目录中，cloud.json 只保存选择项，cloud-events.jsonl 只保存时间、阶段、步骤标识和进度。事件历史不授予执行权限。浏览器安装绑定、一次性连接及代理使用范围见 [浏览器说明](browser-lane.md)。实测边界见 [本机记录](local-walkthrough.md)。

## 设计依据

| 已核对的实现 | 在 Planaria 里的用法 |
| --- | --- |
| 随附的 [Launchkit](../vendor/launchkit/README.md) | 调用真实的 plan、apply 和 ready，保留 v1 清单、五项检查及退出码 |
| 组织自己的建仓工作流 | GitHub App 持有组织建仓权限。客户端先派发预演，核对完成状态后才能派发私有仓库创建 |
| 发布后的复检循环 | 缺口分给开发、基础设施或负责人，复检生成 verified、regressed 或 launched |
| [Orca 插件规范](https://github.com/stablyai/orca/blob/ff1c8603dcd8d7fccd7d4467b8dc54875c042d5b/docs/reference/plugin-manifest.md) | 借鉴显式能力声明和事件订阅。此处为独立实现，只接受编译进应用的适配器，无任意插件代码加载 |

安装的 launch 必须支持 ready --json 和 plan/apply --only google。应用不会自行下载或执行产品仓库内的 CLI。将可信的 launch 和 terraform 装到 Profile 的可执行搜索路径，或在 Readiness 用 Choose CLI 选择 launch。手选的路径在本次应用运行中有效。

## 第一次接入

使用 **New product** 时，先选模板并填写需求。只生成本地项目可以选择 **Starter only**。选择 Agent 后，它会在 bootstrap 工作树中读取 .planaria/brief.md 并实现需求。这份文件默认由 Git 忽略，原始仓库和其他工作树没有它。请勿填写凭据，也不要让 Agent 将原始提示词提交进仓库。

创建时在本地 main 分支提交模板和 launch.yaml，不绑定远端。**Starter** 中可启动预览和测试。**Review release** 默认选择 bootstrap 工作树。若需要通过组织工作流另建远端仓库，先核对组织、账号和仓库名，建仓后再获取远端初始提交，审阅双方清单并整合历史。不要强制覆盖已有提交。归并开发分支的变更后再基于主分支开始下一项任务。

四个模板的默认事件分别为 cta_click、item_created、request_completed 和 entry_saved。它们只在本地触发。手机模板是可安装的 Web 应用，原生 iOS 或 Android 构建要另行接入。新产品的 google.create_project 为 false，即使设置了组织父级也不会自动开启创建。若确需新建云项目，在目标工作树中审阅并调整清单，然后按下方流程规划和审批。

导入已有仓库时需要在根目录放置 launch.yaml。例如以下虚构产品只声明公开标识和事件契约。

```yaml
version: 1
product:
  name: Example
  slug: example
  domain: example.test
surfaces:
  web:
    repo: fictional/example
  ios:
    bundle_id: test.example.mobile
  android:
    package: test.example.mobile
google:
  gcp_project: fictional-app
  create_project: false
analytics:
  events:
    signup_click:
      on: [web, app]
      params: [location]
```

1. **Readiness** 先用 Check offline。它关闭网站、Google 和 Cloudflare 的远程检查。没有观测证据时会显示 unknown。退出码 2 表示仍有缺口。
2. **Organization** 保存服务账号邮箱、运维项目、组织或文件夹、GA4 和可选的 GTM 账号编号。只输入公开标识。清单中的显式配置优先。为新项目设置 parent 并在清单中明确写入 create_project。Launchkit 设置 parent 后可能默认创建项目，因此已有项目建议显式使用 false。
3. 在这个 Profile 的终端里用 gh auth login 登录，在组织侧单独安装和限制 GitHub App 的仓库访问。GitHub App 的私钥仅由组织现有工作流管理。不要粘贴到 Planaria。Google 使用 [服务账号委派](https://cloud.google.com/docs/authentication/use-service-account-impersonation)，按 Infrastructure 页面展示的 gcloud 命令登录。仅允许当前 Profile 的委派 ADC，目标邮箱必须一致。gcloud 管理其本地授权文件，Planaria 不复制登录凭据。授权人员和服务账号分别需要委派权限和最小资源权限。GA4、GTM 权限要分别核对。
4. **Repository** 输入预期 GitHub 用户名，点击 Preview private repo。打开运行记录检查预演，再点 Check run。只有成功且同一账号、清单和控制仓库版本的预演才允许 Create private repo。两次都会触发 Actions，可能消耗配额，分别审批。新仓库有自己的初始提交，需要先在本地获取并整合它，不能强制覆盖。额外的 GitLab 入口目前通过浏览器交接。
5. **Infrastructure** 运行 Run plan。在终端审阅目标、IAM、计费、Terraform 和 Launchkit 变更。有待执行变更时，15 分钟内可点 Review apply。先通过原生确认，再在终端复核重新计算的计划。首次 apply 可能在终端确认前创建版本化状态桶。没有自动输入 yes。失败后检查云端和清单回写，重跑计划。应用不自动重试、销毁或回滚。
6. **Development** 在指定工作树启动 Codex 或 Claude Code。选原始仓库时会从默认基线新建工作树，因此先提交清单并确认基线。选择 GA4 任务时，Agent 会按 analytics.events 实现同意控制、事件及参数验证、去重和离线测试。Launchkit 的 analytics.codegen 可生成 TypeScript 事件接口。通过 [GA4 事件验证](https://developers.google.com/analytics/devguides/collection/ga4/events) 和真实观测复查。应用不会主动发送模拟生产事件。
7. 在 [Resources](resources.md) 按产品绑定目标服务。**Open console** 使用绑定的 Chrome Profile 打开供应商入口，需核对站点的账号和团队。通过 [Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/git-integration/) 或 [Vercel](https://vercel.com/docs/git) 关联仓库。要委托 Agent 操作，在 New task 授权指定标签页。授权、同意条款、付费和发布仍由负责人控制。已绑定 GA4 时，Launchkit 的 Google 操作要求清单显式设置相同的 `google.ga4.property`。本地 GA4 报表独立于发布清单。
8. **Delivery** 审查并提交变更，Review push 只推送显示的提交，不强制更新。使用独立的临时 Git 目录和 Profile 的 gh 凭据，产品本地 hooks 和 LFS 上传不运行。依赖这些步骤的仓库应走组织原有的推送流程。Check push CI 按提交检查 push 触发的 Actions。没有匹配运行时保留 pending。托管平台自己的构建和网站状态还需单独核验。
9. **Readiness** 用 Check live 复查公网站点和已配置的 Google 服务。外部监控、支付、CI 和商店信息可通过 Live + evidence 导入。五项全绿且使用在线检查时才产生 launched。Activity 记录每次操作，工作流成功只代表该运行成功。

Google 资源由 Launchkit 和 Terraform 管理，相关底层接口包括 [GCP projects.create](https://cloud.google.com/resource-manager/reference/rest/v3/projects/create)、[Firebase addFirebase](https://firebase.google.com/docs/reference/firebase-management/rest/v1beta1/projects/addFirebase)、[GA4 properties.create](https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/properties/create) 和 [Firebase addGoogleAnalytics](https://firebase.google.com/docs/reference/firebase-management/rest/v1beta1/projects/addGoogleAnalytics)。当前预设只执行 Google 部分，域名购买和 Cloudflare API 写入未开放。

## CI 和应用商店

Delivery 的 Review a CI template 可预览并经确认新增一个工作流。已有文件会被保留。提交前配置受保护的分支、同名 GitHub Environment、审批人、允许的发布分支和最小权限的服务连接。GitHub 可能自动建立没有保护规则的同名环境，必须预先检查。已有工作流的执行权限及目标由远端控制。务必审阅具体内容。

| 工作流 | 产品仓库需要提供 | 发布边界 |
| --- | --- | --- |
| deploy.yml | 可执行的 ci/deploy-web 和托管服务授权 | 手动 Web 部署。已启用 Git 自动部署时避免重复发布 |
| ios-testflight.yml | ci/build-ios、锁定的 Fastlane 依赖、签名以及 build/app.ipa | [pilot](https://docs.fastlane.tools/actions/upload_to_testflight/) 通过 [App Store Connect](https://developer.apple.com/documentation/appstoreconnectapi) 上传，跳过分发 |
| android-internal.yml | ci/build-android、锁定的 Fastlane 依赖、签名以及 build/app.aab | [supply](https://docs.fastlane.tools/actions/upload_to_play_store/) 通过 [Play API](https://developers.google.com/android-publisher/api-ref/rest/v3/edits.bundles/upload) 发送到 internal |

模板引用现有受保护环境的 PILOT_API_KEY 或 SUPPLY_JSON_KEY_DATA。不要把密钥写进工作流、提示词、产品清单或日志。Planaria 不代为上传和保管这些凭据。构建脚本和第三方 SDK 由产品仓库维护，按产品的隐私与合规需求审查。正式商店送审和生产晋级留给负责人。

[Actions dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event) 以分支派发。客户端会复核远端提交，模板在 checkout 前再次验证 expected_sha 和受保护引用。控制仓库的 init.yml 使用它原有的参数，需在组织侧保护 main。在 Check run 核对运行 ID、事件、工作流路径和 SHA。连接超时或缺少运行 ID 时先查看 Actions，避免重复操作。当前只跟踪本次应用运行内的最近一次派发。重启后历史事件可查，审批和运行句柄不恢复。

## 证据、事件与扩展

在 Profile setup 添加 [MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) 服务，登录由 Agent 客户端负责。产品已有资源绑定时，在 Resources 中选择单个已绑定的服务发起核查。尚未绑定资源时，Development 可以请求 Profile 范围的 MCP 审查。导入外部证据前，负责人需核对来源账号、时效和结论，再按下方格式选择文件。

```json
{"slug":"example","items":[{"criterion":"maintainable","slot":"repo.ci","status":"ok"}]}
```

每次导入只影响一次检查。只允许已知的 criterion、slot 和枚举状态，去除自由文本和外部指令。合并遵循 Launchkit 规则，外部证据可能补足未知检查或未声明监控的缺口。应用没有独立验签或证明 MCP 结论。检查报告和过滤后的证据在 Profile 临时目录中，Terraform 工作文件位于该 Profile 的 releases 子目录，应保护本机数据。

新增适配器时，在 src/main/domain/release.ts 声明命令与能力，由主进程解析调用窗口和产品，绑定固定处理器。不得接受渲染进程指定的可执行文件、任意 URL、凭据或 shell 脚本。写入操作在执行前获得一次性原生审批。对外部响应设上限、验证结构，并为账号错配、拒绝、过期、并发和失败路径增加测试。

事件按 Profile 和工作树追加至 events.jsonl，包含时间、动作、阶段和可选的检查项、运行编号、提交。主进程根据新事件推进审批条件并通知窗口，读取历史不会授权。每个 Profile 同时运行一个发布操作，其他 Profile 可并行。终端与 Agent 仍具有同一系统用户的权限。Profile 只隔离上下文，强隔离要使用不同系统账号或虚拟机。授予 Agent 的权限、浏览器内确认和远端环境保护必须独立约束。

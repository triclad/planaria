# Planaria 本机实测与复现指南

2026 年 12 月 21 日 · macOS arm64 · Planaria 0.1.0 · Electron 45.7.0 · Codex CLI 0.179.0 · Launchkit 0.1.0

后续的[资源绑定与 GA4 报表实测](resources.md)覆盖两个 Profile 的同名产品、模拟查询以及身份不符时的拦截。

测试在独立的应用数据目录和临时 Chrome 数据目录中进行。使用虚构示例「纸鸢清单」，没有接入日常使用的 Chrome、复制账号凭据、创建远程仓库、推送代码或上线。唯一的实际 AI 开发调用由本机已登录的 Codex CLI 执行。

## 一、从需求开始

1. 在主窗口打开 **Load Chrome profiles**，选择测试账号对应的 Chrome 目录，再点 **Open session profile**。看左栏的 Profile 和目录。即使邮箱相同，也要核对目录。
2. 在该窗口选择 **New product → Web app**。填写产品名「纸鸢清单」和 slug `paper-board`。复用示例时，若同名目录已存在，换一个 slug。
3. 在 **What should it do?** 输入下面的需求，发布设置先留空，选择 **Starter only → Create product**。

> 做一个中文个人待办清单。可以新增任务、勾选完成，按「全部」「待办」「已完成」筛选，显示剩余数量。刷新后保留数据，空白不创建。适配手机，使用温暖米色背景和深青色按钮，不接外部服务。

打开 **Starter → Run tests**，初始两项测试应通过。点击 **Run locally** 启动服务器。按住 ⌘ 或 Ctrl 点击终端里这一次打印的本地地址。原始模板有英文输入框和任务列表，还没有三态筛选。返回终端点 **Stop session**。

## 二、让 Codex 实现需求

实际使用时先在当前 Profile 的 **Terminal** 中登录 Codex，核对 CLI 账号，再从 **Starter** 选择 **Codex → Build from brief**。首次创建也可以选 **Create & start Codex**。调用会向服务商发送需求，可能消耗额度。Chrome 登录和模型 CLI 登录分别授权。

本次为了录下对照并避免复制凭据，先创建模板，再从系统终端在同一 bootstrap 工作树调用真实的 `codex exec`。启用临时会话和工作树写入限制，关闭子代理和用户自定义配置。模型在原始模板上修改 README.md、app.js、index.html、style.css 和 test.mjs。没有改动 launch.yaml，也未提交这些改动。未验证新建 Profile 内一键登录及付费模型调用。

原始仓库 main 保持模板初始提交。私有需求文件 `.planaria/brief.md` 只在 bootstrap 工作树，Git 忽略它。新任务通常从仓库基线开始，若需要承接变更，先审阅并整合工作树。归档的样例源码不含 .git、.planaria 或任何 CLI 配置。

## 三、验收示例

重新打开同一 Profile 和 Starter，运行测试和预览。在浏览器中输入两项任务，勾选其中一项，切换筛选后回到「全部」并刷新。刷新要使用相同的地址、端口和浏览器 Profile。重新启动预览会分配新端口，原端口的数据可能不显示。

| 验收项 | 实测结果 |
| --- | --- |
| 原始模板与修改后回归 | 2/2、4/4 通过。归档源码使用 Node.js 24.22.1 复测 4/4 通过 |
| 空白、两次新增、勾选 | 空白未建任务，剩余数从 2 变为 1 |
| 三态筛选、刷新 | 全部 2、待办 1、已完成 1。刷新后仍勾选 1 项 |
| 本地事件 | 收到 2 次 item_created，预览窗口没有外部请求 |
| 手机宽度 | 390 × 844 视口，页面内容宽度 390，能看到 2 项任务 |
| 私有文件 | /.planaria/brief.md、/launch.yaml、/.git/config 均为 HTTP 404 |
| 停止预览 | 两轮停止后均已拒绝新的连接 |

界面通过独立 Electron 测试实例驱动打包应用，录制只捕获测试窗口。示例功能在隔离的 Chromium 预览窗口验证，真实 Chrome 归属另做测试。录屏约 59 秒，只显示开发前后，省略模型执行等待时间。

## 四、验证浏览器归属

在两个临时 Chrome 目录 Default 和 Profile 2 中，先用明确的目录参数访问同一个本地站点，写入不同的 localStorage 标记 A 和 B。再让两个 Planaria 会话交错打开站点，读取原有标记回传给本地测试服务。成功与否依据页面实际读到的值。两次初始化不计入结果。

| 路径 | Default | Profile 2 |
| --- | --- | --- |
| 窗口链接 IPC | A | B |
| window.open | A | B |
| Zsh 会话的 open | A | B |
| $BROWSER | A | B |
| MCP open_in_profile | A | B |
| 内置终端 ⌘ 点击 | A | B |

12/12 次命中。未绑定窗口、A 指定 B 目录、绑定后 Chrome 身份变更三种请求均被拒绝。测试脚本升级时修正过一次打包文件名匹配，并等终端退出后再关闭测试实例。上表来自新版打包后的完整复测。未对个人 Chrome 附加调试器。

日常在 **New task** 填网址时，默认用本窗口绑定的 Chrome。若要 AI 操作页面，选 **Use a signed-in Chrome tab** 并授权单个标签页。**Use separate agent Chrome** 会明确切换到独立浏览器。外部应用直接调用系统浏览器、改写 PATH 或使用系统级桌面控制仍可能绕过本应用。MCP 实测覆盖协议路由，不代表任意模型在任何提示词下都会选择该工具。

## 五、选择云资源并执行

从 **Review release → Cloud setup** 进入，核对右上角选择的工作树。点击预设并修改服务组合，再点 **Review plan**。本次没有填写真实公开标识，按以下预期验证阻止执行的行为。

| 预设 | 计划步骤 | 被阻止的步骤 | 实测 |
| --- | ---: | ---: | --- |
| Cloudflare Pages | 5 | 3 | 缺仓库及 GA4 标识，Start setup 禁用 |
| Vercel | 5 | 3 | 缺仓库及 GA4 标识，Start setup 禁用 |
| Mobile | 11 | 9 | 另缺项目及两端应用标识，Start setup 禁用 |
| Local only | 1 | 0 | Start setup 执行真实离线检查，View readiness 可见结果 |

需要补齐项目配置时选 **Prepare with AI**。它在你确认后向所选 Agent 下发本地清单任务。组织账号在 **Organization** 中配置，凭据由工具自身管理。要启动远端步骤，按[云资源指南](release.md#cloud-setup)逐项核对审批、标签页、目标账号和结果。已执行的操作不会随停止自动撤销。

离线结果中，访问性和升级能力为未知，可观测性、可维护性和变现为红色。示例缺少上线站点、真实埋点和监控、CI、发布及收入证据。这个结果只说明检查执行完毕。

## 验证边界

- 项目测试 21 个文件，132 项通过，跳过 1 项 Linux/Xvfb 专用 Chrome 测试。类型检查、构建、macOS 本地签名校验通过，未进行 Apple 公证。
- 云计划测试覆盖目标变化、确认被拒、凭证不落日志、工作流编号核对、停止、超时及重试。两种 Agent 的测试各走一次真实回环 HTTP 桥，使用模拟扩展和模型客户端，验证错误来源被拒、页面快照返回和下一个站点重新授权。
- 未使用个人登录态操作云控制台，未实测云端建仓、资源创建、GA4 收数、推送、CI 发布或商店上传。真实服务的 OAuth、验证码、危险提交及费用仍需负责人核对。

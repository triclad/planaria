# 产品旅程

侧栏 **Products → Product journey**（选中产品时也会在产品下出现）打开产品旅程。它把一个创意或产品从方向到迭代分成八段：
方向选型、数据报告、启动项目、开发、资源与账号、发布上架、数据追踪、迭代。每一段列出要做的步骤、谁来做、现在的状态，
**去处理** 打开对应的面板（Product ideas、New product、Accounts & connections、Resources、Release、GA4 reports）。

## 状态从哪里来

旅程不另存各面板的数据，每次打开时从现有模块推导：

| 事实 | 来源 |
| --- | --- |
| 创意的标题、目标用户、证据、待验证问题、决定、AI 调研 | Product ideas |
| 产品、工作树、运行中的 Agent 会话、提交数、launch.yaml、Android 项目、发布工作流 | 产品列表和本地仓库 |
| 已绑定的服务、本次运行中最近一次 GA4 读取 | Resources |
| 账号验证状态 | Accounts & connections |
| Launchkit 五项检查和是否在线检查 | Release（结果在 Planaria 重启前有效） |

只存两样东西，位置是本 Profile 的 `journeys/<摘要>.json`：

- 产品选的平台（Web、Android、iOS）和托管（Cloudflare、Vercel），决定第 5 到第 7 段需要哪些步骤。
- 「我已完成」：Planaria 看不到结果、只能你自己做的步骤（在 Play Console 建应用、提交审核），点一下记下时间，可以撤销。

文件名用产品 id、仓库路径和加入时间的摘要，删掉产品再加回同名产品会从默认值开始，和 Resources 的做法一致。

## 步骤的执行者和状态

执行者：**Planaria 自动**（可能通过本机 Agent）、**命令行登录**（gh、gcloud）、**在你的 Chrome 里**、**只能你做**。
状态：已完成、待做、进行中、受阻（例如 Local 窗口里没有账号和发布）、无法判断、尚未开放（写明计划在哪个阶段加入）、已跳过（导入的仓库没有创意，前两段跳过）。

旅程只负责引导和跳转，不执行任何写操作。建仓、云资源、推送、部署、商店提交仍在各自面板里逐次请你批准，注册、付款、提交审核由你完成。

## 计划中的阶段

1. 产品旅程（本页）。
2. 方向与候选（见 [directions.md](directions.md)）：一个方向放多个候选，默认用 MCP（先接 AIsa）调研每个候选，AppMagic 导出文件可选；打分并生成结构化报告，收入缺数据时显示缺失。
3. Web + Android 发布：Cloudflare、Vercel 命令行验证，Play 商店资料填到提交前，内部测试轨道回读（发布引导的安卓一栏已做上传和回读，见 [安卓应用](android.md)；商店资料还没做）。
4. 数据追踪：本机定时快照和版本标记。
5. 迭代闭环：数据信号变任务，下一次检查复核。
6. iOS。

## 本地复测

```sh
pnpm typecheck
pnpm test tests/journey.test.ts tests/journey-center.test.ts
pnpm dev
```

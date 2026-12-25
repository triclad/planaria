# 在写代码之前发现产品机会

在侧栏 **Products → Product ideas** 打开创意库，尚未添加产品也可以使用。创意保存在当前 Profile 的本机目录，多个工作树共用。Local 的创意留在 Local。需要使用模型调研或指定 Chrome 打开来源时，建议一开始就进入对应的命名 Profile。

## 收集线索

- **Discover** 提供三个可编辑的示例假设，分别涉及多产品发布、工作室客户审批和增长数据复核。定价及门槛均为实验设想。
- 用 **Search** 主动查询 [GitHub 公开的未关闭 Issue](https://docs.github.com/en/rest/search/search#search-issues-and-pull-requests) 或 [Ask HN](https://hn.algolia.com/api)。提交 2 到 80 个字符的公开关键词，前者按互动情况、后者按相关度，最多显示 8 条。可尝试 `duplicate events` 或 `client approval`。不要输入客户名称、凭据或私有项目资料。公共检索无需账号，服务可能限流，结果偏向技术人员。
- **Open source** 在当前绑定的 Chrome 打开原始讨论。点 **Capture idea**，日期、标题和链接进入证据栏。可以新建创意，或在编辑前选择已有创意并追加这条证据。支持在 **New idea** 手动记录其他渠道、访谈或反例。
- 标题必填，其他空白会变成下一步核查的问题。用 **Explore / Test demand / Build / Parked** 记录负责人判断，在 **My ideas** 搜索和筛选。标记 Build 本身不会创建项目。

## 调研和决策

1. **Save idea** 生成本地研究简报，包括用户、问题频率、首版方案、替代办法、渠道与定价、实验、证据和待验证问题。不需要网络或模型。参考[公开资料调研示例](idea-example.md)。
2. 可选 **Research with AI…**。选择已登录的 Codex 或 Claude Code，确认发送内容后才启动。模型会看到创意简报，包含商业设想。证据与链接默认不发给模型，勾选后才加入。公开搜索可能透露方向，模型调用可能消耗额度。
3. 调研任务在独立目录中运行，要求 Agent 对比三个方向、竞品与价格、来源和反例，并给出验证门槛与停止条件。Planaria 不给这项任务注入 Profile 的 MCP 服务或浏览器启动器。CLI 本身仍有独立配置和权限，请复核工具请求。没有可用搜索能力时应记录未知项。
4. 等 Agent 写完 `report.md`，退出 CLI，在 **Product ideas → Recent** 重开原创意，点 **Load AI report**。根据你的原始问题核查来源。创意有变化时会提示报告可能过时。每个创意显示最新一次研究，下一轮之前可点 **Export Markdown** 保存当前报告。导出只写入新文件，只有已加载的 AI 内容才会随简报导出。
5. 确认方向后，回到 **Edit idea** 修改首版功能和验收目标。选 **New product from idea**，检查模板、名称和开发简报。默认 **Starter only**。原始证据、商业笔记、替代方案和模型输出不会自动写入开发提示词。创建成功后创意保留，并通过 **Open product** 回到对应产品。继续使用 [Resources](resources.md) 和 [Release](release.md) 配置服务。

## 本机验收

2026 年 12 月 21 日，macOS arm64。以通用关键词 `export` 匿名实查两个来源，均通过返回值检查。用开发构建和打包版各运行一次双 Profile 测试。脚本使用临时目录、虚构线索、模拟审批和 Agent 输出，实际运行本地 Git 建仓、工作树创建、简报和 Markdown 文件导出。验证了取消调研、加载结果、证据默认排除、产品关联与 Profile 隔离。未调用实际付费模型，未向外发布。

```sh
pnpm typecheck
pnpm test
pnpm build
node_modules/.bin/electron scripts/ideas-smoke.cjs
```

公开来源的联网验证可独立运行 `PLANARIA_PUBLIC_SEARCH=1 pnpm test tests/signals.test.ts`。它发送固定的通用关键词，不读取用户项目资料。

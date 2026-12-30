<h1><img src="resources/icon.png" alt="" width="48" valign="middle" /> Planaria</h1>

[English](README.md)

**一个客户一个档案，放好 AI 助手、浏览器和云账号。**

Planaria 是桌面应用，给同时服务几个客户的开发者用。每个档案有自己的 Claude Code 或 Codex 登录、绑定的 Chrome 个人资料，以及 GitHub、Google Cloud 和 Cloudflare 配置。Claude Code 在 Chrome 里启动时，Planaria 会核对打开的窗口对不对。

![档案里的 AI 与浏览器页面](site/docs/img/en/organization.webp)

> **目前是预览阶段，还没有公开下载。** 截图使用虚构账号，除非图下另有说明。
>
> [Nightly 预览版](https://github.com/triclad/planaria/releases)提供源码归档和 SHA-256 校验文件。新工作流见[终端工作台](docs/terminal-workbench.md)。

## 能做什么

- **绑定正确的 Chrome。** 登录、注册、付款和控制台只在绑定的 Chrome 里打开。没有绑定时先停下，不会改用别的浏览器。
- **两个客户同时开着。** 点左边的头像切换。离开的档案里，终端和 AI 会话继续运行。
- **不对就停下。** 缺扩展、换了账号或开错窗口时不会启动，并说明原因。
- **发布、更新、退回。** 先在本机彩排，确认网址和账号后再发布到 Cloudflare。购买域名是可选的。

密码、验证码、付款和授权都由你完成。创建云资源或删除东西，都要先经过你同意。

Planaria 运行你已安装的 Claude Code 或 Codex，使用你自己的订阅，不包含也不转售 AI 额度。档案不是安全边界，所有档案都属于同一个系统用户。

## 从源码运行

需要 Node 22、pnpm 10 和 Git。

```bash
pnpm install
pnpm build:launchkit
pnpm dev
```

## 接着看

- [教程和案例](docs/learn/README.md)
- [怎么获得帮助](SUPPORT.md)
- [全部文档](docs/README.md)

**名字的由来。** 涡虫（planaria）属于三肠目（triclad），肠道有三条分支，在身体中间汇合。Planaria 的每个档案也有三条：AI 助手、浏览器和云账号。Planaria 由 [Triclad](https://github.com/triclad) 制作。

许可证：[MIT](LICENSE)。改编自 Orca 的部分列在 [NOTICE.md](NOTICE.md)。Planaria 是独立项目，与 Anthropic、OpenAI、Google、GitHub、Cloudflare 没有隶属关系。

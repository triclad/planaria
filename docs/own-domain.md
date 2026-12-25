# 自己的域名

这一步是可选的。网站上线后已经有免费网址，不买域名也算完成。

发布引导的「网站」里有 **自己的域名**，标着「可选」，默认收起。点 **设置自己的域名** 才会展开：查名字、看价格、确认购买、自动接到网站，再从外部打开核对。点 **跳过这一步** 会记住选择，之后可以点 **现在设置域名** 重新打开。已经下单或域名已接好时不能跳过，以免看不到订单。
注册商是 Cloudflare。网站还没上线时不显示这一块。

这是 Planaria 里唯一会花钱的动作。其他付款（开发者账号、广告、订阅）仍然由你自己在对应网站完成。

## 走一遍

| 步骤 | 谁做 |
| --- | --- |
| 在 Cloudflare 设默认付款方式 | 你，只做一次 |
| 在 Cloudflare 填联系人信息，接受域名注册协议 | 你，只做一次 |
| 在 Cloudflare 建一个有效期 7 天的密钥，贴进 Planaria | 你 |
| 查名字和价格（一次查 8 个常见后缀，或查一个完整域名） | Planaria |
| 看完整价格，选到期后是否自动续费，勾选接受协议，点「用 … 购买」 | 你 |
| 在系统弹窗里再确认一次 | 你 |
| 再读一次价格、下单、查结果 | Planaria |
| 准备 DNS、把域名登记到网站、加 CNAME、从外部逐个文件核对 | Planaria |
| 确认 Cloudflare 发来的邮箱验证信；域名能用后在 Cloudflare 删掉密钥 | 你 |

已经在 Cloudflare 网页上买好的域名，搜它的全名会显示「已经在你的账号里」，点「接到网站」即可，不再付款。

### 密钥要哪些权限

| 范围 | 权限 | 级别 |
| --- | --- | --- |
| Entire Account | Registrar Domains | Admin |
| Entire Account | Cloudflare Pages | Edit |
| All Domains | Zone | Edit |
| All Domains | DNS | Edit |

发布网站用的 wrangler 登录没有域名权限，所以这里要单独一个密钥。Cloudflare 的预填链接能带上后三行，
域名注册那一行官方文档没有给出预填名称，要手动加。

## 不会买错、不会买两次

1. **只有人能买。** 购买只从 Planaria 窗口的一条消息（`domains:buy`）进来，要带上屏幕上那份报价的编号、续费选择和接受协议；
   之后还有操作系统自己的弹窗，写明域名、年限、现在扣多少、之后每年多少、是否自动续费、不能退款、从哪个账号扣。
   网页脚本、提示词和 AI 都按不了这个弹窗。AI 会话没有任何工具、地址或文件通到这里，也看不到密钥。
2. **价格要一模一样。** 报价 10 分钟有效。确认之后、下单之前再读一次，首年、续费、币种、年限有一项变了就停，显示新价格重新确认。
   溢价域名、读不清的价格一律不卖。
3. **一次确认只发一单。** 先把订单写进硬盘（落盘后才发），再发一次请求，这个请求没有任何自动重试。
   超时、断线、5xx 都记为「不确定」，之后只查不买：查账号里有没有这个域名、有没有这个订单。
4. **没查清之前不能再买。** 关掉重开、换产品、重新报价都一样。只有同时满足「过了 3 分钟、Cloudflare 没有这个订单也没有这个域名、
   注册局仍在卖」才算没买成，而且要你重新看价格、重新确认。订单记录读不出来时也不允许购买。
5. **自动续费必须自己选。** 没有默认值，下单时照你的选择传给 Cloudflare，买完再读回实际状态。
6. **不动别人的东西。** 域名已有 A / AAAA / CNAME 记录时停下来告诉你，不删除；Pages 项目和线上网址对不上时也停。

## 密钥放哪里

存在系统钥匙串加密的文件里，只有主进程能读，不写进日志、记录、提示词或窗口。这把密钥能花钱，
所以域名接好、没有未完成的订单后，Planaria 会自动删掉它；你再到 Cloudflare 删一次就彻底失效。

## 和 launchkit 的关系

规则和顺序来自 launchkit 的 `cloudflare.register_domain`（`resources/cloudflare.py`）：查价、买前再比对、不买溢价、
同一个域名不买第二次，然后 zone → Pages 自定义域名 → CNAME。没有直接调用 `launch apply`，因为：

- 发布引导不要求装 Python 和 Launchkit，新手电脑上没有它们；
- launchkit 用上限和终端里的 `yes`（或 `--auto-approve`）确认，这里要确认的是一个准确金额，而且不能由 AI 代答；
- launchkit 的客户端遇到 503 会重发请求，下单也一样；断线时报错退出，不查结果。这里下单只发一次，之后只查。

域名接好后不会改 `launch.yaml` 的 `product.domain`。用 launchkit 管这个产品时要自己改，否则 GA4、GTM 仍按旧网址设置。

## 本机存什么

`<app data>/publish/domains/<摘要>.json`：订单（域名、年限、确认的价格、续费选择、时间、状态）和连接进度。没有密钥、联系人或付款信息。

## 怎么测

```sh
pnpm test tests/own-domain.test.ts
pnpm build && node scripts/domain-walk.mjs <截图文件夹>
```

测试和走查用的 Cloudflare 是 `tests/helpers/registrar.mjs`，只在内存里，按官方文档的格式回答。
PR 加 `domain-walk` 标签在 Linux 和 Windows 上走一遍真实窗口，`domain-walk-mac` 走 macOS（分钟数约按 10 倍计）。

**还没有对真实的 Cloudflare 跑过**：真实下单、预填密钥链接、权限不足时的报错格式、新域名多久能打开。

接口依据（2026-12-22 读）：
[Registrar API](https://developers.cloudflare.com/registrar/registrar-api/)、
[Pages 自定义域名](https://developers.cloudflare.com/pages/configuration/custom-domains/)、
[密钥预填链接](https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/)。

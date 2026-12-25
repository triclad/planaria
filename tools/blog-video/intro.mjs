import { cards, chat, flow, h, list, next, table } from './kit.mjs'
const D = [148,26,984,615], A = [0,0,1278,798.75]
// A picture of the website, with a frame. The pictures are made by tools/site-shots.
const pic = (c, id, w, note, top = 185) => `<img class="abs" data-c="${c}" src="../../../site/assets/shots/zh/${id}.webp" style="left:${(1920 - w) / 2}px;top:${top}px;width:${w}px;border-radius:18px;box-shadow:0 14px 44px rgba(30,30,70,.22)">` + `<p class="abs" data-c="${c}" style="right:110px;top:88px;font-size:26px;padding:8px 18px;border:2px solid #E2B248;border-radius:12px;background:#FFF3D6;color:#704800">${note}</p>`
export default { id: 'intro', file: 'intro-0.3.3', title: 'Planaria 是什么', plain: true, badge: '演示：市场数据是虚构的，Cloudflare 用本机程序代替', real: ['一个圈','开发','上线后的样子'], beats: [
{ kind:'slide', say:'现在写代码，AI 已经很快了。真正难住人的，是前面和后面：做什么，怎么放到网上，放上去以后怎么办。' },
{ kind:'app', step:'一个圈', cam:D, notes:[['装在你电脑上','装在你的电脑上'],['连在一起','从想法到改版，连成一圈']], say:'这就是 Planaria，一个装在你电脑上的应用。它把这一整圈，连在一起。' },
{ kind:'app', step:'选方向', cam:[148,165,984,615], camAt:'写清楚什么', notes:[['比较几个方向','比较几个方向'],['什么时候该停','写清楚什么时候停']], say:'动手之前，它帮你比较几个方向，写清楚什么时候该停。' },
{ kind:'app', step:'开发', cam:[290,90,720,450], notes:[['你自己的','用你自己的 Claude Code 或 Codex'],['都在你的电脑上','文件都在你的电脑上']], say:'开发的时候，它启动你自己的 Claude Code，或者 Codex。代码和文件，都在你的电脑上。' },
{ kind:'slide', say:'要用谷歌云、GitHub？点带我设置。它打开对的网页，圈出该点的地方。建什么，花多少钱，先给你看，你同意了才做。' },
{ kind:'app', step:'彩排', cam:D, notes:[['先在本机彩排','先在本机彩排'],['直接停下来','有问题就停下来']], say:'发布之前，先在本机彩排。测试没通过，或者混进了密码，它会直接停下来。' },
{ kind:'app', step:'上线', cam:D, notes:[['由它来做','技术步骤由它来做'],['一定先问你','公开之前先问你']], say:'放到网上，技术步骤由它来做。真正公开之前，一定先问你。' },
{ kind:'app', step:'退回', cam:[300,270,800,500], notes:[['每次发布','每次发布都有记录'],['回到上一版','点一下，回到上一版']], say:'每次发布都有记录。新版本不好，点一下，就回到上一版。' },
{ kind:'slide', say:'想换上自己的域名，它把首年和续费的价格都列出来，买不买，由你决定。' },
{ kind:'slide', say:'想做安卓应用，就先发给测试员。它帮你打包、签名，再核对测试员拿到的是哪一版。' },
{ kind:'app', step:'看数据', cam:[300,130,800,500], notes:[['访问统计','接上访问统计']], say:'还可以接上访问统计，看看有没有人来。' },
{ kind:'slide', say:'离真正的上线还差什么？点一下检查，五项结果，一眼看清。' },
{ kind:'slide', say:'注册、登录、付款，和点头同意，这四件事留给你。其他的，它一步一步，带着你走。' },
{ kind:'app', step:'上线后的样子', cam:[150,56,980,612.5], notes:[['出门清单','出门清单，真实的公开网址']], say:'这个出门清单，就是用 Planaria 放到网上的。' },
{ kind:'slide', say:'跟着教程做一遍，从一个想法，到一个能打开的网址。' },
], slides: [
 { b:[0,0], html: h('0|现在写代码','写代码已经很快了，难的是<span class="acc">前面和后面</span>') + flow([['0|做什么','做什么？'],['0|现在写代码','写代码'],['0|怎么放到','怎么放到<br>网上？'],['0|放上去以后','放上去<br>以后呢？']], 320, { w: 370, big: 1, arrows: ['0|做什么'] }) },
 { b:[4,4], html: h('4|要用谷歌云','云账号怎么开？<span class="acc">带我设置</span>') + pic('4|点带我设置','setup',1090,'演示：谷歌的账号是替身') },
 { b:[8,8], html: h('8|想换上','自己的域名，先看清价格') + pic('8|想换上','domain-close',1300,'演示：没有真的下单，价格是示例') },
 { b:[9,9], html: h('9|想做安卓','安卓应用，先发给测试员') + pic('9|想做安卓','android-close',1300,'演示：Google Play 是替身，没有真的上传') },
 { b:[11,11], html: h('11|离真正','离真正的上线，还差什么？') + pic('11|点一下检查','check-close',1150,'演示：示例产品「出门清单」') },
 { b:[12,12], html: h('12|注册','这四件事留给你') + `<div class="abs card" style="left:110px;top:280px;width:1700px;height:260px;display:grid;grid-template-columns:repeat(4,1fr);align-items:center;text-align:center;font-size:56px;font-weight:700"><span data-c="12|注册">注册</span><span data-c="12|登录">登录</span><span data-c="12|付款">付款</span><span data-c="12|和点头">点头同意</span></div><p class="abs ok" data-c="12|其他的" style="left:112px;top:620px;font-size:46px"><b>其他的，它一步一步带着你走</b></p>` },
 { b:[14,14], html: h('14|跟着教程','从一个想法，到一个能打开的网址') + flow([['14|从一个想法','想法'],['14|从一个想法','比较'],['14|从一个想法','开发'],['14|到一个能','上线'],['14|到一个能','再改一版']], 320, { w: 290, big: 1 }) },
] }

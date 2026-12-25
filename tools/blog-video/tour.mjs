import { cards, chat, flow, h, list, term } from './kit.mjs'
export default { id: 'tour', file: 'tour-0.3.3', title: '认识 Planaria，装好 AI 工具', beats: [
{ kind:'slide', say:'这套教程，从一个想法开始，最后做出一个别人能打开的网站。你不用会写代码。' },
{ kind:'slide', say:'一个产品从想到做，再到有人用，大概要走七步。比较方向，启动项目，开发，彩排，上线，看数据，再改下一版。' },
{ kind:'slide', say:'其中写代码这一步，交给 AI 工具。前前后后的其他事，由 Planaria 带着你做。' },
{ kind:'slide', say:'留给你自己的只有四种事：注册，登录，付款，还有点头同意。' },
{ kind:'slide', say:'所以开始之前，要先装好一个 AI 工具。常用的有两个，Claude Code 和 Codex。' },
{ kind:'slide', say:'怎么选？你平时已经在用 Claude，就装 Claude Code。平时用 ChatGPT，就装 Codex。用同一个账号登录就行。' },
{ kind:'slide', say:'两个都没用过，就先装 Claude Code，这套录像用的就是它。装一个就够，以后随时能换。' },
{ kind:'slide', say:'安装只要一行命令。打开电脑上的终端，把教程里的这一行粘贴进去，按回车，等它跑完。' },
{ kind:'app', step:'认识界面', cam:[0,0,1278,798.75], notes:[['左边是你的产品','左边：产品，和每一步的工具']], say:'打开以后，左边是你的产品，还有每一步要用的工具。' },
{ kind:'app', step:'认识界面', cam:[0,0,1278,798.75], notes:[['中间是干活','中间：写代码、跑测试、看结果']], say:'中间是干活的地方。写代码、跑测试、看结果，都在这里。' },
{ kind:'app', step:'认识界面', cam:[758,40,520,325], camAt:'智能体这一栏', notes:[['右边看状态','右边：看状态']], say:'右边看状态。智能体这一栏，列的是它在这台电脑上找到的 AI 工具。' },
{ kind:'app', step:'确认 AI 工具', cam:[758,40,520,325], notes:[['看到绿点','绿点，写着「已检测到」'],['有一个绿点','有一个就够']], say:'看到绿点，写着已检测到，就说明能用了。有一个绿点就够。' },
{ kind:'app', step:'确认 AI 工具', cam:[758,40,520,325], notes:[['全都是灰的','全是灰的：先看命令跑完没有'],['重新打开','再重新打开 Planaria']], say:'如果全都是灰的，不用急。先确认刚才的命令跑完了，然后关掉 Planaria，重新打开一次。' },
{ kind:'app', step:'换成你习惯的样子', cam:[758,474,520,325], notes:[['换语言','语言'],['深色和浅色','深色或浅色']], say:'右下角可以换语言，也可以换深色和浅色。' },
{ kind:'slide', say:'准备好了。记住一句话，先想清楚做什么，再动手做。下一段，我们来比较几个方向。' },
], slides: [
 { b:[0,3], html: h('0|这套教程','从一个想法，到一个<span class="acc">别人能打开</span>的网站') + flow([['1|比较方向','比较方向'],['1|启动项目','启动项目'],['1|开发','开发'],['1|彩排','彩排'],['1|上线','上线'],['1|看数据','看数据'],['1|再改下一版','再改一版']], 250, { hot: 2, cue: '2|写代码这一步' })
  + `<p class="abs acc" data-c="2|写代码这一步" style="left:470px;top:400px;width:500px;text-align:center;font-size:36px"><b>AI 工具来写</b></p><p class="abs ok" data-c="2|由 Planaria" style="left:1010px;top:400px;font-size:36px"><b>其余的，Planaria 带着你做</b></p>`
  + `<div class="abs card" data-c="3|留给你" style="left:110px;top:540px;width:1700px;height:290px"><span class="tag">你自己来</span><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:24px;margin-top:34px;font-size:52px;font-weight:700;text-align:center"><span data-c="3|注册">注册</span><span data-c="3|登录">登录</span><span data-c="3|付款">付款</span><span data-c="3|还有点头">点头同意</span></div></div>` },
 { b:[4,6], html: h('4|所以开始之前','写代码的 AI 工具，选哪个？') + cards([
   { c:'4|Claude Code', t:'Claude Code', l:[['5|你平时已经','平时已经在用 Claude'],['6|两个都没','两个都没用过，也先选它']] , win:'6|就先装' },
   { c:'4|和 Codex', t:'Codex', l:[['5|平时用 ChatGPT','平时已经在用 ChatGPT']] }], 250, 380)
   + `<p class="abs" data-c="5|用同一个账号" style="left:112px;top:680px;font-size:38px">用平时的那个账号登录，费用按你自己的套餐算</p><p class="abs ok" data-c="6|装一个就够" style="left:112px;top:760px;font-size:44px"><b>装一个就够，以后随时能换</b></p>` },
 { b:[7,7], html: h('7|安装只要','安装 Claude Code，只要一行命令') + term([['7|把教程里的','curl -fsSL https://claude.ai/install.sh | bash'],['7|等它跑完','安装完成']], 250, '7|打开电脑') + list([['7|打开电脑','打开「终端」',],['7|把教程里的','粘贴这一行，按回车'],['7|等它跑完','等它跑完']], 560, 26) },
 { b:[14,14], html: h('14|准备好了','先想清楚做什么，再动手') + list([['14|准备好了','AI 工具有一个绿点，就可以开始'],['14|记住一句话','先比较方向，再写代码']], 260) + `<p class="abs" data-c="14|下一段" style="left:112px;top:660px;font-size:38px"><span class="tag">下一段</span>　选方向，看报告</p>` },
] }

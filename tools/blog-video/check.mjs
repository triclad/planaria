// The five-light launch check with the built-in Launchkit. The check on the computer is real; the product is the example 出门清单.
import { cards, flow, h, list, next } from './kit.mjs'
export default { id: 'check', title: '上线检查：还差什么，一眼看清', badge: '演示：示例产品「出门清单」', beats: [
{ kind:'slide', say:'网址打得开，是不是就算上线了？还差得远。没人找得到，坏了没人知道，想收钱也收不了，这样的产品，只是放在网上而已。' },
{ kind:'slide', say:'我们把上线分成五件事。打得开，看得到，顾得到，改得动，收得到钱。每一件都亮绿灯，才算真的上线。' },
{ kind:'app', step:'打开发布检查', notes:[["发布检查", "产品下面：发布"], ["离线检查", "离线检查：只看电脑里的"]], say:'在档案里选中产品，打开发布，就是发布检查。先点离线检查，它只看你电脑里的项目，不联网，也不花钱。' },
{ kind:'app', step:'看结果', notes:[["一项一项", "五项，一项一项列出来"], ["还没做到", "没做到的写在下面"], ["该谁来补", "后面写着该谁来补"]], say:'五项一项一项列出来。没通过的，下面写着还没做到什么。每一条的最后，写着该谁来补：写代码的 AI，云服务，还是你自己。' },
{ kind:'app', step:'未知是什么意思', notes:[["未知", "未知：离线时查不到"], ["在线检查", "在线检查：真的打开网站"]], say:'看到未知，不是坏了，是不联网就查不到。点在线检查，它会真的打开你的网站，再看一遍。' },
{ kind:'app', step:'打得开', notes:[["网址通不通", "网址打得开"], ["搜索引擎", "搜索引擎能不能收录"]], say:'比如第一项，可访问性，说的就是打得开。它看网址通不通，是不是安全连接，还有搜索引擎能不能收录。' },
{ kind:'slide', say:'不用一次全补完。按这个顺序来。第一周，先做到打得开和看得到。有人天天在用，再补顾得到和改得动。有人愿意付钱，再接收款。' },
{ kind:'app', step:'交给 AI 补', notes:[["标着代码", "标着代码的，交给 AI"], ["开发", "左边：开发"]], say:'标着代码的，可以直接交给 AI。左边打开开发，它会在单独的副本里动手，做完你再检查一次。' },
{ kind:'slide', say:'回顾一下。五盏灯，不用一天点亮。每次发新版以后查一遍，看看有没有原来是绿的，又变红了。下一段，决定下一轮改什么。' },
], slides: [
 { b:[0,0], html: h('0|网址打得开','网址打得开，就算上线了吗？') + cards([{ c:'0|没人找得到', t:'没人找得到', l:[] }, { c:'0|坏了没人', t:'坏了没人知道', l:[] }, { c:'0|想收钱', t:'想收钱收不了', l:[] }], 280, 170) + `<p class="abs acc" data-c="0|只是放在" style="left:112px;top:540px;font-size:48px"><b>这只是「放在网上」，还不算上线</b></p>` },
 { b:[1,1], html: h('1|我们把上线','真的上线，要做到五件事') + `<div class="abs" style="left:110px;top:270px;width:1700px;display:grid;grid-template-columns:repeat(5,1fr);gap:26px">${[['打得开','可访问性'],['看得到','可观测性'],['顾得到','可维护性'],['改得动','可升级性'],['收得到钱','变现能力']].map(([a, z]) => `<div class="card" data-c="1|${a}" style="text-align:center;padding:40px 8px"><div style="width:46px;height:46px;border-radius:50%;background:#0B7F55;margin:0 auto 26px"></div><p style="font-size:44px"><b>${a}</b></p><p style="font-size:30px;margin-top:12px">${z}</p></div>`).join('')}</div><p class="abs ok" data-c="1|每一件都" style="left:112px;top:640px;font-size:46px"><b>每一件都亮绿灯，才算真的上线</b></p>` },
 { b:[6,6], html: h('6|不用一次','不用一次补完，按顺序来') + cards([{ c:'6|第一周', tag:'第一周', t:'打得开、看得到', l:[] }, { c:'6|有人天天', tag:'有人天天在用', t:'顾得到、改得动', l:[] }, { c:'6|有人愿意', tag:'有人愿意付钱', t:'收得到钱', l:[] }], 290, 240) },
 { b:[8,8], html: h('8|回顾一下','这一段记住两件事') + list([['8|五盏灯','五盏灯，不用一天点亮'],['8|每次发新版','每次发新版以后，再查一遍']], 260) + next('8|下一段','决定下一轮改什么') },
] }

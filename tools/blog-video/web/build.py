import json,subprocess,re,os,html,glob
NEW=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SITE=os.path.dirname(os.path.dirname(NEW))+'/site'; OUT=SITE+'/blog'
from PIL import Image
CH={}
ALL=['tour','direction','create','develop','rehearse','hosting','domain','update','data','check','iterate','google','github','android','intro']
for f in ALL: c=json.loads(subprocess.check_output(['node','-e',f"import('{NEW}/{f}.mjs').then(m=>console.log(JSON.stringify(m.default)))"])); CH[f]=c
MARK=re.search(r'<symbol id="mk".*?</symbol>',open(SITE+'/index.html').read(),re.S)[0]
def dur(f):
    try: return float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f]))
    except Exception: return 0
def size(f): return Image.open(f).size
# A lesson that was changed after going live has a new file name, so no cache serves the old film.
def film(i): return CH[i].get('file',i)+'.mp4'
def video(m):
    i=m[1]; c=CH[i]; f=film(i); d=dur(f'{OUT}/video/{f}'); t=f'{int(d//60)}:{int(d%60):02d}'
    tr=''.join(html.escape(b['say']) for b in c['beats'])
    return f'''<figure><video controls preload="none" playsinline poster="/blog/img/v-{i}.webp" width="1920" height="1080" aria-label="录像：{c['title']}"><source src="/blog/video/{f}" type="video/mp4"></video>
<figcaption>录像：{c['title']}（{t}，有解说和字幕）</figcaption><details><summary>看解说文字</summary><p>{tr}</p></details></figure>'''
def shot(m):
    n,cap=m[1],m[2]; w,h=size(f'{OUT}/img/{n}.webp'); return f'<figure><img src="/blog/img/{n}.webp" width="{w}" height="{h}" loading="lazy" alt="{html.escape(re.split("。",cap)[0])}"><figcaption>{cap}</figcaption></figure>'
# On a phone each table row becomes a small card, so every cell needs its column's name.
def rows(m):
    heads=re.findall(r'<th>(.*?)</th>',m[0]); n=[0]
    def cell(c): k=n[0]%len(heads); n[0]+=1; return f'<td data-h="{html.escape(heads[k])}">'
    return re.sub(r'<td>',cell,m[0])
def tables(s): return re.sub(r'<table>.*?</table>',rows,s,flags=re.S)
def fill(s): return tables(filled(s))
def filled(s): return re.sub(r'\{\{shot ([\w-]+)\|(.*?)\}\}',shot,re.sub(r'\{\{video (\w+)\}\}',video,s))
def page(path,title,desc,body,img):
    nav=lambda h,t:f'<a href="{h}"'+(' aria-current="page"' if h=='/blog/' else '')+f'>{t}</a>'
    doc=f'''<!DOCTYPE html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · Planaria</title>
<meta name="description" content="{desc}">
<meta name="robots" content="noindex">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="{img}">
<link rel="icon" href="/assets/planaria-favicon.svg" type="image/svg+xml">
<link rel="icon" href="/assets/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=Noto+Sans+SC:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/blog/blog.css">
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">{MARK}</svg>
<header class="nav"><div class="wrap">
<a class="logo" href="/" aria-label="Planaria 首页"><svg viewBox="0 0 64 64"><use href="#mk"/></svg>Planaria</a>
<nav class="links">{nav('/#features','账号工作台')}{nav('/#demo','任务演示')}{nav('/blog/','博客')}{nav('/#faq','常见问题')}</nav>
<a class="dl" href="/#download">下载</a>
</div></header>
<main class="wrap">
{body}
</main>
<footer><div class="wrap"><span>Planaria</span><a href="/">首页</a><a href="/blog/">博客</a><span>录像解说由 AI 语音合成</span><span class="sp">© 2026 NGMOB PTE. LTD.</span></div></footer>
{{script}}
</body>
</html>
'''
    os.makedirs(os.path.dirname(f'{OUT}/{path}') or OUT,exist_ok=True); return doc,f'{OUT}/{path}'
def write(d,f,script=''): open(f,'w').write(d.replace('{script}\n',script+'\n' if script else ''))
T=fill(open(NEW+'/web/tutorial.html').read()); toc=''.join(f'<li><a href="#{a}">{b}</a></li>' for a,b in re.findall(r'<section id="(\w+)">\s*<h2>(.*?)</h2>',T))
def clock(s): return f'{int(s//60)} 分 {int(s%60)} 秒'
intro=dur(f"{OUT}/video/{film('intro')}")
total=sum(dur(f'{OUT}/video/{film(i)}') for i in CH if i!='intro')
STEPS=len(re.findall(r'<h2>\d+\. ',T))
TT,TD='从一个想法到一个能打开的网址：完整教程','从选方向、开云账号，到开发、上线、换域名、更新和回滚。写给第一次做产品的人，每一步都有截图和带解说的录像。'
IT,ID='在一个工作台里管理账号，让 AI 帮你操作','从登录授权、API 密钥和 MCP 服务器开始，选择一组 Skills，让 AI 操作 Planaria，再按需授权网页。'
d,f=page('first-launch-tutorial/index.html',TT,TD,f'''<div class="head"><h1>从一个想法到一个能打开的网址</h1><p class="lede">用“出门清单”记录一次网站开发和发布过程。看账号怎么接入、每一步由谁操作，以及出现问题时怎么回到之前的版本。</p><p class="by">2026 年 12 月 22 日 · {STEPS} 步，{len(ALL)-1} 段录像，共 {round(total/60)} 分钟</p></div>
<div class="layout"><nav class="toc" aria-label="目录"><b>目录</b><ol>{toc}</ol></nav><article>{T}</article></div>''','/blog/img/v-hosting.webp')
write(d,f,'''<script>
const links=[...document.querySelectorAll('.toc a')],secs=links.map(a=>document.getElementById(a.hash.slice(1)));
const mark=()=>{let k=0;secs.forEach((s,i)=>{if(s.getBoundingClientRect().top<140)k=i});links.forEach((a,i)=>a.classList.toggle('on',i===k))};
addEventListener('scroll',mark,{passive:true});mark();
document.addEventListener('play',e=>document.querySelectorAll('video').forEach(v=>{if(v!==e.target)v.pause()}),true);
</script>''')
cover='/assets/shots/zh/workspace.webp'
d,f=page('planaria-intro/index.html',IT,ID,f'''<div class="head post"><h1>{IT}</h1><p class="by">2026 年 12 月 23 日 · 账号工作台预览 · 附项目示例录像 {clock(intro)}</p></div>
<article style="padding:20px 0 96px">{fill(open(NEW+'/web/intro.html').read())}</article>''',cover); write(d,f)
d,f=page('index.html','博客','Planaria 的账号管理、Skills 和操作教程。',f'''<div class="head"><h1>教程和博客</h1><p class="lede">从整理服务账号开始，看看哪些操作可以交给 AI。</p></div>
<div class="posts">
<a class="post-card" href="/blog/planaria-intro/"><img src="{cover}" width="1650" height="1050" alt="Planaria 账号工作台"><div><h2>{IT}</h2><p>{ID}</p><small>入门指南 · 含三张工作台实拍图</small></div></a>
<a class="post-card" href="/blog/first-launch-tutorial/"><img src="/blog/img/card-tutorial.webp" width="1200" height="750" alt="示例网站的发布引导"><div><h2>项目示例：从一个想法到一个能打开的网址</h2><p>跟着示例项目看账号接入、开发、上线、更新和回滚，了解每一步需要的工具和操作。</p><small>0.3.3 版 · {STEPS} 步，{len(ALL)-1} 段录像，共 {round(total/60)} 分钟</small></div></a>
</div>''',cover); write(d,f)
print('ok',round(total))

# Puts a lesson together: explainer frames, the real recording with a teaching column, pointers, subtitles and narration.
#   compose.py <lesson>            the whole video
#   compose.py <lesson> peek 40,95 single frames as pictures
import sys, os, json, subprocess, glob, re, bisect, multiprocessing as mp
import numpy as np, cv2, soundfile as sf
from PIL import Image, ImageDraw, ImageFont
import timing
R=timing.R; W,H,FPS=1920,1080,30; AW,AH=1440,900; AX,AY=450,28; BG=(238,239,245); INK=(24,24,46); ACC=(67,56,202); OK=(11,127,85); PT=(217,70,0)
cv2.setNumThreads(1); ADJ=json.load(open(f'{R}/adjust.json'))
def font(k,s): return ImageFont.truetype(os.path.expanduser(f'~/.fonts/NotoSansCJKsc-{k}.otf'),s)
def chunks(say):
    out=[]
    for m in re.finditer(r'[^。？]+[。？]?',say):
        p,k=m[0],m.start()
        while len(p)>32:
            cut=max([x.end() for x in re.finditer('[，、：]',p) if 8<x.end()<=32] or [32]); out.append((k,p[:cut])); k+=cut; p=p[cut:]
        if out and len(out[-1][1])+len(p)<=24 and out[-1][0]+len(out[-1][1])==k: out[-1]=(out[-1][0],out[-1][1]+p)
        else: out.append((k,p))
    return out
def strip(t):
    im=Image.new('RGB',(W,104),BG); d=ImageDraw.Draw(im); f=font('Medium',44); t=t.strip().rstrip('，。：、'); w=d.textlength(t,f)
    if w>W-120: f=font('Medium',int(44*(W-120)/w)); w=d.textlength(t,f)
    d.text(((W-w)/2,52),t,font=f,fill=INK,anchor='lm'); return np.array(im)
def wrap(d,t,f,w):
    L=['']
    for tok in re.findall(r'[A-Za-z0-9./-]+|.',t):
        if d.textlength(L[-1]+tok,f)>w and tok not in '，。、：」）': L.append(tok.strip())
        else: L[-1]+=tok
    return L
def cursor():
    s=4; im=Image.new('RGBA',(40*s,52*s)); d=ImageDraw.Draw(im); p=[(4,3),(4,39),(13,31),(19,45),(26,42),(20,28),(32,28)]
    d.polygon([(x*s,y*s) for x,y in p],fill=(20,20,34,255)); d.line([(x*s,y*s) for x,y in p+[p[0],p[1]]],fill=(255,255,255,255),width=9,joint='curve'); return np.array(im.resize((40,52),Image.LANCZOS)).astype(np.float32)
def paste(img,spr,x,y):
    h,w=spr.shape[:2]; x0,y0=max(0,x),max(0,y); x1,y1=min(img.shape[1],x+w),min(img.shape[0],y+h)
    if x1<=x0 or y1<=y0: return
    s=spr[y0-y:y1-y,x0-x:x1-x]; a=s[:,:,3:]/255; img[y0:y1,x0:x1]=(img[y0:y1,x0:x1]*(1-a)+s[:,:,:3]*a).astype(np.uint8)
def rec(b,t):
    """finished-video clock to recording clock; waits listed under "skip" in adjust.json are left out of the film"""
    x=t-b['start']
    for a,z in b['skip']:
        if x>=a: x+=z-a
    return b['log']['from']+x
def film(b,r):
    x=r-b['log']['from']
    for a,z in reversed(b['skip']): x=x-(z-a) if x>=z else min(x,a)
    return b['start']+x
def ease(t): t=min(1,max(0,t)); return t*t*(3-2*t)
class Film:
    def __init__(s,id):
        s.id=id; s.L=timing.timeline(id); s.B=s.L['beats']; s.n=int(s.L['end']*FPS); s.subs=[]
        for b in s.B:
            ch=chunks(b['say'])
            for i,(k,t) in enumerate(ch): s.subs.append((b['w'][k]-.1,b['w'][ch[i+1][0]]-.1 if i+1<len(ch) else min(b['end']-.05,b['w'][-1]+.6),t))
        s.strips={}; s.raw=json.load(open(f'{R}/raw/{id}.json')); s.fr=sorted(int(os.path.basename(f)[:6]) for f in glob.glob(f'{R}/frames/{id}/*.jpg')); s.cur=cursor()
        apps=[b for b in s.B if b['kind']=='app']; s.apps=apps; s.steps=[]
        for b in apps:
            if not s.steps or s.steps[-1]['name']!=b['step']: s.steps.append({'name':b['step'],'start':b['start'],'notes':[]})
            b['si']=len(s.steps)-1
            for p,t in b.get('notes',[]): s.steps[-1]['notes'].append((timing.at(b,p),t))
            b['cam']=b.get('cam') or [148,26,984,615]
            fix=ADJ.get(id,{}).get(str(b['n']),{})
            b['log']['marks']=[m for m in b['log']['marks'] if not fix.get(m['at'],{}).get('drop')]
            for m in b['log']['marks']:
                q=fix.get(m['at'],{}); m['box']=q.get('box') or [m['box'][0],m['box'][1],q.get('w',m['box'][2]),q.get('h',m['box'][3])]
                m['a']=max(timing.at(b,m['at']),film(b,m['t'])); m['z']=timing.at(b,m['until']) if m.get('until') else b['end']-.1
            ms=sorted(b['log']['marks'],key=lambda m:m['a'])
            for m,nx in zip(ms,ms[1:]): m['z']=min(m['z'],nx['a']-.05)
            for m in ms: m['z']=min(m['z'],m['a']+fix.get(m['at'],{}).get('len',99))
        mk=Image.new('L',(AW*2,AH*2),0); ImageDraw.Draw(mk).rounded_rectangle((0,0,AW*2-1,AH*2-1),32,fill=255); s.mask=np.array(mk.resize((AW,AH),Image.LANCZOS))[:,:,None]/255.
        sh=Image.new('L',(W,H),0); ImageDraw.Draw(sh).rounded_rectangle((AX,AY+8,AX+AW,AY+AH+8),18,fill=70); sh=cv2.GaussianBlur(np.array(sh),(0,0),14)[:,:,None]/255.
        s.base=(np.full((H,W,3),BG)*(1-sh)+np.array([50,50,70])*sh).astype(np.uint8); s.side={}
        s.mt=[m[0] for m in s.raw['mouse']]
    def sidebar(s,k,t):
        st=s.steps[k]; now=[min(1,round(max(0,(t-a)/.35),1)) for a,_ in st['notes']]; key=(k,tuple(now))
        if key in s.side: return s.side[key]
        im=Image.new('RGB',(400,AH+20),BG); d=ImageDraw.Draw(im); x=36; y=14
        if not s.L.get('plain'): d.text((x,y),f"第 {k+1} 步，共 {len(s.steps)} 步",font=font('Regular',24),fill=(100,102,130)); y+=46
        for l in wrap(d,st['name'],font('Bold',40),350): d.text((x,y),l,font=font('Bold',40),fill=ACC); y+=56
        for i in range(len(s.steps)): d.rounded_rectangle((x+i*36,y+14,x+i*36+28,y+20),3,fill=ACC if i<=k else (205,207,222))
        y+=60; f=font('Medium',31)
        for (a,t2),p in zip(st['notes'],now):
            if p<=0: continue
            c=tuple(int(BG[j]+(INK[j]-BG[j])*p) for j in range(3)); g=tuple(int(BG[j]+(OK[j]-BG[j])*p) for j in range(3)); d.rounded_rectangle((x,y+14,x+12,y+34),4,fill=g)
            for l in wrap(d,t2,f,322): d.text((x+30,y),l,font=f,fill=c); y+=46
            y+=22
        if s.L.get('badge') and st['name'] not in s.L.get('real',[]):
            bl=wrap(d,s.L['badge'],font('Regular',22),330); d.rounded_rectangle((x-4,AH-32-len(bl)*32-8,388,AH-6),14,fill=(255,243,214),outline=(226,178,72),width=2)
            for i,l in enumerate(bl): d.text((x+14,AH-28-len(bl)*32+i*32),l,font=font('Regular',22),fill=(112,72,0))
        s.side[key]=np.array(im); return s.side[key]
    def camera(s,t):
        a=s.apps[0]['cam']; prev=a
        for i,b in enumerate(s.apps):
            if t<b['start']: break
            prev=s.apps[i-1]['cam'] if i else b['cam']; q=b.get('camAt'); k=ease((t-(timing.at(b,q) if q else b['start']))/.9); a=[prev[j]+(b['cam'][j]-prev[j])*k for j in range(4)]
        return a
    def app(s,t,b,shot):
        x,y,w,h=s.camera(t); sc=AW/w; rt=rec(b,t)
        key=(x,y,w,h)
        if getattr(s,'vs',None) is shot and s.vk==key: v=s.v.copy()
        else:
          if sc/2<.999: v=cv2.resize(shot[int(y*2):int((y+h)*2)+1,int(x*2):int((x+w)*2)+1],(AW,AH),interpolation=cv2.INTER_AREA)
          else: v=cv2.warpAffine(shot,np.float32([[sc/2,0,-x*sc],[0,sc/2,-y*sc]]),(AW,AH),flags=cv2.INTER_CUBIC,borderValue=BG)
          s.vk,s.vs,s.v=key,shot,v.copy()
        for m in b['log']['marks']:
            p=ease((t-m['a'])/.3)*(1-ease((t-m['z'])/.25))
            if p<=0: continue
            bx,by,bw,bh=m['box']; g=(1-ease((t-m['a'])/.3))*14; q=[int((bx-x)*sc-g),int((by-y)*sc-g),int((bx+bw-x)*sc+g),int((by+bh-y)*sc+g)]; q=[max(3,q[0]),max(3,q[1]),min(AW-4,q[2]),min(AH-4,q[3])]
            o=cv2.convertScaleAbs(v,alpha=.7); o[q[1]:q[3],q[0]:q[2]]=v[q[1]:q[3],q[0]:q[2]]; cv2.rectangle(o,(q[0],q[1]),(q[2],q[3]),PT,5,cv2.LINE_AA); v=cv2.addWeighted(o,p,v,1-p,0)
            if m.get('label') and p>.5:
                im=Image.fromarray(v); d=ImageDraw.Draw(im); f=font('Bold',30); tw=d.textlength(m['label'],f); lx=min(q[2],AW-8)-tw-28; ly=max(6,q[1]-54); d.rounded_rectangle((lx,ly,lx+tw+28,ly+46),10,fill=PT); d.text((lx+14,ly+23),m['label'],font=f,fill='white',anchor='lm'); v=np.array(im)
        for c in s.raw['clicks']:
            if 0<=rt-c[0]<.5: q=(rt-c[0])/.5; o=v.copy(); cv2.circle(o,(int((c[1]-x)*sc),int((c[2]-y)*sc)),int(14+40*q),ACC,5,cv2.LINE_AA); v=cv2.addWeighted(o,1-q,v,q,0)
        i=max(0,bisect.bisect_right(s.mt,rt)-1); _,mx,my=s.raw['mouse'][i]; paste(v,s.cur,int((mx-x)*sc)-4,int((my-y)*sc)-3)
        f=s.base.copy(); base=s.base[AY:AY+AH,AX:AX+AW]; f[AY:AY+AH,AX:AX+AW]=v
        for q in np.s_[:20,:20],np.s_[:20,-20:],np.s_[-20:,:20],np.s_[-20:,-20:]: f[AY:AY+AH,AX:AX+AW][q]=(v[q]*s.mask[q]+base[q]*(1-s.mask[q])).astype(np.uint8)
        sb=s.sidebar(b['si'],t); f[AY-10:AY-10+sb.shape[0],0:400]=sb; return f
    def slide(s,k):
        i=bisect.bisect_right(s.fr,k)-1; f=s.fr[i]
        if getattr(s,'lastf',None)!=f: s.lastf=f; s.last=cv2.cvtColor(cv2.imread(f'{R}/frames/{s.id}/{f:06d}.jpg'),cv2.COLOR_BGR2RGB)
        return s.last.copy()
    def frame(s,k,shot):
        t=k/FPS; b=next((b for b in reversed(s.B) if t>=b['start']),s.B[0]); f=s.app(t,b,shot) if b['kind']=='app' else s.slide(k)
        for a,z,x in s.subs:
            if a<=t<z:
                if x not in s.strips: s.strips[x]=strip(x)
                f[958:1062]=s.strips[x]; break
        return f
    def shots(s,k0):
        """recording frames from video frame k0 on"""
        t=k0/FPS; b=next((b for b in reversed(s.apps) if t>=b['start']),s.apps[0]); return max(0,rec(b,max(t,b['start']))-s.raw['t0'])
def grab(s,at): 
    r=subprocess.run(['ffmpeg','-loglevel','error','-ss',f'{at:.3f}','-i',f'{R}/raw/{s.id}.mkv','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True).stdout; return np.frombuffer(r,np.uint8).reshape(1600,2560,3)
def part(a):
    id,k0,k1,o=a; s=Film(id); size=2560*1600*3; wr=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-c:v','libx264','-preset','medium','-crf','22','-pix_fmt','yuv420p','-g','150',o],stdin=subprocess.PIPE)
    rd=None; have=-1; img=None
    for k in range(k0,k1):
        t=k/FPS; b=next((b for b in reversed(s.B) if t>=b['start']),s.B[0])
        if b['kind']=='app':
            if rd is None: base=max(0,rec(b,t)-s.raw['t0']); rd=subprocess.Popen(['ffmpeg','-loglevel','error','-ss',f'{base:.3f}','-i',f'{R}/raw/{id}.mkv','-vf','fps=30','-f','rawvideo','-pix_fmt','rgb24','-'],stdout=subprocess.PIPE,bufsize=10**8)
            want=int(round((rec(b,t)-s.raw['t0']-base)*FPS))
            while have<want:
                r=rd.stdout.read(size); have+=1
                if len(r)==size:
                    new=np.frombuffer(r,np.uint8).reshape(1600,2560,3)
                    if img is None or not np.array_equal(new,img): img=new  # most frames of a recording are the same as the one before
                else: break
        elif rd: rd.kill(); rd=None; have=-1
        wr.stdin.write(s.frame(k,img).tobytes())
    if rd: rd.kill()
    wr.stdin.close(); wr.wait(); return o
def sound(s):
    sr=48000; a=np.zeros(int((s.L['end']+.1)*sr),dtype=np.float32)
    for b in s.B: x,_=sf.read(f"{R}/aud/{s.id}-{b['n']}.wav",dtype='float32'); p=int((b['start']+.12)*sr); a[p:p+len(x)]+=x[:len(a)-p]
    sf.write(f'{R}/video/{s.id}.wav',a,sr)
if __name__=='__main__':
    id=sys.argv[1]; os.makedirs(R+'/video',exist_ok=True)
    if len(sys.argv)>2:
        s=Film(id); os.makedirs(R+'/peek',exist_ok=True); [os.remove(f) for f in glob.glob(f'{R}/peek/c-{id}-*.jpg')]
        for q in map(float,sys.argv[3].split(',')):
            b=next((b for b in reversed(s.B) if q>=b['start']),s.B[0]); Image.fromarray(s.frame(int(q*FPS),grab(s,rec(b,q)-s.raw['t0']) if b['kind']=='app' else None)).save(f'{R}/peek/c-{id}-{q:06.1f}.jpg',quality=92)
        sys.exit()
    s=Film(id); N=4; cuts=[i*s.n//N for i in range(N+1)]; parts=[(id,cuts[i],cuts[i+1],f'{R}/video/{id}.{i}.mp4') for i in range(N)]
    with mp.Pool(N) as p: done=p.map(part,parts)
    open(f'{R}/video/{id}.txt','w').write(''.join(f"file '{o}'\n" for o in done)); sound(s)
    subprocess.check_call(['ffmpeg','-y','-loglevel','error','-f','concat','-safe','0','-i',f'{R}/video/{id}.txt','-i',f'{R}/video/{id}.wav','-af','loudnorm=I=-16:TP=-1.5:LRA=7','-ar','48000','-ac','1','-c:v','copy','-c:a','aac','-b:a','96k','-movflags','+faststart','-shortest',f'{R}/video/{id}.mp4'])
    [os.remove(o) for o in done]; print(id,round(s.L['end'],1),os.path.getsize(f'{R}/video/{id}.mp4')//1024,'KB')

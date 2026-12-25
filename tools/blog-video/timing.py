# When each word of a lesson is spoken. Uses the finished narration when it is there, and an estimate by length before that.
import json, subprocess, os, re, sys, glob, difflib
import numpy as np
R=os.path.dirname(os.path.abspath(__file__)); GAP=.5
W={'，':1.2,'。':2.4,'？':2.4,'：':1.6,'、':.7,' ':.2}
def lesson(i): return json.loads(subprocess.check_output(['node','-e',f"import('{R}/{i}.mjs').then(m=>console.log(JSON.stringify(m.default)))"]))
def norm(c): return c.lower() if re.match(r'[\w\u4e00-\u9fff]',c) else ''
_asr=None
def words(text,dur,wav=None):
    w=[W.get(c,.45 if re.match('[A-Za-z]',c) else 1) for c in text]; cum=np.concatenate([[0],np.cumsum(w)]); est=cum/cum[-1]*(dur-.1)+.05
    if not(wav and os.path.exists(wav)): return est
    key=f'{os.path.basename(wav)} {os.path.getsize(wav)} {text}'; memo=f'{R}/work/words.json'; known=json.load(open(memo)) if os.path.exists(memo) else {}
    if key in known: return np.array(known[key])
    global _asr
    import soundfile as sf, sherpa_onnx, voice
    if _asr is None: _asr=voice.asr()
    s,sr=sf.read(wav,dtype='float32'); s=np.interp(np.arange(0,len(s),sr/16000),np.arange(len(s)),s).astype('float32')
    st=_asr.create_stream(); st.accept_waveform(16000,s); _asr.decode_stream(st); tk,ts=st.result.tokens,st.result.timestamps
    a=[(i,norm(c)) for i,c in enumerate(text) if norm(c)]; b=[(t,ch) for t,k in zip(ts,tk) for ch in k.lower() if norm(ch)]
    known=[(0,est[0])]
    for m in difflib.SequenceMatcher(None,[c for _,c in a],[c for _,c in b],autojunk=False).get_matching_blocks():
        for k in range(m.size): known.append((a[m.a+k][0],b[m.b+k][0]))
    known.append((len(text),dur-.05)); xs,ys=zip(*sorted(dict(known).items())); ys=np.maximum.accumulate(ys)
    out=np.interp(np.arange(len(text)+1),xs,ys); heard=json.load(open(memo)) if os.path.exists(memo) else {}; heard[key]=[round(float(x),4) for x in out]
    json.dump(heard,open(f'{memo}.{os.getpid()}','w'),ensure_ascii=False); os.replace(f'{memo}.{os.getpid()}',memo); return out
def timeline(i):
    """beats with start, end and spoken-word times on the finished video's clock"""
    L=lesson(i); A=json.load(open(f'{R}/audio.json')); raw=f'{R}/raw/{i}.json'; log={b['n']:b for b in json.load(open(raw))['beats']} if os.path.exists(raw) else {}
    t=.4; adj=json.load(open(f'{R}/adjust.json')).get(i,{})
    for n,b in enumerate(L['beats']):
        d=A[f'{i}-{n}']['dur']; wav=f'{R}/aud/{i}-{n}.wav'; b['n']=n; b['dur']=d; say=b['say']; w=words(say,d,wav)
        b['skip']=adj.get(str(n),{}).get('skip',[]); length=log[n]['to']-log[n]['from']-sum(z-a for a,z in b['skip']) if n in log else d+GAP
        b['start']=t; b['end']=t+length; b['w']=[float(x)+t+.12 for x in w]; b['log']=log.get(n); t=b['end']
    L['end']=t+.8; L['beats'][-1]['end']=L['end']; return L
def at(b,phrase):
    k=b['say'].find(phrase)
    if k<0: raise SystemExit(f"beat {b['n']}: «{phrase}» is not in «{b['say']}»")
    return b['w'][k]
if __name__=='__main__':
    i=sys.argv[1]; subprocess.check_call(['node',f'{R}/mkslides.mjs',i],cwd=R); L=timeline(i); html=open(f'{R}/slides/{i}.html').read(); cues={}
    for n,p in {tuple(x.split('|')[:2]) for x in re.findall(r'data-[cofw]="([^"]+)"',html)}: cues[f'{n}|{p}']=at(L['beats'][int(n)],p)
    for p in re.findall(r'data-p="([^"]+)"',html): n,q=p.split('|'); cues[p]=at(L['beats'][int(n)],q)
    json.dump({'times':{b['n']:{'start':b['start'],'end':b['end']} for b in L['beats']},'cues':cues,'slides':[[b['start'],b['end']] for b in L['beats'] if b['kind']=='slide'],'end':L['end']},open(f'{R}/slides/{i}.json','w'),ensure_ascii=False)
    print(round(L['end'],1),'s',len(cues),'cues')

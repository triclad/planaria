# cut.py <batch> <url>: fetches one narration batch and cuts it into lines at the long pauses. Each line is named <lesson>-<beat>.
import sys,json,re,subprocess,os
import soundfile as sf, numpy as np
R=os.path.dirname(os.path.abspath(__file__)); os.chdir(R); os.makedirs('bat',exist_ok=True); os.makedirs('aud',exist_ok=True)
B={d['key']:d for d in map(json.loads,open('batches.jsonl'))}; k,url=sys.argv[1:3]; b=B[k]; said=b['text'].split('<#1.6#>')
m=f'bat/{k}.mp3'
if not os.path.exists(m): subprocess.check_call(['curl','-sSf','--retry','3','-o',m,url],stdin=subprocess.DEVNULL)
r=subprocess.run(['ffmpeg','-i',m,'-af','silencedetect=n=-42dB:d=1.05','-f','null','-'],capture_output=True,text=True,stdin=subprocess.DEVNULL).stderr
S=[float(x) for x in re.findall(r'silence_start: (-?[\d.]+)',r)]; E=[float(x) for x in re.findall(r'silence_end: ([\d.]+)',r)]
subprocess.check_call(['ffmpeg','-y','-loglevel','error','-i',m,'-ac','1','-ar','48000',f'bat/{k}.wav'],stdin=subprocess.DEVNULL); a,sr=sf.read(f'bat/{k}.wav',dtype='float32'); T=len(a)/sr
gaps=[(s,e) for s,e in zip(S,E+[T]) if s>.2 and e<T-.2]
print(k,'gaps',len(gaps),'want',len(b['beats'])-1,[round(e-s,2) for s,e in gaps])
if len(gaps)!=len(b['beats'])-1: sys.exit(1)
A=json.load(open('audio.json')); st=[0]+[e-.06 for _,e in gaps]; en=[s+.12 for s,_ in gaps]+[T]
for n,t,s,e in zip(b['beats'],said,st,en):
    x=a[int(s*sr):int(e*sr)].copy(); f=int(.01*sr); x[:f]*=np.linspace(0,1,f); x[-f:]*=np.linspace(1,0,f); sf.write(f'aud/{n}.wav',x,sr); A[n]={'say':t,'dur':round(len(x)/sr,3)}
json.dump(A,open('audio.json','w'),ensure_ascii=False,indent=1)

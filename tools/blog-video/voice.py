import sherpa_onnx, numpy as np, sys, json, glob, os, re
def asr():
    A=glob.glob(os.path.dirname(os.path.abspath(__file__))+'/work/ear/*')[0]
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(model=A+'/model.int8.onnx',tokens=A+'/tokens.txt',num_threads=2,use_itn=False,language='zh')
def hear(r,s,sr):
    st=r.create_stream(); st.accept_waveform(sr,s); r.decode_stream(st); return st.result.text
def norm(t): return re.sub(r'[^\w\u4e00-\u9fff]','',t).lower()
def cer(a,b):
    a,b=norm(a),norm(b); p=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        q=[i]
        for j,y in enumerate(b,1): q.append(min(p[j]+1,q[-1]+1,p[j-1]+(x!=y)))
        p=q
    return p[-1]/max(1,len(a))
def f0(s,sr):
    out=[]
    for i in range(0,len(s)-1200,1200):
        x=np.asarray(s[i:i+1200])*np.hanning(1200)
        if np.abs(x).max()<.08: continue
        c=np.correlate(x,x,'full')[1199:]; lo,hi=sr//350,sr//65
        k=lo+np.argmax(c[lo:hi])
        if c[k]>.4*c[0]: out.append(sr/k)
    return float(np.median(out)) if out else 0

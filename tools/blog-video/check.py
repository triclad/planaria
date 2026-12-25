import sys,json,glob
import soundfile as sf,numpy as np, voice, timing
i=sys.argv[1]; r=voice.asr(); L=timing.lesson(i)
for n,b in enumerate(L['beats']):
    s,sr=sf.read(f'aud/{i}-{n}.wav',dtype='float32'); x=np.interp(np.arange(0,len(s),sr/16000),np.arange(len(s)),s).astype('float32'); h=voice.hear(r,x,16000); t=b.get('tts',b['say'])
    e=voice.cer(t,h)
    if n%9==0: print('pitch',round(voice.f0(x,16000)))
    if e>.02: print(n,round(e,3),t,'\n   →',h)

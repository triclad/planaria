# marks.py <lesson>: the end of every filmed beat with its marks and camera drawn on it
import sys,json,subprocess
from PIL import Image,ImageDraw
i=sys.argv[1]; L=json.loads(subprocess.check_output(['node','-e',f"import('./{i}.mjs').then(m=>console.log(JSON.stringify(m.default)))"])); d=json.load(open(f'raw/{i}.json')); ims=[]
for b in d['beats']:
    n=b['n']; im=Image.open(f'shots/{i}-{n}.png').convert('RGB'); g=ImageDraw.Draw(im)
    for m,c in zip(b["marks"],['red','orange','green','blue']): x,y,w,h=[v*2 for v in m['box']]; g.rectangle((x,y,x+w,y+h),outline=c,width=6)
    x,y,w,h=[v*2 for v in L['beats'][n].get('cam',[148,26,984,615])]; g.rectangle((x,y,x+w,y+h),outline='magenta',width=4)
    im=im.resize((900,563)); ImageDraw.Draw(im).text((8,8),f"{i} {n} over={b['to']-b['from']-b['dur']:.1f} {[(m['at'],round(m['t']-b['from'],1)) for m in b['marks']]}".encode('ascii','ignore').decode(),fill='red'); ims.append(im)
c=2; s=Image.new('RGB',(900*c,563*((len(ims)+c-1)//c)))
for k,im in enumerate(ims): s.paste(im,(k%c*900,k//c*563))
s.save(f'/tmp/mk-{i}.png'); print(i,[(b['n'],round(b['to']-b['from']-b['dur'],1)) for b in d['beats']])

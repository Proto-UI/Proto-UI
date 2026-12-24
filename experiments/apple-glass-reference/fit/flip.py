from model import *; from PIL import Image; import json; from text import core
bg=np.asarray(Image.open('/home/user/wt/apple-capture2/experiments/apple-glass-reference/refraction.png').convert('RGB')).astype(float)[:2532,:1170]@LUMA
D='../refraction/run/apple-glass-reference-refraction/'
for s in('light','dark'):
    o=[]
    for p in('text','label','icon','roles','others'):
        A=np.asarray(Image.open(D+f'refraction-{p}-{s}.png').convert('RGB')).astype(float); B=[json.loads(l) for l in open(D+f'refraction-{p}-{s}.jsonl')]; B=[b for b in B if 'width' in b and b['name'].startswith('glass') and 'disabled' not in b['name']]
        for b in B:
            if b['height']<21: continue
            e=.3*b['height']; f=lambda x,y,w,h:np.s_[int(y*3):int((y+h)*3),int(x*3):int((x+w)*3)]
            avg=bg[f(b['x']-e,b['y']-e,b['width']+2*e,b['height']+2*e)].mean(); c=A[f(b['x']+8,b['y']+5,b['width']-16,b['height']-10)]@LUMA; lo,hi=np.percentile(c,1),np.percentile(c,99); o.append((round(avg),'white' if hi>225 and lo>25 else 'black' if lo<40 and hi<250 and s=='light' else f'{lo:.0f}..{hi:.0f}',p,b['name'][:22]))
    o.sort(); print(s,len(o)); print(o[:4],o[-4:],{x[1] for x in o})
R='../refraction/run/apple-glass-reference-refraction/'
for s in('light','dark'):
    A=np.asarray(Image.open(R+f'refraction-alert-{s}.png').convert('RGB'))
    for n,b in(('title',(60,372,150,26)),('message',(60,400,150,24)),('button letters',(75,452,100,30))):
        t,g=core(A,b,s=='dark'); print(s,'alert',n,len(t),t.mean(0).round(0) if len(t) else '',g.mean(0).round(0) if len(t) else '')

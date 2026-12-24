"""One row per shape and picture: our reference minus Apple. No fitting."""
import sys,json; from pages import *; import pages, parts; from model import *; from outline import rule
maximum_filter=lambda t,n:gauss(t[...,None].astype(float),n/9,3)[...,0]>.01
from concurrent.futures import ProcessPoolExecutor
P='../knob/run/apple-glass-reference-parts/'; D='../refraction/run/apple-glass-reference-refraction/'; OUT='table/'
def cases():
    c=[]
    for pg in range(5):
        for k in('waves','edge-x','edge-y','ramp-x','ramp-y','ffffff'):
            for look in('regular-light','regular-dark','clear-light'):
                f=f'{k}-{look}-{pg}'
                if os.path.exists(ROOT+f+'.png'): c.append(('frames',f,k,look,pg))
    for f,(look,tint,kinds,sizes) in parts.sets().items():
        if tint is None and os.path.exists(P+f+'.png'): c.append(('parts',f,None,look,(kinds,sizes)))
    for i in range(7):
        for small in('','small-'):
            for look in('regular-light','regular-dark','clear-light'):
                f=f'field-{small}{look}-{i}'
                if os.path.exists(ROOT+f+'.png'): c.append(('fields',f,None,look,(FIELDS[i].split(),['56,56,28' if small else '240,120,24']*4)))
    for p in('text','label','icon','roles','menu','alert'):
        for s in('light','dark'): c.append(('refraction',f'refraction-{p}-{s}',p,'regular-'+s,None))
    return c
def one(c):
    kind,f,k,look,x=c; mask=[]; rows=[]
    if kind=='frames': o=load(f).astype(float); its=items(PAGES[x]); sc=scene(k,its).astype(float); L=[(k,(i['x'],i['y'],i['w'],i['h'],i['r']),i['circ']) for i in its]
    elif kind in('parts','fields'):
        o=(np.asarray(Image.open(P+f+'.png').convert('RGB')) if kind=='parts' else load(f)).astype(float); sc,its=parts.page(*x); L=[(a.split(':')[0],(i['x'],i['y'],i['w'],i['h'],i['r']),False) for a,i in zip(x[0],its)]
    else:
        o=np.asarray(Image.open(D+f+'.png').convert('RGB')).astype(float); sc=np.asarray(Image.open('/home/user/wt/apple-capture2/experiments/apple-glass-reference/refraction.png').convert('RGB')).astype(float)[:2532,:1170]
        if k in('menu','alert'):
            if k=='alert': sc=sc*{'regular-light':.799,'regular-dark':.521}[look]
            L=[('refraction '+k,(70,47,250,293,32.5) if k=='menu' else (35,352.33,320,152.33,35),False)]
        else:
            B=[json.loads(l) for l in open(D+f+'.jsonl')]; B=[b for b in B if 'width' in b]
            L=[('refraction',(b['x'],b['y'],b['width'],b['height'],b['height']/2),False) for b in B if b['name'].startswith('glass') and b['height']>21 and b['height']>22 and b['width']>30 and 'disabled' not in b['name'] and 'plain' not in b['name'] and 'rounded' not in b['name']]
            mask=[(b['x']-2,b['y']-1,b['width']+4,b['height']+2) for b in B if b['height']<21]
    for n,q,circ in L:
        m=int(max(40,min(130,.6*min(q[2:4])))); a,b=max(int((q[1]-m)*3)//18*18,0),min(int((q[1]+q[3]+m)*3),2532); e,g=max(int((q[0]-m)*3)//18*18,0),min(int((q[0]+q[2]+m)*3),1170)
        s=sc[a:b,e:g]; A=o[a:b,e:g]; r=np.clip(render(s,look,[(q[0]-e/3,q[1]-a/3,*q[2:])]),0,255)
        X,Y=np.meshgrid((np.arange(e,g)+.5)/3,(np.arange(a,b)+.5)/3); Z=(depth if circ else rule)(X-q[0]-q[2]/2,Y-q[1]-q[3]/2,*q[2:])[0]; ok=np.ones(Z.shape,bool)
        for x_,y_,w_,h_ in mask: ok&=~((X>x_)&(X<x_+w_)&(Y>y_)&(Y<y_+h_))
        if n[-4:] in('menu','lert'):
            # letters, icons and buttons of the panel: sharp against a blurred copy of Apple
            G=gauss(A,2.,3); t=(np.abs(A-G).max(2)>5)&(Z>8); ok&=~maximum_filter(t,25)
            if n[-4:]=='lert': ok&=~((Y>q[1]+88)&(Z>8))
        near=np.full(Z.shape,True)
        for n2,q2,_ in L:
            if q2!=q: near&=~((X>q2[0]-10)&(X<q2[0]+q2[2]+10)&(Y>q2[1]-10)&(Y<q2[1]+q2[3]+14))
        E=r-A; side=min(q[2:4]); band=min(10,side/5); R=dict(set=kind,file=f,scene=n,w=q[2],h=q[3],look=look,box=q)
        for nm,z in(('inside',(Z>band)&ok),('band',(Z>1.5)&(Z<=band)&ok),('rim',(Z>0)&(Z<1.5)&ok),('shadow',(Z<-.7)&(Z>-14)&near&(X>0))):
            v=E[z]; R[nm]=float(np.sqrt((v**2).mean())) if len(v)>30 else None
            if nm in('inside','shadow') and len(v)>30: R[nm+'_rgb']=[float(t) for t in v.mean(0)]
        z=(Z>band)&ok; pa,po=A[z],r[z]
        if len(pa)>30:
            la,lo=pa@LUMA,po@LUMA; R['luma']=float((lo-la).mean()); R['sat']=[float(np.abs(pa-la[:,None]).mean()),float(np.abs(po-lo[:,None]).mean())]
            R['contrast']=[float(la.std()),float(lo.std())]
            # sharpness: energy of steps of one pixel, both sides inside
            zz=z[1:-1,1:-1]&z[1:-1,2:]&z[2:,1:-1]; gr=lambda t:float(np.sqrt(((t[1:-1,2:]-t[1:-1,1:-1])**2+(t[2:,1:-1]-t[1:-1,1:-1])**2)[zz].mean()))
            R['edge']=[gr(gauss(A,.6,3)@LUMA),gr(gauss(r,.6,3)@LUMA)]
        rows.append(R); np.savez_compressed(OUT+f"{f}_{n.replace(' ','-')}_{q[2]:.0f}x{q[3]:.0f}_{len(rows)}",a=A.astype(np.uint8),r=r.round().astype(np.uint8),ok=ok&(Z>0)); 
    return rows
if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True); cs=cases(); cs=[c for c in cs if len(sys.argv)<2 or sys.argv[1] in c[1]]; out=[]; print(len(cs),flush=True)
    with ProcessPoolExecutor(2) as ex:
        for r in ex.map(one,cs): out+=r; print(r[0]['file'] if r else '-',len(r),flush=True)
    json.dump(out,open('table.json' if len(sys.argv)<2 else 'table-part.json','w'))

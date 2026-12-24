"""Sorts the pictures of the set "parts" by page and held control.
usage: collect.py FRAMES OUT.npz   writes per control|scheme|scene|centre: held and rest, a band of 390 x height points at 3 px."""
import sys,re,glob,os,collections,numpy as np
from PIL import Image
F,O=sys.argv[1].rstrip('/'),sys.argv[2]
P={}
for l in open(F+'/hold.txt',errors='replace'):
    m=re.search(r'MEASURED page (\d+) control (\S+) scheme (\S+) at (\S+) size (\S+) scenes (.*)',l)
    if m: P[int(m[1])]=dict(control=m[2],scheme=m[3],at=float(m[4]),size=[float(v) for v in m[5].split(',')],scenes=m[6].split(),box={})
    m=re.search(r'MEASURED page (\d+) item (\d+) \(([^)]*)\)',l)
    if m: P[int(m[1])]['box'][int(m[2])]=[float(v) for v in m[3].split(',')]
print(len(P),'pages'); G=collections.defaultdict(list)
def mark(a):
    v=[a[820*3,int((55+20*i+10)*3)].mean() for i in range(14)]
    return None if any(40<x<215 for x in v) else sum(int(x>127)<<(13-i) for i,x in enumerate(v))
for f in sorted(glob.glob(F+'/hold/*.png')):
    n=mark(np.asarray(Image.open(f).convert('RGB').crop((0,2400,1170,2532)).transform((1170,2532),Image.Transform.AFFINE,(1,0,0,0,1,-2400))))
    if n in P: G[n].append(f)
out={}
for n,L in sorted(G.items()):
    p=P[n]; h=int((p['size'][1]+60)*3); A=np.stack([np.asarray(Image.open(f).convert('RGB'))[:h*len(p['scenes'])] for f in L])
    if len(L)<4: print('page',n,p['control'],'only',len(L)); continue
    for i,s in enumerate(p['scenes']):
        B=A[:,i*h:(i+1)*h]; R=np.median(B,0).astype(np.uint8); e=np.array([(np.abs(b.astype(int)-R).max(-1)>3).sum() for b in B]); held=np.where(e>2000)[0]
        same=[j for j in held if any(k!=j and np.array_equal(B[k],B[j]) for k in held)]
        best=same[len(same)//2] if same else (held[np.argmax(e[held])] if len(held) else None)
        print(n,p['control'],p['scheme'],s,'pictures',len(L),'held',len(held),'equal',len(same),'changed',int(e[best]) if best is not None else 0,os.path.basename(L[best]) if best is not None else '-',flush=True)
        if best is not None: k=f"{p['control']}|{p['scheme']}|{s}|{p['at']}"; out[k+'|held']=B[best]; out[k+'|rest']=R; out[k+'|settled']=np.array(len(same)>0)
np.savez_compressed(O,**out)

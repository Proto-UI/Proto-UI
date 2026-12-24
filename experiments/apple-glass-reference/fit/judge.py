"""Apple against the CPU reference, per variant: band (depth < 20 or half), inside, around. All pixels / without clipped pixels."""
import sys; from pages import *; from model import *; from render import depth
REF=os.environ.get('GLASS_FIRST','.').rstrip('/')+'/' # frames of the first capture, with scene.png
OLD=[(75,120,240,56,28),(75,220,240,120,24),(75,390,56,56,28)]
def old(n): return np.asarray(Image.open(REF+n+'.png').convert('RGB')).astype(np.float32)
def stats(o,m,shapes,clip=None):
    H,W=o.shape[:2]; r={}
    X,Y=np.meshgrid((np.arange(W)+.5)/3,(np.arange(H)+.5)/3); D=np.max([depth(X-x-w/2,Y-y-h/2,w,h,r_)[0] for x,y,w,h,r_ in shapes],0); e=np.abs(o-m)
    sat=((o>=254.5)|(m>=254.5)|(o<=.5)|(m<=.5))
    for n,k in(('rim',(D>0)&(D<1.5)),('band',(D>=1.5)&(D<20)),('inside',D>=20),('around',(D<-.5)&(D>-24))):
        v=e[k]; f=v[~sat[k]]
        r[n]=[(round(float(np.sqrt((q**2).mean())),2),round(float(np.percentile(q,99)),1),round(float(q.max()),0)) if len(q) else None for q in(v,f)]+[round(float(sat[k].mean()),2)]
    return r
def shapes_of(pg): return [(it['x'],it['y'],it['w'],it['h'],it['r']) for it in items(PAGES[pg])]
if __name__=='__main__':
    sheets=[]; held=[('waves-'+l+'-'+str(p),load('waves-'+l+'-'+str(p)),scene('waves',items(PAGES[p])),l,shapes_of(p)) for l,p in(('clear-light',2),('clear-light',3),('regular-light',3),('regular-light',0),('regular-light',1),('regular-dark',2))]+[('first-'+l,old(l+'-0'),old('scene'),l,OLD) for l in('clear-light','regular-light','regular-dark')]
    for n,ref,sc,look,shp in held:
        m=render(sc,look,shp); sheets.append((look,ref,m)); print(n)
        for q in shp:
            r=stats(ref,m,[q]); print('   ',f'{q[2]:.0f}x{q[3]:.0f} r{q[4]:.0f}',' '.join(f"{k} {v[0][0] if v[0] else '-'}/{v[1][0] if v[1] else '-'} p99 {v[0][1] if v[0] else '-'}" for k,v in r.items()),flush=True)
    a=np.empty(len(sheets),object); a[:]=[(x,y.astype(np.uint8),z.round().astype(np.uint8)) for x,y,z in sheets]
    if os.environ.get('GLASS_SHEETS'): np.save(os.environ['GLASS_SHEETS'],a,allow_pickle=True)

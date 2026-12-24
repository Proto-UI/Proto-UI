import numpy as np, glob, os, functools
from PIL import Image
ROOT=os.environ.get('GLASS_REST','.').rstrip('/')+'/' # frames of the set rest
PAGES=["240,260,12 240,180,12 240,120,12","240,24,12 240,40,12 240,56,12 240,80,12 240,56,28 120,56,28 340,56,28","240,120,0 240,120,8 240,120,24 240,120,40","240,120,60 56,56,28 40,40,20 80,80,40 120,120,60","200,200,100 340,260,24 240,120,24,circular"]
FIELDS=["000000 101010 202020 303030","404040 505050 606060 707070","808080 909090 a0a0a0 b0b0b0","c0c0c0 d0d0d0 e0e0e0 f0f0f0","ff0000 00ff00 0000ff ffff00","00ffff ff00ff c08080 80c080","8080c0 804040 408040 404080"]
@functools.lru_cache(12)
def load(n): return np.asarray(Image.open(ROOT+n+'.png').convert('RGB')).astype(np.float32)
def items(page):
    top=0;o=[]
    for e in page.split():
        f=e.split(','); w,h,r=map(float,f[:3]); o.append(dict(w=w,h=h,r=r,circ=len(f)>3,top=top,x=(390-w)/2,y=top+30)); top+=h+60
    return o
def level(kind,it,u,v):
    w,h=it['w'],it['h']
    if kind=='ramp-x': g=127.5+u*110/(w/2+10)
    elif kind=='ramp-y': g=127.5+v*110/(h/2+10)
    elif kind=='edge-x': g=np.where(u+w/2<(v/h+.5)*min(w/2,60),0.,255.)
    elif kind=='edge-y': g=np.where(v+h/2<(u/w+.5)*min(h/2,60),0.,255.)
    elif kind=='waves': return np.stack([127.5+100*np.sin(u/9+.4*np.sin(v/13)),127.5+100*np.sin(v/11+1),127.5+100*np.sin((u+v)/17+2)],-1)
    else: c=int(kind,16); return np.broadcast_to(np.array([c>>16,c>>8&255,c&255],float),u.shape+(3,)).copy()
    return np.repeat(g[...,None],3,-1)
def scene(kind,its,H=2532,W=1170,pattern=True):
    Y,X=np.mgrid[0:H,0:W].astype(float); y=(Y+.5)/3; u=(X+.5)/3-195; out=np.zeros((H,W,3))
    for i,it in enumerate(its):
        a=int(round(it['top']*3)); b=int(round(its[i+1]['top']*3)) if i+1<len(its) else H
        out[a:b]=level(kind,it,u[a:b],y[a:b]-it['y']-it['h']/2)
    if pattern: out=np.floor(np.clip(out+np.mod(X*.754877666+Y*.569840291,1)[...,None],0,255))
    return out
def crop(im,it,m=0): return im[int(round((it['y']-m)*3)):int(round((it['y']+it['h']+m)*3)),int(round((it['x']-m)*3)):int(round((it['x']+it['w']+m)*3))]

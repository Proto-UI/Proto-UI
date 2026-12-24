"""Capsules in the sizes of Apple's buttons against the CPU reference, per shape.
usage: parts.py FRAMES [NAME-PART ...]   FRAMES is the unpacked artifact of the set "parts"."""
import sys; from pages import *; import pages; from judge import stats; from model import *
BOXES="240,50,25 91,50,25 75,34,17 66,28,14 50,50,25 34,34,17 28,28,14"
GREYS={'dark-greys':"000000 202020 404040 606060 808080 a0a0a0",'light-greys':"a0a0a0 c0c0c0 e0e0e0 f0f0f0 f8f8f8 ffffff",'colors':"ff0000 00ff00 0000ff ffff00 00ffff ff00ff"}
TINT="000000 404040 808080 c0c0c0 e0e0e0 ffffff"
def rgb(v): return np.array([v>>16,v>>8&255,v&255],float)
def demo(x,y,dark):
    """The scene of the website on a page of 390 x 844, as demo() in Reference.swift."""
    w,h=390.,844.; sky=[rgb(v) for v in([0x182c42,0x28394e,0x3b3049] if dark else [0xdbeaf5,0xe4e7f3,0xf1dce4])]
    up=[rgb(v) for v in([0x3a5366,0x29495a,0x253b4e] if dark else [0xc8dce9,0xbfd8de,0xb1cdd9])]; lo=[rgb(v) for v in([0x283c50,0x1d3044,0x172b3f] if dark else [0xb5cbdc,0xa9c5d4,0x98b7cd])]
    s=((x*w+y*h)/(w*w+h*h))[...,None]; out=np.where(s<.52,sky[0]+(sky[1]-sky[0])*(s/.52),sky[1]+(sky[2]-sky[1])*((s-.52)/.48))
    out=out+(255-out)*((.047 if dark else .702)*np.maximum(1-np.hypot(x-w*.22,y-h*.08)/h,0))[...,None]
    t=np.linspace(0,1,20001); bz=lambda a,b,c,d:(1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d; bx=bz(0,w*.25,w*.62,w); col=(np.clip((x*3).astype(int),0,1169)+.5)/3
    for i,top in enumerate((h*.38,h*.56,h*.74)):
        hill=np.interp(col,bx,bz(top+h*.08,top-h*.32,top+h*.28,top-h*.08)); k=np.clip((y-top)/(h-top),0,1)[...,None]; out=np.where((y>hill)[...,None],up[i]+(lo[i]-up[i])*k,out)
    return out
def page(kinds,sizes,H=2532,W=1170,at=0.):
    """kinds and sizes: one per band. at: the centre of the scene, to the right of the centre of the shape."""
    its=items(' '.join(sizes)); Y,X=np.mgrid[0:H,0:W].astype(float); y=(Y+.5)/3; u=(X+.5)/3-195-at; out=np.zeros((H,W,3)); g=lambda v:np.repeat(v[...,None],3,-1); near=lambda v:v-np.floor(np.abs(v)/8+.5)*np.sign(v)*8
    for i,(k,it) in enumerate(zip(kinds,its)):
        a=int(round(it['top']*3)); b=int(round(its[i+1]['top']*3)) if i+1<len(its) else H; U=u[a:b]; V=y[a:b]-it['y']-it['h']/2
        out[a:b]=(demo(U+195,y[a:b],k=='demo:dark') if k[:5]=='demo:' else g(127.5+U*3) if k=='steep-x' else g(127.5+V*4) if k=='steep-y' else np.stack([127.5+U*3,127.5+V*4,127.5-U*3],-1) if k=='hues'
          else g(np.where(U<V/5,0.,255.)) if k=='cut-x' else g(np.where(V<U/5,0.,255.)) if k=='cut-y' else g(np.where(np.abs(near(U))<.5,0.,255.)) if k=='lines-x' else g(np.where(np.abs(near(V))<.5,0.,255.)) if k=='lines-y'
          else g(np.where(near(U)**2+near(V)**2<2.25,0.,255.)) if k=='dots' else level(k,it,U,V))
    return np.floor(np.clip(out+np.mod(X*.754877666+Y*.569840291,1)[...,None],0,255)),its
def sets():
    """name -> (look, tint, kinds, sizes)"""
    o={}; B=BOXES.split()
    for s in('light','dark'):
        for k in('ramp-x','ramp-y','edge-x','edge-y','waves','demo'): o[f'parts-{k}-regular-{s}']=('regular-'+s,None,[f'demo:{s}' if k=='demo' else k]*7,B)
        for z in('91,50,25','66,28,14'):
            for k,v in GREYS.items(): o[f"parts-{z.split(',')[0]}-{s}-{k}"]=('regular-'+s,None,v.split(),[z]*6)
        for t in('0088ff','ff383c'):
            o[f'parts-tint-{t}-{s}']=('regular-'+s,t,TINT.split(),['91,50,25']*6)
            for k in('waves','demo'): o[f'parts-tint-{t}-{k}-regular-{s}']=('regular-'+s,t,[f'demo:{s}' if k=='demo' else k]*7,B)
    return o
if __name__=='__main__':
    F=sys.argv[1].rstrip('/')+'/'
    for n,(look,tint,kinds,sizes) in sets().items():
        if len(sys.argv)>2 and not any(p in n for p in sys.argv[2:]): continue
        if tint and 'tint' not in C: print(n,'skipped: glass.json has no tint yet'); continue
        ref=np.asarray(Image.open(F+n+'.png').convert('RGB')).astype(float); sc,its=page(kinds,sizes); shp=[(i['x'],i['y'],i['w'],i['h'],i['r']) for i in its]
        m=render(sc,look,shp); print(n)
        for k,i,q in zip(kinds,its,shp):
            r=stats(ref,m,[q]); print(f"   {k:10} {q[2]:.0f}x{q[3]:.0f}",' '.join(f"{a} {v[0][0]}/{v[1][0] if v[1] else '-'} p99 {v[0][1]}" if v[0] else f'{a} -' for a,v in r.items()),flush=True)

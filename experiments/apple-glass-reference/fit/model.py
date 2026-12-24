"""CPU reference of the glass: every number comes from glass.json. Points and sRGB levels."""
import json,os,numpy as np
from render import gauss,sample,depth,lens,LUMA
C=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'glass.json')))
def mix(a,b,t): return a+(b-a)*t
def shrink(a,k): H,W=a.shape[0]//k*k,a.shape[1]//k*k; return a[:H,:W].reshape(H//k,k,W//k,k,-1).mean((1,3))
def continuous(w,h,r): return r>0 and 2*r<min(w,h) and not CIRCULAR
CIRCULAR=False
def path(r,n=24):
    """Apple's published-by-inspection continuous corner, from the top edge to the right edge; origin in the corner, x to the left."""
    P=[((1.52866483,0),(1.08849323,0),(.86840689,0),(.63149399,.074911)),((.63149399,.074911),(.37282392,.16905899),(.16905899,.37282392),(.074911,.63149399)),((.074911,.63149399),(0,.86840689),(0,1.08849323),(0,1.52866483))]
    t=np.linspace(0,1,n)[:,None]; return np.concatenate([np.array(a)*(1-t)**3+3*np.array(b)*t*(1-t)**2+3*np.array(c_)*t*t*(1-t)+np.array(d)*t**3 for a,b,c_,d in P])*r
def corner(x,y,w,h,r):
    qx=w/2-np.abs(x); qy=h/2-np.abs(y); d=np.minimum(qx,qy); nx=(qx<=qy)*1.; ny=1-nx; e=1.52866483*r; k=(qx<e+24)&(qy<e+24)
    P=path(r); a,b=P[:-1],P[1:]; v=b-a; best=np.full(k.sum(),1e9); bx=np.zeros(k.sum()); by=np.zeros(k.sum()); X=qx[k]; Y=qy[k]
    for p,u in zip(a,v):
        q=u@u
        if q<1e-12: continue
        t=np.clip(((X-p[0])*u[0]+(Y-p[1])*u[1])/q,0,1); ex=X-p[0]-t*u[0]; ey=Y-p[1]-t*u[1]; l=np.hypot(ex,ey); s=np.sign(ex*-u[1]+ey*u[0])*-1; m=l<np.abs(best); best[m]=(l*s)[m]; bx[m]=(ex*s/np.maximum(l,1e-9))[m]; by[m]=(ey*s/np.maximum(l,1e-9))[m]
    flat=(np.minimum(qx[k],qy[k]))
    far=((X>e)|(Y>e)); near=far&(np.abs(flat)<np.abs(best)+1e-9); D=np.where(near,flat,best); NX=np.where(near,(X<=Y)*1.,bx); NY=np.where(near,(X>Y)*1.,by)
    d=d.copy(); d[k]=D; nx[k]=NX; ny[k]=NY; return d,-np.sign(x)*nx,-np.sign(y)*ny
def capsule(x,y,w,h,r):
    """Apple's capsule leaves the straight side earlier than a circle does; measured on 28, 34 and 50 pt."""
    d,nx,ny=depth(x,y,w,h,r); a,b=(np.abs(x),w) if w>=h else (np.abs(y),h); n=np.abs(ny if w>=h else nx)
    K=C.get('sink')
    if not K or CIRCULAR or 2*r<min(w,h)-.01 or abs(w-h)<.01: return d,nx,ny
    t=((b/2-a)/r-K['at'])/K['width']; return d-K['share']*r*np.clip(1-t*t,0,1)**2*n,nx,ny
def shape(img,look,w,h,r,x0,y0,c=C,scale=3,cache=None,parts=None):
    """Colours of the glass on the window around one shape, before the edge is blended."""
    cache={} if cache is None else cache
    variant,scheme=look.split('-'); side=min(w,h); m=48
    a,b=max(int((y0-m)*scale),0),min(int((y0+h+m)*scale),img.shape[0]); e,f=max(int((x0-m)*scale),0),min(int((x0+w+m)*scale),img.shape[1])
    X,Y=np.meshgrid((np.arange(e,f)+.5)/scale,(np.arange(a,b)+.5)/scale); x=X-x0-w/2; y=Y-y0-h/2; d,nx,ny=corner(x,y,w,h,r) if continuous(w,h,r) else capsule(x,y,w,h,r)
    if continuous(w,h,r): _,nx,ny=depth(x,y,w,h,min(c['corner']*r,side/2))
    L=c['lens']; zone=min(L['zoneMax'],L[variant]['zone']*side); reach=min(L['reachMax'],L[variant]['reach']*side)
    t=np.clip((side-c['size']['small'])/(c['size']['large']-c['size']['small']),0,1)
    s=c['blur']['clear'] if variant=='clear' else mix(c['blur']['regular']['small'],c['blur']['regular']['large'],t)
    k=round(float(s),2)
    if k not in cache: cache[k]=gauss(img.astype(float),k,scale)
    if variant=='regular' and side>=c['adaptive']['below']:
        vx=nx-c['pull']*x/(w/2); vy=ny-c['pull']*y/(h/2); l_=np.maximum(np.hypot(vx,vy),1e-6); sx,sy=vx/l_,vy/l_
    else: sx,sy=nx,ny
    u=lens(d,zone,reach); p=sample(cache[k],X+sx*u,Y+sy*u,scale); dark=False
    if variant=='clear': g=c['clear']['lift']+c['clear']['gain']*p
    else:
        l=p@LUMA; A=c['adaptive']
        if side<A['below']:
            e_=c['adaptive']['margin']*side; a1,b1,e1,f1=max(int((y0-e_)*scale),0),int((y0+h+e_)*scale),max(int((x0-e_)*scale),0),int((x0+w+e_)*scale); XX,YY=np.meshgrid((np.arange(e1,min(f1,img.shape[1]))+.5)/scale-x0-w/2,(np.arange(a1,min(b1,img.shape[0]))+.5)/scale-y0-h/2); avg=(img[a1:b1,e1:f1]@LUMA)[depth(XX,YY,w,h,r)[0]>-e_].mean()
            dark=avg<A['lightAbove'] if scheme=='light' else avg<A['darkAbove']
            g=(np.interp(avg,np.arange(17)*16,A['darkTone' if dark else 'lightTone'])+A['local']['dark' if dark else 'light']*(l-avg))[...,None]+(lambda k:k[0]+k[1]*avg)(A['chromaDark' if dark else 'chromaLight'])*(p-l[...,None])
        else:
            dark=scheme=='dark'; R=c['regular'][scheme]; key=('wide',side)
            if key not in cache: cache[key]=gauss(shrink(img.astype(float),6),c['wideSpread']*side,scale/6)
            wide=sample(cache[key],X,Y,scale/6); wl=wide@LUMA; q=l/255; T=np.clip((side-c['regular']['sizes'][0])/(c['regular']['sizes'][1]-c['regular']['sizes'][0]),0,1)
            g=(mix(*R['lift'],T)+mix(*R['gain'],T)*q+mix(*R['bend'],T)*q*q+mix(*R['wideLuma'],T)*wl/255)[...,None]+R['chroma']*(p-l[...,None])+R['wideChroma']*(wide-wl[...,None])
    g=np.clip(g,0,255); R=c['rim']; f_=mix(*R['strength'],np.clip((side-R['sizes'][0])/(R['sizes'][1]-R['sizes'][0]),0,1))*(R['side']+R['facing']*np.abs(nx*R['axis'][0]+ny*R['axis'][1])); a_=(np.clip(1-R['slope']*d,0,1)*np.clip((R['width']-d)*scale+.5,0,1)*f_)[...,None]
    a_=np.clip(a_,0,1.3); mx=g.max(-1,keepdims=True); gl=(g@LUMA)[...,None]
    g=g+a_*((R['dark']['lift']+R['dark']['peak']*mx+R['dark']['luma']*gl+R['dark']['channel']*g) if dark else (255-R['peak']*mx-R['luma']*gl-(1-R['peak']-R['luma'])*g))
    return (a,b,e,f),np.clip(g,0,255),d,dark,(avg if variant=='regular' and side<c['adaptive']['below'] else None)
def render(img,look,shapes,c=C,scale=3):
    out=img.astype(float).copy(); cache={}; H,W=img.shape[:2]; layers=[(q,shape(img,look,*q[2:],q[0],q[1],c=c,scale=scale,cache=cache)) for q in shapes]
    if look[0]=='r':
        X,Y=np.meshgrid((np.arange(W//3)+.5),(np.arange(H//3)+.5)); S=c['shadow']
        for (x0,y0,w,h,r),(_,_,_,dark,avg) in layers:
            G=2*S['grow']; d,_,_=depth(X-x0-w/2,Y-y0-h/2-S['down'],w+G,h+G,min(r+S['grow'],(min(w,h)+G)/2)); m=gauss(np.clip(d+.5,0,1)[...,None],S['blur'],1); YY,XX=np.meshgrid((np.arange(H)+.5)/scale,(np.arange(W)+.5)/scale,indexing='ij'); key=('wide',min(w,h))
            if key not in cache: cache[key]=gauss(shrink(img.astype(float),6),c['wideSpread']*min(w,h),scale/6)
            z=S['dark' if dark else 'light'] if avg is None else (S['small']['dark'] if dark else np.interp(avg,S['small']['at'],S['small']['light']),0); m=sample(m,XX,YY,1); out=out*(1-z[0]*m)+z[1]*m*sample(cache[key],XX,YY,scale/6)
    for _,((a,b,e,f),g,d,_,_) in layers:
        k=np.clip(d*scale+.5,0,1)[...,None]; out[a:b,e:f]=out[a:b,e:f]*(1-k)+g*k
    return out

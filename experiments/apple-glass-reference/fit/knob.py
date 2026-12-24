"""The held knob: one formula per pixel. Fits on the bare slider and checks frames that the fit has not seen."""
import sys,json,numpy as np; sys.path.insert(0,'.')
from render import gauss,sample,LUMA; from outline import rule
Z=np.load('held.npz') if __name__!='x' else None
def scene(name,at,x,y):
    u=x-195-at; v=y-50; g=lambda q:np.repeat(q[...,None],3,-1)
    if name=='steep-x': c=g(127.5+u*3)
    elif name=='steep-y': c=g(127.5+v*4)
    elif name=='hues': c=np.stack([127.5+u*3,127.5+v*4,127.5-u*3],-1)
    elif name=='cut-x': c=g(np.where(u<v/5,0.,255.))
    elif name=='cut-y': c=g(np.where(v<u/5,0.,255.))
    elif name=='lines-x': c=g(np.where(np.abs(u-np.round(u/8)*8)<.5,0.,255.))
    elif name=='lines-y': c=g(np.where(np.abs(v-np.round(v/8)*8)<.5,0.,255.))
    elif name=='dots': X=u-np.round(u/8)*8; Y=v-np.round(v/8)*8; c=g(np.where(X*X+Y*Y<2.25,0.,255.))
    elif name=='waves': c=127.5+100*np.stack([np.sin(u/9+.4*np.sin(v/13)),np.sin(v/11+1),np.sin((u+v)/17+2)],-1)
    else: c=np.broadcast_to(np.array([int(name[i:i+2],16) for i in(0,2,4)],float),u.shape+(3,))
    return np.clip(c,0,255)
P0=dict(split=0.,zoom=1.004,side=.07,szone=7.5,spow=.8,w=57.2,h=37.3,dx=0.,dy=0., zone=6.5,reach=20.6,spread=.16, blur=1.0,bzone=6.,bmax=1.,
  lift=25.,gain=.87,chroma=.98, inner=.12,isig=3.5,idy=4., shade=.17,grey=106.,ssig=6.,sdy=5.,
  dA=-50.,db=1.4,dg=-1.,dw=1.,ds=.9,floor=6., lA=225.,lb=1.53,lg=-1.38,lw=.75,ls=.74, axis=.7854)
def closed(x,y,w,h,s,dy): # the blurred shape as a formula: a soft step over the distance, moved a little where the edge is round
    y=y-dy; r=np.minimum(w,h)/2; ax=np.maximum(np.abs(x)-(w/2-r),0); ay=np.maximum(np.abs(y)-(h/2-r),0); rho=np.hypot(ax,ay); d=r-rho-(ax>0)*.5*s*s/np.maximum(rho,s)
    return 1/(1+np.exp(-1.7*d/s))
def coverage(x,y,w,h,s,dy,grow=0): # gaussian blurred shape
    d,_,_=rule(x,y-dy,w+2*grow,h+2*grow,min(w,h)/2+grow); return gauss(np.clip(d*3+.5,0,1)[...,None],s)[...,0]
def draw(name,at,p,back=None,box=(120,96),scale=3,tint=None):
    """an image of box points around the middle of the knob"""
    W,H=box; x0=195+at-W/2; X,Y=np.meshgrid(x0+(np.arange(W*3)+.5)/3,50-H/2+(np.arange(H*3)+.5)/3)
    B=back if back is not None else scene(name,at,X,Y); x=X-195-at-p['dx']; y=Y-50-p['dy']; w,h=p['w'],p['h']
    d,nx,ny=rule(x,y,w,h,h/2); D=np.maximum(d,0)
    t=np.clip(1-D/p['zone'],0,1); u=p['reach']*(1-np.sqrt(np.maximum(1-t*t,0))); lx=X-x0; ly=Y-50+H/2
    soft=gauss(B,p['blur']); m=np.clip(p['bmax']*(1-D/max(p['bzone'],2.)),0,1); c=np.empty(B.shape)
    slope=(d>=0)&(D<p['zone']) # red and blue enter the lens beside the point, by a share of the place turned over the diagonal
    for ch,k in enumerate((1,0,-1)):
        q=k*p['side']*np.clip(1-D/max(p['szone'],3.),0,1)**max(p['spow'],.3); xs,ys=x+q*y*w/h,y+q*x*h/w
        if k: d_,n1,n2=rule(xs,ys,w,h,h/2)
        else: d_,n1,n2=d,nx,ny
        t=np.clip(1-np.maximum(d_,0)/p['zone'],0,1); u=p['reach']*(1-np.sqrt(np.maximum(1-t*t,0)))
        X_=xs*p['zoom']-x+lx+n1*u; Y_=ys*p.get('zoomy',p['zoom'])-y+ly+n2*u
        a=sample(B[...,ch:ch+1],X_,Y_)[...,0]; b=sample(soft[...,ch:ch+1],X_,Y_)[...,0]; c[...,ch]=a+(b-a)*m
    t0=np.clip(1-D/p['zone'],0,1); u0=p['reach']*(1-np.sqrt(np.maximum(1-t0*t0,0))); one=sample(soft,x*p['zoom']-x+lx+nx*u0,y*p['zoom']-y+ly+ny*u0); one=c*p['split']+one*(1-p['split']); oneL=(one@LUMA)[...,None]
    L=(c@LUMA)[...,None]; g=np.clip(p['lift']+p['gain']*L+p['chroma']*(c-L),0,255)
    g=g*(1-p['inner']*(1-(closed if p.get('form') else coverage)(x,y,w,h,p['isig'],p['idy'])))[...,None]
    f=-(nx*np.cos(p['axis'])+ny*np.sin(p['axis'])) # outward along the axis to the lower right
    for sgn,q in((-1,'d'),(1,'l')):
        s=(np.clip(sgn*f+(p.get('lo',0) if q=='l' else 0),0,1)*np.clip(1-p[q+'s']*D,0,1)*p[q+'w'])[...,None]; V=p[q+'A']+p[q+'b']*one+p[q+'g']*oneL; g=g+((np.clip(V,0,255) if q=='l' else V)-g)*np.clip(s,0,1)
    g=np.clip(g,p.get('floor',0),255)
    m=(p['shade']*(closed if p.get('form') else coverage)(x,y,w,h,p['ssig'],p['sdy']))[...,None]; tone=p['grey'] if tint is None else tint; out=B*(1-m)+tone*m
    k=np.clip(.5+d*3,0,1)[...,None]; return out*(1-k)+g*k,d
def real(ctrl,s,name,at,box=(120,96)):
    a=Z[f'{ctrl}|{s}|{name}|{at}|held'].astype(float); W,H=box; X=int(round((195+at-W/2)*3)); Y=int(round((50-H/2)*3)); return a[Y:Y+H*3,X:X+W*3]
def parts(e,d):
    r=[]
    for k in(d>=8,(d>=1.3)&(d<8),(d>-.4)&(d<1.3),(d<-.4)&(d>-20)): v=e[k]; r.append((np.sqrt((v**2).mean()),np.percentile(np.abs(v),99)))
    return r
def fit(p,names,obs,iters=12,weight=None,loss=30.):
    q=np.array([p[n] for n in names],float); step=np.maximum(np.abs(q)*.004,.003)
    def f(q):
        P={**p,**dict(zip(names,q))}; R=[]
        for (nm,at),o in obs:
            m,d=draw(nm,at,P); e=(m-o)[12:-12,30:-30][::1]; w=1/np.sqrt(1+(e/loss)**2); R.append((e*w).ravel()[::1])
        return np.concatenate(R)
    r=f(q); lam=.01; print('start',np.sqrt((r**2).mean()))
    for it in range(iters):
        J=np.stack([(f(q+s*np.eye(len(q))[i])-r)/s for i,s in enumerate(step)],1); A=J.T@J; b=J.T@r
        for _ in range(6):
            dq=np.linalg.solve(A+lam*np.diag(np.diag(A)+1e-9),-b); r2=f(q+dq)
            if (r2**2).sum()<(r**2).sum(): break
            lam*=5
        else: break
        gain=1-(r2**2).sum()/(r**2).sum(); q=q+dq; r=r2; lam=max(lam/5,1e-6); print(it,round(float(np.sqrt((r**2).mean())),3),flush=True)
        if gain<.002: break
    return {**p,**{n:float(v) for n,v in zip(names,q)}}

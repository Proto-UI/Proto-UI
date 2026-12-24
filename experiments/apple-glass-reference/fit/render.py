"""CPU reference of the glass. Lengths in points, colours as sRGB levels 0..255, no colour management."""
import numpy as np
LUMA=np.array([.2126,.7152,.0722])
def gauss(img,s,scale=3):
    s*=scale
    if s<.05: return img
    r=int(3.5*s)+1; k=np.exp(-.5*(np.arange(-r,r+1)/s)**2); k/=k.sum()
    def ax(a,axis):
        L=a.shape[axis]; pad=[(0,0)]*a.ndim; pad[axis]=(r,r); b=np.pad(a,pad,'edge'); n=b.shape[axis]+2*r
        sh=[1]*a.ndim; sh[axis]=-1; o=np.fft.irfft(np.fft.rfft(b,n,axis=axis)*np.fft.rfft(k,n).reshape(sh),n,axis=axis)
        sl=[slice(None)]*a.ndim; sl[axis]=slice(2*r,2*r+L); return o[tuple(sl)]
    return ax(ax(img,0),1)
def sample(img,x,y,scale=3):
    x=np.clip(x*scale-.5,0,img.shape[1]-1.001); y=np.clip(y*scale-.5,0,img.shape[0]-1.001); i=x.astype(int); j=y.astype(int); fx=(x-i)[...,None]; fy=(y-j)[...,None]
    return (img[j,i]*(1-fx)+img[j,i+1]*fx)*(1-fy)+(img[j+1,i]*(1-fx)+img[j+1,i+1]*fx)*fy
def depth(x,y,w,h,r):
    """Distance inside the edge of a rounded box and the inward normal."""
    qx=np.abs(x)-w/2+r; qy=np.abs(y)-h/2+r; mx=np.maximum(qx,0); my=np.maximum(qy,0); l=np.hypot(mx,my)
    sd=l+np.minimum(np.maximum(qx,qy),0)-r
    c=l>1e-9; nx=np.where(c,mx/np.where(c,l,1),(qx>=qy)*1.); ny=np.where(c,my/np.where(c,l,1),(qx<qy)*1.)
    return -sd,-np.sign(x)*nx,-np.sign(y)*ny
def lens(d,zone,reach):
    t=np.clip(1-d/zone,0,1); return reach*(1-np.sqrt(np.maximum(1-t*t,0)))
def color(c,p):
    L=(c@LUMA)[...,None]; return p['lift']+p['luma']*L+p['chroma']*(c-L)
def render(scene,shapes,p,scale=3):
    out=scene.astype(float).copy(); H,W=scene.shape[:2]; X,Y=np.meshgrid((np.arange(W)+.5)/scale,(np.arange(H)+.5)/scale); cache={}
    def blurred(s):
        if s not in cache: cache[s]=gauss(scene.astype(float),s,scale)
        return cache[s]
    for (x0,y0,w,h,r) in shapes:
        q=p(w,h,r); x=X-x0-w/2; y=Y-y0-h/2; d,nx,ny=depth(x,y,w,h,r)
        if q.get('shadow'):
            a,s,dy=q['shadow']; ds,_,_=depth(x,y-dy,w,h,r); out*=1-a*gauss(np.clip(ds*scale+.5,0,1)[...,None],s,scale)
        u=lens(d,q['zone'],q['reach']); c=color(sample(blurred(q['blur']),X+nx*u,Y+ny*u,scale),q)
        if q.get('rim'): a,wd=q['rim']; c=c+(255-c)*(a*np.exp(-np.maximum(d,0)/wd))[...,None]
        m=np.clip(d*scale+.5,0,1)[...,None]; out=out*(1-m)+np.clip(c,0,255)*m
    return out

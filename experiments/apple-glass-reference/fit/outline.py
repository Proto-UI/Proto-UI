"""One outline for every rounded rectangle of the system."""
import numpy as np; from render import depth
K=(.0162,.885,.424)
def rule(x,y,w,h,r,k=K):
    d,nx,ny=depth(x,y,w,h,r)
    if r<=0: return d,nx,ny
    room=k[1]+k[2]-1; f=lambda a:np.clip(1-((a/r-k[1])/k[2])**2,0,1)**2; sx=np.clip((w/(2*r)-1)/room,0,1); sy=np.clip((h/(2*r)-1)/room,0,1)
    return d-k[0]*r*(sx*f(w/2-np.abs(x))*np.abs(ny)+sy*f(h/2-np.abs(y))*np.abs(nx)),nx,ny
def corner_points(w,h,r,fn=rule,n=181,ext=1.4):
    """points of the outline of the upper left corner, and their outward normal"""
    P=[]
    for t in np.linspace(0,np.pi/2,n):
        # walk from the centre of the corner outward; beyond the arc walk straight to the sides
        c=np.array([-w/2+r,-h/2+r]); u=np.array([-np.cos(t),-np.sin(t)]); P.append((c,u))
    for e in np.linspace(0,min((ext-1)*r,w/2-r),25)[1:]: P.append((np.array([-w/2+r+e,-h/2+r]),np.array([0,-1.])))
    for e in np.linspace(0,min((ext-1)*r,h/2-r),25)[1:]: P.append((np.array([-w/2+r,-h/2+r+e]),np.array([-1.,0])))
    c=np.array([p[0] for p in P]); u=np.array([p[1] for p in P]); lo=np.zeros(len(P)); hi=np.full(len(P),r+1.)
    for _ in range(40):
        m=(lo+hi)/2; q=c+u*m[:,None]; ins=fn(q[:,0],q[:,1],w,h,r)[0]>0; lo=np.where(ins,m,lo); hi=np.where(ins,hi,m)
    return c+u*lo[:,None],u

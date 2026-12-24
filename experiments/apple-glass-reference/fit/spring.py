import numpy as np,glob
def step(t,t0,resp,z):
    w=2*np.pi/resp; u=np.maximum(t-t0,0); wd=w*np.sqrt(1-z*z); return 1-np.exp(-z*w*u)*(np.cos(wd*u)+z*w/wd*np.sin(wd*u))
import itertools
for f,rest,up in [('%02d'%i,[73.667,82,240,60.667][i//6],None) for i in range(24)]:
    a=np.genfromtxt(f'tables/Buttons-{f}.csv',delimiter=',',skip_header=1); t=a[:,0]; w=a[:,5]
    k=(t>150)&(t<760); held=np.median(w[(t>480)&(t<1200)]); y=(w-rest)/(held-rest); best=None
    # the finger is lifted 4.5 s after touch, or as logged
    m=np.where((t>1500)&(w<rest-0.5))[0]
    for part in('press','release'):
        if part=='press': T,Y=t[k]/1000,y[k]; S0=np.arange(-.05,.2,.005)
        else:
            lo=t[m[0]] if len(m) else None
            if lo is None: continue
            q=(t>lo-190)&(t<lo+500); W0=w[t<lo-200][-1]; T,Y=t[q]/1000,(W0-w[q])/(W0-rest); S0=np.arange(lo/1000-.25,lo/1000,.004)
        best=min((np.sqrt(((step(T,s,r,z)-Y)**2).mean()),s,r,z) for s in S0 for r in np.arange(.1,.5,.02) for z in np.arange(.2,.95,.04))
        print(f,part,'frames',len(T),'rest',rest,'held %.2f'%held,'rms %.3f start %.3f s response %.2f damping %.2f'%best)

from PIL import Image;import numpy as np;import os
out=os.environ['PROBE_OUT']
for d in (2,3):
    im=lambda n:np.asarray(Image.open(f'{out}/p5-{n}-{d}.png').convert('RGB')).astype(float)[220*d:340*d,75*d:315*d]
    B,M=24,60
    def e(p,L):return np.where(p<B,M*np.clip(1-p/B,0,1)**2,np.where(p>L-B,-M*np.clip(1-(L-p)/B,0,1)**2,0))
    def lin(s,axis,L):
        p=(np.arange(L*d)+.5)/d;u=np.clip((p+e(p,L))*d-.5,0,L*d-1.001);i=u.astype(int);f=u-i;sh=[1,1,1];sh[axis]=-1;f=f.reshape(sh)
        return np.take(s,i,axis)*(1-f)+np.take(s,i+1,axis)*f
    t=lin(lin(im('blur'),0,120),1,240)
    for k in('one','two'):
        D=np.abs(t-im(k));print('scale',d,{'one':'one 8-bit map','two':'coarse+fine maps'}[k],'vs exact shift: mean %.2f p99 %.1f max %.0f of 255'%(D.mean(),np.percentile(D,99),D.max()))

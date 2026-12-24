from PIL import Image;import numpy as np;import os
out=os.environ['PROBE_OUT']
for d in (2,3):
    im=lambda n:np.asarray(Image.open(f'{out}/p2-{n}-{d}.png').convert('RGB')).astype(float)[220*d:340*d,75*d:315*d]
    W,H=240*d,120*d;B,M=24,60;X=(np.arange(W)+.5)/d;Y=(np.arange(H)+.5)/d
    def e(p,L):return np.where(p<B,M*np.clip(1-p/B,0,1)**2,np.where(p>L-B,-M*np.clip(1-(L-p)/B,0,1)**2,0))
    def ix(sh,p,L,quant):
        if quant: sh=(np.round(255*(.5+sh/(2*M)))/255-.5)*2*M
        i=np.floor((p+sh)*d).astype(int);i=np.where(i<0,-1-i,i);return np.where(i>=L*d,2*L*d-1-i,i)
    def shift(s,quant):return s[ix(e(Y,120),Y,120,quant)][:,ix(e(X,240),X,240,quant)]
    def rep(n,r,g):D=np.abs(r-g);print('dpr',d,n,'mean %.2f p99 %.1f max %.0f'%(D.mean(),np.percentile(D,99),D.max()))
    s=im('scene');rep('shift60, sharp source, vs same 8bit map',shift(s,1),im('shift60'));rep('shift60, sharp source, vs exact float shift',shift(s,0),im('shift60'))
    m=np.clip(1-np.minimum.reduce(np.broadcast_arrays(X[None],240-X[None],Y[:,None],120-Y[:,None]))/40,0,1)[...,None];m=np.round(m*255)/255
    mix=im('blur8')*m+im('blur2')*(1-m);rep('depth blur mix',mix,im('mix'))
    ms=shift(im('mix'),0);rep('blurred then shifted vs exact float shift',ms,im('mixshift'))
    c=np.clip(ms*.5+.45*255,0,255);rep('whole chain vs JS',c,im('all'))

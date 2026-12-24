from PIL import Image;import numpy as np;import os
out=os.environ['PROBE_OUT']
for d in (1,2,3):
    im=lambda n:np.asarray(Image.open(f'{out}/p1-{n}-{d}.png').convert('RGB')).astype(float)
    s,l,o=im('scene'),im('lens'),im('outside');W,H=240*d,120*d;ox,oy=75*d,220*d
    B,M=20,40
    X=(np.arange(W)+.5)/d;Y=(np.arange(H)+.5)/d
    def e(p,L):return np.where(p<B,M*np.clip(1-p/B,0,1)**2,np.where(p>L-B,-M*np.clip(1-(L-p)/B,0,1)**2,0))
    q=lambda v:(np.round(255*(.5+v/(2*M)))/255-.5)*2*M
    def samp(dx,dy,mode):
        x=(X+dx)*d-.5+ox;y=(Y+dy)*d-.5+oy
        if mode=='n':return s[np.floor(y+.5).astype(int)][:,np.floor(x+.5).astype(int)]
        x0=np.floor(x).astype(int);y0=np.floor(y).astype(int);fx=(x-x0)[None,:,None];fy=(y-y0)[:,None,None]
        g=lambda a,b:s[a][:,b]
        return (g(y0,x0)*(1-fx)+g(y0,x0+1)*fx)*(1-fy)+(g(y0+1,x0)*(1-fx)+g(y0+1,x0+1)*fx)*fy
    got=l[oy:oy+H,ox:ox+W]
    for m in 'nb':
        r=samp(q(e(X,240)),q(e(Y,120)),m);D=np.abs(r-got);print('dpr',d,'lens',m,'mean err %.2f'%D.mean(),'px>16: %.4f'%((D.max(2)>16).mean()),'interior mean %.2f'%D[B*d:-B*d,B*d:-B*d].mean())
    G=o[oy:oy+H,ox:ox+W]
    # shift -40px: expected x-40. left 40px: outside sampled, transparent, clamp or mirror?
    row=10*d+3;print(' outside left band', [tuple(G[row,int(k*d)].astype(int)) for k in (2,12,22,32,42,52)],'scene there-40',[tuple(s[oy+row,ox+int((k-40)*d)].astype(int)) for k in (2,12,22,32,42,52)],'scene in place',[tuple(s[oy+row,ox+int((k)*d)].astype(int)) for k in (2,12,22,32,42,52)])

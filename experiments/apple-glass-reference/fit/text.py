"""Colour of Apple's letters against the glass behind them. The glass is filled in from beside the letters."""
from model import *; from PIL import Image; import glob,sys
def core(A,box,dark):
    x,y,w,h=[int(v*3) for v in box]; a=A[y:y+h,x:x+w].astype(float); l=a@LUMA; k=(l>104) if dark else (l<140); G=a.copy()
    for _ in range(3):
        k=gauss(k[...,None].astype(float),.6,3)[...,0]>.01; wgt=(~k)[...,None].astype(float); G=gauss(a*wgt,2.,3)/np.maximum(gauss(wgt,2.,3),1e-6)
        k=((l-G@LUMA)*(1 if dark else -1)>6)
    q=np.stack([np.roll(a,s,(0,1)) for s in((0,0),(1,0),(-1,0),(0,1),(0,-1))]); flat=(q.max(0)-q.min(0)).max(2)<9
    k=flat&((l>104) if dark else (l<140)); k[:2]=k[-2:]=False; k[:,:2]=k[:,-2:]=False
    return a[k],G[k]
R='../refraction/run/apple-glass-reference-refraction/'; ST=glob.glob('../stills/run/*/')[0]; CT=glob.glob('../controls/run/*/')[0] if glob.glob('../controls/run/*/controls-text*') else '../controls/apple-glass-reference-controls/'
rows=dict(full=[(108,66,190,26),(108,108,190,26),(108,191,150,26),(140,254,150,26)],dimmed=[(108,149,190,26)],red=[(140,296,150,26)])
if __name__=='__main__':
  for s in('light','dark'):
    pages={'refraction':R+f'refraction-menu-{s}.png','demo':ST+f'stills-menu-{s}-demo.png','plain':ST+f'stills-menu-{s}-plain.png'}
    for role,boxes in rows.items():
        TT=[];GG=[]
        for n,f in pages.items():
            A=np.asarray(Image.open(f).convert('RGB')); t=[];g=[]
            for b in boxes:
                if n!='refraction': b=(b[0],b[1]+10,b[2],b[3])
                u,v=core(A,b,s=='dark'); t.append(u); g.append(v)
            t=np.concatenate(t); g=np.concatenate(g)
            if len(t)<5: print(s,role,n,'no core',len(t)); continue
            TT.append(t[::max(1,len(t)//400)]); GG.append(g[::max(1,len(g)//400)]); print(s,role,n,'n',len(t),'text',t.mean(0).round(0).astype(int),'on glass',g.mean(0).round(0).astype(int),'spread text',t.std(0).round(1),'glass',g.std(0).round(1))
        if TT:
            T,G=np.concatenate(TT),np.concatenate(GG); o=[]
            for c in range(3): p=np.polyfit(G[:,c],T[:,c],1); o.append('%.3f*G+%.1f'%tuple(p)+' (rms %.1f)'%np.sqrt(((np.polyval(p,G[:,c])-T[:,c])**2).mean()))
            print('   rule',s,role,' '.join(o))

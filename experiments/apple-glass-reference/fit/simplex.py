"""Minimum of f without a gradient (Nelder and Mead)."""
import numpy as np
def simplex(f,x0,step,n=70):
    x0=np.array(x0,float); S=[x0]+[x0+np.eye(len(x0))[i]*step[i] for i in range(len(x0))]; V=[f(x) for x in S]
    for _ in range(n):
        o=np.argsort(V); S=[S[i] for i in o]; V=[V[i] for i in o]
        if V[-1]-V[0]<1e-4: break
        c=np.mean(S[:-1],0); r=c+(c-S[-1]); fr=f(r)
        if fr<V[0]: e=c+2*(c-S[-1]); fe=f(e); S[-1],V[-1]=(e,fe) if fe<fr else (r,fr)
        elif fr<V[-2]: S[-1],V[-1]=r,fr
        else:
            k=c+.5*(S[-1]-c); fk=f(k)
            if fk<V[-1]: S[-1],V[-1]=k,fk
            else: S=[S[0]]+[S[0]+.5*(s-S[0]) for s in S[1:]]; V=[V[0]]+[f(s) for s in S[1:]]
    i=int(np.argmin(V)); return S[i],V[i]

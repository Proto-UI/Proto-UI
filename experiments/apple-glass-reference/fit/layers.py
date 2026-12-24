"""Per gesture: finger and part, per display frame. Reads the layer log of the simulator."""
import sys,collections,bisect,os
F,S=sys.argv[1],sys.argv[2]; part=sys.argv[3]; kinds=sys.argv[4].split(',')  # log, folder of the tables, their name, layers such as 'CALayer of UIPlatformGlassInteractionView'
own={}; seq=collections.defaultdict(list); fing=[]; g=[]
for l in open(F):
    l=l.rstrip('\n').split('\t')
    if len(l)<3: continue
    try: t=float(l[0])
    except ValueError: continue
    if l[1].startswith('layer '): own[l[1][6:]]=l[2]
    elif l[1].startswith('at '): seq[l[1][3:]].append((t,[float(v) for v in l[2].split()]))
    elif l[1].startswith('touch'): fing.append((t,l[1][6:],*[float(v) for v in l[2].split()]))
for f in fing:
    if f[1]=='down': g.append([f])
    elif g: g[-1].append(f)
def at(s,t):
    i=bisect.bisect_right([q[0] for q in s],t)-1; return s[max(i,0)][1]
cand=[n for n in seq if own.get(n) in kinds]; glow=[n for n in seq if 'LittleGlow' in own.get(n,'')]
for i,q in enumerate(g):
    d,u=q[0],q[-1]
    best=None
    for n in cand:
        b=at(seq[n],d[0]-1)
        if abs(b[0]-d[2])<=b[2]/2+1 and abs(b[1]-d[3])<=b[3]/2+1 and b[2]<330 and (best is None or b[2]*b[3]>best[1]): best=(n,b[2]*b[3])
    if not best: print(i,'no layer under',d); continue
    n=best[0]; s=[x for x in seq[n] if d[0]-60<x[0]<u[0]+1500]; r=at(seq[n],d[0]-1); G=[m for m in glow if any(d[0]<x[0]<u[0] for x in seq[m])]
    mv=[f for f in q if f[1]=='move']; far=max(mv or [d],key=lambda f:abs(f[2]-d[2])+abs(f[3]-d[3])); hold=at(seq[n],(mv[0][0] if mv else u[0])-1); pulled=at(seq[n],[f for f in q if f[2:]==far[2:]][-1][0]+400)
    ps=[x for x in s if x[0]<d[0]+800]; pk=max(ps,key=lambda x:x[1][2]) if ps else None; rl=[x for x in s if x[0]>u[0]]; lo=min(rl,key=lambda x:x[1][2]) if rl else None
    fmt=lambda b:'%.2f,%.2f %.2fx%.2f'%tuple(b[:4])
    print(i,own[n].split(' of ')[1][:26],'rest',fmt(r),'| held',fmt(hold),'| peak +%.0f ms w %.2f'%(pk[0]-d[0],pk[1][2]) if pk else '','| finger by %.0f,%.0f'%(far[2]-d[2],far[3]-d[3]),'back' if abs(u[2]-d[2])+abs(u[3]-d[3])<5 else 'let go outside','part',fmt(pulled),'moved %.2f,%.2f'%(pulled[0]-r[0],pulled[1]-r[1]),'| after release lowest w',('%.2f at +%.0f ms'%(lo[1][2],lo[0]-u[0])) if lo else '')
    with open(f'{S}/{part}-{i:02}.csv','w') as o:
        o.write('ms after touch,finger x,finger y,part x,part y,part width,part height,opacity'+(',glow x,glow y,glow width,glow opacity' if G else '')+'\n')
        for t,b in s:
            f=[x for x in q if x[0]<=t]; f=f[-1] if f else d; row=[t-d[0],f[2],f[3],*b[:4],b[10]]
            if G: c=max(G,key=lambda m:len([1 for x in seq[m] if d[0]<x[0]<u[0]])); w=at(seq[c],t); row+=[w[0],w[1],w[2],w[10]]
            o.write(','.join('%.3f'%v for v in row)+'\n')

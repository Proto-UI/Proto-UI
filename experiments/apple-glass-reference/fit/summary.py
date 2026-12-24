import json,sys,numpy as np,collections
R=[r for r in json.load(open('table.json')) if 'icon' not in r['file']]  # the box of an icon button is not its glass
def size(r): s=min(r['w'],r['h']); return 'to 34' if s<=35 else '40-56' if s<=56 else '80-120' if s<=120 else 'over 120'
def scene(r):
    n=r['scene']; 
    if len(n)==6 and n not in('ramp-x','ramp-y','edge-x','edge-y'):
        c=[int(n[i:i+2],16) for i in(0,2,4)]; return 'flat grey' if max(c)-min(c)<3 else 'flat colour'
    return {'edge-x':'steps','edge-y':'steps','ramp-x':'ramps','ramp-y':'ramps'}.get(n,n)
G=collections.defaultdict(list)
for r in R: G[r['look'],size(r),scene(r)].append(r)
q=lambda v:'%.1f'%np.sqrt(np.mean(np.square(v))) if v else '-'
print('| Look | Side | Scene | n | Inside | Band | Rim | Shadow | Inside, red green blue | Saturation | Contrast | Fine edges |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
for k in sorted(G):
    g=G[k]; c=lambda n:[r[n] for r in g if r.get(n) is not None]; v=c('inside_rgb'); m=np.mean(v,0) if v else None; s=[t for t in c('sat') if t[0]>2]; e=[t for t in c('edge') if t[0]>.35]; h=[t for t in c('contrast') if t[0]>3]
    print('|',' | '.join([k[0],k[1],k[2],str(len(g)),q(c('inside')),q(c('band')),q(c('rim')),q(c('shadow')),'%+.1f %+.1f %+.1f'%tuple(m) if v else '-','%.2f'%(np.sum(s,0)[1]/np.sum(s,0)[0]) if s else '-','%.2f'%(np.sum(h,0)[1]/np.sum(h,0)[0]) if h else '-','%.2f'%(np.sum(e,0)[1]/np.sum(e,0)[0]) if e else '-']),'|')

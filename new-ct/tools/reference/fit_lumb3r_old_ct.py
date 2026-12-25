import json,numpy as np,nibabel as nib,pickle
from scipy import ndimage
from scipy.spatial import cKDTree
from scipy.interpolate import RBFInterpolator
from skimage import measure
rng=np.random.default_rng(0)
# --- CT bones (repo frame, mm): offset 19,44,0
D='ct/s0461/segmentations/';S=lambda n:nib.load(D+n+'.nii.gz').get_fdata()>.5
off=np.array([19,44,0])
def surf(m):
    idx=np.argwhere(m);lo=np.maximum(idx.min(0)-3,0);hi=idx.max(0)+4
    m=m[lo[0]:hi[0],lo[1]:hi[1],lo[2]:hi[2]];m=np.pad(m,2)
    d=ndimage.distance_transform_edt(m)-ndimage.distance_transform_edt(~m)
    v,f,n,_=measure.marching_cubes(ndimage.gaussian_filter(d.astype(np.float32),.7),0)
    return (v-2+lo-off)*1.5,f
T={'L3':S('vertebrae_L3'),'L4':S('vertebrae_L4'),'L5':S('vertebrae_L5'),'S':S('sacrum')|S('vertebrae_S1')}
CT={k:surf(m) for k,m in T.items()}
mask={k:m[19:19+241,44:44+168,:239] for k,m in T.items()}
# --- atlas
I=json.load(open('gt/parts/idx.json'));P={}
for x in I:
    n=x['name'];f=x['f'];v=np.fromfile(f"gt/parts/{x['k']}.v",np.float32).reshape(-1,3).astype(float)*1000
    v=np.c_[-v[:,0],v[:,2],v[:,1]];t=np.fromfile(f"gt/parts/{x['k']}.i",np.uint32).reshape(-1,3)
    key=(f,n)
    if key in P and len(P[key][0])>=len(v):continue
    P[key]=(v,t)
def outer(level):
    ps=[(n,v) for (f,n),(v,t) in P.items() if f=='lumbar' and (n.startswith(level+' ') or (level=='S' and (n.startswith('S1 ') or n.startswith('Sacrum')))) and not any(w in n for w in('root','ganglion','nerve','ligament'))]
    trees=[cKDTree(v) for _,v in ps];o=[]
    for i,(n,v) in enumerate(ps):
        k=np.ones(len(v),bool)
        for j,t in enumerate(trees):
            if j!=i:k&=t.query(v)[0]>.35
        o.append(v[k])
    return np.vstack(o),[n for n,_ in ps]
A={}
for k in('L3','L4','L5','S'):
    A[k],nm=outer(k);print(k,len(nm),'parts',len(A[k]),'pts; atlas size',np.ptp(A[k],0).round(0),'CT size',np.ptp(CT[k][0],0).round(0))
def sub(v,n):return v[rng.choice(len(v),min(n,len(v)),replace=False)]
def umeyama(X,Y,scale=True):
    mx,my=X.mean(0),Y.mean(0);U,s,Vt=np.linalg.svd((Y-my).T@(X-mx)/len(X));d=np.eye(3);d[2,2]=np.sign(np.linalg.det(U@Vt));R=U@d@Vt
    c=(s*np.diag(d)).sum()/((X-mx)**2).sum(1).mean() if scale else 1;return c*R,my-c*R@mx
res={};src=[];dst=[]
for k in('L3','L4','L5','S'):
    a=A[k];c=CT[k][0]
    if k=='S':a=a[a[:,2]>a[:,2].max()-45];c=c[c[:,2]>c[:,2].max()-45]
    a=sub(a,9000);c=sub(c,9000);M=np.eye(3);t=c.mean(0)-a.mean(0);X=a+t
    ct=cKDTree(c)
    def corr(X,trim):
        d1,i1=ct.query(X);d2,i2=cKDTree(X).query(c)
        a1=d1<=np.quantile(d1,trim);a2=d2<=np.quantile(d2,trim)
        return np.r_[np.where(a1)[0],i2[a2]],np.vstack([c[i1[a1]],c[a2]])
    for it in range(80):
        ii,Y=corr(X,.85);M,t=umeyama(a[ii],Y);X=a@M.T+t
    r_s=np.sqrt(np.median(ct.query(X)[0]**2)),np.mean(ct.query(X)[0])
    for it in range(60):
        ii,Y=corr(X,.92);H=np.c_[a[ii],np.ones(len(ii))];B=np.linalg.lstsq(H,Y,rcond=None)[0];X=np.c_[a,np.ones(len(a))]@B
    r_a=np.mean(ct.query(X)[0])
    for it,(npt,sm) in enumerate(((250,30),(500,10),(900,4),(1400,2))):
        s=rng.choice(len(a),min(npt,len(a)),replace=False);d,i=ct.query(X[s]);keep=d<np.quantile(d,.97)
        f=RBFInterpolator(X[s][keep],c[i[keep]]-X[s][keep],kernel='thin_plate_spline',smoothing=sm,neighbors=80);X=X+f(X)
    d=ct.query(X)[0];db=cKDTree(X).query(c)[0]
    print(k,'mean error mm: size+turn %.2f | stretch %.2f | full warp %.2f (95%% under %.1f; CT to atlas %.2f) scale %.2f'%(r_s[1],r_a,d.mean(),np.quantile(d,.95),db.mean(),np.cbrt(np.linalg.det(M))))
    s=rng.choice(len(a),1300,replace=False);src.append(a[s]);dst.append(X[s])
src=np.vstack(src);dst=np.vstack(dst)
# one smooth volume warp for everything between the bones
W0=np.linalg.lstsq(np.c_[src,np.ones(len(src))],dst,rcond=None)[0]
F=RBFInterpolator(src,dst-np.c_[src,np.ones(len(src))]@W0,kernel='thin_plate_spline',smoothing=1.0,neighbors=120)
warp=lambda v:np.c_[v,np.ones(len(v))]@W0+np.vstack([F(v[i:i+20000]) for i in range(0,len(v),20000)])
allb=np.any(list(mask.values()),0);sd=(ndimage.distance_transform_edt(~allb)-ndimage.distance_transform_edt(allb))*1.5
q=lambda v:ndimage.map_coordinates(sd,(v/1.5).T,order=1,mode='nearest')
out={}
want=['ligament','cartilage','capsule','root','ganglion','spinal nerve','sleeve','Foraminal fat','fat pad','Annulus','Nucleus','dural','Dural','dura','endplate','ramus','sinuvertebral','vein','arter']
for (f,n),(v,t) in P.items():
    if '(old)' in n or 'context' in n:continue
    if any(w in n for w in want) and v[:,2].min()>880 and v[:,2].max()<1110 or n.startswith(('L3 ','L4 ','L5 ','S1 ')):
        out[(f,n)]=(warp(v),t)
pickle.dump(out,open('warped.pkl','wb'))
for n in('L5 spinal ganglion','L5 spinal nerve','L5 dorsal root','S1 dorsal root','S1 spinal ganglion','S1 spinal nerve','L4 spinal ganglion','L5-S1 facet cartilage, L5 inferior facet','L5-S1 facet cartilage, S1 superior facet','Ligamentum flavum L5-S1','L5-S1 facet joint capsule'):
    for s in('left','right'):
        v=out.get(('gaps',f'{n} ({s})'))
        if v is None:print('missing',n,s);continue
        d=q(v[0]);print(f'{n} {s}: centre',v[0].mean(0).round(0),'deeper than 1 mm in CT bone: %.0f%%'%(100*(d<-1).mean()),'median dist %.1f'%np.median(d))

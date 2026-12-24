"""Step 2. A closed 3D figure from the pictures: spheres fill the outline, the depth map and the turnaround place them in depth,
then the front, back and side paintings are baked onto it. Writes assets/work/{volume.npz, genie_color.png}.
Units here are sheet pixels; +z points at the viewer, y points down."""
from common import *
from scipy import ndimage
from scipy.spatial import cKDTree
from skimage.morphology import medial_axis
from skimage.measure import marching_cubes
import xatlas
rng=np.random.default_rng(3); X,Y=np.meshgrid(np.arange(W),np.arange(H))
rs=lambda a,i=cv2.INTER_AREA: cv2.resize(a.astype('f4'),(W,H),interpolation=i)
bodyT=cv2.imread(WORK+'mascot_body.png',-1).astype('f4'); front=cv2.imread(SRC+'master_albedo.png').astype('f4')      # clean featureless albedo: body/arm paintings + luminance relief (the face itself comes from genie_face_master.png via face_mesh.py, and this area is holed below); depth=rs(cv2.imread(SRC+'depth.png',0)); depth[1450:1540,930:1020]=0
A=np.clip((rs(front.max(2))/255-.012)/.74,0,1)**.92; Ab=rs(bodyT[...,3])/255
near=lambda pts: np.array(pts,float)
curve=lambda y,k: np.interp(y,[a for a,_ in k],[b for _,b in k])
def fill(mask,rmax,zc,step=5,rmin=5):
    """Largest spheres that fit the outline."""
    m=cv2.GaussianBlur(mask.astype('f4'),(0,0),2.5)>.5; ax,d=medial_axis(np.pad(m,1),return_distance=True,rng=0); ax,d=ax[1:-1,1:-1],d[1:-1,1:-1]; y,x=np.nonzero(ax&(d>rmin)); r=np.minimum(d[y,x],rmax)
    o=np.argsort(-r); keep=[]; P=np.c_[x,y][o].astype(float); r=r[o]; free=np.ones(len(P),bool)
    for i in range(len(P)):
        if not free[i]: continue
        keep.append(i); free&=~((np.hypot(*(P-P[i]).T)<step)&(r<=r[i]+.1))
    return np.c_[P[keep],zc(P[keep,0],P[keep,1]),r[keep]]
def cone(*K,n=14):
    K=np.array(K,float); t=np.linspace(0,len(K)-1,n*(len(K)-1)+1); return np.stack([np.interp(t,np.arange(len(K)),K[:,i]) for i in range(4)],1)
# ---- body: the torso with both arms lifted away. The tail loops toward the viewer, as in the side views.
zb=lambda x,y: curve(y,[(0,-6),(300,0),(560,-14),(760,-6),(950,0),(1100,-20),(1250,-34),(1400,6),(1568,24)])+ss(560,770,x)*ss(1180,1290,y)*46
body=fill((Ab>.6)&((Y>835)|((X>352)&(X<812))),205,zb); body=np.r_[body,cone((560,560,24,172),(570,690,10,150)),cone((420,470,-30,78),(560,440,-26,96),(735,455,-30,82)),
 cone((537,205,0,62),(556,136,2,46),(526,97,6,32),(476,84,12,21),(440,62,18,14),(441,36,22,9),(468,22,24,5)),      # the curl on the crown
 cone((694,1434,40,40),(764,1372,54,32),(762,1322,56,22),(728,1278,56,12),(684,1258,54,5))]                          # and the one on the tail      # chest and a yoke of shoulders
# ---- the figure's right arm (left in the picture): forearm up in front, upper arm behind it
zr=lambda x,y: curve(y,[(240,196),(330,190),(480,172),(600,96),(690,40),(790,14)])
armR=fill((A*poly(ARM_L)>.6)&(X<330),74,zr); armR=np.r_[armR,cone((224,340,192,32),(214,292,196,19),(196,262,200,11),(172,244,204,5)),cone((440,455,-30,84),(372,490,-34,92),(312,560,-26,94),(254,642,-2,97)),cone((250,640,20,92),(225,560,110,74),(212,470,166,62))]
# ---- the left arm (right in the picture): the depth map shows the forearm lying in front
fore=(depth>222)&(X>650)&(Y>335)&(Y<700)&(A>.6); fore=ndimage.binary_opening(fore,iterations=5)
zl=lambda x,y: curve(y,[(300,196),(420,190),(520,172),(620,112),(720,46)])
armL=np.r_[fill(fore,70,zl),cone((690,455,-34,84),(752,492,-38,92),(812,575,-34,100),(852,655,-6,102)),cone((850,660,14,98),(760,600,104,74),(712,505,168,58)),cone((712,505,168,54),(790,425,184,54),(872,392,190,40),(902,350,186,17),(890,322,184,6)),cone((850,640,0,96),(872,560,-10,78),(858,470,-14,56),(836,400,-24,26))]
def field(B,g,k=16.):
    lo=(B[:,:3]-B[:,3:]).min(0)-24; hi=(B[:,:3]+B[:,3:]).max(0)+24; n=np.ceil((hi-lo)/g).astype(int); ax=[lo[i]+g*np.arange(n[i]) for i in range(3)]; F=np.full(n,-1e3,'f4'); gx=np.stack(np.meshgrid(*ax,indexing='ij'),-1).astype('f4')
    for x,y,z,r in B:      # only the neighbourhood of each sphere matters
        a=[max(0,int((c-r*1.25-26-lo[i])/g)) for i,c in enumerate((x,y,z))]; b=[int((c+r*1.25+26-lo[i])/g)+2 for i,c in enumerate((x,y,z))]; s=tuple(slice(p,q) for p,q in zip(a,b)); d=r-np.linalg.norm(gx[s]-np.array([x,y,z],'f4'),axis=-1)
        o=F[s]; h=np.clip(.5+.5*(d-o)/k,0,1); F[s]=o*(1-h)+d*h+k*h*(1-h)      # smooth union
    return ndimage.gaussian_filter(np.maximum(F,-40),1.5)-k*.12,lo
# ---- relief: painted billows become bumps. Front from the depth map, back from the back painting's light.
hp=lambda a,s,t: cv2.GaussianBlur(a,(0,0),s)-cv2.GaussianBlur(a,(0,0),t)
solid=np.clip(cv2.GaussianBlur((A>.6).astype('f4'),(0,0),8)*2-1,0,1); bk=rs(cv2.imread(SRC+'view_back.png')); rf=np.clip(hp(depth,4,34)/26,-1,1)*solid; rb=np.clip(hp(bk.mean(2),4,30)/30,-1,1)*solid
lum=np.clip(hp(rs(front.mean(2)),4,30)/36,-1,1)*solid
def smp(im,p): return ndimage.map_coordinates(im,[np.clip(p[:,1],0,im.shape[0]-1),np.clip(p[:,0],0,im.shape[1]-1)],order=1)
curl=cv2.GaussianBlur(cv2.imread(SRC+'curl.png',0).astype('f4'),(0,0),9)[::4,::4]; curl=(curl-curl.mean())/curl.std()
def tri(P,N,s):
    w=abs(N)**3; w/=w.sum(1,keepdims=True); q=(P*s)%512; c=lambda a,b: ndimage.map_coordinates(curl,[q[:,b],q[:,a]],order=1,mode='wrap'); return c(2,1)*w[:,0]+c(0,2)*w[:,1]+c(0,1)*w[:,2]
def normals(V,F):
    n=np.zeros_like(V); f=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); [np.add.at(n,F[:,i],f) for i in range(3)]; return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
def mesh(B,g,amp,k):
    F_,lo=field(B,g,k); V,F,_,_=marching_cubes(F_,0.); V=V*g+lo; N=normals(V,F)
    if ((V-V.mean(0))*N).sum()<0: F=F[:,::-1]; N=-N
    # relax: even triangles, no stair steps
    E=np.unique(np.sort(np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]],1),axis=0); deg=np.bincount(E.ravel(),minlength=len(V))[:,None]
    def lap(V): s=np.zeros_like(V); np.add.at(s,E[:,0],V[E[:,1]]); np.add.at(s,E[:,1],V[E[:,0]]); return s/deg-V
    for _ in range(6): V=V+.5*lap(V); V=V-.52*lap(V)
    N=normals(V,F); f=np.clip(N[:,2],0,1)**.7; b=np.clip(-N[:,2],0,1)**.7; V=V+N*((smp(rf,V)*.55+smp(lum,V)*.45)*f*amp+smp(rb,V)*b*amp*.9+tri(V,N,.42)*(1-f)*(1-b)*amp*.30)[:,None]
    V=V+.4*lap(V); return V.astype('f4'),F.astype('u4'),normals(V,F).astype('f4'),lap
FACE=(540.,303.,90.,132.)      # centre and half size of the part of the head that the face mesh replaces
parts={}
for n,B,amp,kk in (('Body',body,13.,30.),('RightArm',armR,11.,13.),('LeftArm',armL,11.,13.)):
    V,F,N,_=mesh(B,8.8 if n=='Body' else 7.6,amp,kk); parts[n]=[V,F,N]; print(n,len(B),'spheres',len(V),'vertices',len(F),'triangles, depth',V[:,2].min().round(),V[:,2].max().round())
V,F,N=parts['Body']; # smooth height of the head for the face mesh, before the hollow is made
hx=np.arange(FACE[0]-130,FACE[0]+131,4.); hy=np.arange(FACE[1]-170,FACE[1]+171,4.); fr=(N[:,2]>.05)&(abs(V[:,0]-FACE[0])<150)&(abs(V[:,1]-FACE[1])<190)&(V[:,2]>-60); from scipy.interpolate import griddata
gh=np.stack(np.meshgrid(hx,hy),-1); H0=griddata(V[fr][:,:2],V[fr][:,2],gh,method='linear'); H0=np.where(np.isnan(H0),griddata(V[fr][:,:2],V[fr][:,2],gh,method='nearest'),H0).astype('f4')
e=np.hypot((V[:,0]-FACE[0])/FACE[2],(V[:,1]-FACE[1])/FACE[3]); calm=ss(1.12,.86,e)*(N[:,2]>-.1)*(V[:,2]>0); V[:,2]-=62*ss(.93,.6,e)*(V[:,2]>10)*np.clip(N[:,2]*2,0,1); 
# ---- unwrap all three into one sheet
at=xatlas.Atlas()
for n in parts: V,F,N=parts[n]; at.add_mesh(V,F,N)
co=xatlas.ChartOptions(); co.max_cost=6.; co.normal_deviation_weight=1.2; co.max_iterations=2; po=xatlas.PackOptions(); po.resolution=2048; po.padding=10; po.bilinear=True; at.generate(co,po); S=2048; print('atlas',at.width,at.height,'charts',at.chart_count,'use',at.utilization)
# ---- paintings as seen from four sides, colour carried on past the outline
def grow(c,a,inset=15.):
    # the painted rim light belongs to the outline of the picture, not to the sides of the body: drop it and carry the inner colour outwards
    d=ndimage.distance_transform_edt(a>.6); r=ndimage.maximum_filter(d,41); k=ss(.25,.6,d/np.maximum(np.minimum(r,inset*2),4)); return pushpull(c,k*ss(.35,.75,a)+1e-4*(a>.5))
big=lambda c,s=1: cv2.resize(c.astype('f4'),(W*s,H*s),interpolation=cv2.INTER_CUBIC)
al=lambda c: np.clip((c.max(2)/255-.012)/.74,0,1)**.92
fc=big(front); fa=al(fc); un=lambda c,a: np.clip(c/np.maximum(a[...,None],.05),0,255)
bC=cv2.resize(bodyT[...,:3],(W,H),interpolation=cv2.INTER_AREA); bA=cv2.resize(bodyT[...,3],(W,H),interpolation=cv2.INTER_AREA)/255
ye,xe=np.mgrid[0:H,0:W]*1.; hole=ss(1.02,.88,np.hypot((xe-540)/80,(ye-292)/92)); 
IMG={'Body':grow(bC,bA*(1-hole)),'Arm':grow(un(fc,fa),fa)}      # no face underneath: the face mesh carries it
bg=big(cv2.imread(SRC+'view_back.png')); ba=al(bg); BACK=grow(un(bg,ba),ba)
T=cv2.imread(SRC+'turnaround.png',-1).astype('f4')
def side(a,b,flip):
    c=T[:,a:b]; k=1536*.97/535/1024*W; ca=cv2.resize(c,None,fx=k,fy=k,interpolation=cv2.INTER_CUBIC); o=np.zeros((H,600,4),'f4'); oy=int(H*.012-55*k); s=ca[max(0,-oy):][:H]; s=s[:,:600]; o[:len(s),:s.shape[1]]=s; al_=np.clip(o[...,3]/255,0,1); return grow(o[...,:3],al_)
# where the middle of the body stands in each side picture (sheet pixels from its left edge)
k=1536*.97/535/1024*W; SIDE={1:(side(1284,1484,0),(1362-1284)*k,1),-1:(side(556,740,0),(668-556)*k,-1)}
ref=np.concatenate([IMG['Body'][::9,::9].reshape(-1,3)[bA[::9,::9].ravel()>.8],]); 
def match(img,ref):      # bring the pale turnaround to the master's colours
    m=img.reshape(-1,3)[::37]; return np.clip((img-m.mean(0))/m.std(0)*ref.std(0)*.72+ref.mean(0),0,255)
SIDE={s:(match(i,ref),c,d) for s,(i,c,d) in SIDE.items()}; BACK=np.clip(match(BACK,ref)*.85+BACK*.15,0,255); BACK=BACK+(BACK.mean(2,keepdims=True)-BACK)*.10
def look(im,x,y): return np.stack([ndimage.map_coordinates(im[...,c],[np.clip(y,0,im.shape[0]-1),np.clip(x,0,im.shape[1]-1)],order=1) for c in range(3)],1)
def paint(n,P,N):
    """Mix of the four paintings, by how squarely each one sees the surface."""
    f=look(IMG['Body' if n=='Body' else 'Arm'],P[:,0],P[:,1]); b=look(BACK,P[:,0],P[:,1]); wf=np.clip(N[:,2],0,1)**2.2*1.35; wb=np.clip(-N[:,2],0,1)**2.2*1.2; ws=np.clip(abs(N[:,0])-.35,0,1)**1.5*1.2; o=np.zeros_like(f)
    for s,(im,c,d) in SIDE.items(): m=np.sign(N[:,0])==s; o[m]=look(im,c+d*P[m,2],P[m,1])
    up=np.clip(abs(N[:,1])-.6,0,1)*.6; w=np.stack([wf+up*(N[:,2]>=0)+.02*(N[:,2]>=0),wb+up*(N[:,2]<0)+.02*(N[:,2]<0),ws],1); w/=w.sum(1,keepdims=True); return f*w[:,:1]+b*w[:,1:2]+o*w[:,2:]
tex=np.zeros((S,S,3),'f4'); cov=np.zeros((S,S),'f4'); out={}
for i,n in enumerate(parts):
    V,F,N=parts[n]; vm,ix,uv=at[i]; uv=uv*[at.width,at.height]/max(at.width,at.height)*S; P=V[vm]; Nn=N[vm]; PM=np.zeros((S,S,3),'f4'); NM=np.zeros((S,S,3),'f4'); C=np.zeros((S,S),bool)
    for t in ix:
        a,b,c=uv[t]; x0,y0=np.floor(np.minimum(np.minimum(a,b),c)-.5).astype(int).clip(0); x1,y1=np.ceil(np.maximum(np.maximum(a,b),c)+.5).astype(int).clip(0,S-1); d=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
        if abs(d)<1e-9: continue
        gx,gy=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5); w1=((gx-a[0])*(c[1]-a[1])-(c[0]-a[0])*(gy-a[1]))/d; w2=((b[0]-a[0])*(gy-a[1])-(gx-a[0])*(b[1]-a[1]))/d; w0=1-w1-w2; m=(w0>-.02)&(w1>-.02)&(w2>-.02)
        if not m.any(): continue
        w=np.stack([w0[m],w1[m],w2[m]],1); yy=(gy[m]-.5).astype(int); xx=(gx[m]-.5).astype(int); PM[yy,xx]=w@P[t]; NM[yy,xx]=w@Nn[t]; C[yy,xx]=True
    q=C.nonzero(); nn=NM[q]; nn/=np.maximum(np.linalg.norm(nn,axis=1,keepdims=True),1e-6); tex[q]=paint(n,PM[q],nn); cov[q]=1
    calm_=(ss(1.12,.86,np.hypot((P[:,0]-FACE[0])/FACE[2],(P[:,1]-FACE[1])/FACE[3]))*(Nn[:,2]>-.1)*(P[:,2]>-20)) if n=='Body' else np.zeros(len(P)); out[n]=dict(pos=P,nor=Nn,uv=uv/S,idx=ix,calm=calm_)
# distance to the edge of each island goes into alpha: the shader only pulls colour along where there is room
edge=np.clip(ndimage.distance_transform_edt(cov>0)/26,0,1); full=pushpull(tex,cov); full=np.where(cov[...,None]>0,tex,full)
cv2.imwrite(WORK+'genie_color.png',np.dstack([full,edge*255]).clip(0,255).round().astype('u1'))
np.savez(WORK+'volume.npz',face=np.array(FACE),hx=hx,hy=hy,H0=H0,**{f'{n}_{k}':v for n in out for k,v in out[n].items()}); print('triangles',sum(len(o['idx']) for o in out.values()),'vertices',sum(len(o['pos']) for o in out.values()))

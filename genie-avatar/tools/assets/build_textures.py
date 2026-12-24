"""Step 1. From the master albedo (assets/source/master_albedo.png, the clean featureless body) to lossless, power-of-two working textures (assets/work/*.png).
The faced master (genie_face_master.png) is only for the face texture (face_mesh.py) and the poster.
mascot_body   2048  sRGB    head, body and tail with both arms lifted away, straight alpha
mascot_arms   1024  sRGB    the two arms
curl          1024  linear  R: fog density, GB: its slope, A: large soft billows (from the supplied tileable curl map)
noise         256   linear  four tiling noise fields that drive drift and erosion
puff          512   linear  four soft smoke sprites for the particles"""
from common import *
from scipy import ndimage, stats
I=cv2.resize(cv2.imread(SRC+'master_albedo.png')[...,:3],(1664,2496),interpolation=cv2.INTER_CUBIC).astype('f4'); h,w=I.shape[:2]
M=I.max(-1)/255; n,l,st,_=cv2.connectedComponentsWithStats((M>.05).astype('u1')); big=1+np.argmax(st[1:,4])
# keep the figure and the loose wisps around it, drop the generator's star in the corner
keep=np.isin(l,[k for k in range(1,n) if k==big or st[k,0]+st[k,2]<1500 or st[k,1]<2250]).astype('f4'); near=ndimage.distance_transform_edt(l!=big); keep=np.maximum(keep,(near<26)); I*=cv2.GaussianBlur(keep,(0,0),3)[...,None]
M=I.max(-1)/255; A=np.clip((M-.012)/.74,0,1)**.92; solid=ndimage.binary_fill_holes(A>.9); A=np.maximum(A,cv2.GaussianBlur(ndimage.binary_erosion(solid,iterations=6).astype('f4'),(0,0),4))
C=np.clip(I/np.maximum(A[...,None],.04),0,255); C=pushpull(C,ss(.12,.45,A))      # colour carries on past the edge, so filtering never picks up black
def save(n,rgb,a,s): cv2.imwrite(WORK+n,cv2.resize(np.dstack([rgb,a*255]).astype('f4'),(s,s),interpolation=cv2.INTER_AREA if s<w else cv2.INTER_CUBIC).clip(0,255).round().astype('u1'))
# both arms, cut out along their painted contour, side by side in one sheet
from common import ATLAS, ADENS
at=np.zeros((1024,1024,4),'f4')
for P,soft,(x0,y0,x1,y1,ox,oy) in ((ARM_L,9.,ATLAS['L']),(ARM_R,1.6,ATLAS['R'])):
    q=np.dstack([C,A*poly(P,w,h,soft)]).astype('f4'); n_=(int((x1-x0)*ADENS),int((y1-y0)*ADENS)); T=np.float32([[W/w/1,0,0],[0,H/h,0]])
    gx,gy=np.meshgrid((x0+(np.arange(n_[0])+.5)/ADENS)*w/W-.5,(y0+(np.arange(n_[1])+.5)/ADENS)*h/H-.5); at[oy:oy+n_[1],ox:ox+n_[0]]=cv2.remap(q,gx.astype('f4'),gy.astype('f4'),cv2.INTER_LINEAR)
at[...,3]*=255; cv2.imwrite(WORK+'mascot_arms.png',at.clip(0,255).round().astype('u1'))
# under layer
c=cv2.resize(C,(W,H),interpolation=cv2.INTER_AREA); a=cv2.resize(A,(W,H),interpolation=cv2.INTER_AREA); X,Y=np.meshgrid(np.arange(W),np.arange(H))
side=cv2.remap(c,(1205-X).astype('f4'),(Y+18*np.sin(X/37.)).astype('f4'),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT)    # the other flank, mirrored
rm=poly(ARM_R,soft=1.)>.02; rm=ndimage.binary_dilation(rm,iterations=5); lm=ndimage.binary_dilation(poly(ARM_L)>.5,iterations=2)&(X<372)
fill=pushpull(c,1-np.maximum(rm,lm).astype('f4')); mix=ss(652,735,X)[...,None]*.72*ss(360,430,Y)[...,None]*ss(830,760,Y)[...,None]; patch=fill*(1-mix)+side*mix
g=cv2.GaussianBlur(np.maximum(rm,lm).astype('f4'),(0,0),7)[...,None]; g=np.maximum(g,np.maximum(rm,lm)[...,None]); u=c*(1-g)+patch*g
wob=8*ndimage.gaussian_filter(np.random.default_rng(2).normal(size=(H,W)),9)*30; t=cv2.remap(poly(TORSO),(X+wob).astype('f4'),(Y+wob[::-1]).astype('f4'),cv2.INTER_LINEAR); t=cv2.GaussianBlur(t,(0,0),7)
arm=np.maximum(cv2.GaussianBlur(rm.astype('f4'),(0,0),2),poly(ARM_L,soft=2)); body=((X>345)&(Y<900)); ua=np.where(arm>.01,a*(1-arm)+arm*np.minimum(t,1),a); ua[(X<345)&(Y<835)]=0; ua[(X>830)&(Y<835)]=0; zone=ss(440,400,X)*ss(365,400,Y)*ss(900,850,Y); ua=ua*(1-zone)+np.minimum(ua,t)*zone; ua[(X<350)&(Y>330)&(Y<430)]=0
# above and below the arms the body is the untouched master; only the uncovered flanks are repaired
U=cv2.resize(pushpull(u,ss(.1,.5,ua)).astype('f4'),(w,h),interpolation=cv2.INTER_CUBIC); UA=cv2.resize(ua.astype('f4'),(w,h),interpolation=cv2.INTER_CUBIC); e=cv2.resize(np.maximum(cv2.GaussianBlur((rm|lm).astype('f4'),(0,0),5),((X<430)&(Y>395)&(Y<835)).astype('f4')).astype('f4'),(w,h)); e=np.clip(cv2.GaussianBlur(e,(0,0),5)*1.6,0,1); same=(abs(UA-A)<.02)*(1-e)
UA=np.where(e>0,UA,A); save('mascot_body.png',U*e[...,None]+C*(1-e[...,None]),UA,2048)
# curl: the supplied tileable curl map. R density, G and B its slope (turned a quarter it is a flow without sources), A a soft copy for large billows
c=cv2.imread(SRC+'curl.png')[...,0]; n=len(c); star=np.zeros_like(c); cv2.circle(star,(int(1482/1568*n),int(1482/1568*n)),int(54/1568*n),255,-1); c=cv2.inpaint(c,star,9,cv2.INPAINT_TELEA).astype('f4')
for ax in(0,1):      # close the last few levels of difference across the seam
    a=c if ax==0 else c.T; g=cv2.GaussianBlur((a[0]-a[-1])[None],(0,0),3)[0]/2; k=np.exp(-np.arange(n)/14.); a-=k[:,None]*g; a+=k[::-1][:,None]*g
q=cv2.resize(c,(1024,1024),interpolation=cv2.INTER_AREA); q=stats.rankdata(q).reshape(q.shape)/q.size*.6+(q-q.min())/(q.max()-q.min())*.4; w_=lambda a,s: ndimage.gaussian_filter(a,s,mode='wrap'); v=w_(q,3); gx=np.roll(v,-1,1)-np.roll(v,1,1); gy=np.roll(v,-1,0)-np.roll(v,1,0); k=.5/np.percentile(np.hypot(gx,gy),99); soft=w_(q,26); soft=(soft-soft.min())/(soft.max()-soft.min())
cv2.imwrite(WORK+'curl.png',(np.dstack([.5+gy*k,.5+gx*k,q,soft]).clip(0,1)*255).round().astype('u1'))
# tiling noise, made in the frequency domain so it repeats without a seam
def tile(s,beta,seed,lo=1):
    f=np.fft.fftfreq(s)*s; k=np.hypot(*np.meshgrid(f,f)); r=np.random.default_rng(seed); q=np.fft.ifft2(np.fft.fft2(r.normal(size=(s,s)))*np.where(k>=lo,1/np.maximum(k,1)**beta,0)*np.exp(-(k/60)**2)).real; return stats.rankdata(q).reshape(s,s)/s/s
cv2.imwrite(WORK+'noise.png',(np.dstack([tile(256,b_,i,lo) for i,(b_,lo) in enumerate(((1.7,2),(1.7,2),(1.9,2),(1.2,4)))])*255).round().astype('u1'))
# four puffs: warped soft discs
P=np.zeros((512,512),'f4'); s=256; yy,xx=np.mgrid[0:s,0:s]/s*2-1.
for i in range(4):
    n1,n2,n3=(tile(256,1.8,40+i*3+j)-.5 for j in range(3)); x,y=xx+n1*.55,yy+n2*.55; r=np.hypot(x,y*(1+.25*(i%2))); p=ss(.95,.0,r)**1.6*(.72+.56*tile(256,2.0,90+i,2))*ss(1.0,.7,np.hypot(xx,yy)); P[(i//2)*s:(i//2+1)*s,(i%2)*s:(i%2+1)*s]=p/p.max()
cv2.imwrite(WORK+'puff.png',np.dstack([np.full((512,512),255,'u1')]*3+[(P*255).round().astype('u1')]))
for n in ('mascot_body','mascot_arms'):
    q=cv2.imread(WORK+n+'.png',-1).astype('f4'); print(n,q.shape,'alpha mean',q[...,3].mean().round(1))

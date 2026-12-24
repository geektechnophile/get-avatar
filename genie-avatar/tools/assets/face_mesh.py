"""The face as real geometry, traced from the master: skin with openings for eyes and mouth, lid and lip edges, eyeballs, teeth, tongue and mouth.
face(c) returns every vertex for a set of blendshape strengths. Sheet pixels, y down, z toward the viewer."""
from common import *
from scipy.spatial import Delaunay, cKDTree
from scipy import ndimage
from matplotlib.path import Path
K=W/1024.; D=np.load(WORK+'volume.npz'); FX,FY,RX,RY=D['face']; hx,hy=D['hx'],D['hy']
ARKIT='browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight cheekPuff cheekSquintLeft cheekSquintRight eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight jawForward jawLeft jawOpen jawRight mouthClose mouthDimpleLeft mouthDimpleRight mouthFrownLeft mouthFrownRight mouthFunnel mouthLeft mouthLowerDownLeft mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker mouthRight mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft mouthSmileRight mouthStretchLeft mouthStretchRight mouthUpperUpLeft mouthUpperUpRight noseSneerLeft noseSneerRight tongueOut'.split(); assert len(ARKIT)==52
def line(P,n):      # smooth curve through hand-placed points, evenly spaced
    from scipy.interpolate import CubicSpline
    P=np.array(P,float)*K; t=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T))]; f=CubicSpline(t,P); u=np.linspace(0,t[-1],400); q=f(u); a=np.r_[0,np.cumsum(np.hypot(*np.diff(q,axis=0).T))]; s=np.linspace(0,a[-1],n); return np.stack([np.interp(s,a,q[:,i]) for i in(0,1)],1)
# outlines in master pixels, outer corner to inner corner (eyes), left to right (mouth)
# Beauty rebuild (docs/IGLOO_REVERSE_ENGINEERING.md): human almond eyes — same corners and centres as the
# cartoon ovals, but the upper lid sits ~8px lower and the lower lid ~12px higher, so the visible eye is
# ~30px tall on a 46px width (canon ratio ~0.45 in the shader's visible mask, wider here for the glamour
# lid line). Outer corner lifts a touch; inner corner keeps its tear duct at (508,277)/(549,278).
EYES={'Right':([(463,268),(465,259.5),(471,253.5),(481,251.8),(492,253.5),(501,259),(507,267),(509,275)],[(463,268),(468,275),(478,280.5),(490,282.5),(500,280),(507,274),(509,275)]),
      'Left':([(590,267),(588,258.5),(582,252.5),(572,251.3),(561,253),(552,258.5),(550,266),(549,274)],[(590,267),(585,274),(575,279.5),(563,281.5),(553,279),(550,273),(549,274)])}
MU=line([(476,311),(483,318),(492,324),(504,329.3),(517,332.7),(530,334),(544,332.6),(556,329),(567,323),(575.5,315.5),(582,308.5)],41); ML=line([(476,311),(485,320.5),(496,332.5),(508,343),(520,349.8),(531,352.3),(543,350.8),(554,344.5),(564,335),(574,321.5),(582,308.5)],41)
MX=(MU[0,0]+MU[-1,0])/2; HW=(MU[-1,0]-MU[0,0])/2; MY=MU[20,1]; BROW={'Right':np.array([(451,226),(456,216),(466,211),(478,210),(489,214),(498,222),(505,234)])*K,'Left':np.array([(601,230),(596,219),(586,213),(574,211),(564,214),(555,223),(551,236)])*K}
dense=lambda P,n=80: np.stack([np.interp(np.linspace(0,len(P)-1,n),np.arange(len(P)),P[:,i]) for i in(0,1)],1)
E={}
for S,(a,b) in EYES.items(): u,l=line(a,27),line(b,27); c=np.r_[u,l].mean(0); E[S]=dict(u=u,l=l,c=c)
# ---- points of the skin: rings around every opening, a plain grid between
ell=lambda p:np.hypot((p[...,0]-FX)/RX,(p[...,1]-FY)/RY); pts=[]; tag=[]
loops={}
def put(P): a=sum(map(len,pts)); pts.append(P); return np.arange(a,a+len(P))
for S,e in E.items():
    L=np.r_[e['u'],e['l'][-2:0:-1]]; loops[S]=(L,put(L)); n=L-e['c']; n/=np.linalg.norm(n,axis=1,keepdims=True)
    for d in(2.4,5.5,9.5,14.5): put(L+n*d)
uu=(MU[:,0]-MX)/HW; ph=np.abs(uu)**4*1.45; nU=np.stack([np.sign(uu)*np.sin(ph),-np.cos(ph)],1); nL=np.stack([np.sign(uu)*np.sin(ph),np.cos(ph)],1); L=np.r_[MU,ML[-2:0:-1]]; loops['Mouth']=(L,put(L)); nM=np.r_[nU,nL[-2:0:-1]]
for d in(2.2,5,9,14,20): put(L+nM*d)
t=np.linspace(0,2*np.pi,84,endpoint=False); put(np.stack([FX+RX*np.cos(t),FY+RY*np.sin(t)],1)); ring=np.concatenate(pts); g=6.2; gx,gy=np.meshgrid(np.arange(FX-RX,FX+RX,g),np.arange(FY-RY,FY+RY,g*.866)); gx=gx+(np.arange(len(gx))%2)[:,None]*g/2; G=np.stack([gx.ravel(),gy.ravel()],1); G=G[ell(G)<.975]
hol=[Path(l[0]) for l in loops.values()]; G=G[~np.any([h.contains_points(G) for h in hol],0)]; G=G[cKDTree(ring).query(G)[0]>4.4]; put(G); P0=np.concatenate(pts)
ok=~np.any([h.contains_points(P0,radius=0) & (np.arange(len(P0))[:,None]!=l[1][None]).all(1) for h,l in zip(hol,loops.values())],0); T=Delaunay(P0).simplices; c=P0[T].mean(1); T=T[~np.any([h.contains_points(c) for h in hol],0)]; T=T[ok[T].all(1)]; T=T[ell(P0[T].mean(1))<1.0]
q=P0[T]; s=np.cross(q[:,1]-q[:,0],q[:,2]-q[:,0]); T=T[abs(s)>.02]; s=s[abs(s)>.02]; T=np.where((s>0)[:,None],T[:,::-1],T)      # y points down here, so this order faces the viewer
ns=len(P0)
# ---- where each skin point hangs: distance and place along the nearest edge
def tie(P,C): d,i=cKDTree(C).query(P); return d,i
info={}
for S,e in E.items():
    u,l=dense(e['u']),dense(e['l']); du,iu=tie(P0,u); dl,il=tie(P0,l); top=du<=dl; info[S]=dict(d=np.minimum(du,dl),s=np.where(top,iu,il)/79.,top=top); e['U'],e['L']=u,l
    n=len(e['u']); k=loops[S][1]; info[S]['top'][k[:n]]=True; info[S]['top'][k[n:]]=False; info[S]['s'][k]=np.r_[np.linspace(0,1,n),np.linspace(0,1,n)[-2:0:-1]]
u,l=dense(MU,160),dense(ML,160); du,iu=tie(P0,u); dl,il=tie(P0,l); top=du<=dl; m=dict(d=np.minimum(du,dl),i=np.where(top,iu,il),top=top); k=loops['Mouth'][1]; m['top'][k[:41]]=True; m['top'][k[41:]]=False
MUd,MLd=u,l; m['u']=np.where(m['top'],(u[m['i'],0]-MX)/HW,(l[m['i'],0]-MX)/HW)
bt={}
for S,b in BROW.items(): d,i=tie(P0,dense(b)); bt[S]=(d,i/79.)
gs=lambda P,x,y,a,b: np.exp(-((P[:,0]-x*K)/a)**2-((P[:,1]-y*K)/b)**2)
H=D['H0']; Hs=ndimage.gaussian_filter(H,4.5); hsmp=lambda A,p: ndimage.map_coordinates(A,[(p[:,1]-hy[0])/4.,(p[:,0]-hx[0])/4.],order=1,mode='nearest')
def surf(p):
    """Rest shape of the head front, with nose, brow ridge, cheeks, lips and chin modelled in."""
    r=ell(p); z=hsmp(H,p)*ss(.80,1.,r)+hsmp(Hs,p)*(1-ss(.80,1.,r)); b=ss(1.,.80,r)
    for S in E: d=cKDTree(dense(BROW[S])).query(p)[0]; z=z+b*4.5*np.exp(-(d/11)**2); c=E[S]['c']/K; z=z-b*4.*gs(p,c[0],c[1],30*K,27*K)
    dm=np.minimum(cKDTree(MUd).query(p)[0],cKDTree(MLd).query(p)[0])
    # Beauty canon for the rebake: a straighter, higher nose bridge with a defined tip and alar wings,
    # higher cheekbones, a cupid's-bow ridge on the upper lip and a fuller lower lip (1.3x), a soft chin.
    return z+b*(17*gs(p,529.5,298,11,14)+8*gs(p,529.5,274,8,26)+5*gs(p,515,306,8,7)+5*gs(p,544,306,8,7)+11*gs(p,452,293,23,15)+11*gs(p,606,291,23,15)+5*np.exp(-(dm/9.)**2)+4*gs(p,514,326,10,6)+4*gs(p,545,326,10,6)+6*gs(p,530,346,24,10)+9*gs(p,530,378,26,13)-4*gs(p,530,364,30,5))
BALL=39.; BZ=19.; zbase=surf(P0)
for S,e in E.items():
    c=e['c'][None]; q=np.array([[c[0,0]-18,c[0,1]],[c[0,0]+18,c[0,1]],c[0]]); z=surf(q); e['tilt']=float((z[1]-z[0])/36*.75); e['z']=float(z[2])-BZ+1.5
def zball(e,p): d=((p-e['c'])**2).sum(1)/BALL**2; return e['z']+BZ*np.sqrt(np.maximum(1-d,.03))+e['tilt']*(p[:,0]-e['c'][0])
at=lambda A,s: np.stack([np.interp(s,np.linspace(0,1,len(A)),A[:,i]) for i in(0,1)],1)
border=ss(1.,.86,ell(P0)); rest=lambda u: MY+.52*(np.interp(MX+HW*u,MUd[:,0],MUd[:,1])-MY)
def lips(c,u,top):
    """Movement of the lip edge itself: x, y, z at place u (-1 left .. 1 right in the picture)."""
    g=lambda n:c.get(n,0.); Lw=np.clip(u*.8+.5,0,1); side=lambda n:g(n+'Left')*Lw+g(n+'Right')*(1-Lw); au=np.abs(np.clip(u,-1,1)); e=au**1.7; pr=np.maximum(1-au**2.4,0)**.62; fu,pu,jaw=g('mouthFunnel'),g('mouthPucker'),g('jawOpen')
    pr=pr+(np.sqrt(np.maximum(1-au*au,0))-pr)*.8*np.minimum(fu+pu,1); x0=HW*u; ex=np.interp(MX+x0,MUd[:,0],MUd[:,1]); lo=np.interp(MX+x0,MLd[:,0],MLd[:,1]); up=ex-MY
    w=.95*(1-.34*fu-.50*pu-.05*jaw)+.055*side('mouthSmile')+.06*side('mouthStretch')+.03*side('mouthDimple')-.03*side('mouthFrown'); x=x0*w-x0+7*(g('mouthLeft')-g('mouthRight'))+6*(g('jawLeft')-g('jawRight'))*(~top)
    y=rest(u)-np.where(top,ex,lo); y=y+.80*up*side('mouthSmile')*1.0+13*e*side('mouthFrown')-3*(1-e)*side('mouthFrown')*.5-2.5*e*side('mouthDimple')+3*e*side('mouthStretch')+(.5*(-up))*.0-(1-e)*2.2*g('mouthShrugUpper')*top-(1-e)*3*g('mouthShrugLower')-up*.35*np.minimum(fu+pu,1)
    y=y+np.where(top,-pr*(6.5*fu+2.*pu+8*side('mouthUpperUp')+3.5*side('noseSneer')+1.5*jaw)+1.6*g('mouthRollUpper'),pr*(43*jaw+7.5*fu+2.2*pu+9*side('mouthLowerDown'))+2.*e*jaw-1.8*g('mouthRollLower')-pr*41*g('mouthClose'))
    z=9*fu*(1-.5*e)+12*pu*(1-.5*e)-3.5*e*side('mouthSmile')+4*g('jawForward')*(~top)-6*jaw*pr*(~top)-3.5*np.where(top,g('mouthRollUpper'),g('mouthRollLower'))-1.6*side('mouthPress')+4*g('mouthClose')*pr*(~top); return np.stack([x,y,z],1)
def lid(c,S,s,top):
    """Movement of the lid edge at place s (0 outer corner .. 1 inner)."""
    g=lambda n:c.get(n+S,0.); e=E[S]; U,Lo=at(e['u'],s),at(e['l'],s); b=np.sin(np.pi*np.clip(s,0,1))**.7; M=Lo+(U-Lo)*.10
    a=g('eyeBlink')*(M-U)+(.26*g('eyeSquint')+.17*g('eyeLookDown')+.13*g('browDown'))*(Lo-U); a[:,1]+=b*(-6.5*g('eyeWide')-2.6*g('eyeLookUp')); d=g('eyeBlink')*(M-Lo)+(.30*g('eyeSquint')+.24*g('cheekSquint')+.05*g('eyeLookUp'))*(U-Lo); d[:,1]+=b*(2.*g('eyeWide')+2.*g('eyeLookDown')); return np.where(top[:,None],a,d)
def skin(c):
    g=lambda n:c.get(n,0.); p=P0.copy(); dz=np.zeros(ns)
    for S,x in(('Right',-1),('Left',1)):
        I=info[S]; w=np.where(I['top'],1-ss(5,24,I['d']),1-ss(4,19,I['d'])); p+=lid(c,S,I['s'],I['top'])*w[:,None]
        d,t=bt[S]; w=1-ss(7,30,d); inn=ss(.35,1,t); out=1-ss(.1,.75,t); p[:,1]+=w*(-12*g('browInnerUp')*inn-11*g('browOuterUp'+S)*(out+.25)+g('browDown'+S)*(9*inn+3.5*out)); p[:,0]-=x*w*3.5*g('browDown'+S)*inn; dz+=w*2.5*g('browDown'+S)*inn
        k=gs(P0,529.5+x*66,298,24,19); lift=6*g('cheekSquint'+S)+4.5*g('mouthSmile'+S); p[:,1]-=k*lift; p[:,0]+=x*k*(2.5*g('mouthSmile'+S)+7*g('cheekPuff')); dz+=k*(.55*lift+13*g('cheekPuff'))
        k=gs(P0,529.5+x*13,303,10,14); p[:,1]-=k*3.5*g('noseSneer'+S); dz+=k*1.5*g('noseSneer'+S)
    dl=lips(c,m['u'],m['top']); d=m['d']; jaw=g('jawOpen'); w=np.where(m['top'],1-ss(6,31,d),1-ss(15,62,d)); lo=~m['top']; p+=dl[:,:2]*w[:,None]*[1,1]; dz+=dl[:,2]*w; chin=(1-w)*np.exp(-((P0[:,0]-MX)/52)**2)*ss(MY+4,MY+46,P0[:,1])*lo; p[:,1]+=chin*(27*jaw-3*g('mouthShrugLower')); p[:,0]+=chin*6*(g('jawLeft')-g('jawRight')); dz+=chin*(-5*jaw+7*g('jawForward')+2*g('mouthShrugLower'))
    p=P0+(p-P0)*border[:,None]; z=surf0(p)+dz*border
    for S,e in E.items(): k=(1-ss(0,15,info[S]['d'])); z=z*(1-k)+(zball(e,p)+2.3)*k
    return np.c_[p,z]
_g=None
def surf0(p):
    global _g
    if _g is None: x=np.arange(FX-RX-30,FX+RX+31,2.); y=np.arange(FY-RY-30,FY+RY+31,2.); a,b=np.meshgrid(x,y); _g=(x[0],y[0],surf(np.stack([a.ravel(),b.ravel()],1)).reshape(a.shape))
    return ndimage.map_coordinates(_g[2],[(p[:,1]-_g[1])/2,(p[:,0]-_g[0])/2],order=1,mode='nearest')
ZM=float(surf0(np.array([[MX,MY]]))[0])
def grid(a,b): q=np.arange(a*b).reshape(a,b); f=np.stack([q[:-1,:-1],q[:-1,1:],q[1:,1:],q[1:,:-1]],-1).reshape(-1,4); return np.r_[f[:,[0,1,2]],f[:,[0,2,3]]]
def build(c):
    """All pieces in a fixed order: [position, triangles, part number, uv, centre]."""
    g=lambda n:c.get(n,0.); O=[]; sk=skin(c); O.append((sk,T,1,P0,None))
    # edges that turn inwards: thickness of lids and lips
    for S,(L,k) in loops.items():
        n=len(k); a=sk[k]; ce=np.array([MX,MY]) if S=='Mouth' else E[S]['c']; back=(5.,11.) if S=='Mouth' else (2.2,6.); b=[a]
        for j,q in enumerate(back): v=a.copy(); v[:,2]-=q; v[:,1]+=(np.where(m['top'][k],1.4,-1.4)*(j==0) if S=='Mouth' else 0); b.append(v)
        q=np.arange(3*n).reshape(3,n); q=np.c_[q,q[:,:1]]; f=np.stack([q[:-1,:-1],q[:-1,1:],q[1:,1:],q[1:,:-1]],-1).reshape(-1,4); O.append((np.concatenate(b),np.r_[f[:,[0,2,1]],f[:,[0,3,2]]],5 if S=='Mouth' else 7,np.tile(P0[k],(3,1)),None))
    # eyeballs: flattened caps; they step back a little while a lid passes over them
    for S,e in E.items():
        r,a=np.meshgrid(np.linspace(0,.985,15),np.linspace(0,2*np.pi,41)); x=np.stack([e['c'][0]+BALL*r*np.cos(a),e['c'][1]+BALL*r*np.sin(a)],-1).reshape(-1,2); z=zball(e,x)-10*g("eyeBlink"+S)-2.5*g('eyeSquint'+S)-2*g('eyeLookDown'+S); O.append((np.c_[x,z],grid(41,15),6,np.stack([r*np.cos(a),r*np.sin(a)],-1).reshape(-1,2),(*e['c'],e['z'])))
    jaw=g('jawOpen')*(1-g('mouthClose')*.9); sm=(g('mouthSmileLeft')+g('mouthSmileRight'))/2; mv=7*(g('mouthLeft')-g('mouthRight'))*.4
    a,b=np.meshgrid(np.linspace(-1,1,15),np.linspace(0,1,9)); O.append((np.stack([MX+a*60,MY-28+b*(74+34*jaw),ZM-26-24*np.sqrt(np.maximum(1-a*a*.9,0))*np.sin(np.pi*np.clip(b*.9+.05,0,1))],-1).reshape(-1,3),grid(9,15),2,np.stack([a,b],-1).reshape(-1,2),None))
    for low in(0,1):
        a,b=np.meshgrid(np.linspace(-1,1,29),np.linspace(0,1,6)); arc=9.5*a*a*(1-.35*low); y=(MY-9+b*(15.5-3.5*a*a)-arc) if not low else (MY+36*jaw+9+(1-b)*-2+b*13-arc*.8+4); O.append((np.stack([MX+mv+a*(36-3*low),y,ZM-10-3*low-15*a*a+2.5*np.sin(np.pi*np.clip(b,0,1))+4*g('jawForward')*low-5*jaw*low],-1).reshape(-1,3),grid(6,29),3+5*low,np.stack([a,b],-1).reshape(-1,2),None))
    a,b=np.meshgrid(np.linspace(-1,1,13),np.linspace(0,1,11)); to=g('tongueOut'); f=(1-b)**1.5; w=np.sqrt(np.maximum(1-(1-np.minimum(b*3.2,1))**2,0))*.9+.1; y=MY+17+31*jaw-7*np.sin(np.pi*np.minimum(b*1.1,1))*(1-.6*a*a)+3.5*a*a-3.*np.exp(-(a/.18)**2)*-.5+15*to*f; O.append((np.stack([MX+a*25*w,y,ZM-13-30*b-4*jaw+27*to*f],-1).reshape(-1,3),grid(11,13),4,np.stack([a,b],-1).reshape(-1,2),None))
    return O
def face(c): return np.concatenate([o[0] for o in build(c)])
def static():
    O=build({}); n=0; I=[];part=[];uv=[];ctr=[]
    for v,f,p,u,ce in O: I.append(f+n); n+=len(v); part.append(np.full(len(v),p)); uv.append(u); ctr.append(np.tile(ce if ce is not None else (0,0,0),(len(v),1)))
    fade=np.concatenate([border if i==0 else np.ones(len(o[0])) for i,o in enumerate(O)]); return np.concatenate(I),np.concatenate(part),np.concatenate(uv),np.concatenate(ctr),fade
X0,Y0,SZ=400.,165.,280.      # square of the master that the face texture shows
if __name__=='__main__':
    src = SRC+('igloo_mascot_face_master.png' if os.path.exists(SRC+'igloo_mascot_face_master.png') else 'genie_face_master.png')   # beauty master (assets/source/igloo_mascot_face_master.png); fall back to the traced mascot
    im=cv2.imread(src).astype('f4'); n=1024; gx,gy=np.meshgrid((X0+(np.arange(n)+.5)/n*SZ)/K-.5,(Y0+(np.arange(n)+.5)/n*SZ)/K-.5); t=cv2.remap(im,gx.astype('f4'),gy.astype('f4'),cv2.INTER_LANCZOS4)
    t=t+(t-cv2.GaussianBlur(t,(0,0),5))*.55; keep=np.ones((n,n),'f4')      # crisper strokes, then wash the painted eyes and mouth out of the skin
    px=lambda P:np.round((P-[X0,Y0])/SZ*n).astype(int)
    for L,_ in loops.values(): cv2.fillPoly(keep,[px(L)],0)
    keep=ndimage.minimum_filter(keep,5); t=np.where(keep[...,None]>0,t,pushpull(t,keep)); cv2.imwrite(WORK+'genie_face.png',np.dstack([t,np.full((n,n),255.)]).clip(0,255).round().astype('u1'))
    # check picture: plain render of a few expressions
    I,part,uv,ctr,fade=static(); print('face vertices',len(part),'triangles',len(I)); tex=t; R=[]; col={2:(60,18,10),3:(255,250,240),8:(235,225,215),4:(205,120,190),5:(150,70,60),6:(255,245,235),7:(120,50,40)}
    B=lambda n,v=1:{n+'Left':v,n+'Right':v}
    for name,c,ang in [('rest',{},0),('rest 50',{},50),('smile',B('mouthSmile'),0),('jaw',{'jawOpen':1},0),('jaw 40',{'jawOpen':1},40),('smile+jaw',{**B('mouthSmile'),'jawOpen':.6},0),('blink',B('eyeBlink'),0),('squint',B('eyeSquint'),0),('wide+up',{**B('eyeWide'),'browInnerUp':1,**B('browOuterUp'),'jawOpen':.4},0),('frown',{**B('mouthFrown'),**B('browDown')},0),('pucker',{'mouthPucker':1},0),('funnel',{'mouthFunnel':1},0)]:
        V=face(c); th=np.radians(ang); x=(V[:,0]-FX)*np.cos(th)-(V[:,2]-20)*np.sin(th); z=(V[:,0]-FX)*np.sin(th)+V[:,2]*np.cos(th); p=np.stack([x*1.6+160,(V[:,1]-165)*1.6],1); im=np.zeros((440,320,3),'u1')
        nn=np.cross(V[I[:,1]]-V[I[:,0]],V[I[:,2]]-V[I[:,0]])*[1,-1,1]; nn/=np.linalg.norm(nn,axis=1,keepdims=True)+1e-9
        for i in np.argsort(z[I].mean(1)):
            f=I[i]; k=part[f[0]]
            if k==1: q=(uv[f].mean(0)-[X0,Y0])/SZ*n; cc=tex[int(q[1]),int(q[0])]
            elif k==6: d=np.hypot(*(uv[f].mean(0))); cc=(20,10,0) if d<.27 else (230,140,20) if d<.5 else col[6]
            else: cc=col[k]
            cv2.fillConvexPoly(im,np.round(p[f]*16).astype(int),[float(v) for v in cc],shift=4)
        cv2.putText(im,name,(5,16),0,.5,(255,255,255),1); R.append(im)
    cv2.imwrite('/tmp/spec/fm.jpg',np.vstack([np.hstack(R[i:i+6]) for i in range(0,12,6)]))

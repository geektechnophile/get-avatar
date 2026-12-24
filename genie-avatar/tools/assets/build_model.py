"""Step 4. Puts everything on one skeleton: the closed body and arms, the face with 52 ARKit blendshapes, and the body clips.
Writes assets/work/genie.glb. No modelling program needed."""
from common import *
import json, struct
import face_mesh as FM
from face_mesh import ARKIT, D
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as Rot
# ---------------------------------------------------------------- skeleton (rest rotations are all identity; the third number is depth)
B=[('Hips',None,600,880,0),('Spine','Hips',590,770,0),('Chest','Spine',572,610,0),('Neck','Chest',538,440,-4),('Head','Neck',536,372,-4),('Flame1','Head',535,205,0),('Flame2','Flame1',528,120,0),('Flame3','Flame2',500,60,0),
 ('RightShoulder','Chest',430,462,-30),('RightUpperArm','RightShoulder',372,490,-34),('RightLowerArm','RightUpperArm',248,655,4),('RightHand','RightLowerArm',222,480,170),('RightFinger','RightHand',205,330,190),
 ('LeftShoulder','Chest',700,455,-32),('LeftUpperArm','LeftShoulder',765,490,-38),('LeftLowerArm','LeftUpperArm',856,660,0),('LeftHand','LeftLowerArm',716,505,166),('LeftFinger','LeftHand',868,400,188)]
# twelve tail segments, evenly spaced along the curl
tp=np.array([(585,965),(500,1060),(385,1150),(328,1260),(385,1385),(520,1445),(660,1425),(745,1340),(700,1262)],float); tl=np.r_[0,np.cumsum(np.hypot(*np.diff(tp,axis=0).T))]; ts_=np.linspace(0,tl[-1]*.97,13); from scipy.interpolate import CubicSpline
tq=CubicSpline(tl,tp)(ts_); tz=np.interp(tq[:,1],[950,1100,1250,1400,1568],[0,-20,-34,6,24])+ss(560,770,tq[:,0])*ss(1180,1290,tq[:,1])*46
B+=[(f'Tail{i+1}','Hips' if i==0 else f'Tail{i}',*tq[i],tz[i]) for i in range(12)]
N=[b[0] for b in B]; at3=lambda p:np.append(world(p[:2]),p[2]*UNIT); J={b[0]:at3(b[2:]) for b in B}; PAR={b[0]:b[1] for b in B}
END={'Flame3':(465,25,0),'RightFinger':(195,250,196),'LeftFinger':(900,330,186),'Tail12':(*tq[12],tz[12]),'Head':(535,205,0)}
def seg(n):
    a=np.array(next(b[2:] for b in B if b[0]==n),float); k=[b for b in B if b[1]==n and not b[0].endswith('Shoulder')and b[0]!='Tail1']
    return a,np.array(END[n] if n in END else (B[N.index('Tail1')][2:] if n=='Hips' else k[0][2:]),float)
SPINE=['Tail%d'%i for i in range(12,0,-1)]+['Hips','Spine','Chest','Neck','Head','Flame1','Flame2','Flame3']
def weights(P,names,sharp=4.):
    D_=[]
    for n in names:
        a,b=seg(n); t=np.clip(((P-a)@(b-a))/((b-a)@(b-a)),0,1); D_.append(np.linalg.norm(P-(a+t[:,None]*(b-a)),axis=1))
    D_=np.stack(D_,1); w=1/(D_+14)**sharp; chain=np.array([SPINE.index(n) if n in SPINE else i for i,n in enumerate(names)]); w*=np.abs(chain[None]-chain[D_.argmin(1)][:,None])<=2
    o=np.argsort(-w,1)[:,:4]; v=np.take_along_axis(w,o,1); return np.array([N.index(n) for n in names])[o].astype('u1'),(v/v.sum(1,keepdims=True)).astype('f4')
# ---------------------------------------------------------------- body and arms
sc=lambda P: np.c_[world(P[:,:2]),P[:,2]*UNIT]; fl=lambda n: n*[1,-1,1]
allP=np.concatenate([D[n+'_pos'] for n in('Body','RightArm','LeftArm')]); tree=cKDTree(allP); M=[]
def smooth(P,F,a,k=8):
    E=np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]; d=np.bincount(E.ravel(),minlength=len(P))
    for _ in range(k): s=np.zeros(len(P)); np.add.at(s,E[:,0],a[E[:,1]]); np.add.at(s,E[:,1],a[E[:,0]]); a=.5*a+.5*s/np.maximum(d,1)
    return a
for n in ('Body','RightArm','LeftArm'):
    P,Nn,F=D[n+'_pos'].astype(float),D[n+'_nor'].astype(float),D[n+'_idx'].astype(int); near=tree.query_ball_point(P+Nn*34,30,return_length=True); ao=1-np.clip((near-near.mean()*.35)/(near.mean()*2.4),0,1); ao=smooth(P,F,ao)
    tail=np.clip((P[:,1]-1080)/420,0,1)*(n=='Body'); plume=ss(190,40,P[:,1])*(n=='Body'); tip=ss(.0,1,np.clip((np.hypot(P[:,0]-690,P[:,1]-1290)<120)*1.*ss(1400,1270,P[:,1]),0,1))*(n=='Body'); hand=(ss(350,240,P[:,1]) if n=='RightArm' else ss(395,320,P[:,1])*ss(820,900,P[:,0]))*(n!='Body')
    loose=np.clip(.12+.45*tail**1.5+.8*plume+.5*tip+.75*hand,0,1); ji,jw=weights(P,[b for b in N if not b.startswith(('Left','Right'))] if n=='Body' else [b for b in N if b.startswith(n[:-3]) and b!=n[:-3]+'Shoulder'],4.)
    M.append(dict(name=n,pos=sc(P),nor=fl(Nn),uv=D[n+'_uv'],col=np.c_[loose,ao,D[n+'_calm'],np.ones(len(P))],ji=ji,jw=jw,idx=F))
# ---------------------------------------------------------------- face, relative to the head bone
hd=np.array([536,372,-4.]); f0=FM.face({}); fi,part,fuv,fctr,fade=FM.static(); loc=lambda V:(V-hd)*[UNIT,-UNIT,UNIT]; dloc=lambda V:V*[UNIT,-UNIT,UNIT]
def fnorm(V):
    v=loc(V); n=np.zeros_like(v); f=np.cross(v[fi[:,1]]-v[fi[:,0]],v[fi[:,2]]-v[fi[:,0]]); [np.add.at(n,fi[:,i],f) for i in range(3)]; return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
n0=fnorm(f0); sk=part==1; assert (n0[sk][:,2]>0).mean()>.97,(n0[sk][:,2]>0).mean(); n0[(part==3)|(part==8)]*=np.sign(n0[(part==3)|(part==8)][:,2:]); n0[part==4]=[0,.6,.8]
morph=[];mnor=[]
for a in ARKIT:
    if a=='mouthClose': A_,B_=FM.face({'jawOpen':1,a:1}),FM.face({'jawOpen':1})          # ARKit: closes the lips while the jaw is down
    elif a=='tongueOut': A_,B_=FM.face({'jawOpen':.35,a:1}),FM.face({'jawOpen':.35})
    else: A_,B_=FM.face({a:1}),f0
    d=dloc(A_-B_); dn=(fnorm(A_)-fnorm(B_))*sk[:,None]; d[abs(d)<2e-6]=0; dn[abs(dn)<2e-3]=0
    if a.startswith('eyeLook') and abs(d).max()<1e-5: d[np.flatnonzero(part==6)[0]]=[2e-5,0,0]      # the eyes themselves are turned by the shader
    assert abs(d).max()>1e-5,a; morph.append(d); mnor.append(dn)
face_uv=np.where((part==1)[:,None]|(part==5)[:,None]|(part==7)[:,None],(fuv-[FM.X0,FM.Y0])/FM.SZ,fuv); ctr=np.where((part==6)[:,None],loc(fctr),0)
crease=np.ones(len(part)); crease[sk]=np.clip(np.minimum.reduce([FM.info[s]['d'] for s in FM.info]+[FM.m['d']])/9,0,1)
# ---------------------------------------------------------------- clips
rad=np.radians; q=lambda x=0,y=0,z=0: Rot.from_euler('ZYX',[z,y,x],degrees=True)
def reach(side,target,hand,lean=0):
    """Planar two-bone reach in sheet units (relative to the resting chest). hand: extra turn of the hand in degrees."""
    U,Lo,Hd=(side+k for k in('UpperArm','LowerArm','Hand')); a,b,c=(J[k][:2] for k in(U,Lo,Hd)); t=world(target); l1,l2=np.linalg.norm(b-a),np.linalg.norm(c-b); d=np.clip(np.linalg.norm(t-a),abs(l1-l2)*1.02+.01,(l1+l2)*.98)
    ang=lambda v:np.arctan2(v[1],v[0]); rest=np.sign(np.cross(b-a,c-b)); A=np.arccos(np.clip((l1*l1+d*d-l2*l2)/(2*l1*d),-1,1)); a1=ang(t-a)-rest*A; e=a+l1*np.array([np.cos(a1),np.sin(a1)]); a2=ang(a+(t-a)/np.linalg.norm(t-a)*d-e)
    w=lambda v:(v+np.pi)%(2*np.pi)-np.pi; r1=w(a1-ang(b-a)); r2=w(a2-ang(c-b)); return {U:q(z=np.degrees(r1)),Lo:q(z=np.degrees(w(r2-r1))),Hd:q(z=hand-np.degrees(r2))}
# the figure's left arm is painted folded in front, so it swings as one soft piece instead of reaching
swing=lambda u,l=0,h=0:{'LeftUpperArm':q(z=u),'LeftLowerArm':q(z=l),'LeftHand':q(z=h)}
S=lambda t,T,k=1,p=0:np.sin(2*np.pi*(k*t/T+p)); RH=(228,480)
def idle(t,T): 
    b=S(t,T,2); return {**reach('Right',(RH[0]-4*S(t,T,1,.1),RH[1]-9*b),3*S(t,T,1,.3)),**swing(2+2.5*S(t,T,2,.12),2*S(t,T,1,.4),-3*S(t,T,1,.6)),'Hips':(q(0,3*S(t,T),1.2*S(t,T,1,.25)),(0,.022*S(t,T,1),0)),'Spine':q(1.2*b,0,.9*S(t,T,1,.4)),'Chest':q(-1.5*b,2*S(t,T,1,.1),.8*S(t,T,1,.5)),'Neck':q(0,0,1*S(t,T,1,.6)),'Head':q(1.5*S(t,T,2,.2),3*S(t,T,1,.7),1.6*S(t,T,1,.8))}
def listen(t,T):
    b=S(t,T); return {**reach('Right',(300,455-6*b),-14+2*b),**swing(6+1.5*b,-5,4),'Hips':(q(9,-5,-3+.6*b),(.03,.0+.01*b,.10)),'Spine':q(7,-2,-3),'Chest':q(6+b,-3,-2),'Neck':q(3,3,5),'Head':q(3+1.2*S(t,T,1,.3),5,8+1.5*S(t,T,1,.2))}
def think(t,T):
    b=S(t,T); tap=max(0,S(t,T,3))**4*(S(t,T,1,.1)>0); r=swing(-27+1.5*b,-3,-4+7*tap); r={k.replace('Left','Right'):v for k,v in r.items()}; r['RightUpperArm']=(r['RightUpperArm'],(116*UNIT,-(188+3*b)*UNIT,.10))      # the whole arm drifts in front of the chest, fingertip to the jaw
    return {**r,**swing(-9+1.5*b,9,5),'Hips':(q(-3,7,2+.5*b),(-.02,.012*b,-.02)),'Spine':q(-2,3,2),'Chest':q(-2+b,4,2),'Neck':q(-2,3,-4),'Head':q(-5+S(t,T,1,.3),7,-7+1.5*b)}
def speak(t,T):
    a=S(t,T); b=S(t,T,2,.1); c=S(t,T,3,.3); return {**reach('Right',(205-34*max(0,a),470-30*b),-10*a+6*c),**swing(9+17*max(0,-a)+4*S(t,T,2,.45),-6*max(0,-a)+4*b,9*S(t,T,1,.6)-4*c),'Hips':(q(2+b,4*a,1.8*a),(.02*a,.014*b,.03)),'Spine':q(2+1.5*b,2*a,1.4*a),'Chest':q(1.5*c,4*a,-1.5*a),'Neck':q(0,0,-1.5*a),'Head':q(2*b,-4*a,2.6*c)}
def shot(mid):
    def f(t,T):
        k=float(ss(0,.24,t/T)*ss(1,.72,t/T)); R=idle(0,6); Q=mid(t,T); o={}
        for n in set(R)|set(Q):
            sp=lambda v:v if isinstance(v,tuple) else (v,(0,0,0)); a,ta=sp(R.get(n,q())); b,tb=sp(Q.get(n,q())); d=(a.inv()*b).as_rotvec(); o[n]=(a*Rot.from_rotvec(d*k),tuple(np.array(ta)*(1-k)+np.array(tb)*k))
        return o
    return f
wave=lambda t,T:{**reach('Right',(195+16*S(t,T,3.5),425),26*S(t,T,3.5)),**swing(3),'Chest':q(0,-3,-3),'Head':q(0,-3,-7),'Hips':(q(0,0,-2),(0,.03,.04))}
cheer=lambda t,T:{**reach('Right',(196,412-14*S(t,T,4)),12),**swing(40+7*S(t,T,4,.1),-10,-4),'Chest':q(-5,0,0),'Head':q(-7,0,3*S(t,T,3)),'Hips':(q(-4,0,0),(0,.13+.03*S(t,T,4),.05))}
shrug=lambda t,T:{**reach('Right',(160,520),24),**swing(27,-8,-10),'Chest':q(-3,0,0),'Neck':q(2,0,2),'Head':q(-2,0,10),'Hips':(q(-2,0,0),(0,.02,0))}
opena=lambda t,T:{**reach('Right',(150,545),18),**swing(33,-6,-16),'Chest':q(-2,0,0),'Head':q(2,0,-3),'Hips':(q(3,0,0),(0,.01,.06))}
point=lambda t,T:{**reach('Right',(225,395),-3+3*S(t,T,2)),**swing(-4,3,0),'Chest':q(2,-4,0),'Head':q(-3,-3,-4),'Hips':(q(2,0,0),(0,.03,.04))}
heart=lambda t,T:{**swing(-17,15,8),**reach('Right',(240,510),4),'Chest':q(3,0,2),'Head':q(5,0,7),'Hips':(q(3,0,0),(0,-.01,.04))}
nod=lambda t,T:{**reach('Right',RH,0),**swing(2),'Head':q(6+13*S(t,T,2.5,-.1),0,0),'Neck':q(5*S(t,T,2.5,-.1),0,0)}
shake=lambda t,T:{**reach('Right',(215,500),8),**swing(8,-4,-4),'Head':q(0,17*S(t,T,3),0),'Neck':q(0,6*S(t,T,3),0)}
bow=lambda t,T:{**reach('Right',(180,560),20),**swing(-10,6,4),'Hips':(q(12,0,0),(0,-.05,.06)),'Spine':q(12,0,0),'Chest':q(12,0,0),'Neck':q(8,0,0),'Head':q(10,0,0)}
CL=[('IdleHover',6,idle),('ListeningLean',5,listen),('ThinkingHandOnChin',5,think),('SpeakingGestures',6.4,speak)]+[(n,T,shot(f)) for n,T,f in(('Wave',2.6,wave),('Cheer',2.4,cheer),('Shrug',2.0,shrug),('OpenArms',2.2,opena),('RaiseFinger',2.2,point),('HandOnHeart',2.4,heart),('Nod',1.5,nod),('ShakeHead',1.6,shake),('Bow',2.4,bow))]
# ---------------------------------------------------------------- write the file
blob=bytearray(); acc=[]; views=[]
def add(a,typ,target=None,mm=False,norm=False):
    a=np.ascontiguousarray(a); 
    while len(blob)%4: blob.append(0)
    v={'buffer':0,'byteOffset':len(blob),'byteLength':a.nbytes}; 
    if target: v['target']=target
    views.append(v); blob.extend(a.tobytes()); d={'bufferView':len(views)-1,'componentType':{'f':5126,'H':5123,'B':5121,'I':5125}[a.dtype.char],'count':len(a),'type':typ}
    if mm: b=a.reshape(len(a),-1); d['min']=b.min(0).tolist(); d['max']=b.max(0).tolist()
    if norm: d['normalized']=True
    acc.append(d); return len(acc)-1
f4=lambda a:np.asarray(a,'f4'); nodes=[{'name':n,'translation':f4(J[n]-(J[PAR[n]] if PAR[n] else 0)).tolist()} for n in N]
for n in N: 
    k=[N.index(m) for m in N if PAR[m]==n]
    if k: nodes[N.index(n)]['children']=k
ibm=np.tile(np.eye(4,dtype='f4'),(len(N),1,1)); ibm[:,3,:3]=[-J[n] for n in N]; skins=[{'name':'Genie','joints':list(range(len(N))),'skeleton':0,'inverseBindMatrices':add(ibm.reshape(-1,16),'MAT4')}]; meshes=[]; root=[0]; tri=0
for m in M:
    assert len(m['pos'])<65536; tri+=len(m['idx'])
    at={'POSITION':add(f4(m['pos']),'VEC3',34962,True),'NORMAL':add(f4(m['nor']),'VEC3',34962),'TEXCOORD_0':add(f4(m['uv']),'VEC2',34962),'COLOR_0':add((m['col']*255).round().astype('u1'),'VEC4',34962,norm=True),'JOINTS_0':add(m['ji'],'VEC4',34962),'WEIGHTS_0':add(m['jw'],'VEC4',34962)}
    meshes.append({'name':m['name'],'primitives':[{'attributes':at,'indices':add(m['idx'].astype('u2').ravel(),'SCALAR',34963)}]}); nodes.append({'name':m['name'],'mesh':len(meshes)-1,'skin':0}); root.append(len(nodes)-1)
col=np.c_[part/16,fade,crease,np.ones(len(part))]
prim={'attributes':{'POSITION':add(f4(loc(f0)),'VEC3',34962,True),'NORMAL':add(f4(n0),'VEC3',34962),'TEXCOORD_0':add(f4(face_uv),'VEC2',34962),'TEXCOORD_1':add(f4(ctr[:,:2]),'VEC2',34962),'COLOR_0':add(f4(col),'VEC4',34962)},'indices':add(fi.astype('u2').ravel(),'SCALAR',34963),'targets':[{'POSITION':add(f4(d),'VEC3',None,True),'NORMAL':add(f4(n),'VEC3')} for d,n in zip(morph,mnor)]}
meshes.append({'name':'Face','primitives':[prim],'weights':[0]*52,'extras':{'targetNames':ARKIT}}); nodes.append({'name':'Face','mesh':len(meshes)-1}); nodes[N.index('Head')]['children'].append(len(nodes)-1)
anims=[]
for name,T,f in CL:
    ts=np.linspace(0,T,int(round(T*20))+1); K=[f(t,T) for t in ts]; ti=add(f4(ts),'SCALAR',None,True); ch=[];sm=[]
    for n in sorted(set().union(*K),key=N.index):
        g=[k.get(n,q()) for k in K]; R=np.array([(v[0] if isinstance(v,tuple) else v).as_quat() for v in g]); 
        for i in range(1,len(R)): 
            if R[i]@R[i-1]<0: R[i]*=-1
        sm.append({'input':ti,'output':add(f4(R),'VEC4')}); ch.append({'sampler':len(sm)-1,'target':{'node':N.index(n),'path':'rotation'}})
        if any(isinstance(v,tuple) for v in g): sm.append({'input':ti,'output':add(f4([np.array(v[1] if isinstance(v,tuple) else (0,0,0))+nodes[N.index(n)]['translation'] for v in g]),'VEC3')}); ch.append({'sampler':len(sm)-1,'target':{'node':N.index(n),'path':'translation'}})
    anims.append({'name':name,'samplers':sm,'channels':ch})
G={'asset':{'version':'2.0','generator':'genie-avatar/tools/assets/build_model.py'},'scene':0,'scenes':[{'nodes':root}],'nodes':nodes,'meshes':meshes,'skins':skins,'animations':anims,'accessors':acc,'bufferViews':views,'buffers':[{'byteLength':len(blob)}],'materials':[]}; del G['materials']
j=json.dumps(G,separators=(',',':')).encode(); j+=b' '*(-len(j)%4); blob+=b'\0'*(-len(blob)%4); open(WORK+'genie.glb','wb').write(struct.pack('<4sII',b'glTF',2,28+len(j)+len(blob))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
print('bones',len(N),'triangles',tri+len(fi),'face vertices',len(f0),'clips',len(anims),'MB',round(len(blob)/1e6,2))

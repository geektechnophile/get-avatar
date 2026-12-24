"""Shared measurements. Everything is laid out in "sheet" units: the master image scaled to 1045 x 1568."""
import os, numpy as np, cv2
ROOT=os.path.abspath(os.path.dirname(os.path.abspath(__file__))+'/../..'); SRC=ROOT+'/assets/source/'; WORK=ROOT+'/assets/work/'; os.makedirs(WORK,exist_ok=True)
W,H=1045,1568; UNIT=2.5/H; CX=560.; CY=784.
def world(p): p=np.asarray(p,float); return np.stack([(p[...,0]-CX)*UNIT,(CY-p[...,1])*UNIT],-1)
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
# where each arm is cut from the master
ARM_L=np.array([(40,190),(352,190),(352,395),(322,440),(330,480),(400,540),(395,640),(362,682),(350,830),(40,830)])
ARM_R=np.array([(1040,270),(850,270),(842,340),(790,372),(752,405),(722,436),(684,455),(664,492),(664,540),(674,585),(686,640),(706,690),(738,738),(778,776),(806,800),(1040,830)])
ADENS=1.34; ATLAS={'L':(38,185,402,835,4,4),'R':(660,265,1042,835,508,4)}   # x0 y0 x1 y1 in the sheet, then the corner in the atlas
# the body with both arms lifted away: its outline where they used to be
TORSO=np.array([(420,380),(388,430),(362,500),(352,570),(352,640),(360,690),(420,900),(780,900),(790,790),(782,700),(778,600),(792,500),(812,430),(815,345),(760,330),(640,330)])
def poly(P,w=W,h=H,soft=0.):
    m=np.zeros((h,w),'u1'); cv2.fillPoly(m,[np.round(P*[w/W,h/H]).astype(int)],255); m=m.astype('f4')/255
    return cv2.GaussianBlur(m,(0,0),soft) if soft else m
def pushpull(rgb,a):
    """Fill where a is 0 from the surrounding colour, coarse to fine."""
    a=a.astype('f4'); c=rgb.astype('f4')*a[...,None]; pyr=[(c,a)]
    while min(pyr[-1][1].shape)>2:
        c,a=pyr[-1]; s=(max(1,a.shape[1]//2),max(1,a.shape[0]//2)); pyr.append((cv2.resize(c,s,interpolation=cv2.INTER_AREA),cv2.resize(a,s,interpolation=cv2.INTER_AREA)))
    out=pyr[-1][0]/np.maximum(pyr[-1][1][...,None],1e-6)
    for c,a in pyr[-2::-1]:
        up=cv2.resize(out,(a.shape[1],a.shape[0]),interpolation=cv2.INTER_CUBIC); w=np.clip(a,0,1)[...,None]; out=c/np.maximum(a[...,None],1e-6)*w+up*(1-w)
    return np.clip(out,0,255)

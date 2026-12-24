"""Flat pictures for the web page itself: loading picture, app icons. These are <img> files, not 3D textures."""
from common import *
I=cv2.resize(cv2.imread(SRC+'genie_face_master.png')[...,:3],(1664,2496),interpolation=cv2.INTER_CUBIC).astype('f4')
al=np.clip((I.max(-1)/255-.012)/.74,0,1); q=np.dstack([np.clip(I/np.maximum(al[...,None],.04),0,255),al*255]); cv2.imwrite(ROOT+'/public/genie/poster.webp',cv2.resize(q,(640,960),interpolation=cv2.INTER_AREA).round().astype('u1'),[cv2.IMWRITE_WEBP_QUALITY,86])
s=1500; c=I[40:40+s,60:60+s]; y,x=np.mgrid[0:s,0:s]/s-.5; g=np.exp(-(x*x+y*y)*5)[...,None]*np.array([92,34,20.])+np.array([40,14,9.]); o=np.clip(c+g*(1-np.clip(c.max(-1,keepdims=True)/200,0,1)),0,255)
for n in(192,512): cv2.imwrite(ROOT+f'/public/icon-{n}.png',cv2.resize(o,(n,n),interpolation=cv2.INTER_AREA).round().astype('u1'))

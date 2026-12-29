"""Original Z-Pet character: Tangyuan, a tangerine kitten with a comet scarf.
Run with Python 3.11+, Pillow, NumPy and libcairo. No network or model required.
python draw.py --proof    key pose sheet
python draw.py            transparent lossless WebP frame sequences and proof
python draw.py --sheets   frames, proof, and v4 package inputs for this sample
"""
import argparse
from ctypes import CDLL, c_double as D, c_int as I, c_void_p as P
from ctypes.util import find_library
from hashlib import sha256
from pathlib import Path
import math, json, os, re, shutil
from math import sin, cos, pi, radians, atan2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
W, H = 384, 448
FRAME_COUNT = 96
ACTIONS = ('yawn', 'gift', 'heart')
S = 3
INK = '54313a'
LINE = '7f4031'
CREAM = 'fff6dd'
cairo_library = os.environ.get('CAIRO_LIBRARY') or find_library('cairo')
if not cairo_library:
    raise SystemExit('libcairo not found. Set CAIRO_LIBRARY to the shared library path.')
lib = CDLL(cairo_library)
def bind(name,result,*args):
    f = getattr(lib, 'cairo_'+name)
    f.argtypes, f.restype = args,result
    return f
new_surface = bind('image_surface_create',P,I,I,I)
data = bind('image_surface_get_data',P,P)
flush = bind('surface_flush',None,P)
free = bind('surface_destroy',None,P)
new = bind('create',P,P)
gradient=bind('pattern_create_linear',P,D,D,D,D)
radial=bind('pattern_create_radial',P,D,D,D,D,D,D)
stop=bind('pattern_add_color_stop_rgba',None,P,D,D,D,D,D)
release=bind('pattern_destroy',None,P)
F = {k:bind(k,None,P,*([D]*count)) for count,names in [
    (0,'save restore close_path new_path stroke fill fill_preserve clip destroy'),
    (1,'set_line_width rotate'),(2,'translate scale move_to line_to'),
    (4,'set_source_rgba rectangle'),(5,'arc'),(6,'curve_to')] for k in names.split()}
F.update({k:bind(k,None,P,t) for k,t in [('set_line_join',I),('set_line_cap',I),('set_source',P)]})
def call(name,*args): F[name](C,*args)
def begin(x=0,y=0,deg=0,sx=1,sy=1):
    call('save');call('translate',x,y);call('rotate',radians(deg));call('scale',sx,sy)
def end(): call('restore')
def rgba(col):
    b=bytes.fromhex(col)
    if len(b)==3:b+=b'\xff'
    return [v/255 for v in b]
def paint(col):
    if isinstance(col,tuple):
        coords,colors=col
        g=gradient(*coords) if len(coords)==4 else radial(*coords)
        for i,c in enumerate(colors):stop(g,i/(len(colors)-1),*rgba(c))
        call('set_source',g);release(g)
    else:call('set_source_rgba',*rgba(col))
def grad(y0,y1,*colors):return ((0,y0,0,y1),colors)
def glow(x,y,r,*colors):return ((x,y,0,x,y,r),colors)
def finish(fill,edge,w):
    if fill:paint(fill);call('fill_preserve' if edge else 'fill')
    if edge:paint(edge);call('set_line_width',w);call('stroke')
def curve(path):
    call('new_path')
    it=iter(re.findall('[MLQCZ]|[-+]?[0-9]*[.]?[0-9]+(?:e[-+]?[0-9]+)?',path))
    for cmd in it:
        if cmd=='Z':call('close_path');continue
        pts=[float(next(it)) for _ in range({'M':2,'L':2,'Q':4,'C':6}[cmd])]
        if cmd=='Q':
            a,b,u,v=pts
            pts=[(x+2*a)/3,(y+2*b)/3,(2*a+u)/3,(2*b+v)/3,u,v]
        x,y=pts[-2:]
        call({'M':'move_to','L':'line_to','Q':'curve_to','C':'curve_to'}[cmd],*pts)
def shape(path,fill=None,edge=INK,w=5):
    curve(path);finish(fill,edge,w)
def line(path,col=INK,w=3):shape(path,None,col,w)
def oval(x,y,rx,ry,col,edge=None,w=4,deg=0):
    if min(rx,ry)<=0:return
    call('new_path')
    begin(x,y,deg,rx,ry);call('arc',0,0,1,0,2*pi);end()
    finish(col,edge,w)
def dot(x,y,r,col,edge=None,w=3):oval(x,y,r,r,col,edge,w)
def box(x,y,w,h,r,col,edge=INK,lw=4):
    r=min(r,w/2,h/2)
    shape(f'M{x+r} {y}L{x+w-r} {y}Q{x+w} {y} {x+w} {y+r}L{x+w} {y+h-r}Q{x+w} {y+h} {x+w-r} {y+h}L{x+r} {y+h}Q{x} {y+h} {x} {y+h-r}L{x} {y+r}Q{x} {y} {x+r} {y}Z',col,edge,lw)
def clip(path):
    call('save');curve(path);call('clip')
def smooth(t,a=0,b=1):
    u=max(0,min(1,(t-a)/(b-a)))
    return u*u*(3-2*u)
def wave(t,a,b,c,d):return smooth(t,a,b)*(1-smooth(t,c,d))
def keys(t,values):
    for (a,x),(b,y) in zip(values,values[1:]):
        if t<=b:return x+(y-x)*smooth(t,a,b)
    return values[-1][1]
def star(x,y,r,angle=0,color='ffe371',edge=INK,w=3):
    begin(x,y,angle)
    vertices=[(sin(i*pi/5)*r*(.57 if i%2 else 1),-cos(i*pi/5)*r*(.57 if i%2 else 1)) for i in range(10)]
    path=''
    for i,(vx,vy) in enumerate(vertices):
        (px,py),(nx,ny)=vertices[i-1],vertices[(i+1)%10]
        k=.13 if i%2 else .28
        path+=('L' if i else 'M')+f'{vx*(1-k)+px*k} {vy*(1-k)+py*k}Q{vx} {vy} {vx*(1-k)+nx*k} {vy*(1-k)+ny*k}'
    shape(path+'Z',color,edge,w)
    end()
def sparkle(x,y,r,rot=0):
    if r<1:return
    begin(x,y,rot,r/10,r/10)
    shape('M0 -14 Q2 -2 10 0 Q2 2 0 14 Q-2 2 -10 0 Q-2 -2 0 -14Z','ffea80','874337',2.7)
    end()
def tail(x,y,bend,lift):
    begin(x,y,bend)
    p=f'M-19 -11 C29 4 78 -25 66 {-80-lift} C58 {-124-lift} 91 {-145-lift} 111 {-112-lift} C151 {-37-lift} 82 42 -17 24 Z'
    shape(p,grad(-120,24,'ffdc8b','ffac51','e27336'))
    clip(p)
    for i in range(3):
        begin(92-i*i*5,-59+32*i-lift*.5,12+18*i)
        shape('M-32 -11 Q-5 0 40 -16 L40 6 Q-2 19 -32 3Z','da7337',None)
        end()
    shape(f'M55 {-84-lift} Q68 {-88-lift} 78 {-78-lift} L80 {-85-lift} Q91 {-76-lift} 123 {-91-lift} L129 -156 L33 -166Z',CREAM,None)
    line(f'M99 {-107-lift}Q108 {-98-lift} 107 {-79-lift}','ffffff9e',5)
    end();end()
def foot(side,sit):
    begin(184+side*(42+32*sit),391-3*sit,side*(6+12*sit),side,1)
    shape('M-26 -33 C-13 -46 13 -46 24 -32 L29 -11 C51 -7 48 21 28 26 Q10 32 -13 26 Q-30 22 -28 8Z',grad(-30,22,'ffad52','ffcf78','f29843'))
    shape('M-27 4 Q-14 -13 8 -9 Q12 -17 23 -12 C47 -12 53 20 30 26 Q11 32 -14 26 Q-29 21 -27 4Z',grad(-8,26,'fffcf1','ffe9bc'),INK,4)
    line('M27 12 Q22 16 23 26 M11 16 Q7 20 8 26','b67155',2.4)
    end()
def torso(x,y,sit):
    # Fixed heels; the haunches widen as the knees fold.
    begin(x,y,0,1+.13*sit,(399-y)/166)
    shape('M-53 -18 C-60 26 -101 94 -77 141 Q-59 171 0 169 Q70 171 80 134 C95 93 62 31 54 -18Z',grad(0,166,'df763c','ffbd62','ef8d41'))
    shape('M-46 12 C-26 51 -64 76 -57 121 Q-49 158 0 157 Q54 157 55 119 C58 82 31 40 48 14Z',grad(20,160,'ffdda6','fff9e5','ffebc9'),None)
    for side in (-1,1):
        begin(0,0,0,side,1)
        line('M75 110 Q57 112 48 142','a25436',3)
        end()
    end()
def scarf(x,y,bend):
    begin(x,y,bend)
    shape('M38 0 C74 9 84 44 117 33 Q114 47 104 52 L116 66 Q65 83 44 29Z',grad(15,68,'4fdacb','148c94'),INK,4.7)
    line('M93 39 Q103 51 94 67','d9fff1',4)
    shape('M-69 -10 Q-47 -24 56 -12 Q72 -10 68 13 Q50 32 10 49 Q-13 56 -63 13 Q-72 4 -69 -10Z',grad(-9,47,'15828d','36bfb6','78e0bd'),INK,4.7)
    line('M-49 10 Q-33 21 -19 24 M29 26 Q45 19 55 11','b4fbe3',4)
    dot(0,39,16,'f5ad32',INK,4)
    oval(-3,34,11,8,'ffe277')
    line('M-15 39 Q0 44 15 39','9c552b',2.8)
    dot(0,45,4,INK);line('M0 44L0 53',INK,3)
    dot(-6,32,3.2,'fffccb');end()

def ear(side,angle):
    begin(side*81,-46,side*angle,side,1)
    shape('M-47 -14 Q-12 -81 20 -78 C42 -72 44 -5 34 35Z',grad(-77,20,'ffe399','ffaf4e','f29036'),INK,5.8)
    shape('M-22 -19 Q1 -61 17 -60 Q30 -45 21 9Z',grad(-58,0,'f58581','ffc5ac'),'a35740',3.2)
    shape('M-5 -8 L8 -30 L12 -17 L27 -23 L19 5Z','fff0c9',None)
    line('M-16 -57 Q-2 -69 11 -70','fffae0',4)
    end()
def eye(x,y,open_,lookx,looky,happy):
    begin(x,y)
    if open_<.09:
        bend=-16 if happy else 16
        line(f'M-22 0 Q-1 {bend} 22 -2',INK,6.5)
        line('M-20 0L-24 -3',INK,3)
    else:
        h=27*open_
        oval(0,0,23,h+1,'fff8e9',INK,4.5)
        begin(lookx,looky*open_,0,1,open_)
        oval(0,-1,19.5,25,grad(-19,24,'281f34','5a3842','b96433'),INK,2.8)
        oval(0,-5,13.5,19,'331f32')
        shape('M-15 10 Q-1 26 15 10 Q0 34 -15 10Z','ffb95c',None)
        oval(-7,-10,7.6,8.8,'fffcf1')
        dot(8,2,3.9,'fffbde')
        dot(-6,15,2.4,'ffde91')
        end()
        line(f'M-23 -3 Q-19 {-h*1.14} 0 {-h} Q19 {-h} 23 -3',INK,4.7)
    end()
def head(x,y,angle,squash,ears,open_,mouth,happy,lookx,looky,tears):
    begin(x,y,angle,1+.03*squash,1-.042*squash)
    for side in (-1,1):ear(side,ears*(.78 if side==-1 else 1))
    p='M-103 -53 C-85 -77 -46 -88 -13 -86 Q-20 -95 -10 -95 L7 -87 Q19 -99 22 -94 L20 -85 C74 -80 109 -59 120 -9 L131 1 L124 8 Q138 31 131 50 L122 46 L125 60 C101 88 53 95 0 95 C-49 96 -99 86 -125 60 L-121 46 L-132 50 Q-139 30 -124 8 L-131 0 L-120 -10 Q-117 -35 -103 -53Z'
    shape(p,grad(-94,94,'ffda7e','ffb54f','f18d39'),INK,5.8)
    clip(p)
    # Cream mask and individual tufts. The tangerine stripes stay part of the skull.
    shape('M-148 23 Q-100 0 -69 30 Q-30 40 -17 3 Q-9 -26 0 -29 Q11 -27 21 4 Q35 40 74 29 Q111 7 151 23 L156 110 L-152 114Z',grad(24,96,'fffbed','fff2d2','ffd49e'),None)
    for side in (-1,1):
        begin(0,0,0,side,1)
        shape('M28 -91 Q23 -32 48 -63 L59 -90Z','e77a33',None)
        shape('M125 -29 Q75 -23 105 -12 Q98 0 131 -4Z','df7635',None)
        shape('M130 3 Q91 5 100 11 L131 22Z','e17c3b',None)
        line('M51 -67 Q70 -64 83 -54','fff2b4',5)
        oval(90,-47,4,3,'fff3c6')
        oval(80,35,33,17,glow(80,35,31,'f88f86d8','ff8e8300'))
        line('M72 31 L68 38 M82 31 L78 39 M92 31 L88 38','f38475',2.5)
        line('M35 -32 Q44 -39 56 -35',LINE,3.7)
        end()
    shape('M-12 -90 Q-7 -30 2 -47 Q9 -47 14 -93Z','e77930',None)
    end()
    for side in (-1,1):
        eye(53*side,9,open_,lookx,looky,happy)
        begin(0,0,0,side,1)
        line('M104 37 Q122 36 141 30 M104 48 Q123 51 135 56',INK,3.2)
        if tears>.03:oval(73,20,7*tears,4*tears,'b8edee',INK,1.7,12)
        end()
    if mouth>0:
        h=8+mouth*30
        m='M-14 38 Q-7 39 0 31 Q7 39 14 38 C17 '+str(41+h)+' -15 '+str(41+h)+' -14 38Z'
        shape(m,'753441',INK,3.6)
        clip(m);oval(1,41+h*.76,14,11,'ff9288');end()
    line('M-19 33 Q-9 46 0 31 Q9 46 19 33',INK,3.9)
    shape('M-7 23 Q0 19 7 23 Q7 28 0 30 Q-7 28 -7 23Z','ee8274',INK,3)
    dot(-2,24,1.5,'ffecd8')
    # A shooting-star hairpin fixed just below the ear.
    begin(-77,-45,-19)
    box(-31,-5,42,11,5,'51ccc0',INK,3)
    star(5,0,20,12,'ffdc54',INK,3.5);dot(2,-5,3,'ffffdc')
    end();end()
def arm(xs,ys,x,y,side,angle,pad):
    a=atan2(y-ys,x-xs)
    d=max(1,math.hypot(x-xs,y-ys))
    begin(xs,ys,math.degrees(a))
    path=f'M0 -18 C{d*.45} -17 {d*.66} -13 {d} -18 L{d} 17 C{d*.6} 25 4 26 -9 16 Q-25 0 0 -18Z'
    shape(path,grad(-18,22,'ffdb82','ffad49','e77937'),INK,4.3)
    line(f'M{d*.39} 20Q{d*.49} 12 {d*.41} 6','ca6635',4)
    end()
    begin(x,y,angle,side,1)
    shape('M-17 13 C-32 5 -25 -16 -17 -18 Q-10 -28 -2 -23 Q9 -28 15 -19 C28 -17 27 1 21 7 Q10 23 -1 20Z',grad(-20,17,'ffffee','fff3d7','ffd692'),INK,4.3)
    line('M-16 -17 Q-15 -13 -17 -10 M-2 -22 Q0 -16 -1 -12 M14 -19 Q11 -14 13 -11','c98265',2)
    if pad>.2:
        begin(0,0,0,pad,pad)
        oval(0,5,10,7,'ff9386')
        for j in [-1,0,1]:oval(j*10,-7+abs(j)*2,3.4,4,'f0847e')
        end()
    end()
def present(x,y,lift,t):
    # The lid tumbles away from the cat's face. The empty box folds into
    # the ground plane as the kitten lifts the star off it with both paws.
    shrink=1-smooth(t,44,60)
    begin(x,y+44*(1-shrink),0,.55+.45*shrink,max(.01,shrink))
    box(-64,-29,128,73,10,grad(-29,46,'186789','39b9b1','85dfc7'),INK,5)
    box(-12,-27,24,69,2,'ff7872',LINE,3)
    for side in [-1,1]:
        for j in range(2):star(side*(29+j*21),17-j*10,8,15,'e4fff1',None)
    end()
    k=1-smooth(t,23,40)
    if k<=.005:return
    begin(x-127*lift,y-28-68*sin(lift*pi)+23*lift,-lift*115,k,k)
    for side in [-1,1]:
        begin(0,0,0,side,1)
        shape('M2 -13 C14 -48 50 -46 43 -23 Q32 -7 5 -11Z','ff7974',INK,4)
        line('M9 -15 Q21 -26 29 -24','be494d',3)
        end()
    box(-70,-13,140,30,6,grad(-10,16,'9ff2ce','47cabc'),INK,5)
    box(-13,-12,26,28,3,'ff8579',LINE,3)
    oval(0,-18,13,10,'ffaaa1',INK,4)
    end()
def charm(x,y,r,rotation,heart):
    if r<0.03:return
    begin(x,y,rotation,r,r)
    if heart:
        shape('M0 -23 C-35 -72 -93 -18 0 52 C93 -18 35 -72 0 -23Z',grad(-45,50,'ffc1ba','ff7e8a','dd465e'),INK,5)
        line('M-33 -19 Q-28 -33 -15 -28','fff4dc',6)
        d=0
    else:
        star(0,0,72,0,grad(-64,52,'fff992','ffdb45','f58e38'),INK,5)
        line('M-18 -25 L-7 -42','ffffcb',5)
        d=2
    for side in [-1,1]:
        oval(16*side,d,3.6,6,INK)
        oval(24*side,d+9,5,2.8,'ff7b6c')
    line(f'M-5 {d+7}Q0 {d+13} 5 {d+7}',INK,2.8)
    end()
def picture(mode,i):
    global C
    surface=new_surface(0,W*S,H*S);C=new(surface)
    call('scale',S,S);call('set_line_join',1);call('set_line_cap',1)
    yaw=mode=='yawn'
    t=i
    if yaw:
        move=wave(t,0,26,67,95)
        stretch=wave(t,19,42,51,75)
        lean=wave(t,3,21,23,47)-.7*wave(t,56,66,71,94)
        x=181+13*lean-7*stretch
        y=156+12*max(0,lean)-4*stretch+3*max(0,-lean)
        sit=0
        tilt=lean*9-6*stretch
        shut=wave(t,1,20,67,89)*.59+wave(t,18,32,62,76)*.65+wave(t,78,81,82,87)
        mouth=wave(t,18,40,50,68)
        smile=False
        ears=wave(t,1,22,34,51)*12-4*stretch+5*wave(t,61,66,68,76)
        lookx=1*lean;looky=1*move
        tailbend=-5*move-9*stretch+8*sin(t*pi/23)*move
        lift=8*move*sin(t*pi/19)
    else:
        sit=1-smooth(t,50,77)
        lean=wave(t,2,18,22,33)
        reveal=wave(t,21,34,37,50)
        hug=smooth(t,43,66)
        x=181+12*lean-9*reveal+6*hug
        y=156+49*sit+17*lean-14*reveal-4*wave(t,65,75,76,83)+4*wave(t,76,83,84,94)
        tilt=7*lean-8*reveal+7*hug+sin(t*pi/18)*1.7
        shut=wave(t,12,17,20,26)+wave(t,60,68,79,89)
        mouth=.62*reveal+.33*wave(t,63,72,76,92)
        smile=hug>.5
        ears=12*lean-5*reveal+7*wave(t,65,76,78,86)
        lookx=2*(1-hug);looky=2*(1-hug)
        tailbend=-6+6*sin(t*pi/20)-10*reveal;lift=8*sin(t*pi/18)
    chest=y+76
    tail(230,365+sit*8,tailbend,lift)
    for side in [-1,1]:foot(side,sit)
    torso(x,chest,sit)
    scarf(x,chest+10,tilt*.6)
    head(x,y,tilt,lean,ears,max(0,1-shut),mouth,smile,lookx,looky,wave(t,36,49,61,74) if yaw else 0)
    if yaw:
        left=wave(t,21,42,54,75)
        cover=wave(t,12,34,56,79)
        arm(x-54,chest+43,114-left*74,334-left*124,-1,-18-left*33,left)
        arm(x+54,chest+43,249+14*move-cover*73,334-cover*124,1,12+cover*7,cover*.92)
        for a,b,c in [(1,319,78),(2,340,47)]:
            f=wave(t,6+a*4,17+a*4,32+a*4,45+a*4)
            if f>.05:
                begin(b+f*9,c-12*f,12,f,f)
                line('M-9 -8L8 -8L-9 8L9 8',INK,6)
                end()
    else:
        pop=wave(t,20,36,49,67)
        openBox=smooth(t,14,40)
        boxdrop=smooth(t,44,60)
        boxx=189+18*lean
        boxy=361+10*lean
        if boxdrop<1:present(boxx,boxy,openBox,t)
        scale=keys(t,[(0,0),(23,0),(38,1.1),(44,.96),(57,1.08),(75,1.03),(95,1.02)])
        cy=keys(t,[(0,354),(24,354),(39,283),(47,319),(58,333),(75,293),(83,308),(95,300)])
        cx=x+7+5*sin(t*pi/21)
        charm(cx,cy,scale,-9*pop+5*hug,mode=='heart')
        for side in [-1,1]:
            startx=boxx+side*57
            starty=349+lean*8
            reach=wave(t,13,29,35,50)
            embrace=smooth(t,34,51)
            px=(startx+side*67*reach)*(1-embrace)+(cx+side*44)*embrace
            py=(starty-90*reach)*(1-embrace)+(cy+14+side*4)*embrace
            arm(x+side*53,chest+40,px,py,side,side*(15+25*reach-60*embrace),reach)
        for j,(sx,sy,r) in enumerate([(56,324,11),(319,277,15),(301,358,8),(72,245,13),(336,212,8)]):
            f=wave(t,20+j*2,32+j*2,37+j*2,51+j*2)+.85*wave(t,63+j*2,70+j*2,74+j*2,83+j*2)
            sparkle(sx,sy-21*f,r*f,20*f)
    flush(surface)
    from ctypes import string_at
    buf=string_at(data(surface),W*H*S*S*4)
    call('destroy');free(surface)
    im=Image.frombytes('RGBa',(W*S,H*S),buf,'raw','BGRa')
    return im.resize((W,H),Image.Resampling.LANCZOS).convert('RGBA')
def produce(proof):
    chosen=[0,15,25,34,42,48,56,69,80,95]
    sheet=Image.new('RGB',(len(chosen)*190,3*236),'#efe8df')
    track={}
    for row,name in enumerate(ACTIONS):
        (ROOT/name).mkdir(exist_ok=True)
        track[name]=[]
        for i in chosen if proof else range(FRAME_COUNT):
            im=picture(name,i)
            a=np.asarray(im)[:,:,3]
            yy,xx=np.where(a>=96)
            bb=[int(xx.min()),int(yy.min()),int(xx.max()+1),int(yy.max()+1)]
            if not proof:
                im.save(ROOT/name/f'{i:03}.webp',lossless=True,method=3)
                track[name].append(bb)
            if i in chosen:
                x,y=chosen.index(i)*190,row*236
                cell=im.resize((190,222),Image.Resampling.LANCZOS)
                sheet.paste(cell,(x,y),cell)
                ImageDraw.Draw(sheet).text((x+4,y+219),f'{name} {i}',fill='#664239')
        if not proof:print(name,'bounds',np.min(track[name],0),np.max(track[name],0),flush=True)
    sheet.save(ROOT/'proof.jpg',quality=94)
    if proof:return
    for name,index,pose in [('yawn',0,'idle'),('yawn',48,'sleepy'),('gift',48,'present')]:
        shutil.copy(ROOT/name/f'{index:03}.webp',ROOT/(pose+'.webp'))
    (ROOT/'bounds.json').write_text(json.dumps(track))


def write_sample_sheets():
    """Tile the sample's fixed transparent frames into row-major v4 pages."""
    columns, rows = 3, 2
    frames_per_page = columns * rows
    idle_digest = sha256((ROOT / 'idle.webp').read_bytes()).hexdigest()

    for name in ACTIONS:
        target = ROOT / 'sheets' / name
        target.mkdir(parents=True, exist_ok=True)
        pages = []

        for first in range(0, FRAME_COUNT, frames_per_page):
            with Image.new('RGBA', (W * columns, H * rows)) as sheet:
                for cell in range(min(frames_per_page, FRAME_COUNT - first)):
                    row, column = divmod(cell, columns)
                    frame_path = ROOT / name / f'{first + cell:03}.webp'
                    with Image.open(frame_path) as frame:
                        sheet.paste(frame.convert('RGBA'), (column * W, row * H))
                page = f'pet-{len(pages):02}.webp'
                sheet.save(target / page, lossless=True, quality=92)
                pages.append(page)

        clip = {
            'kind': 'idle' if name == 'yawn' else 'flip',
            'width': W,
            'height': H,
            'fps': 24,
            'columns': columns,
            'rows': rows,
            'frameCount': FRAME_COUNT,
            'pages': pages,
            'alignment': {'centerX': 196.5, 'baselineY': 424.0, 'scale': 1.0310701956271577},
        }
        if name == 'yawn':
            clip['idleSha256'] = idle_digest
        (target / 'clip.json').write_text(json.dumps(clip, indent=2) + '\n', encoding='utf-8')


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    output_mode = parser.add_mutually_exclusive_group()
    output_mode.add_argument('--proof', action='store_true', help='render the pose contact sheet only')
    output_mode.add_argument('--sheets', action='store_true', help='also write v4 pages and clip descriptors')
    args = parser.parse_args()
    produce(args.proof)
    if args.sheets:
        write_sample_sheets()

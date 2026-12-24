import sys; sys.path.insert(0,'..')
from kilnborn_common import *
# Glazier: egg-bodied support unit on four legs with two clamp arms. About 2.2 m tall, 2 m across the feet.
cer = rev('egg',[(0,130),(150,300),(420,700),(700,1200),(800,1550),(740,1900),(520,2150),(300,2240),(0,2240)],'egg-shaped ceramic body')
iron=[]; bronze=[]; glow=[]
bronze += post('cap',0,0,2240,520,90,'cap on top')
rows={'F':-650,'B':650}
for s,sn in ((-1,'L'),(1,'R')):
    for rn,yc in rows.items():
        iron += xzslab(f'up{sn}{rn}',[[s*350,1050],[s*800,1050],[s*1050,650],[s*700,600]],yc,360,f'leg {sn}{rn} upper')
        iron += xzslab(f'lo{sn}{rn}',[[s*700,720],[s*1100,720],[s*1000,120],[s*740,120]],yc,360,'lower leg')
        bronze += block(f'foot{sn}{rn}',s*870,yc,0,480,480,130,60,'foot pad')
        bronze += post(f'knee{sn}{rn}',s*900,yc,0,10,10) if False else []
for s,sn in ((-1,'L'),(1,'R')):
    iron += xzslab(f'arm{sn}',[[s*560,1900],[s*900,1780],[s*1150,1640],[s*1150,1380],[s*900,1520],[s*600,1620]],-250,300,'sturdy clamp arm')
    iron += xzslab(f'clawa{sn}',[[s*1150,1640],[s*1450,1700],[s*1450,1610],[s*1150,1500]],-250,170,'upper jaw')
    iron += xzslab(f'clawb{sn}',[[s*1150,1500],[s*1450,1330],[s*1450,1420],[s*1150,1640]],-250,170,'lower jaw')
    bronze += post(f'elbow{sn}',s*900,-250,1500,340,300,'elbow joint')
    bronze += post(f'shoulder{sn}',s*620,-250,1550,360,300,'shoulder joint')
glow = ['  // eye lens on the front', '  sketch lens_plan on xz(700) { s = circle(d: 500, center: [0, 1500]) }', '  lens = extrude(lens_plan, 120)']
bronze += ['  sketch ring_plan on xz(690) { s = circle(d: 680, center: [0, 1500]) - circle(d: 520, center: [0, 1500]) }', '  ring = extrude(ring_plan, 70)']
open('body.part.txt','w').write(part('Glazier body','Ceramic','#e3d3b4',cer,0.0025))
open('iron.part.txt','w').write(part('Glazier legs and arms','Cast iron','#4c4944',iron,0.0072))
open('bronze.part.txt','w').write(part('Glazier bronze','Bronze','#a88438',bronze,0.0085))
open('glow.part.txt','w').write(part('Glazier eye','Glass','#f0a020',glow,0.0025))

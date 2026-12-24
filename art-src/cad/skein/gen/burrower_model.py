import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('burrower', 'Skein Burrower')
m.bone('body', None, (0,0,500), {'kind':'body','bob':0.015,'roll':0.02,'rear':0.15,'lunge':0.45})
m.part('plates','body','#7a5a3a', '''  // overlapping armour bands, low at the nose and rising toward the tail like a wedge
  plates = sculpt([
    slab(ellipse(1100, 700), 190, on: xy, round: 60, at: [0, 800, 400], turn: [-8 deg, 0, 0]),
    slab(ellipse(1300, 760), 190, on: xy, round: 60, at: [0, 400, 520], turn: [-6 deg, 0, 0]),
    slab(ellipse(1440, 800), 190, on: xy, round: 60, at: [0, -50, 640], turn: [-3 deg, 0, 0]),
    slab(ellipse(1440, 800), 190, on: xy, round: 60, at: [0, -520, 760], turn: [2 deg, 0, 0]),
    slab(ellipse(1240, 720), 190, on: xy, round: 60, at: [0, -900, 820], turn: [8 deg, 0, 0]),
    limb([[0, 1250, 300], [0, 900, 400]], d: [120, 420])
  ], blend: 40, detail: 22)''', tris=260, rough=0.85)
m.part('belly','body','#4d5a30', '''  // soft green underside between the bands and the legs
  belly = sculpt([ball([0, -60, 330], d: [1200, 1800, 420])], blend: 30, detail: 24)''', tris=80, rough=0.95)
for side,sg in (('L',-1),('R',1)):
    m.leg('C', side, (440,780,480), (720,1200,440), (680,1620,340), (430,1980,380), 300, 230, 140, 40, motion=dict(kind='arm', strike=1.0), colors=('#5a4126','#3e2c18','#5a4126'), tris=(50,60,10), detail=14, kneeball=False, foot=False)
legs = {'F':((520,300,330),(820,360,420),(900,400,200),(940,440,0)),'R':((500,-460,380),(800,-520,470),(880,-560,230),(920,-600,0))}
ph = {('L','F'):0,('R','R'):0,('R','F'):0.5,('L','R'):0.5}
for side in 'LR':
    for k,(h,kn,mi,t) in legs.items():
        m.leg(k, side, h, kn, mi, t, 230, 190, 130, 70, motion=dict(phase=ph[(side,k)], front=False, swing=0.4, lift=0.8, knee=1.0), colors=('#6a5030','#4d3a22','#5f7a3c'), tris=(24,26,10), detail=14)
m.write(sys.argv[1])

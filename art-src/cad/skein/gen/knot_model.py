import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('knot', 'Skein Knot')
m.bone('body', None, (0,0,820), {'kind':'body','bob':0.03,'roll':0.03,'rear':0.3,'lunge':0.35})
m.bone('roots', 'body', (0,-100,700), {'kind':'sway','amp':0.1,'lag':0.3,'axis':'x','droop':0.35})
m.bone('orbs', 'body', (0,600,900), {'kind':'pulse','amp':0.15})
m.part('trunk','body','#6a5036', '''  // heavy knotted mass of woody vines, wide and low
  trunk = sculpt([
    ball([0, 0, 900], d: [1350, 1550, 1000]),
    ball([0, 560, 800], d: [900, 800, 760]),
    ball([-330, -300, 1130], d: [560, 700, 520]),
    ball([330, -300, 1130], d: [560, 700, 520]),
    limb([[0, 800, 700], [0, 1050, 560]], d: [420, 240])
  ], blend: 90, detail: 24)''', tris=240, rough=0.95)
m.part('leaves','body','#4f6b34', '''  // broad leaf discs laid over the shoulders
  leaves = sculpt([
    slab(ellipse(620, 400), 40, on: xy, round: 18, at: [-250, 150, 1440], turn: [0, 10 deg, 0]),
    slab(ellipse(620, 400), 40, on: xy, round: 18, at: [300, -250, 1470], turn: [0, -12 deg, 14 deg]),
    slab(ellipse(560, 360), 40, on: xy, round: 18, at: [60, 560, 1250], turn: [-10 deg, 0, 0]),
    slab(ellipse(520, 340), 40, on: xy, round: 18, at: [-640, -100, 1180], turn: [0, 40 deg, 0]),
    slab(ellipse(520, 340), 40, on: xy, round: 18, at: [650, 60, 1180], turn: [0, -40 deg, 0])
  ], blend: 12, detail: 16)''', tris=120, rough=0.8)
m.part('orbs','orbs','#8fe29a', '''  // glowing growth orbs set in the face
  orbs = sculpt([ball([210, 780, 880], d: [190, 190, 220], pair: true), ball([0, 880, 1020], d: [160, 160, 180])], blend: 10, detail: 10)''', tris=50, rough=0.2, emissive='#2c6a34')
m.part('roots','roots','#7a5e3c', '''  // root bundle hanging under the rear
  roots = sculpt([
    limb([[0, -300, 520], [0, -520, 300], [0, -640, 80]], d: [90, 60, 26], blend: 6),
    limb([[160, -250, 500], [300, -480, 280], [380, -600, 70]], d: [90, 60, 26], pair: true, blend: 6),
    limb([[260, 80, 520], [520, -100, 300], [640, -260, 60]], d: [90, 60, 26], pair: true, blend: 6)
  ], blend: 6, detail: 10)''', tris=110, rough=0.9)
legs = {'F':((600,420,640),(950,520,800),(1110,600,420),(1230,680,0)),
        'M':((680,-30,640),(1050,-30,820),(1200,-30,420),(1330,-30,0)),
        'R':((600,-480,640),(960,-600,800),(1110,-700,420),(1210,-800,0))}
ph = {('L','F'):0,('R','M'):0,('L','R'):0,('R','F'):0.5,('L','M'):0.5,('R','R'):0.5}
for side in 'LR':
    for k,(h,kn,mi,t) in legs.items():
        m.leg(k, side, h, kn, mi, t, 400, 330, 240, 120, motion=dict(phase=ph[(side,k)], front=(k=='F'), swing=0.4, lift=0.7, knee=1.0), colors=('#6b523a','#58422d','#7fb069'), tris=(34,38,14), detail=16)
m.write(sys.argv[1])

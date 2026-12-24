import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('loom', 'Skein Loom')
m.bone('body', None, (0,0,2800), {'kind':'body','bob':0.04,'roll':0.02,'rear':0.1,'lunge':0.5,'dieRoll':0.75})
m.bone('orbs', 'body', (0,0,2500), {'kind':'pulse','amp':0.12})
m.part('canopy','body','#7a6040', '''  // massive arched torso of woven root, with a fan-ribbed canopy rising toward the rear
  canopy = sculpt([
    ball([0, 0, 2650], d: [3100, 2500, 1500]),
    ball([1500, 0, 2350], d: [1300, 1500, 1200], pair: true),
    ball([0, -500, 3200], d: [2000, 1500, 900]),
    slab(polygon([[0, 700], [1900, 100], [1500, -1000], [-1500, -1000], [-1900, 100]], corner: 120), 160, on: xy, round: 70, at: [0, -150, 3650], turn: [16 deg, 0, 0]),
    limb([[0, -300, 3500], [0, -700, 4300], [0, -1000, 4900]], d: [340, 280, 200], blend: 30),
    limb([[500, -300, 3500], [1100, -650, 4200], [2000, -900, 4300]], d: [280, 230, 170], blend: 30, pair: true),
    limb([[300, -300, 3500], [700, -650, 4400], [1200, -950, 4750]], d: [260, 210, 160], blend: 30, pair: true),
    limb([[700, -200, 3400], [1500, -400, 3900], [2300, -400, 4000]], d: [260, 210, 160], blend: 30, pair: true)
  ], blend: 90, detail: 60)''', tris=380, rough=0.95)
m.part('leaves','body','#58783a', '''  // lily-pad leaves on the shoulders and reeds
  leaves = sculpt([
    slab(ellipse(1100, 800), 60, on: xy, round: 26, at: [-1750, 300, 2900], turn: [0, 28 deg, 0], pair: true),
    slab(ellipse(1000, 760), 60, on: xy, round: 26, at: [-1800, -600, 2950], turn: [0, 26 deg, 0], pair: true),
    slab(ellipse(900, 640), 60, on: xy, round: 26, at: [-300, 1150, 2800], turn: [-24 deg, 0, 0], pair: true),
    limb([[-1100, 300, 3300], [-1150, 300, 3800], [-1180, 300, 4150]], d: [60, 60, 130], blend: 10, pair: true),
    limb([[-1300, -200, 3300], [-1380, -200, 3900], [-1400, -200, 4300]], d: [60, 60, 130], blend: 10, pair: true)
  ], blend: 20, detail: 40)''', tris=190, rough=0.8)
m.part('orbs','orbs','#6fd0c0', '''  // glowing eggs held under the canopy
  orbs = sculpt([ball([760, 150, 2400], d: [380, 380, 420], pair: true), ball([0, 500, 2350], d: [320, 320, 360]), ball([0, -500, 2400], d: [320, 320, 360])], blend: 12, detail: 20)''', tris=70, rough=0.2, emissive='#1f5a50')
legs = {'F':((900,420,2700),(1350,520,2000),(1650,560,1000),(1900,640,0)),
        'R':((900,-440,2700),(1350,-560,2000),(1650,-640,1000),(1900,-780,0))}
ph = {('L','F'):0,('R','R'):0,('R','F'):0.5,('L','R'):0.5}
for side in 'LR':
    for k,(h,kn,mi,t) in legs.items():
        m.leg(k, side, h, kn, mi, t, 1150, 950, 900, 1050, motion=dict(phase=ph[(side,k)], front=False, swing=0.22, lift=0.45, knee=0.55), colors=('#7a6040','#6a5236','#5f7a3c'), tris=(50,60,12), detail=40)
m.write(sys.argv[1])

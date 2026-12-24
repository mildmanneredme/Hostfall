import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('loom', 'Skein Loom')
m.bone('body', None, (0,0,2800), {'kind':'body','bob':0.04,'roll':0.02,'rear':0.1,'lunge':0.5})
m.bone('orbs', 'body', (0,0,2500), {'kind':'pulse','amp':0.12})
m.part('canopy','body','#7a6040', '''  // arching lattice canopy rising toward the rear, with a root-bark underframe
  canopy = sculpt([
    slab(polygon([[0, 1100], [1900, 100], [1500, -1100], [-1500, -1100], [-1900, 100]], corner: 120), 260, on: xy, round: 110, at: [0, 0, 2950], turn: [8 deg, 0, 0]),
    slab(polygon([[0, 800], [1400, 0], [1100, -1000], [-1100, -1000], [-1400, 0]], corner: 100), 240, on: xy, round: 100, at: [0, -100, 3250], turn: [14 deg, 0, 0]),
    slab(polygon([[0, 500], [700, -50], [560, -800], [-560, -800], [-700, -50]], corner: 60), 220, on: xy, round: 80, at: [0, -250, 3560], turn: [20 deg, 0, 0]),
    ball([0, 0, 2600], d: [2300, 2100, 900]),
    limb([[0, -300, 3500], [0, -600, 4100], [0, -850, 4600]], d: [240, 160, 70], blend: 30)
  ], blend: 80, detail: 60)''', tris=330, rough=0.95)
m.part('leaves','body','#58783a', '''  // lily-pad leaves hanging on the shoulders
  leaves = sculpt([
    slab(ellipse(900, 600), 60, on: xy, round: 26, at: [-1500, 500, 2750], turn: [0, 20 deg, 0], pair: true),
    slab(ellipse(900, 600), 60, on: xy, round: 26, at: [-1600, -500, 2800], turn: [0, 22 deg, 0], pair: true),
    slab(ellipse(760, 520), 60, on: xy, round: 26, at: [-300, 1000, 2600], turn: [-20 deg, 0, 0], pair: true)
  ], blend: 20, detail: 40)''', tris=150, rough=0.8)
m.part('orbs','orbs','#6fd0c0', '''  // glowing eggs held under the canopy
  orbs = sculpt([ball([760, 150, 2400], d: [380, 380, 420], pair: true), ball([0, 500, 2350], d: [320, 320, 360]), ball([0, -500, 2400], d: [320, 320, 360])], blend: 12, detail: 20)''', tris=70, rough=0.2, emissive='#1f5a50')
legs = {'F':((900,420,2700),(1350,520,2000),(1650,560,1000),(1900,640,0)),
        'R':((900,-440,2700),(1350,-560,2000),(1650,-640,1000),(1900,-780,0))}
ph = {('L','F'):0,('R','R'):0,('R','F'):0.5,('L','R'):0.5}
for side in 'LR':
    for k,(h,kn,mi,t) in legs.items():
        m.leg(k, side, h, kn, mi, t, 800, 640, 600, 560, motion=dict(phase=ph[(side,k)], front=False, swing=0.22, lift=0.45, knee=0.55), colors=('#7a6040','#6a5236','#5f7a3c'), tris=(36,44,12), detail=40)
m.write(sys.argv[1])

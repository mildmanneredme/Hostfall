import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('spitter', 'Skein Spitter')
m.bone('body', None, (0,0,800), {'kind':'body','bob':0.02,'roll':0.025,'rear':0.2,'lunge':0.3})
m.bone('bladders', 'body', (0,330,880), {'kind':'pulse','amp':0.12})
m.bone('nozzle', 'body', (0,850,560), {'kind':'sway','amp':0.12,'axis':'x','droop':0.3})
m.part('torso','body','#5a4430', '''  // long hunched body, low at the head and high over the rear legs
  torso = sculpt([
    limb([[0, 780, 520], [0, 250, 760], [0, -350, 980], [0, -950, 840]], d: [340, 720, 960, 560], blend: 60),
    ball([0, 900, 540], d: [300, 420, 300])
  ], blend: 60, detail: 20)''', tris=220, rough=0.9)
m.part('scales','body','#5d7a3c', '''  // overlapping leaf scales down the back, each tilted a little more toward the tail
  scales = sculpt([
    slab(ellipse(900, 480), 60, on: xy, round: 24, at: [0, 560, 1100], turn: [-12 deg, 0, 0]),
    slab(ellipse(980, 520), 60, on: xy, round: 24, at: [0, 160, 1230], turn: [-8 deg, 0, 0]),
    slab(ellipse(980, 520), 60, on: xy, round: 24, at: [0, -250, 1330], turn: [-4 deg, 0, 0]),
    slab(ellipse(900, 500), 60, on: xy, round: 24, at: [0, -620, 1330], turn: [6 deg, 0, 0]),
    slab(ellipse(700, 420), 60, on: xy, round: 24, at: [0, -900, 1180], turn: [18 deg, 0, 0])
  ], blend: 12, detail: 14)''', tris=160, rough=0.8)
m.part('bladders','bladders','#a6d68c', '''  // two glassy fluid bladders on the shoulders
  bladders = sculpt([ball([560, 250, 1020], d: [680, 800, 720], pair: true)], blend: 20, detail: 16)''', tris=80, rough=0.15, emissive='#1d4a1a')
m.part('nozzle','nozzle','#8a6a44', '''  // front nozzle, flared at the mouth
  nozzle = sculpt([limb([[0, 850, 520], [0, 1300, 440], [0, 1650, 400]], d: [300, 260, 560], blend: 20)], blend: 20, detail: 14)''', tris=70, rough=0.8)
legs = {'F':((430,500,620),(860,640,1060),(1010,780,520),(1130,900,0)),
        'M':((470,0,620),(900,0,1090),(1070,-30,540),(1210,-60,0)),
        'R':((430,-520,640),(830,-700,1050),(990,-870,520),(1110,-1030,0))}
ph = {('L','F'):0,('R','M'):0,('L','R'):0,('R','F'):0.5,('L','M'):0.5,('R','R'):0.5}
for side in 'LR':
    for k,(h,kn,mi,t) in legs.items():
        m.leg(k, side, h, kn, mi, t, 210, 170, 100, 40, motion=dict(phase=ph[(side,k)], front=(k=='F'), swing=0.5, lift=0.95, knee=1.25), colors=('#8a6c48','#74583a','#7fb069'), tris=(28,32,14), detail=12)
m.write(sys.argv[1])

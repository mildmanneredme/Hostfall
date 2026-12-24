import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('weaver', 'Skein Weaver')
m.bone('body', None, (0,0,1450), {'kind':'body','bob':0.025,'roll':0.03,'rear':0.2,'lunge':0.3})
m.bone('glands', 'body', (0,-700,1600), {'kind':'pulse','amp':0.1})
m.part('shell','body','#93a8a2', '''  // iridescent leaf-shaped carapace, raised at the nose, with a plated ridge
  shell = sculpt([
    ball([0, -80, 1480], d: [1050, 1800, 780]),
    ball([0, 420, 1520], d: [740, 940, 640]),
    slab(ellipse(620, 1450), 60, on: xy, round: 26, at: [0, -80, 1850], turn: [-6 deg, 0, 0])
  ], blend: 60, detail: 26)''', tris=220, rough=0.35, material='Chitin', density=0.0012)
m.part('head','body','#6e7568', '''  // narrow beak under the nose
  head = sculpt([limb([[0, 620, 1300], [0, 960, 1130], [0, 1130, 960]], d: [300, 190, 50], blend: 20)], blend: 20, detail: 14)''', tris=60, rough=0.7)
m.part('glands','glands','#7da23a', '''  // three fluid glands at the rear
  glands = sculpt([ball([300, -720, 1560], d: [340, 600, 340], pair: true), ball([0, -820, 1720], d: [360, 620, 360])], blend: 20, detail: 16)''', tris=100, rough=0.3, emissive='#1a2e0c')
legs = {'F':((330,400,1330),(900,520,1560),(1040,620,800),(1160,720,0)),
        'R':((330,-420,1330),(880,-560,1560),(1030,-700,800),(1140,-860,0))}
ph = {('L','F'):0,('R','R'):0,('R','F'):0.5,('L','R'):0.5}
for side in 'LR':
    for k,(h,kn,mi,t) in legs.items():
        m.leg(k, side, h, kn, mi, t, 190, 150, 90, 34, motion=dict(phase=ph[(side,k)], front=(k=='F'), swing=0.4, lift=0.9, knee=1.0), colors=('#7d8a82','#66726b','#4fb8a0'), tris=(30,34,14), detail=14)
# two thin filament arms folded under the head
for side in 'LR':
    m.leg('A', side, (150,620,1230), (230,880,1040), (210,1060,820), (150,1160,640), 50, 40, 30, 20, motion=dict(kind='arm', strike=0.7), colors=('#7a806f','#6c7262','#7a806f'), tris=(16,18,8), detail=8, kneeball=False, foot=False)
m.write(sys.argv[1])

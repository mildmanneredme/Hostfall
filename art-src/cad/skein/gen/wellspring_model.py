import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('wellspring', 'Wellspring')
m.bone('body', None, (0,0,0), {'kind':'static'})
m.bone('crystals', 'body', (0,0,500), {'kind':'pulse','amp':0.03})
m.part('rocks','body','#6a6f73', '''  // heaped slate slabs around the spring
  rocks = sculpt([
    ball([0, 0, 250], d: [5600, 4800, 560]),
    slab(polygon([[-1100, -400], [1000, -500], [900, 500], [-900, 600]], corner: 40), 300, on: xy, round: 40, at: [-1600, 1000, 470], turn: [6 deg, 12 deg, 20 deg]),
    slab(polygon([[-1000, -500], [1000, -400], [800, 500], [-1000, 400]], corner: 40), 300, on: xy, round: 40, at: [1800, 700, 520], turn: [-8 deg, -10 deg, -25 deg]),
    slab(polygon([[-1200, -400], [1100, -500], [900, 500], [-1000, 500]], corner: 40), 320, on: xy, round: 40, at: [-200, -1500, 500], turn: [10 deg, 0, 8 deg]),
    slab(polygon([[-900, -400], [1000, -500], [1100, 500], [-900, 400]], corner: 40), 300, on: xy, round: 40, at: [1500, -1100, 460], turn: [-6 deg, 8 deg, 40 deg])
  ], blend: 30, detail: 70)''', tris=300, rough=0.9, material='Slate', crease=30)
m.part('pool','body','#4fd0c0', '''  // glowing pool at the foot of the crystals
  sketch pool_plan on xy(420) { pool = ellipse(2200, 1700) }
  pool = extrude(pool_plan, 40)''', tris=30, rough=0.1, emissive='#1d7a70', material='Water', crease=60)
cr = [('c0',0,0,2600,0,0),('c1',-900,300,1800,-14,0),('c2',950,250,1700,14,0),('c3',350,-900,1300,6,-14)]
for n,x,y,h,tx,ty in cr:
    pass
m.part('crystals','crystals','#7fd4d4', '''  // four crystal shards, the tallest in the middle
  crystals = sculpt([
    limb([[0, 0, 400], [0, 0, 2000], [0, 0, 3000]], d: [900, 700, 30], blend: 10),
    limb([[-950, 250, 400], [-1150, 280, 1300], [-1350, 300, 2200]], d: [700, 520, 30], blend: 10),
    limb([[1000, 200, 400], [1200, 220, 1200], [1450, 240, 1900]], d: [660, 480, 30], blend: 10),
    limb([[350, -950, 400], [380, -1000, 1000], [400, -1050, 1500]], d: [560, 400, 30], blend: 10)
  ], blend: 10, detail: 36)''', tris=150, rough=0.12, emissive='#175a5a', material='Crystal', crease=30)
m.write(sys.argv[1])

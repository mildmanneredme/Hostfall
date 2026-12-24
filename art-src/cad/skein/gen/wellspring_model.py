import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('wellspring', 'Wellspring')
m.bone('body', None, (0,0,0), {'kind':'static'})
m.bone('crystals', 'body', (0,0,500), {'kind':'pulse','amp':0.03})
m.part('rocks','body','#6a6f73', '''  // heaped slate slabs in rings around the spring
  rocks = sculpt([
    ball([0, 0, 300], d: [5800, 4800, 800]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [2300, 0, 330], turn: [-8 deg, -8 deg, 75 deg]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [1762, 1183, 383], turn: [5 deg, 4 deg, 122 deg]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [399, 1812, 436], turn: [1 deg, -1 deg, 169 deg]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [-1150, 1593, 489], turn: [-3 deg, -6 deg, 216 deg]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [-2161, 629, 382], turn: [-7 deg, 6 deg, 263 deg]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [-2161, -629, 435], turn: [6 deg, 1 deg, 280 deg]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [-1150, -1593, 488], turn: [2 deg, -4 deg, 327 deg]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [399, -1812, 381], turn: [-2 deg, 8 deg, 374 deg]),
    slab(polygon([[-1100, -420], [1000, -520], [1100, 480], [-950, 560]], corner: 50), 300, on: xy, round: 45, at: [1762, -1183, 434], turn: [-6 deg, 3 deg, 421 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 280, on: xy, round: 45, at: [1351, 521, 700], turn: [-8 deg, -8 deg, 101 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 280, on: xy, round: 45, at: [334, 1170, 753], turn: [5 deg, 4 deg, 159 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 280, on: xy, round: 45, at: [-935, 938, 806], turn: [1 deg, -1 deg, 218 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 280, on: xy, round: 45, at: [-1500, 0, 859], turn: [-3 deg, -6 deg, 276 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 280, on: xy, round: 45, at: [-935, -938, 752], turn: [-7 deg, 6 deg, 334 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 280, on: xy, round: 45, at: [334, -1170, 805], turn: [6 deg, 1 deg, 363 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 280, on: xy, round: 45, at: [1351, -521, 858], turn: [2 deg, -4 deg, 421 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [2265, 1317, 200], turn: [-8 deg, -8 deg, 111 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [865, 2130, 253], turn: [5 deg, 4 deg, 154 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [-865, 2130, 306], turn: [1 deg, -1 deg, 197 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [-2265, 1317, 359], turn: [-3 deg, -6 deg, 240 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [-2800, 0, 252], turn: [-7 deg, 6 deg, 283 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [-2265, -1317, 305], turn: [6 deg, 1 deg, 296 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [-865, -2130, 358], turn: [2 deg, -4 deg, 339 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [865, -2130, 251], turn: [-2 deg, 8 deg, 382 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [2265, -1317, 304], turn: [-6 deg, 3 deg, 425 deg]),
    slab(polygon([[-900, -420], [800, -520], [900, 480], [-750, 560]], corner: 50), 220, on: xy, round: 45, at: [2800, 0, 357], turn: [7 deg, -2 deg, 438 deg])
  ], blend: 20, detail: 70)''', tris=330, rough=0.9, material='Slate', crease=30)
m.part('pool','body','#4fd0c0', '''  // glowing pool at the foot of the crystals
  sketch pool_plan on xy(420) { pool = ellipse(2200, 1700) }
  pool = extrude(pool_plan, 40)''', tris=30, rough=0.1, emissive='#1d7a70', material='Water', crease=60)
cr = [('c0',0,0,2600,0,0),('c1',-900,300,1800,-14,0),('c2',950,250,1700,14,0),('c3',350,-900,1300,6,-14)]
for n,x,y,h,tx,ty in cr:
    pass
m.part('crystals','crystals','#7fd4d4', '''  // four crystal shards, the tallest in the middle
  crystals = sculpt([
    limb([[0, 150, 500], [-80, 150, 1900], [-250, 100, 2800], [-400, 50, 3300]], d: [1500, 1250, 900, 130], blend: 10),
    limb([[-1250, 300, 500], [-1450, 300, 1300], [-1650, 280, 2100]], d: [1000, 850, 120], blend: 10),
    limb([[1300, 300, 500], [1500, 300, 1200], [1700, 280, 1850]], d: [950, 800, 120], blend: 10),
    limb([[500, -1300, 500], [650, -1350, 1000], [800, -1400, 1400]], d: [700, 600, 100], blend: 10)
  ], blend: 10, detail: 36)''', tris=150, rough=0.12, emissive='#175a5a', material='Crystal', crease=30)
m.write(sys.argv[1])

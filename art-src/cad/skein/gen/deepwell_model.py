import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('deepwell', 'Skein Deepwell')
m.bone('body', None, (0,0,0), {'kind':'static'})
m.bone('fin', 'body', (-1900,0,700), {'kind':'sway','amp':0.03,'axis':'y','droop':0.05})
m.part('terraces','body','#6b5236', '''  // three stepped terraces of woven root, the basin's three growth bands
  sketch t1_plan on xy { t1 = ellipse(7200, 5600) }
  t1 = extrude(t1_plan, 420)
  sketch t2_plan on xy(300) { t2 = ellipse(5800, 4400) }
  t2 = extrude(t2_plan, 520)
  sketch t3_plan on xy(700) { t3 = ellipse(4400, 3300) }
  t3 = extrude(t3_plan, 520)''', tris=330, rough=0.9, material='Root', crease=50)
m.part('pool','body','#4fb8a0', '''  // the water in the top basin
  sketch pool_plan on xy(1180) { pool = ellipse(3500, 2600) }
  pool = extrude(pool_plan, 40)''', tris=40, rough=0.1, emissive='#1b5a4a', material='Water', crease=60)
m.part('rim','body','#7a6340', '''  // raised rim around the pool
  sketch rim_plan on xy(1100) { rim = ellipse(4000, 3000) - ellipse(3500, 2600) }
  rim = extrude(rim_plan, 150)''', tris=100, rough=0.9, material='Root', crease=50)
m.part('mat','body','#4f5e34', '''  // reed and leaf mat spreading out from the terraces
  mat = sculpt([ball([0, 0, 100], d: [8800, 6800, 260]), ball([-2300, 1500, 260], d: [1800, 1400, 360]), ball([2400, -1400, 260], d: [1800, 1400, 360])], blend: 100, detail: 90)''', tris=180, rough=0.95, material='Moss')
m.part('fin','fin','#6b5030', '''  // curved thorn-fin rising at one end
  fin = sculpt([limb([[-1800, 0, 700], [-2300, 0, 1500], [-2100, 0, 2400], [-1500, 0, 2900]], d: [700, 520, 340, 60], blend: 40), limb([[-1900, 400, 800], [-2400, 450, 1500], [-2300, 450, 2100]], d: [420, 300, 60], blend: 40)], blend: 40, detail: 40)''', tris=160, rough=0.85, material='Root')
m.write(sys.argv[1])

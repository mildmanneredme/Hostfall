import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('deepwell', 'Skein Deepwell')
m.bone('body', None, (0,0,0), {'kind':'static'})
m.bone('fin', 'body', (-1900,300,700), {'kind':'sway','amp':0.03,'axis':'y','droop':0.05})
m.part('terraces','body','#6b5236', '''  // three stepped root terraces climbing toward the thorn-fin end
  sketch t1_plan on xy { t1 = ellipse(8200, 5200) }
  t1 = extrude(t1_plan, 420)
  sketch t2_plan on xy(300) { t2 = ellipse(6400, 4200) }
  t2 = extrude(t2_plan, 640)
  sketch t3_plan on xy(800) { t3 = ellipse(4600, 3200) }
  t3 = extrude(t3_plan, 640)''', tris=300, rough=0.9, material='Root', crease=50)
m.part('pool','body','#4fb8a0', '''  // water on each tier
  sketch p1 on xy(720) { w1 = ellipse(7500, 4600) - ellipse(6300, 3500) }
  w1 = extrude(p1, 110)
  sketch p2 on xy(1240) { w2 = ellipse(5700, 3700) - ellipse(4500, 2900) }
  w2 = extrude(p2, 110)
  sketch p3 on xy(1500) { w3 = ellipse(3800, 2600) }
  w3 = extrude(p3, 110)''', tris=120, rough=0.1, emissive='#2a9a80', material='Water', crease=60)
m.part('mat','body','#4f5e34', '''  // reed and leaf mat spreading out from the terraces
  mat = sculpt([ball([0, 0, 100], d: [8800, 6800, 260]), ball([-2300, 1500, 260], d: [1800, 1400, 360]), ball([2400, -1400, 260], d: [1800, 1400, 360])], blend: 100, detail: 90)''', tris=180, rough=0.95, material='Moss')
m.part('fin','fin','#6b5030', '''  // thorn lattice rising over the back of the basin
  fin = sculpt([
    limb([[-1800, 300, 700], [-2800, 300, 1800], [-2500, 300, 3000], [-1500, 300, 3500]], d: [800, 600, 380, 70], blend: 40),
    limb([[-1200, 1500, 700], [-2000, 1500, 1800], [-1900, 1500, 2700], [-1100, 1500, 3000]], d: [600, 460, 300, 60], blend: 40),
    limb([[-1800, -900, 700], [-2600, -900, 1700], [-2400, -900, 2400]], d: [500, 380, 60], blend: 40),
    limb([[-600, 1900, 700], [-1100, 1900, 1500], [-800, 1900, 2200]], d: [460, 340, 60], blend: 40)
  ], blend: 40, detail: 40)''', tris=220, rough=0.85, material='Root')
m.write(sys.argv[1])

import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('heartknot', 'Skein Heartknot')
m.bone('body', None, (0,0,0), {'kind':'static'})
m.bone('bulb', 'body', (0,0,1500), {'kind':'pulse','amp':0.06})
m.bone('orbs', 'body', (0,0,250), {'kind':'pulse','amp':0.12})
m.part('base','body','#5d6a3c', '''  // oval root-mat footprint with a raised rim
  base = sculpt([
    ball([0, 0, 200], d: [6800, 5000, 640]),
    ball([0, 0, 380], d: [5600, 4000, 500]),
    ball([0, 1700, 330], d: [3400, 1500, 560]),
    ball([2600, 300, 420], d: [1500, 1300, 600], pair: true)
  ], blend: 80, detail: 90)''', tris=280, rough=0.95, material='Moss')
m.part('arch','body','#7d8470', '''  // great arch of fused roots and a central trunk, wide in front view, tall in profile
  arch = sculpt([
    limb([[2900, 0, 150], [2600, 0, 1600], [1400, 0, 2900], [0, 0, 3500]], d: [1000, 760, 600, 520], pair: true, blend: 80),
    limb([[0, 0, 150], [0, 0, 1700], [0, 0, 3300]], d: [1000, 560, 420], blend: 80),
    limb([[0, -1500, 150], [0, -1200, 1700], [0, -400, 3200]], d: [700, 420, 300], blend: 70),
    limb([[2300, -900, 150], [1800, -700, 1200], [900, -300, 2200]], d: [420, 320, 240], pair: true, blend: 60)
  ], blend: 80, detail: 80)''', tris=420, rough=0.85, material='Root')
m.part('bulb','bulb','#7fe0c8', '''  // glowing heart bulb inside the arch
  bulb = sculpt([ball([0, 0, 1800], d: [2300, 1800, 2800]), limb([[0, 0, 3000], [0, 0, 3400]], d: [700, 140])], blend: 60, detail: 50)''', tris=180, rough=0.15, emissive='#1d6a58')
m.part('pool','body','#4fe0c8', '''  // glowing pool at the foot of the arch, front
  sketch pool_plan on xy(520) { pool = ellipse(2400, 700) }
  pool = extrude(pool_plan, 60)''', tris=30, rough=0.1, emissive='#1d7a68', material='Water', crease=60)
m.part('orbs','orbs','#4fd060', '''  // three glowing orbs on the base
  orbs = sculpt([ball([2350, 300, 420], d: [420, 420, 420], pair: true), ball([0, 1450, 400], d: [440, 440, 440])], blend: 10, detail: 22)''', tris=90, rough=0.2, emissive='#1d6a28')
m.write(sys.argv[1])

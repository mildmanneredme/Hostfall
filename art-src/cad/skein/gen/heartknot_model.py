import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('heartknot', 'Skein Heartknot')
m.bone('body', None, (0,0,0), {'kind':'static'})
m.bone('bulb', 'body', (0,0,1500), {'kind':'pulse','amp':0.06})
m.bone('orbs', 'body', (0,0,250), {'kind':'pulse','amp':0.12})
m.part('base','body','#5d6a3c', '''  // oval root-mat footprint with a raised rim
  base = sculpt([
    ball([0, 0, 130], d: [6400, 4600, 360]),
    ball([0, 0, 220], d: [5200, 3600, 300])
  ], blend: 80, detail: 90)''', tris=260, rough=0.95, material='Moss')
m.part('arch','body','#7d8470', '''  // great arch of fused roots and a central trunk, wide in front view, tall in profile
  arch = sculpt([
    limb([[2900, 0, 150], [2600, 0, 1600], [1400, 0, 2900], [0, 0, 3500]], d: [800, 600, 480, 420], pair: true, blend: 80),
    limb([[0, 0, 150], [0, 0, 1700], [0, 0, 3300]], d: [900, 480, 360], blend: 80),
    limb([[0, -1500, 150], [0, -1200, 1700], [0, -400, 3200]], d: [700, 420, 300], blend: 70),
    limb([[2300, -900, 150], [1800, -700, 1200], [900, -300, 2200]], d: [420, 320, 240], pair: true, blend: 60)
  ], blend: 80, detail: 80)''', tris=420, rough=0.85, material='Root')
m.part('bulb','bulb','#7fe0c8', '''  // glowing heart bulb inside the arch
  bulb = sculpt([ball([0, 0, 1750], d: [1500, 1300, 2200]), limb([[0, 0, 2800], [0, 0, 3100]], d: [500, 120])], blend: 60, detail: 50)''', tris=180, rough=0.15, emissive='#1d6a58')
m.part('orbs','orbs','#4fd060', '''  // three glowing orbs on the base
  orbs = sculpt([ball([2350, 300, 420], d: [420, 420, 420], pair: true), ball([0, 1450, 400], d: [440, 440, 440])], blend: 10, detail: 22)''', tris=90, rough=0.2, emissive='#1d6a28')
m.write(sys.argv[1])

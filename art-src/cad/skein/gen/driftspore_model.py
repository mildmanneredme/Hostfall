import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('driftspore', 'Skein Driftspore')
m.bone('body', None, (0,0,1250), {'kind':'body','bob':0.08,'roll':0.05,'yaw':0.05,'rear':0.3,'lunge':0.5,'hover':0.15,'dieRoll':1.35})
for i,(x,y) in enumerate([(-190,-60),(200,-50),(0,170)]):
    m.bone(f'fil{i}', 'body', (x,y,830), {'kind':'sway','amp':0.35,'lag':0.2*(i+1),'axis':'x' if i!=1 else 'z','droop':0.5})
m.part('mantle','body','#7a6a44', '''  // leaf-plated mantle with a beaked face on the front, shaped like a folded seed
  mantle = sculpt([
    ball([0, 0, 1520], d: [1200, 1300, 940]),
    limb([[0, 560, 1520], [0, 780, 1380]], d: [380, 120]),
    slab(ellipse(900, 1100), 50, on: xy, round: 20, at: [0, -80, 1900], turn: [-10 deg, 0, 0])
  ], blend: 70, detail: 30)''', tris=240, rough=0.85)
m.part('bulb','body','#6fd0b0', '''  // glowing translucent lower bulb of the spore
  bulb = sculpt([ball([0, 0, 1080], d: [1100, 1180, 900])], blend: 30, detail: 26)''', tris=130, rough=0.15, emissive='#1f6a58')
for i,(x,y) in enumerate([(-190,-60),(200,-50),(0,170)]):
    m.part(f'fil{i}', f'fil{i}', '#7a5a38', f'''  // hanging root filament
  fil{i} = sculpt([limb([[{x}, {y}, 860], [{x*1.4:.0f}, {y*1.3:.0f}, 450], [{x*1.8:.0f}, {y*1.6:.0f}, 30]], d: [70, 44, 16], blend: 8)], blend: 8, detail: 8)''', tris=60, rough=0.9)
m.write(sys.argv[1])

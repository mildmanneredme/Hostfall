import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('thornbed', 'Skein Thornbed')
m.bone('body', None, (0,0,0), {'kind':'static'})
m.bone('gland', 'body', (0,0,800), {'kind':'pulse','amp':0.08})
spines = [(0,0,0,2600,0),(1,-900,150,2000,-1),(2,900,150,2000,1),(3,-1600,350,1500,-1),(4,1600,350,1500,1)]
for i,x,y,h,sg in spines:
    m.bone(f'sp{i}', 'body', (x*0.6,y,450), {'kind':'sway','amp':0.05+0.01*i,'lag':0.15*i,'axis':'z' if i==0 else 'x','droop':0.1})
m.part('mound','body','#4a3d28', '''  // low mat of roots and lily leaves, the fixed footprint
  mound = sculpt([
    ball([0, 0, 220], d: [4800, 3400, 560]),
    ball([-900, 500, 330], d: [1500, 1200, 420]),
    ball([1000, -400, 330], d: [1600, 1200, 420])
  ], blend: 90, detail: 70)''', tris=240, rough=0.95, material='Roots')
m.part('leaves','body','#4a6a38', '''  // broad leaves over the mat
  leaves = sculpt([
    slab(ellipse(900, 650), 40, on: xy, round: 18, at: [-1500, 400, 520], turn: [0, 8 deg, 0]),
    slab(ellipse(900, 650), 40, on: xy, round: 18, at: [1500, 300, 520], turn: [0, -8 deg, 0]),
    slab(ellipse(800, 600), 40, on: xy, round: 18, at: [-600, -900, 560]),
    slab(ellipse(800, 600), 40, on: xy, round: 18, at: [700, -950, 560])
  ], blend: 12, detail: 40)''', tris=120, rough=0.8)
m.part('gland','gland','#9fd070', '''  // glowing gland bulb at the middle, facing front
  gland = sculpt([ball([0, 300, 900], d: [860, 760, 1180])], blend: 30, detail: 30)''', tris=100, rough=0.25, emissive='#2f4a14')
for i,x,y,h,sg in spines:
    m.part(f'sp{i}', f'sp{i}', '#8a7a58', f'''  // curved thorn spine
  sp{i} = sculpt([limb([[{x*0.6:.0f}, {y}, 450], [{x*0.8:.0f}, {y}, {h*0.55:.0f}], [{x*1.05+sg*250:.0f}, {y}, {h}]], d: [340, 200, 40], blend: 16)], blend: 16, detail: 22)''', tris=60, rough=0.85)
m.write(sys.argv[1])

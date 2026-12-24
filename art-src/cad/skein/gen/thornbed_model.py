import sys; sys.path.insert(0,'/home/user/cad/gen')
from skein_lib import Model
m = Model('thornbed', 'Skein Thornbed')
m.bone('body', None, (0,0,0), {'kind':'static'})
m.bone('gland', 'body', (0,0,800), {'kind':'pulse','amp':0.08})
spines = [(0,0,0,3900,0),(1,-1500,150,3300,1),(2,1500,150,3300,-1),(3,-2700,350,2400,1),(4,2700,350,2400,-1)]
for i,x,y,h,sg in spines:
    m.bone(f'sp{i}', 'body', (x*0.9,y,450), {'kind':'sway','amp':0.05+0.01*i,'lag':0.15*i,'axis':'z' if i==0 else 'x','droop':0.1})
m.part('mound','body','#4a3d28', '''  // low mat of roots and lily leaves, the fixed footprint
  mound = sculpt([
    ball([0, 0, 260], d: [6400, 4000, 700]),
    ball([-1500, 500, 400], d: [2200, 1600, 560]),
    ball([1700, -500, 400], d: [2200, 1600, 560])
  ], blend: 90, detail: 70)''', tris=240, rough=0.95, material='Roots')
m.part('leaves','body','#4a6a38', '''  // broad leaves over the mat
  leaves = sculpt([
    slab(ellipse(1300, 900), 50, on: xy, round: 18, at: [-2300, 500, 650], turn: [0, 8 deg, 0]),
    slab(ellipse(1300, 900), 50, on: xy, round: 18, at: [2300, 400, 650], turn: [0, -8 deg, 0]),
    slab(ellipse(1200, 850), 50, on: xy, round: 18, at: [-1000, -1300, 700]),
    slab(ellipse(1200, 850), 50, on: xy, round: 18, at: [1100, -1350, 700])
  ], blend: 12, detail: 40)''', tris=120, rough=0.8)
m.part('gland','gland','#9fd070', '''  // glowing gland bulb at the middle, facing front
  gland = sculpt([ball([0, 300, 1100], d: [1300, 1150, 1800])], blend: 30, detail: 30)''', tris=100, rough=0.25, emissive='#2f4a14')
for i,x,y,h,sg in spines:
    m.part(f'sp{i}', f'sp{i}', '#8a7a58', f'''  // curved thorn spine
  sp{i} = sculpt([limb([[{x*0.9:.0f}, {y}, 450], [{x*1.1:.0f}, {y}, {h*0.5:.0f}], [{x*0.95+sg*500:.0f}, {y}, {h}]], d: [420, 260, 50], blend: 16)], blend: 16, detail: 22)''', tris=60, rough=0.85)
m.write(sys.argv[1])

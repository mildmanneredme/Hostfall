# Crucible: kiln vessel on a hinged cradle over a buttressed ceramic drum. mm, Z up, faces -y. About 3 m across, 2.7 m tall.
def part(name,mat,col,lines,dens):
    return '\n'.join(['partdown 2',f'part "{name}" {{',f'  material "{mat}" (density: {dens} g/mm3)',f'  color "{col}"','  made by cast']+lines+['  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])','}'])+'\n'
def rev(name,pts,comment):
    return [f'  // {comment}',f'  sketch {name}_profile on xz {{ s = polygon({pts}) }}',f'  {name} = revolve({name}_profile, axis: y)']
# ceramic drum
body=rev('drum',[[0,380],[1150,380],[1210,640],[1130,1150],[960,1650],[960,1730],[0,1730]],'cone-sided drum on the base band')
# dark iron: bands, turntable, four buttress feet
iron=rev('base_band',[[1080,380],[1270,380],[1255,700],[1110,700]],'iron band round the foot of the drum')
iron+=rev('top_ring',[[900,1650],[1020,1650],[1020,1790],[900,1790]],'iron ring under the cradle')
iron+=rev('turntable',[[0,1790],[720,1790],[720,1910],[0,1910]],'turntable the cradle stands on')
for n,(sx,sy) in enumerate([(-1,-1),(1,-1),(-1,1),(1,1)]):
    x0=sx*1050-325
    iron+=[f'  // buttress foot {n}',f'  sketch foot{n}_side on yz({x0}) {{ s = polygon([[{sy*950-350},0],[{sy*950+350},0],[{sy*950+220},800],[{sy*950-220},800]]) }}',f'  foot{n} = extrude(foot{n}_side, 650)']
# bronze cradle: two uprights and the hinge drums
bronze=[]
for n,sx in enumerate([-1,1]):
    x0=sx*760-80
    bronze+=[f'  sketch bracket{n}_plan on yz({x0}) {{ s = polygon([[-260,1900],[260,1900],[200,2520],[-200,2520]]) }}',f'  bracket{n} = extrude(bracket{n}_plan, 160)']
    bronze+=[f'  sketch pin{n}_plan on yz({sx*760-(150 if sx>0 else 150)+ (0 if sx>0 else 0)}) {{ s = circle(d: 340, center: [0, 2400]) }}',f'  pin{n} = extrude(pin{n}_plan, 300)']
# ceramic bowl with a pouring lip toward the front (-y)
bowl=rev('vessel',[[0,2000],[380,2050],[610,2250],[700,2550],[630,2550],[540,2300],[330,2150],[0,2110]],'hollow bowl, open at the top')
bowl+=['  // pouring lip toward the front',
       '  sketch lip_plan on xz(560) { s = polygon([[-260,2490],[260,2490],[180,2610],[-180,2610]]) }',
       '  lip = extrude(lip_plan, 400)']
open('body.part.txt','w').write(part('Crucible drum','Ceramic','#e5d8c0',body,0.0025))
open('iron.part.txt','w').write(part('Crucible iron','Cast iron','#4a4540',iron,0.0072))
open('bronze.part.txt','w').write(part('Crucible cradle','Bronze','#a88438',bronze,0.0085))
open('bowl.part.txt','w').write(part('Crucible bowl','Ceramic','#d8c9b0',bowl,0.0025))

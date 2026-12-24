import math
R=400.0; zc=R*math.sin(math.pi/3)   # across corners 800, across flats 693 mm, standing up, face toward -y
def hexpts(r, cx=0, cz=zc):
    return [[round(cx+r*math.cos(math.radians(a)),1), round(cz+r*math.sin(math.radians(a)),1)] for a in range(0,360,60)]
def part(name,mat,col,lines,dens=0.0025):
    return '\n'.join(['partdown 2',f'part "{name}" {{',f'  material "{mat}" (density: {dens} g/mm3)',f'  color "{col}"','  made by cast']+lines+['  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])','}'])+'\n'
T=118
slab=[ '  // slab spans y -59..59; a smaller front hex gives the chamfered rim',
 f'  sketch slab_plan on xz(-59) {{ s = polygon({hexpts(R)}) }}', f'  slab = extrude(slab_plan, {T})',
 f'  sketch bevel_plan on xz(59) {{ s = polygon({hexpts(R-46)}) }}', '  bevel = extrude(bevel_plan, 14)']
cage=[ f'  sketch ring1_plan on xz(73) {{ s = polygon({hexpts(215)}) - polygon({hexpts(165)}) }}','  ring1 = extrude(ring1_plan, 22)',
 f'  sketch ring2_plan on xz(73) {{ s = polygon({hexpts(150)}) - polygon({hexpts(112)}) }}','  ring2 = extrude(ring2_plan, 34)']
for i in range(6):
    ang=i*60+90; c,sn=math.cos(math.radians(ang)),math.sin(math.radians(ang)); r0,r1,w=215,345,34; px,pz=-sn,c
    pts=[[round(r0*c+w*px,1),round(zc+r0*sn+w*pz,1)],[round(r1*c+w*px,1),round(zc+r1*sn+w*pz,1)],[round(r1*c-w*px,1),round(zc+r1*sn-w*pz,1)],[round(r0*c-w*px,1),round(zc+r0*sn-w*pz,1)]]
    cage+= [f'  sketch spoke{i}_plan on xz(73) {{ s = polygon({pts}) }}', f'  spoke{i} = extrude(spoke{i}_plan, 18)']
crystal=[f'  sketch crystal_plan on xz(73) {{ s = polygon({hexpts(108)}) }}','  crystal = extrude(crystal_plan, 24)']
open('core.part.txt','w').write(part('Core slab','Ceramic','#d9c9a8',slab))
open('cage.part.txt','w').write(part('Core cage','Bronze','#9a7a3a',cage,0.0085))
open('crystal.part.txt','w').write(part('Core crystal','Glass','#ffd890',crystal))

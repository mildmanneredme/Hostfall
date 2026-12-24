# Walking Foundry, deployed: ceramic hull on six crab legs, two stacks at the back, furnace mouth in front. mm, Z up, faces -y.
# About 6 m across the feet, 3.9 m tall.
def part(name,mat,col,lines,dens):
    return '\n'.join(['partdown 2',f'part "{name}" {{',f'  material "{mat}" (density: {dens} g/mm3)',f'  color "{col}"','  made by cast']+lines+['  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])','}'])+'\n'
hull=['  // hull: wide base narrowing to the deck',
 '  sketch hull_plan on xy(1500) { s = rect(3600, 4800, center: [0, 0], corner: 160) }',
 '  hull = extrude(hull_plan, 1500, draft: 28 deg)',
 '  // raised deck block',
 '  sketch deck_plan on xy(2950) { s = rect(1500, 2300, center: [0, -300], corner: 60) }',
 '  deck = extrude(deck_plan, 160)']
iron=['  // underbelly',
 '  sketch belly_plan on xy(1050) { s = rect(3300, 4500, center: [0, 0], corner: 120) }',
 '  belly = extrude(belly_plan, 520)',
 '  // armoured rear block carrying the stacks',
 '  sketch rear_plan on xy(1500) { s = rect(2500, 1000, center: [0, 2300], corner: 40) }',
 '  rear = extrude(rear_plan, 1500)',
 '  // twin stacks',
 '  sketch stackl_plan on xy(2950) { s = circle(d: 560, center: [-420, 2300]) }',
 '  stackl = extrude(stackl_plan, 1000)',
 '  sketch stackr_plan on xy(2950) { s = circle(d: 560, center: [420, 2300]) }',
 '  stackr = extrude(stackr_plan, 1000)']
bronze=[]; glow=[]; legs=[]
rows=[-1600,0,1600]
n=0
for s,sn in ((-1,'l'),(1,'r')):
    for r,yc in enumerate(rows,1):
        t=560; d=-(yc+t/2)
        hx,hz,kx,kz,fx=1650,1450,2350,700,2800
        up=[[s*(hx-300),hz+180],[s*(hx+300),hz+180],[s*(kx+300),kz],[s*(kx-300),kz-60]]
        lo=[[s*(kx-270),kz+80],[s*(kx+270),kz+80],[s*(fx+230),100],[s*(fx-230),100]]
        legs+=[f'  // leg {sn}{r}: upper and lower slabs',
               f'  sketch up{sn}{r}_plan on xz({d}) {{ s = polygon({up}) }}', f'  up{sn}{r} = extrude(up{sn}{r}_plan, {t})',
               f'  sketch lo{sn}{r}_plan on xz({d}) {{ s = polygon({lo}) }}', f'  lo{sn}{r} = extrude(lo{sn}{r}_plan, {t})']
        # knee drum (axis along y) and foot pad
        bronze+=[f'  sketch knee{sn}{r}_plan on xz({-(yc+260)}) {{ s = circle(d: 520, center: [{s*kx}, {kz+40}]) }}',f'  knee{sn}{r} = extrude(knee{sn}{r}_plan, 520)',
                 f'  sketch foot{sn}{r}_plan on xy(0) {{ s = rect(560, 560, center: [{s*fx}, {yc}], corner: 110) }}',f'  foot{sn}{r} = extrude(foot{sn}{r}_plan, 150)']
# furnace mouth: arch on the front of the hull (glow) with a bronze surround
glow=['  // glowing furnace mouth, set into the front slope',
      '  sketch mouth_plan on xz(1960) { s = polygon([[-700,1650],[700,1650],[700,2150],[400,2400],[-400,2400],[-700,2150]]) }',
      '  mouth = extrude(mouth_plan, 170)']
open('hull.part.txt','w').write(part('Foundry hull','Ceramic','#e3d3b4',hull,0.0025))
open('iron.part.txt','w').write(part('Foundry iron','Cast iron','#4c4944',iron,0.0072))
open('legs.part.txt','w').write(part('Foundry legs','Cast iron','#4c4944',legs,0.0072))
open('bronze.part.txt','w').write(part('Foundry bronze','Bronze','#a88438',bronze,0.0085))
open('glow.part.txt','w').write(part('Foundry furnace','Firebrick','#e8861a',glow,0.002))

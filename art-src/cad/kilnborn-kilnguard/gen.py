# Generates kilnguard.part.txt (Partdown). mm, Z up, faces -y.
P={k:[] for k in ('body','uarmL','uarmR','farmL','farmR')}
L=P['body']
def a(s): L.append(s)
def pick(k):
    global L
    L=P[k]
def side(s,n):
    x=lambda v: s*v
    S='L' if s<0 else 'R'
    pick('body')
    # boot sole slab
    a(f'  sketch sole_{n} on xy {{ s = rect(400, 560, center: [{x(450)}, -50], corner: 60) }}')
    a(f'  sole_{n}_x = extrude(sole_{n}, 70)')
    # boot shaft, tapering up
    a(f'  sketch boot_{n} on xy(70) {{ s = rect(380, 360, center: [{x(450)}, 0], corner: 70) }}')
    a(f'  boot_{n}_x = extrude(boot_{n}, 560, draft: 4 deg)')
    # knee hinge drum (axis x)
    a(f'  sketch knee_{n} on yz({x(450)-130 if s>0 else x(450)-130}) {{ s = circle(d: 250, center: [0, 700]) }}')
    a(f'  knee_{n}_x = extrude(knee_{n}, 260)')
    # thigh column
    a(f'  sketch thigh_{n} on xy(700) {{ s = circle(d: 240, center: [{x(450)}, 0]) }}')
    a(f'  thigh_{n}_x = extrude(thigh_{n}, 340)')
    # thigh pad (cloverleaf block)
    a(f'  sketch pad_{n} on xy(950) {{ s = rect(440, 400, center: [{x(430)}, -10], corner: 150) }}')
    a(f'  pad_{n}_x = extrude(pad_{n}, 450, draft: 3 deg)')
    pick('uarm'+S)
    # pauldron
    a(f'  sketch paul_{n} on xy(1810) {{ s = rect(660, 580, center: [{x(590)}, 0], corner: 190) }}')
    a(f'  paul_{n}_x = extrude(paul_{n}, 480, draft: 5 deg)')
    # upper arm bar (slanted slab, plane xz thickened in y)
    a(f'  sketch uarm_{n} on xz(115) {{ s = polygon([[{x(540)}, 1900], [{x(660)}, 1900], [{x(950)}, 1600], [{x(830)}, 1600]]) }}')
    a(f'  uarm_{n}_x = extrude(uarm_{n}, 230)')
    pick('farm'+S)
    # forearm drum
    a(f'  sketch fist_{n} on xy(975) {{ s = circle(d: 555, center: [{x(880)}, 0]) }}')
    a(f'  fist_{n}_x = extrude(fist_{n}, 690)')
    # elbow barrel (axis x), so the forearm keeps contact with the upper arm when the elbow bends
    a(f'  sketch elbow_{n} on yz({x(880)-150}) {{ s = circle(d: 420, center: [0, 1650]) }}')
    a(f'  elbow_{n}_x = extrude(elbow_{n}, 300)')
    pick('uarm'+S)
    # shoulder ball under the pauldron
    a(f'  sketch shoulder_{n} on yz({x(600)-120}) {{ s = circle(d: 360, center: [0, 1880]) }}')
    a(f'  shoulder_{n}_x = extrude(shoulder_{n}, 240)')
side(-1,'l'); side(1,'r')
pick('body')
# pelvis, waist, chest, neck, core crystal
a('  sketch pelvis on xy(1030) { s = rect(560, 480, center: [0, 0], corner: 90) }')
a('  pelvis_x = extrude(pelvis, 230)')
a('  sketch waist on xy(1240) { s = rect(420, 330, center: [0, 0], corner: 60) }')
a('  waist_x = extrude(waist, 300)')
a('  sketch chest on xy(1520) { s = rect(880, 520, center: [0, 0], corner: 150) }')
a('  chest_x = extrude(chest, 820, draft: 3 deg)')
a('  sketch neck on xy(2330) { s = circle(d: 330, center: [0, 0]) }')
a('  neck_x = extrude(neck, 90)')
a('  sketch core on xz(230) { s = ngon(5, across: 300, center: [0, 1900]) }')
a('  core_x = extrude(core, 70)')
names={'body':'kilnguard','uarmL':'uarml','uarmR':'uarmr','farmL':'farml','farmR':'farmr'}
for k,f in names.items():
    out=['partdown 2',f'part "Kilnguard {k}" {{','  material "Ceramic" (density: 0.0025 g/mm3)','  color "#d9cdb4"','  made by cast']+P[k]+['  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])','}']
    open(f'{f}.part.txt','w').write('\n'.join(out)+'\n')

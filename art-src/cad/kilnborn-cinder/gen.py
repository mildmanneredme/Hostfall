import sys; sys.path.insert(0,'..')
from kilnborn_common import *
# Cinder: hovering scout drone, bullet body with two side fins and a dorsal fin. About 1.4 m long, 0.8 m wide.
body = rev('shell',[(0,-700),(150,-650),(330,-420),(420,0),(400,300),(300,620),(0,680)],'bullet-shaped ceramic shell')
# revolve about a vertical axis would stand it up; the shell is turned lengthwise by sketching on xy and revolving about y
body = ['  // bullet-shaped ceramic shell, axis along y, centre 600 mm up',
        '  sketch shell_profile on xy(600) { s = polygon([[0, -700], [150, -650], [330, -420], [420, 0], [400, 300], [300, 620], [0, 680]]) }',
        '  shell = revolve(shell_profile, axis: y)']
bronze = xyslab('finl',[[-380,-150],[-720,-260],[-720,-40],[-380,130]],565,70,'side fin, left') \
       + xyslab('finr',[[380,-150],[720,-260],[720,-40],[380,130]],565,70,'side fin, right') \
       + yzslab('find',[[-260,990],[300,990],[120,1380],[-60,1380]],0,100,'dorsal fin') \
       + yzslab('vent',[[330,320],[700,320],[700,820],[330,820]],0,420,'rear vent frame')
glow = post('eye',0,-640,600,300,60,'')
# eye disc on the nose: a short post along z would be wrong; use a small slab facing front
glow = ['  // glowing eye on the nose', '  sketch eye_plan on xz(660) { s = circle(d: 260, center: [0, 600]) }', '  eye = extrude(eye_plan, 80)']
ring = ['  // dark iron ring round the eye', '  sketch ring_plan on xz(640) { s = circle(d: 420, center: [0, 600]) }', '  ring = extrude(ring_plan, 60)']
rust = []
for s in (-1,1):
    rust += yzslab('stripe'+('L' if s<0 else 'R'),[[-380,640],[200,760],[330,700],[330,520],[-300,520]],s*405,40,'rust stripe')
open('shell.part.txt','w').write(part('Cinder shell','Ceramic','#e3d3b4',body,0.0025))
open('bronze.part.txt','w').write(part('Cinder fins','Bronze','#a88438',bronze,0.0085))
open('glow.part.txt','w').write(part('Cinder eye','Glass','#f0a020',glow,0.0025))
open('iron.part.txt','w').write(part('Cinder ring','Cast iron','#3c372f',ring,0.0072))
open('rust.part.txt','w').write(part('Cinder stripes','Ceramic','#b0573a',rust,0.0025))

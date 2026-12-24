import sys; sys.path.insert(0,'..')
from kilnborn_common import *
# Arbalest: vase-bodied biped with a venting neck. Built WITHOUT its lance: the lance is a separate prop from the game's kit.
# About 2.2 m tall. Body ceramic, legs ceramic boots over bronze struts, bronze foot plates.
cer = rev('vase',[(0,690),(280,690),(295,850),(300,1300),(200,1700),(140,1840),(150,2060),(190,2150),(130,2160),(0,2100)],'vase body with a flared vent rim')
bronze=[]; iron=[]; glow=[]
for s,sn in ((-1,'L'),(1,'R')):
    x=s*290
    bronze += post(f'strut{sn}',x,0,380,170,320,'bronze upper leg strut')
    cer += rev(f'boot{sn}',[(0,120),(220,120),(130,420),(0,420)],'flared ceramic boot',cx=x)
    bronze += block(f'plate{sn}',x,-30,0,440,620,120,40,'foot plate')
bronze += block('socket',-330,-150,1050,110,140,300,20,'fixed lance socket bracket on the chest (the lance itself is a game prop)')
bronze += post('hatchring',330,0,0,10,10) if False else []
bronze += ['  // round hatch ring on the right side', '  sketch hatch_ring on yz(280) { s = circle(d: 400, center: [0, 1100]) - circle(d: 300, center: [0, 1100]) }', '  hatchr = extrude(hatch_ring, 70)']
glow += ['  // glowing slot down the front', '  sketch slot_plan on xz(285) { s = slot(from: [0, 1000], to: [0, 1550], width: 70) }', '  slot_x = extrude(slot_plan, 50)']
open('body.part.txt','w').write(part('Arbalest body','Ceramic','#e8dcc4',cer,0.0025))
open('bronze.part.txt','w').write(part('Arbalest bronze','Bronze','#a88438',bronze,0.0085))
open('glow.part.txt','w').write(part('Arbalest glow','Glass','#f0a020',glow,0.0025))

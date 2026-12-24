import json
legs = {'F': ((560,520,600),(980,600,820)), 'M': ((600,-20,600),(1040,-20,820)), 'R': ((520,-560,600),(940,-680,820))}
phase = {('L','F'):0,('R','M'):0,('L','R'):0,('R','F'):0.5,('L','M'):0.5,('R','R'):0.5}
bones = {'body': {'parent': None, 'pivot': [0,0,640], 'motion': {'kind':'body','bob':0.025,'roll':0.03,'rear':0.3,'lunge':0.35}},
         'mane': {'parent':'body','pivot':[0,-650,1080],'motion':{'kind':'sway','amp':0.18,'lag':0.25,'axis':'x','droop':0.5}},
         'frill': {'parent':'body','pivot':[0,1000,300],'motion':{'kind':'sway','amp':0.1,'lag':0.1,'axis':'x','droop':-0.4}}}
parts = [
 dict(file='shell.stl',name='shell',bone='body',color='#8f8272',roughness=0.85,tris=170,crease=40,error=0.08),
 dict(file='lateral.stl',name='lateral',bone='body',color='#7d7163',roughness=0.85,tris=70,crease=40,error=0.08),
 dict(file='core.stl',name='core',bone='body',color='#5e6a39',roughness=0.9,tris=50,crease=50,error=0.08),
 dict(file='frill.stl',name='frill',bone='frill',color='#aab98b',roughness=0.8,tris=64,crease=50,error=0.08),
 dict(file='mane.stl',name='mane',bone='mane',color='#7e7a30',roughness=0.9,tris=170,crease=60,error=0.08),
]
for s,sg in (('L',-1),('R',1)):
    for k,(h,kn) in legs.items():
        H=[sg*h[0],h[1],h[2]]; K=[sg*kn[0],kn[1],kn[2]]
        front = k=='F'
        base=dict(kind='leg',side=sg,phase=phase[(s,k)],front=front,swing=0.5,lift=0.95,knee=1.25)
        bones[f'up{s}{k}']={'parent':'body','pivot':H,'motion':{**base,'seg':0}}
        bones[f'lo{s}{k}']={'parent':f'up{s}{k}','pivot':K,'motion':{**base,'seg':1,'foot':True}}
        parts.append(dict(file=f'up{s}{k}.stl',name=f'up{s}{k}',bone=f'up{s}{k}',color='#85796a',roughness=0.85,tris=34,crease=45,error=0.08))
        parts.append(dict(file=f'kn{s}{k}.stl',name=f'kn{s}{k}',bone=f'lo{s}{k}',color='#3fa890',roughness=0.5,tris=18,crease=60,error=0.08))
        parts.append(dict(file=f'lo{s}{k}.stl',name=f'lo{s}{k}',bone=f'lo{s}{k}',color='#6f6558',roughness=0.85,tris=40,crease=45,error=0.08))
json.dump({'name':'Skein Threadling','rig':'creature-v1','bones':bones,'parts':parts},open('/home/user/cad/4fb23ad0/stl/rig.json','w'),indent=1)
print(' '.join(p['name'] for p in parts))

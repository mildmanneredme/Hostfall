import json,os,math
OUT='.'
K=0.258
def S(p): return [round(-(p[0]-1150)/K), round((492-p[1])/K)]
def pts(l): return [S(p) for p in l]
hdr=lambda n,m,c:f'partdown 2\npart "{n}" {{\n  material "{m}" (density: 0.001 g/mm3)\n  color "{c}"\n  made by laser\n\n'
ftr='\n  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])\n}\n'
def prism(name,l,xc,w): return f'  sketch {name}_s on yz({round(xc-w/2)}) {{ {name} = polygon({json.dumps(pts(l))}) }}\n  {name}_b = extrude({name}_s, {w})\n'
def both(name,l,xc,w): return prism(name+'_l',l,-xc,w)+prism(name+'_r',l,xc,w)
parts={}
def part(f,t,m,c,b): parts[f]=hdr(t,m,c)+b+ftr
roll=[(1095+22*math.cos(a*math.pi/4),212+22*math.sin(a*math.pi/4)) for a in range(8)]
part('skin','Fusilier skin','Skin','#b98e72',
  prism('head',[(1130,62),(1170,62),(1176,80),(1170,95),(1135,95)],0,170)+
  both('hand',[(1182,198),(1210,198),(1212,226),(1186,230)],245,90))
part('coat','Fusilier coat','Wool','#c9b48f',
  prism('chest',[(1103,108),(1184,108),(1190,150),(1186,230),(1102,230)],0,380)+
  prism('skirt',[(1100,225),(1190,225),(1198,372),(1096,372)],0,540)+
  prism('collar',[(1132,92),(1168,92),(1172,112),(1130,112)],0,150)+
  both('sleeve',[(1128,118),(1176,118),(1182,170),(1140,200),(1120,170)],265,150)+
  both('fore',[(1138,172),(1186,170),(1198,215),(1150,222)],245,120))
part('maroon','Fusilier maroon','Wool','#7a2d33',
  prism('tabard',[(1186,118),(1196,118),(1201,365),(1192,365)],0,400)+
  both('pad',[(1098,100),(1180,100),(1180,125),(1098,150)],186,175))
part('slate','Fusilier slate','Cloth','#4a5160',
  prism('crown',[(1122,50),(1126,22),(1150,16),(1172,22),(1176,52)],0,210)+
  prism('brim',[(1102,70),(1192,70),(1192,78),(1102,78)],0,320)+
  prism('hem',[(1096,350),(1200,350),(1200,372),(1096,372)],0,560)+
  both('cuff',[(1168,172),(1196,168),(1200,198),(1172,205)],245,130)+
  both('pouch',[(1095,235),(1125,235),(1125,290),(1095,290)],130,90))
part('brown','Fusilier leather','Leather','#4a3c34',
  prism('belt',[(1102,200),(1188,200),(1188,212),(1102,212)],0,400)+
  prism('roll',roll,0,440)+
  both('trouser',[(1115,300),(1178,300),(1182,372),(1182,420),(1118,420)],150,213)+
  both('boot',[(1120,418),(1158,418),(1162,452),(1200,478),(1196,490),(1118,490)],160,165))
part('teal','Fusilier canteen','Cloth','#2f5d62',prism('canteen',[(1176,205),(1192,205),(1192,235),(1176,235)],178,80))
names=list(parts)
for f in os.listdir(OUT):
    if f.endswith('.part.txt'): os.remove(f'{OUT}/{f}')
for n,t in parts.items(): open(f'{OUT}/{n}.part.txt','w').write(t)
asm='partdown 2\nassembly "Halden Fusilier" {\n'+''.join(f'  use {n} = part("{n}.part")\n' for n in names)
asm+=''.join(f'  joint j{i} = fixed({names[0]}.origin, {n}.origin, same_way: true)\n' for i,n in enumerate(names[1:],1))+'}\n'
open(f'{OUT}/main.asm.txt','w').write(asm)
g=json.load(open(f'{OUT}/game-export.json')); g['parts']=[p for p in g['parts'] if p['name']!='wood']
for p in g['parts']: p['tris']=3000
json.dump(g,open(f'{OUT}/game-export.json','w'),indent=2)
c=json.load(open(f'{OUT}/sheet-projection.json')); c['swatches'].pop('wood',None); c['flat']=['teal','brown']; c['side']['dir']=1
json.dump(c,open(f'{OUT}/sheet-projection.json','w'),indent=2)
r=json.load(open(f'{OUT}/rig-spec.json'))
for s in 'LR': r['pivots']['shin'+s][1]=0.42; r['pivots']['foot'+s][1]=0.14
r['rules']=[
 {"bone":"head","y":[1.54,9]},
 {"bone":"uArm","sided":True,"y":[1.2,1.6],"ax":[0.2,9]},
 {"bone":"fArm","sided":True,"y":[1.0,1.2],"ax":[0.2,9]},
 {"part":"brown","bone":"thigh","sided":True,"y":[0.42,0.95],"ax":[0.09,9]},
 {"bone":"shin","sided":True,"y":[0.14,0.42],"ax":[0.09,9]},
 {"bone":"foot","sided":True,"y":[-1,0.14],"ax":[0.09,9]},
 {"bone":"chest","y":[1.15,9]},{"bone":"spine","y":[0.95,1.15]},{"bone":"hips","y":[0,0.95]}]
json.dump(r,open(f'{OUT}/rig-spec.json','w'),indent=2)
print(names)

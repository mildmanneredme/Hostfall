import json,os
OUT='.'
K=0.265
def S(p): return [round(-(p[0]-1150)/K), round((487-p[1])/K)]
def pts(l): return [S(p) for p in l]
hdr=lambda n,m,c:f'partdown 2\npart "{n}" {{\n  material "{m}" (density: 0.001 g/mm3)\n  color "{c}"\n  made by laser\n\n'
ftr='\n  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])\n}\n'
def prism(name,l,xc,w):
    return f'  sketch {name}_s on yz({round(xc-w/2)}) {{ {name} = polygon({json.dumps(pts(l))}) }}\n  {name}_b = extrude({name}_s, {w})\n'
def both(name,l,xc,w): return prism(name+'_l',l,-xc,w)+prism(name+'_r',l,xc,w)
parts={}
def part(f,t,m,c,b): parts[f]=hdr(t,m,c)+b+ftr
part('skin','Warden skin','Skin','#b98a6a',
  prism('head',[(1136,33),(1176,33),(1188,52),(1190,64),(1180,82),(1140,84),(1130,60)],0,170)+
  prism('neck',[(1146,82),(1174,82),(1176,96),(1146,96)],0,110)+
  both('hand',[(1136,236),(1166,236),(1170,262),(1138,272)],333,80))
part('helm','Warden helm','Steel','#777a82',
  prism('dome',[(1122,50),(1128,28),(1148,12),(1170,16),(1186,32),(1192,48)],0,215)+
  prism('brim',[(1112,47),(1197,47),(1197,56),(1112,56)],0,250)+
  prism('crest',[(1130,12),(1176,12),(1180,22),(1130,22)],0,24))
part('cloth','Warden quilting','Quilted cloth','#d9c9a0',
  prism('torso',[(1106,92),(1182,92),(1190,112),(1188,170),(1194,260),(1104,260)],0,360)+
  both('sleeve',[(1128,86),(1172,86),(1178,128),(1172,170),(1132,170),(1124,128)],245,150)+
  prism('collar',[(1140,76),(1180,76),(1182,96),(1140,96)],0,150))
part('maroon','Warden maroon cloth','Wool','#7a2e34',
  prism('skirt',[(1103,255),(1197,255),(1197,316),(1102,316)],0,520)+
  both('shoulder',[(1124,80),(1176,80),(1176,102),(1124,104)],205,170)+
  both('cuff',[(1136,168),(1176,168),(1176,184),(1136,184)],285,130)+
  prism('shplate',[(1081,78),(1101,78),(1101,316),(1081,316)],0,440))
part('trouser','Warden trousers','Wool','#3a3a40',
  both('thigh',[(1112,258),(1184,258),(1186,330),(1192,370),(1114,370)],190,170)+
  prism('hip',[(1108,250),(1190,250),(1190,270),(1108,270)],0,200))
part('steel','Warden steel','Steel','#777a82',
  both('greave',[(1113,372),(1191,368),(1180,456),(1115,456)],195,150)+
  both('knee',[(1166,360),(1197,368),(1194,398),(1166,400)],195,130)+
  both('bracer',[(1138,180),(1176,180),(1174,236),(1140,236)],322,110)+
  prism('sh_top',[(1078,70),(1104,70),(1104,80),(1078,80)],0,520)+
  prism('sh_bot',[(1078,318),(1104,318),(1104,328),(1078,328)],0,520)+
  both('sh_side',[(1078,72),(1104,72),(1104,328),(1078,328)],255,20))
part('leather','Warden leather','Leather','#5a3c28',
  both('boot',[(1112,452),(1182,452),(1194,470),(1202,484),(1116,487)],195,135)+
  prism('belt',[(1103,190),(1198,190),(1198,203),(1103,203)],0,430)+
  prism('pouch',[(1172,198),(1203,198),(1203,228),(1172,228)],-205,80))
part('brass','Warden brass','Brass','#b08a45',
  prism('boss',[(1070,150),(1081,150),(1081,215),(1070,215)],0,110)+
  prism('buckle',[(1192,190),(1202,190),(1202,203),(1192,203)],0,50))
names=list(parts)
for f in os.listdir(OUT):
    if f.endswith('.part.txt'): os.remove(f'{OUT}/{f}')
for n,t in parts.items(): open(f'{OUT}/{n}.part.txt','w').write(t)
asm='partdown 2\nassembly "Halden Warden" {\n'+''.join(f'  use {n} = part("{n}.part")\n' for n in names)
asm+=''.join(f'  joint j{i} = fixed({names[0]}.origin, {n}.origin, same_way: true)\n' for i,n in enumerate(names[1:],1))+'}\n'
open(f'{OUT}/main.asm.txt','w').write(asm)
print(names)

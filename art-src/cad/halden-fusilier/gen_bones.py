"""Halden Fusilier, one closed CAD part per bone. Traced from the sheet's side panel (px) and front widths (mm). Run from this folder.
The coat skirt and tabard hem are split in two halves that ride the thigh bones, so the coat swings with the legs instead of shearing."""
import sys, json, math
sys.path.insert(0, '../lib')
from bones import Model, write

m = Model('Halden Fusilier', 1150, 492, 0.258)
B = m.bone
B('head', 'Hat and face', '#4a5160', 120, group='slate')
B('chest', 'Wool coat', '#c9b48f', 90, group='coat')
B('spine', 'Wool coat', '#c9b48f', 50, group='coat')
B('hips', 'Wool coat', '#c9b48f', 60, group='coat')
for s in 'LR':
    B('uArm' + s, 'Wool coat', '#c9b48f', 40, group='coat')
    B('fArm' + s, 'Wool and skin', '#c9b48f', 50, group='coat')
    B('thigh' + s, 'Wool and leather', '#4a3c34', 60, group='brown')
    B('shin' + s, 'Leather', '#4a3c34', 36, group='brown')
    B('foot' + s, 'Leather', '#4a3c34', 30, group='brown')
roll = [(1095 + 22 * math.cos(a * math.pi / 4), 212 + 22 * math.sin(a * math.pi / 4)) for a in range(8)]

m.prism('head', [(1130,62),(1170,62),(1176,80),(1170,95),(1135,95)], 0, 170)
m.prism('head', [(1146,92),(1170,92),(1172,112),(1146,112)], 0, 110)                       # neck
m.prism('head', [(1122,50),(1126,22),(1150,16),(1172,22),(1176,52)], 0, 210)               # crown
m.prism('head', [(1102,70),(1192,70),(1192,78),(1102,78)], 0, 320)                         # brim
m.prism('chest', [(1103,108),(1184,108),(1190,150),(1188,214),(1102,214)], 0, 380)
m.prism('chest', [(1132,92),(1168,92),(1172,112),(1130,112)], 0, 150)                      # collar
m.prism('chest', roll, 0, 440)                                                              # bedroll
m.prism('chest', [(1186,118),(1196,118),(1197,222),(1187,222)], 0, 400)                    # tabard upper
m.prism('spine', [(1102,200),(1188,200),(1194,262),(1100,262)], 0, 380)
m.prism('spine', [(1102,200),(1188,200),(1188,212),(1102,212)], 0, 400)                    # belt
m.prism('hips', [(1100,250),(1192,250),(1196,300),(1098,300)], 0, 540)                     # upper skirt
m.prism('hips', [(1176,205),(1192,205),(1192,235),(1176,235)], 178, 80)                    # canteen
m.prism('hips', [(1186,216),(1198,216),(1200,300),(1190,300)], 0, 400)                      # tabard to the knee, upper part
m.pair('uArm', [(1128,118),(1176,118),(1182,170),(1146,214),(1120,170)], 265, 150)        # sleeve
m.pair('uArm', [(1098,100),(1180,100),(1180,125),(1098,150)], 186, 175)                    # shoulder pad
m.pair('fArm', [(1138,172),(1186,170),(1198,215),(1150,222)], 245, 120)                    # forearm
m.pair('fArm', [(1168,172),(1196,168),(1200,198),(1172,205)], 245, 130)                    # cuff
m.pair('fArm', [(1182,198),(1210,198),(1212,226),(1186,230)], 245, 90)                     # hand
# coat skirt and tabard hem ride the thigh bones; trouser thigh; pouch
m.pair('thigh', [(1100,262),(1190,262),(1198,372),(1096,372)], 140, 270)
m.pair('thigh', [(1096,350),(1200,350),(1200,372),(1096,372)], 140, 280)
m.pair('thigh', [(1190,296),(1200,296),(1201,365),(1192,365)], 100, 200)
m.pair('thigh', [(1095,235),(1125,235),(1125,290),(1095,290)], 130, 90)                    # pouch
m.pair('thigh', [(1115,262),(1178,262),(1182,372),(1182,396),(1118,396)], 150, 213)
m.pair('shin', [(1115,380),(1178,380),(1182,420),(1160,462),(1120,462)], 150, 213)
m.pair('foot', [(1120,448),(1158,448),(1162,452),(1200,478),(1196,490),(1118,490)], 160, 165)

write(m, '.')
c = json.load(open('sheet-projection.json'))
c['flat'] = ['teal', 'brown']
json.dump(c, open('sheet-projection.json', 'w'), indent=2)

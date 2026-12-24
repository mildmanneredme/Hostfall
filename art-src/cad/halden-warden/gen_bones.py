"""Halden Warden, one closed CAD part per bone, traced from the sheet's side panel (px) and front widths (mm). Run from this folder."""
import sys, json
sys.path.insert(0, '../lib')
from bones import Model, write

m = Model('Halden Warden', 1150, 487, 0.265)
B = m.bone
B('head', 'Skin and steel', '#b98a6a', 150, group='helm')
B('chest', 'Quilted cloth', '#d9c9a0', 90, group='cloth')
B('spine', 'Quilted cloth', '#d9c9a0', 40, group='cloth')
B('hips', 'Wool', '#7a2e34', 70, group='maroon')
for s in 'LR':
    B('uArm' + s, 'Quilted cloth', '#d9c9a0', 36, group='cloth')
    B('fArm' + s, 'Steel', '#777a82', 40, group='steel')
    B('thigh' + s, 'Wool', '#3a3a40', 30, 0.95, group='trouser')
    B('shin' + s, 'Steel', '#777a82', 40, 0.4, group='steel')
    B('foot' + s, 'Leather', '#5a3c28', 30, group='leather')
B('shield', 'Maroon shield', '#7a2e34', 70, group='shield')

# head: face, neck, helm dome, brim, crest
m.prism('head', [(1136,33),(1176,33),(1188,52),(1190,64),(1180,82),(1140,84),(1130,60)], 0, 170)
m.prism('head', [(1146,80),(1174,80),(1176,98),(1146,98)], 0, 110)
m.prism('head', [(1122,50),(1128,28),(1148,12),(1170,16),(1186,32),(1192,48)], 0, 215)
m.prism('head', [(1112,47),(1197,47),(1197,56),(1112,56)], 0, 250)
m.prism('head', [(1130,12),(1176,12),(1180,22),(1130,22)], 0, 24)
# chest: upper torso and collar, down to a little below the spine pivot so the two overlap
m.prism('chest', [(1106,92),(1182,92),(1190,112),(1188,170),(1190,214),(1104,214)], 0, 360)
m.prism('chest', [(1140,76),(1180,76),(1182,96),(1140,96)], 0, 150)
# spine: lower coat, up into the chest
m.prism('spine', [(1104,196),(1190,196),(1194,262),(1104,262)], 0, 360)
m.prism('spine', [(1103,190),(1198,190),(1198,203),(1103,203)], 0, 430)      # belt
m.prism('spine', [(1192,190),(1202,190),(1202,203),(1192,203)], 0, 50)        # buckle
# hips: skirt and hip block
m.prism('hips', [(1103,252),(1197,252),(1197,316),(1102,316)], 0, 520)
m.prism('hips', [(1108,244),(1190,244),(1190,272),(1108,272)], 0, 300)
m.prism('hips', [(1172,198),(1203,198),(1203,228),(1172,228)], -205, 80)      # pouch
# arms: sleeve and shoulder pad on the upper arm, cuff, bracer and hand on the forearm; the elbow (py 174) sits inside both
m.pair('uArm', [(1128,84),(1172,84),(1178,128),(1172,186),(1132,186),(1124,128)], 245, 150)
m.pair('uArm', [(1124,80),(1176,80),(1176,102),(1124,104)], 205, 170)
m.pair('fArm', [(1136,160),(1176,160),(1176,184),(1136,184)], 285, 130)       # cuff, top inside the sleeve
m.pair('fArm', [(1138,178),(1176,178),(1174,236),(1140,236)], 322, 110)       # bracer
m.pair('fArm', [(1136,230),(1166,230),(1170,268),(1138,268)], 333, 80)        # hand
# legs: thigh up inside the hip block, shin with knee plate and greave, boot
m.pair('thigh', [(1112,238),(1168,238),(1170,330),(1172,378),(1114,378)], 190, 170)
m.pair('shin', [(1114,366),(1166,366),(1164,462),(1117,462)], 195, 150)
m.pair('shin', [(1148,358),(1176,366),(1174,398),(1148,400)], 195, 130)       # knee
m.pair('foot', [(1112,446),(1182,446),(1194,470),(1202,484),(1116,487)], 195, 135)
# shield: plate, rim and boss
m.prism('shield', [(1081,78),(1101,78),(1101,316),(1081,316)], 0, 440)
m.prism('shield', [(1078,70),(1104,70),(1104,80),(1078,80)], 0, 520)
m.prism('shield', [(1078,318),(1104,318),(1104,328),(1078,328)], 0, 520)
m.prism('shield', [(1078,72),(1104,72),(1104,328),(1078,328)], 255, 20)
m.prism('shield', [(1078,72),(1104,72),(1104,328),(1078,328)], -255, 20)
m.prism('shield', [(1070,150),(1081,150),(1081,215),(1070,215)], 0, 110)

write(m, '.' if len(sys.argv) < 2 else sys.argv[1])

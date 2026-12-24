"""Halden Ensign, one closed CAD part per bone, traced from the sheet's side panel (px) and front widths (mm). Run from this folder.
The pole, banner and the arm that holds them are chest parts, so the banner stays upright while the free (right) arm swings."""
import sys, json
sys.path.insert(0, '../lib')
from bones import Model, write

m = Model('Halden Ensign', 1128, 490, 0.2386)
B = m.bone
B('head', 'Skin and cap', '#d8c8a4', 100, group='cream')
B('chest', 'Wool', '#d8c8a4', 190, group='cream')
B('pole', 'Pole', '#3e4652', 40, group='iron', rig='chest')
B('banner', 'Banner', '#d8c8a4', 60, group='cream', rig='chest')
B('spine', 'Wool', '#d8c8a4', 36, group='cream')
B('hips', 'Wool', '#d8c8a4', 70, group='cream')
B('uArmR', 'Wool', '#d8c8a4', 36, group='cream')
B('fArmR', 'Wool', '#d8c8a4', 50, group='cream')
for s in 'LR':
    B('thigh' + s, 'Wool', '#d8c8a4', 48, group='cream')
    B('shin' + s, 'Boots', '#3e4652', 44, group='trim')
    B('foot' + s, 'Boots', '#3e4652', 32, group='trim')

# head: face, collar, cap
m.prism('head', [(1113,100),(1154,98),(1160,108),(1158,122),(1146,134),(1116,134),(1112,115)], 0, 160)
m.prism('head', [(1114,124),(1152,124),(1154,152),(1112,152)], 0, 150)
m.prism('head', [(1112,72),(1150,68),(1156,92),(1112,94)], 0, 176)
m.prism('head', [(1104,88),(1162,86),(1164,97),(1106,98)], 0, 218)
# chest: shoulder cape, torso, and the left arm that holds the pole (sleeve, forearm forward, hand)
m.prism('chest', [(1097,148),(1150,142),(1156,170),(1152,200),(1100,196),(1096,160)], 0, 465)
m.prism('chest', [(1106,150),(1156,150),(1160,185),(1158,232),(1104,232)], 0, 350)
m.prism('chest', [(1110,188),(1146,188),(1148,240),(1112,240)], 222, 135)
m.prism('chest', [(1126,205),(1178,205),(1182,234),(1128,238)], 250, 105)
m.prism('chest', [(1170,208),(1196,208),(1198,238),(1172,240)], 277, 92)
# pole (a vertical rod), banner with its crossbar
m.prism('pole', [(1181,12),(1192,12),(1192,484),(1181,484)], 277, 33)
m.prism('pole', [(1176,14),(1196,14),(1196,30),(1176,30)], 277, 80)
m.prism('banner', [(1180,32),(1190,32),(1190,176),(1180,176)], 385, 215)
# spine: lower torso and belt; hips: belt skirt and pouch
m.prism('spine', [(1106,196),(1157,196),(1158,240),(1104,240)], 0, 335)
m.prism('spine', [(1104,222),(1160,222),(1160,238),(1104,238)], 0, 350)
m.prism('hips', [(1100,236),(1158,236),(1161,302),(1096,302)], 0, 400)
m.prism('hips', [(1136,236),(1160,236),(1160,276),(1136,276)], -205, 80)
# free arm: sleeve with cuff, hand; the elbow (py 252) sits inside both
m.prism('uArmR', [(1108,186),(1148,186),(1149,262),(1110,262)], -218, 122)
m.prism('fArmR', [(1107,244),(1148,244),(1148,280),(1108,280)], -218, 132)
m.prism('fArmR', [(1124,276),(1150,276),(1152,305),(1124,308)], -218, 90)
# thighs: trouser, coat-tail halves that ride the thigh
for s, xc in (('L', 150), ('R', -150)):
    m.prism('thigh' + s, [(1112,258),(1152,258),(1155,330),(1154,396),(1108,396)], xc, 190)
    m.prism('thigh' + s, [(1094,296),(1160,296),(1161,346),(1090,346),(1094,330)], xc * 0.66, 200)
    m.prism('shin' + s, [(1110,378),(1152,378),(1152,400),(1150,462),(1112,462)], xc, 138)
    m.prism('shin' + s, [(1104,374),(1153,374),(1153,398),(1104,398)], xc, 165)
    m.prism('foot' + s, [(1112,448),(1150,448),(1152,466),(1190,478),(1192,488),(1112,489)], xc, 142)

write(m, '.')
r = json.load(open('rig-spec.json'))
r['pivots'].update({'uArmL': [-0.21, 1.38, 0], 'uArmR': [0.21, 1.38, 0], 'fArmL': [-0.215, 1.0, 0], 'fArmR': [0.215, 1.0, 0],
                    'shinL': [-0.1, 0.48, 0], 'shinR': [0.1, 0.48, 0], 'footL': [-0.1, 0.117, 0], 'footR': [0.1, 0.117, 0],
                    'head': [0, 1.5, 0], 'chest': [0, 1.2, 0]})
json.dump(r, open('rig-spec.json', 'w'), indent=2)
c = json.load(open('sheet-projection.json'))
c['side']['dir'] = 1
c['front']['cx'] = 352
c['flat'] = ['iron', 'brass', 'trim', 'teal']
json.dump(c, open('sheet-projection.json', 'w'), indent=2)

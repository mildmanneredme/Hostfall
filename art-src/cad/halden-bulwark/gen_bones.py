"""Halden Bulwark walker, traced from the sheet's side panel (px) and front widths (mm); hull parts and one closed part per leg segment
so the legs can bend without cutting anything. Run from this folder. The figure faces left in the side panel (facing -1)."""
import sys, json
sys.path.insert(0, '../lib')
from bones import Model, write

m = Model('Halden Bulwark', 1180, 482, 0.1138, facing=-1)
B = m.bone
B('hullStone', 'Stone', '#c9b690', 220, group='stone', rig='body')
B('hullSlate', 'Iron plate', '#4b5160', 200, group='slate', rig='body')
for s in 'LR':
    B('thigh' + s, 'Iron plate', '#4b5160', 60, group='legslate')
    B('shin' + s, 'Stone and iron', '#c9b690', 70, group='legstone')
    B('foot' + s, 'Iron', '#3a3b40', 66, group='foot')

# hull: stone band and nose, side pods; slate hip roof (three steps), belly
m.prism('hullStone', [(1030,160),(1265,160),(1265,250),(1100,250),(1030,225)], 0, 3160)
m.prism('hullStone', [(950,160),(1035,160),(1035,262),(965,262),(950,240)], 0, 3000)         # nose
m.prism('hullStone', [(1100,155),(1240,155),(1240,225),(1100,225)], 0, 4400)                  # side pods
m.prism('hullStone', [(1100,48),(1250,48),(1250,72),(1100,72)], 0, 1800)                      # deck
m.prism('hullSlate', [(1030,135),(1262,135),(1262,158),(1050,158)], 0, 4440)                  # lower roof
m.prism('hullSlate', [(1070,96),(1250,96),(1262,136),(1050,136)], 0, 3000)                    # middle roof
m.prism('hullSlate', [(1100,68),(1250,68),(1250,98),(1090,98)], 0, 1800)                      # top roof
m.prism('hullSlate', [(1095,222),(1262,222),(1262,256),(1100,256)], 0, 2800)                  # belly
# legs: hip drum and thigh; shin with its stone block and knee; foot with ankle block
for s, xc in (('L', 1190), ('R', -1190)):
    m.prism('thigh' + s, [(1160,214),(1240,214),(1252,260),(1236,302),(1190,326),(1126,342),(1092,326),(1100,288),(1150,262)], xc, 1150)
    m.prism('thigh' + s, [(1150,212),(1246,212),(1250,260),(1198,308),(1150,300)], xc, 1560)   # hip drum, wider than the leg
    m.prism('shin' + s, [(1090,322),(1170,318),(1216,372),(1218,430),(1130,448),(1090,422)], xc, 1300)
    m.prism('shin' + s, [(1115,336),(1190,336),(1205,412),(1130,420)], xc, 1480)               # stone block, proud of the leg
    m.prism('foot' + s, [(1050,464),(1100,430),(1230,432),(1268,452),(1268,482),(1050,482)], xc, 1400)
    m.prism('foot' + s, [(1120,414),(1216,414),(1216,454),(1120,454)], xc, 1100)              # ankle block

write(m, '.')
r = json.load(open('rig-spec.json'))
for s, sx in (('L', -1.19), ('R', 1.19)):
    r['bones']['thigh' + s]['pivot'] = [sx, 1.97, 0.16]
    r['bones']['shin' + s]['pivot'] = [sx, 1.29, -0.48]
    r['bones']['foot' + s]['pivot'] = [sx, 0.37, -0.09]
r['rules'] = []
json.dump(r, open('rig-spec.json', 'w'), indent=2)
c = json.load(open('sheet-projection.json'))
c['side']['dir'] = -1
c['swatches'] = {'stone': [290, 180, 120, 60], 'slate': [200, 120, 30, 12], 'legstone': [290, 350, 40, 30], 'legslate': [250, 290, 30, 20], 'foot': [230, 440, 60, 30]}
c['flat'] = ['foot']
json.dump(c, open('sheet-projection.json', 'w'), indent=2)

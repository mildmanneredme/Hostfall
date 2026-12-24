"""Splits the Outrider's horse legs into one closed CAD part per bone (upper and lower leg of each of the four legs, hooves with
the lower leg), with the segments overlapping at the knee and hock, so the legs can bend without shards. Run from this folder.
Polygons are (y, z) in mm on yz(x) planes (CAD +Y is the horse's front); upper and lower overlap by about 100 mm at the joint."""
import json, os

HDR = 'partdown 2\npart "Outrider {n}" {{\n  material "Cloth" (density: 0.001 g/mm3)\n  color "{c}"\n  made by laser\n\n'
FTR = '\n  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])\n}\n'
def prism(nm, poly, x, w):
    return f'  sketch {nm}_s on yz({x}) {{ {nm} = polygon({json.dumps(poly)}) }}\n  {nm}_b = extrude({nm}_s, {w})\n'
# (name, polygon, x centre-ish plane, width): left legs at x < 0, right at x > 0
FU = [[427, 917], [738, 917], [705, 370], [497, 370]]
FL = [[513, 480], [684, 480], [689, 179], [751, 119], [487, 119], [492, 179]]
HU = [[-699, 1150], [-298, 1098], [-383, 640], [-609, 630]]
HL = [[-601, 735], [-389, 750], [-415, 179], [-350, 119], [-635, 119], [-611, 179]]
HF = [[466, 101], [790, 101], [798, -3], [472, -3]]
HH = [[-661, 101], [-316, 101], [-324, -3], [-653, -3]]
legs = {
 'upLF': (FU, -245, 190), 'loLF': (FL, -230, 160), 'upLR': (HU, -255, 210), 'loLR': (HL, -235, 170),
 'upRF': (FU, 55, 190), 'loRF': (FL, 70, 160), 'upRR': (HU, 45, 210), 'loRR': (HL, 65, 170),
}
hooves = {'hoofLF': (HF, -240, 180, 'loLF'), 'hoofLR': (HH, -245, 190, 'loLR'), 'hoofRF': (HF, 60, 180, 'loRF'), 'hoofRR': (HH, 55, 190, 'loRR')}
for f in ('horselegs.part.txt', 'hoof.part.txt'):
    if os.path.exists(f): os.remove(f)
names = []
for n, (poly, x, w) in legs.items():
    open(f'{n}.part.txt', 'w').write(HDR.format(n=n, c='#68686f') + prism(n, poly, x, w) + FTR); names.append(n)
for n, (poly, x, w, _) in hooves.items():
    open(f'{n}.part.txt', 'w').write(HDR.format(n=n, c='#3a3942') + prism(n, poly, x, w) + FTR); names.append(n)

# assembly: keep the other parts of the old assembly
asm = open('main.asm.txt').read().splitlines()
keep = [l for l in asm if l.strip().startswith('use ') and 'horselegs' not in l and 'hoof' not in l]
others = [l.split()[1] for l in keep]
out = ['partdown 2', 'assembly "Outrider" {'] + keep + [f'  use {n} = part("{n}.part")' for n in names]
allp = others + names
out += [f'  joint j{i} = fixed({allp[0]}.origin, {n}.origin, same_way: true)' for i, n in enumerate(allp[1:], 1)] + ['}']
open('main.asm.txt', 'w').write('\n'.join(out) + '\n')

g = json.load(open('game-export.json'))
g['parts'] = [p for p in g['parts'] if p['name'] not in ('horselegs', 'hoof')]
for n in names:
    hoof = n.startswith('hoof')
    g['parts'].append({'file': n + '.stl', 'name': n, 'material': 'hoof' if hoof else 'horselegs', 'color': '#3a3942' if hoof else '#68686f',
                       'roughness': 0.9, 'tris': 60 if hoof else 48, 'crease': 40, 'error': 0.01})
json.dump(g, open('game-export.json', 'w'), indent=2)

r = json.load(open('rig-spec.json'))
r['parts'] = {n: (hooves[n][3] if n in hooves else n) for n in names}
r['rules'] = [x for x in r['rules'] if x.get('part') == 'tail']
for s in ('LR', 'RR'):
    r['bones']['up' + s]['pivot'][1] = 1.0
    r['bones']['lo' + s]['pivot'][1] = 0.69
for s in ('LF', 'RF'):
    r['bones']['up' + s]['pivot'][1] = 0.85
json.dump(r, open('rig-spec.json', 'w'), indent=2)
print(names)

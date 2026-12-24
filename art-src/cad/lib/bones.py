"""Shared helper for sheet-traced humanoid CAD models, one closed CAD part per bone (docs/art/rigged-cad-parts.md).

A model script builds a Model(cx, gy, k), adds prisms to bones (side-view polygon in sheet pixels, extruded to a width in mm),
then calls write(outdir). Output: <bone>.part.txt per bone, main.asm.txt, game-export.json (one part per bone) and the rig spec's
"parts" map. Sheet pixel -> CAD mm: y_mm = (gy - py) / k, z_mm = -(px - cx) / k * dir (side panel facing right is dir 1).
CAD +x is the figure's left in game frame after build.mjs/rig-split's 180 degree turn, so a "sided" prism at +x belongs to bone ...L.
"""
import json, os

class Model:
    def __init__(self, name, cx, gy, k, facing=1):
        # facing: +1 if the figure faces right in the side panel, -1 if left; CAD then always faces -Y
        self.name, self.cx, self.gy, self.k, self.facing = name, cx, gy, k, facing
        self.bones = {}   # bone -> {"material", "color", "body": str, "tris"}
        self.n = 0

    def S(self, p):
        return [round(-self.facing * (p[0] - self.cx) / self.k), round((self.gy - p[1]) / self.k)]

    def pts(self, l):
        return [self.S(p) for p in l]

    def bone(self, bone, material, color, tris=120, rough=0.85, group=None, rig=None):
        self.bones.setdefault(bone, {"group": group or bone, "rig": rig or bone, "material": material, "color": color, "body": "", "tris": tris, "rough": rough})
        return self

    def prism(self, bone, poly, xc, w):
        """side-view polygon (sheet px, y down) extruded along x to width w mm, centred at x = xc mm (CAD frame)."""
        self.n += 1
        nm = f"p{self.n}"
        b = self.bones[bone]
        b["body"] += (f'  sketch {nm}_s on yz({round(xc - w / 2)}) {{ {nm} = polygon({json.dumps(self.pts(poly))}) }}\n'
                      f'  {nm}_b = extrude({nm}_s, {round(w)})\n')

    def pair(self, bone, poly, xc, w):
        """one prism per side; bone is the stem, bone+L gets CAD +x (game left)."""
        self.prism(bone + 'L', poly, xc, w)
        self.prism(bone + 'R', poly, -xc, w)

def write(m, outdir, extra_export=None):
    os.makedirs(outdir, exist_ok=True)
    for f in os.listdir(outdir):
        if f.endswith('.part.txt'):
            os.remove(f'{outdir}/{f}')
    parts = []
    for bone, b in m.bones.items():
        txt = (f'partdown 2\npart "{m.name} {bone}" {{\n  material "{b["material"]}" (density: 0.001 g/mm3)\n  color "{b["color"]}"\n  made by laser\n\n'
               + b["body"] + '\n  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])\n}\n')
        open(f'{outdir}/{bone}.part.txt', 'w').write(txt)
        parts.append({"file": f"{bone}.stl", "name": bone, "color": b["color"], "roughness": b["rough"], "material": b["group"], "tris": b["tris"], "crease": 30, "error": 0.01})
    names = list(m.bones)
    asm = f'partdown 2\nassembly "{m.name}" {{\n' + ''.join(f'  use {n} = part("{n}.part")\n' for n in names)
    asm += ''.join(f'  joint j{i} = fixed({names[0]}.origin, {n}.origin, same_way: true)\n' for i, n in enumerate(names[1:], 1)) + '}\n'
    open(f'{outdir}/main.asm.txt', 'w').write(asm)
    ge = {"name": m.name, "parts": parts}
    open(f'{outdir}/game-export.json', 'w').write(json.dumps(ge, indent=2) + '\n')
    print(len(names), 'parts:', ' '.join(names))
    spec = f'{outdir}/rig-spec.json'
    if os.path.exists(spec):
        r = json.load(open(spec))
        r['parts'] = {n: m.bones[n]['rig'] for n in names}
        open(spec, 'w').write(json.dumps(r, indent=2) + '\n')
